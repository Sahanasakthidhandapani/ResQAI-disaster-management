import crypto from 'node:crypto';
import express, { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import { getServerConfig } from '../config/env';
import {
  parseAndImportChennaiDataset,
  previewChennaiDataset,
} from '../services/datasetImportService';
import { ApiConfigurationError, GeminiClient, UpstreamAiError } from '../services/geminiClient';
import { IncidentStore } from '../services/incidentStore';
import {
  defaultLocationProviderRegistry,
  LocationProviderRegistry,
} from '../services/locationProviderService';
import {
  runDisasterAssessmentPipeline,
  runTemporalComparisonAnalysis,
} from '../services/orchestrationService';
import { CloudVisionClient } from '../services/visionClient';
import { validateUploadedImageBuffer } from '../utils/fileValidation';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB strict cap
    files: 2,
  },
});

const datasetUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB cap for CSV/GeoJSON/KML imports
    files: 1,
  },
});

function normalizeUploadMimeType(rawMime: string): string {
  const lower = (rawMime || '').toLowerCase().trim();
  if (lower === 'image/jpg' || lower === 'image/pjpeg') return 'image/jpeg';
  return lower;
}

function timingSafeTokenMatch(expected: string, provided: string): boolean {
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function requireOperatorToken(req: Request, res: Response, next: NextFunction): void {
  const { operatorAccessToken } = getServerConfig();
  if (!operatorAccessToken) {
    next();
    return;
  }
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
  const headerToken =
    typeof req.headers['x-operator-token'] === 'string'
      ? req.headers['x-operator-token'].trim()
      : '';
  const supplied = bearerToken || headerToken;
  if (!supplied || !timingSafeTokenMatch(operatorAccessToken, supplied)) {
    res.status(401).json({
      error: 'Operator authentication required for mutating emergency-response endpoints.',
    });
    return;
  }
  next();
}

const AnalyzeFieldsSchema = z.object({
  incidentName: z.string().trim().min(2).max(120),
  locationLabel: z.string().trim().min(2).max(120),
  pilotZoneId: z.string().trim().max(48).optional(),
  disasterType: z.enum(['urban_flood', 'earthquake', 'cyclone', 'landslide']),
  mediaType: z.enum(['uav_image', 'satellite_image']).default('uav_image'),
  captureTime: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: 'captureTime must be a valid ISO-8601 or date string.',
    }),
  lat: z.string().optional(),
  lng: z.string().optional(),
  accuracyMeters: z.string().optional(),
  forceReanalyze: z.string().optional(),
  coordinateSource: z
    .enum([
      'drone_gps',
      'uav_telemetry',
      'exif_gps',
      'browser_geolocation',
      'imported_gis_dataset',
      'manual_placement',
      'manual_pin',
    ])
    .optional(),
});

const ColumnMappingSchema = z.object({
  latColumn: z.string().trim().max(100).optional().default(''),
  lngColumn: z.string().trim().max(100).optional().default(''),
  titleColumn: z.string().trim().max(100).optional(),
  categoryColumn: z.string().trim().max(100).optional(),
  severityColumn: z.string().trim().max(100).optional(),
  roadAccessibilityColumn: z.string().trim().max(100).optional(),
  dateColumn: z.string().trim().max(100).optional(),
});

const LayerTypeSchema = z.enum([
  'auto',
  'flood_location',
  'road',
  'waterbody',
  'emergency_facility',
]);

const DatasetPreviewSchema = z.object({
  format: z.enum(['csv', 'geojson', 'kml']),
  defaultLayerType: LayerTypeSchema.optional(),
  columnMapping: z.union([ColumnMappingSchema, z.string()]).optional(),
  rawContent: z.string().optional(),
});

const DatasetImportSchema = z.object({
  datasetName: z.string().trim().min(1, 'Dataset title is required.').max(120),
  sourcePortal: z
    .enum([
      'tn_flood_monitor',
      'opencity_chennai',
      'isro_bhuvan',
      'chennai_corporation',
      'custom_upload',
    ])
    .default('custom_upload'),
  format: z.enum(['csv', 'geojson', 'kml']),
  defaultLayerType: LayerTypeSchema.default('auto'),
  columnMapping: z.union([ColumnMappingSchema, z.string()]).optional(),
  collectionDate: z
    .string()
    .trim()
    .max(32)
    .optional()
    .transform((v) => (v && v.length >= 4 ? v : new Date().toISOString().slice(0, 10))),
  lastUpdated: z.string().trim().max(64).optional(),
  dataStatus: z.enum(['imported', 'historical', 'live']).default('imported'),
  notes: z.string().trim().max(500).optional(),
  rawContent: z.string().optional(),
});

function parseColumnMappingField(
  raw: z.infer<typeof ColumnMappingSchema> | string | undefined
) {
  if (!raw) return undefined;
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      throw new Error('Invalid columnMapping JSON payload.');
    }
  }
  const checked = ColumnMappingSchema.safeParse(obj);
  if (!checked.success) {
    return undefined;
  }
  if (!checked.data.latColumn && !checked.data.lngColumn) {
    return undefined;
  }
  return checked.data;
}

const ApprovalSchema = z.object({
  approvalStatus: z.enum(['pending_review', 'approved', 'dispatched', 'held']),
  reviewer: z.string().trim().min(1).max(80).default('Duty Commander'),
});

const LocationUpdateSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyMeters: z.number().positive().finite().optional(),
  coordinateSource: z
    .enum(['manual_pin', 'manual_placement', 'browser_geolocation', 'imported_gis_dataset'])
    .default('manual_pin'),
  reliabilityNote: z.string().trim().max(200).optional(),
});

function parseOptionalCoordinates(
  latStr?: string,
  lngStr?: string,
  accuracyStr?: string,
  coordinateSource?: string
) {
  const latTrim = (latStr ?? '').trim();
  const lngTrim = (lngStr ?? '').trim();
  if (!latTrim && !lngTrim) return { valid: true as const, coords: null };
  const lat = Number(latTrim);
  const lng = Number(lngTrim);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return { valid: false as const, error: 'Coordinates out of valid WGS84 bounds.' };
  }
  const allowAccuracy =
    coordinateSource !== 'manual_pin' &&
    coordinateSource !== 'manual_placement' &&
    coordinateSource !== 'imported_gis_dataset';
  const parsedAccuracy = accuracyStr ? Number(accuracyStr.trim()) : NaN;
  const hasGenuineAccuracy =
    allowAccuracy && Number.isFinite(parsedAccuracy) && parsedAccuracy > 0;

  return {
    valid: true as const,
    coords: {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      ...(hasGenuineAccuracy ? { accuracyMeters: Number(parsedAccuracy.toFixed(1)) } : {}),
    },
  };
}

export interface ApiRouterDeps {
  geminiClient: GeminiClient;
  cloudVisionClient: CloudVisionClient;
  store: IncidentStore;
  locationProviders?: LocationProviderRegistry;
}

export function createApiRouter(deps: ApiRouterDeps): express.Router {
  const router = express.Router();
  const locationProviders = deps.locationProviders ?? defaultLocationProviderRegistry;

  const aiRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many analysis requests. Please wait a minute before retrying.',
    },
  });

  const dataRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many dataset/tracker requests. Please wait a minute before retrying.',
    },
  });

  router.get('/health', (_req: Request, res: Response) => {
    const cfg = getServerConfig();
    res.json({
      status: 'ok',
      service: 'ResQAI Chennai Backend API',
      timestamp: new Date().toISOString(),
      capabilities: {
        geminiConfigured: deps.geminiClient.isConfigured(),
        cloudVisionConfigured: deps.cloudVisionClient.isConfigured(),
        environment: cfg.nodeEnv,
      },
      integrations: {
        googleMapsConfigured: cfg.googleMapsApiKeyConfigured,
        externalTrackersEnabled: locationProviders.hasEnabledExternalTracker(),
      },
    });
  });

  router.get('/location-providers', (_req: Request, res: Response) => {
    res.json({
      externalTrackersEnabled: locationProviders.hasEnabledExternalTracker(),
      providers: locationProviders.getCapabilities(),
    });
  });

  router.get('/incidents', (_req: Request, res: Response) => {
    res.json(deps.store.getAllState());
  });

  router.get('/datasets', (_req: Request, res: Response) => {
    res.json({
      datasets: deps.store.getDatasets(),
      roadConditions: deps.store.getRoadConditions(),
    });
  });

  router.post(
    '/datasets/preview',
    requireOperatorToken,
    dataRateLimiter,
    datasetUpload.single('datasetFile'),
    (req: Request, res: Response) => {
      try {
        const parsed = DatasetPreviewSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            error: 'Invalid dataset preview parameters.',
            details: parsed.error.issues.map((i) => i.message),
          });
          return;
        }

        const rawContent = req.file
          ? req.file.buffer.toString('utf8')
          : parsed.data.rawContent ?? '';

        if (!rawContent.trim()) {
          res.status(400).json({
            error: 'Provide a CSV, GeoJSON, or KML file or raw dataset content to preview.',
          });
          return;
        }

        const columnMapping = parseColumnMappingField(parsed.data.columnMapping);
        const preview = previewChennaiDataset({
          format: parsed.data.format,
          rawContent,
          defaultLayerType: parsed.data.defaultLayerType,
          columnMapping,
        });

        res.json({
          format: preview.format,
          headers: preview.headers,
          suggestedMapping: preview.suggestedMapping,
          sampleRows: preview.sampleRows,
          validationSummary: preview.validationSummary,
          previewFeatures: preview.features.slice(0, 10),
        });
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Unable to preview uploaded Chennai GIS dataset.',
        });
      }
    }
  );

  router.post(
    '/datasets/import',
    requireOperatorToken,
    dataRateLimiter,
    datasetUpload.single('datasetFile'),
    (req: Request, res: Response) => {
      try {
        const parsed = DatasetImportSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            error: 'Invalid dataset import metadata.',
            details: parsed.error.issues.map((i) => i.message),
          });
          return;
        }

        const rawContent = req.file
          ? req.file.buffer.toString('utf8')
          : parsed.data.rawContent ?? '';

        if (!rawContent.trim()) {
          res.status(400).json({
            error: 'Provide a CSV, GeoJSON, or KML file or raw dataset content.',
          });
          return;
        }

        const columnMapping = parseColumnMappingField(parsed.data.columnMapping);
        const dataset = parseAndImportChennaiDataset({
          datasetName: parsed.data.datasetName,
          sourcePortal: parsed.data.sourcePortal,
          format: parsed.data.format,
          rawContent,
          collectionDate: parsed.data.collectionDate,
          lastUpdated: parsed.data.lastUpdated,
          dataStatus: parsed.data.dataStatus,
          defaultLayerType: parsed.data.defaultLayerType,
          columnMapping,
          notes: parsed.data.notes,
        });

        deps.store.saveDataset(dataset);
        res.status(201).json(dataset);
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Unable to parse uploaded Chennai GIS dataset.',
        });
      }
    }
  );

  router.delete('/datasets/:id', requireOperatorToken, (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'Dataset ID is required.' });
      return;
    }
    const deleted = deps.store.deleteDataset(id);
    if (!deleted) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }
    res.json({ deleted: true, datasetId: id });
  });

  router.post(
    '/analyze',
    requireOperatorToken,
    aiRateLimiter,
    upload.single('media'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.file) {
          res.status(400).json({ error: 'An image file upload is required under field "media".' });
          return;
        }

        const normalizedMime = normalizeUploadMimeType(req.file.mimetype);
        const fileCheck = validateUploadedImageBuffer(
          req.file.buffer,
          normalizedMime,
          req.file.originalname
        );
        if (!fileCheck.valid) {
          res.status(400).json({ error: fileCheck.error });
          return;
        }

        const fieldsParsed = AnalyzeFieldsSchema.safeParse(req.body);
        if (!fieldsParsed.success) {
          res.status(400).json({
            error: 'Invalid incident metadata fields.',
            details: fieldsParsed.error.issues.map((i) => i.message),
          });
          return;
        }

        const coordCheck = parseOptionalCoordinates(
          fieldsParsed.data.lat,
          fieldsParsed.data.lng,
          fieldsParsed.data.accuracyMeters,
          fieldsParsed.data.coordinateSource
        );
        if (!coordCheck.valid) {
          res.status(400).json({ error: coordCheck.error });
          return;
        }

        const dataUrl = `data:${normalizedMime};base64,${req.file.buffer.toString('base64')}`;

        const bundle = await runDisasterAssessmentPipeline(
          {
            incidentName: fieldsParsed.data.incidentName,
            locationLabel: fieldsParsed.data.locationLabel,
            pilotZoneId: fieldsParsed.data.pilotZoneId,
            disasterType: fieldsParsed.data.disasterType,
            mediaType: fieldsParsed.data.mediaType,
            captureTime: new Date(fieldsParsed.data.captureTime).toISOString(),
            imageBuffer: req.file.buffer,
            mimeType: normalizedMime as
              | 'image/jpeg'
              | 'image/png'
              | 'image/webp'
              | 'image/tiff',
            imagePreviewDataUrl: dataUrl,
            providedCoordinates: coordCheck.coords,
            coordinateSourceHint: fieldsParsed.data.coordinateSource,
            forceReanalyze: fieldsParsed.data.forceReanalyze === 'true',
          },
          deps
        );

        res.status(201).json(bundle);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/temporal-compare',
    requireOperatorToken,
    aiRateLimiter,
    upload.fields([
      { name: 'beforeImage', maxCount: 1 },
      { name: 'afterImage', maxCount: 1 },
    ]),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const files = req.files as
          | { beforeImage?: Express.Multer.File[]; afterImage?: Express.Multer.File[] }
          | undefined;
        const beforeFile = files?.beforeImage?.[0];
        const afterFile = files?.afterImage?.[0];

        if (!beforeFile || !afterFile) {
          res.status(400).json({
            error: 'Both beforeImage and afterImage files are required.',
          });
          return;
        }

        const beforeMime = normalizeUploadMimeType(beforeFile.mimetype);
        const afterMime = normalizeUploadMimeType(afterFile.mimetype);

        const check1 = validateUploadedImageBuffer(
          beforeFile.buffer,
          beforeMime,
          beforeFile.originalname
        );
        const check2 = validateUploadedImageBuffer(
          afterFile.buffer,
          afterMime,
          afterFile.originalname
        );
        if (!check1.valid || !check2.valid) {
          res.status(400).json({
            error: check1.error || check2.error || 'Invalid temporal comparison image.',
          });
          return;
        }

        const title =
          typeof req.body?.title === 'string' && req.body.title.trim()
            ? req.body.title.trim().slice(0, 120)
            : 'Multi-Temporal Disaster Change Analysis';
        const beforeTimestamp =
          typeof req.body?.beforeTimestamp === 'string' &&
          beforeFile &&
          !Number.isNaN(Date.parse(req.body.beforeTimestamp))
            ? new Date(req.body.beforeTimestamp).toISOString()
            : new Date().toISOString();
        const afterTimestamp =
          typeof req.body?.afterTimestamp === 'string' &&
          !Number.isNaN(Date.parse(req.body.afterTimestamp))
            ? new Date(req.body.afterTimestamp).toISOString()
            : new Date().toISOString();

        const result = await runTemporalComparisonAnalysis(
          {
            title,
            beforeBuffer: beforeFile.buffer,
            beforeMime,
            beforeTimestamp,
            beforeDataUrl: `data:${beforeMime};base64,${beforeFile.buffer.toString('base64')}`,
            afterBuffer: afterFile.buffer,
            afterMime,
            afterTimestamp,
            afterDataUrl: `data:${afterMime};base64,${afterFile.buffer.toString('base64')}`,
          },
          deps.geminiClient
        );

        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/recommendations/:id/approval',
    requireOperatorToken,
    (req: Request, res: Response) => {
      const id = String(req.params.id || '').trim();
      const parsed = ApprovalSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid approval payload.' });
        return;
      }

      const result = deps.store.updateRecommendationApproval(
        id,
        parsed.data.approvalStatus,
        parsed.data.reviewer
      );
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json(result.recommendation);
    }
  );

  router.patch('/incidents/:id/location', requireOperatorToken, (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    const parsed = LocationUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid WGS84 coordinates or location provenance.' });
      return;
    }
    const updated = deps.store.updateIncidentLocation(
      id,
      {
        lat: Number(parsed.data.lat.toFixed(6)),
        lng: Number(parsed.data.lng.toFixed(6)),
        ...(parsed.data.accuracyMeters !== undefined
          ? { accuracyMeters: parsed.data.accuracyMeters }
          : {}),
      },
      {
        coordinateSource: parsed.data.coordinateSource,
        reliabilityNote: parsed.data.reliabilityNote,
      }
    );
    if (!updated) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    res.json(updated);
  });

  router.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Safe error middleware preventing stack trace or secret leakage
  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: `Upload error: ${err.message}` });
      return;
    }
    if (err instanceof ApiConfigurationError) {
      res.status(503).json({ error: err.message });
      return;
    }
    if (err instanceof UpstreamAiError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Internal server error processing disaster request.' });
  });

  return router;
}
