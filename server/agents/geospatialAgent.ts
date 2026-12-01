import { z } from 'zod';
import { getNearbyChennaiFacilities } from '../../src/data/chennaiData';
import {
  CoordinateSource,
  DetectionRecord,
  FacilityInfo,
  GeoCoordinate,
  GeoreferencingStatus,
  ImportedDatasetRecord,
} from '../../src/types/disaster';
import { extractImportedFacilities } from '../../src/utils/mapFiltering';
import { extractImageExifMetadata } from '../utils/exifExtractor';

const COORDINATE_SOURCES = [
  'drone_gps',
  'exif_gps',
  'uav_telemetry',
  'browser_geolocation',
  'imported_gis_dataset',
  'manual_placement',
  'manual_pin',
  'incident_centroid_estimate',
  'unavailable',
] as const;

export const GeospatialAgentInputSchema = z.object({
  incidentId: z.string().min(1),
  locationLabel: z.string().min(1),
  providedCoordinates: z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      accuracyMeters: z.number().positive().optional(),
    })
    .nullable()
    .optional(),
  coordinateSourceHint: z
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
  detections: z.array(z.any()),
});

export interface GeospatialAgentInput {
  incidentId: string;
  locationLabel: string;
  imageBuffer?: Buffer;
  providedCoordinates?: GeoCoordinate | null;
  coordinateSourceHint?:
    | 'drone_gps'
    | 'uav_telemetry'
    | 'exif_gps'
    | 'browser_geolocation'
    | 'imported_gis_dataset'
    | 'manual_placement'
    | 'manual_pin';
  detections: DetectionRecord[];
  importedDatasets?: ImportedDatasetRecord[];
}

export const GeospatialAgentOutputSchema = z.object({
  incidentId: z.string(),
  coordinates: z
    .object({
      lat: z.number(),
      lng: z.number(),
      accuracyMeters: z.number().optional(),
    })
    .nullable(),
  coordinateSource: z.enum(COORDINATE_SOURCES),
  georeferencingStatus: z.enum([
    'georeferenced',
    'estimated_centroid',
    'manual',
    'ungeoreferenced',
  ]),
  requiresManualPlacement: z.boolean(),
  reliabilityNote: z.string(),
  georeferencedDetections: z.array(z.any()),
  nearbyFacilities: z.array(z.any()),
  facilitiesSource: z.enum([
    'chennai_reference_haversine',
    'imported_gis_and_reference',
    'google_places_api',
    'unavailable_no_coordinates',
    'pending_maps_api',
  ]),
  notes: z.array(z.string()),
});

export interface GeospatialAgentOutput {
  incidentId: string;
  coordinates: GeoCoordinate | null;
  coordinateSource: CoordinateSource;
  georeferencingStatus: GeoreferencingStatus;
  requiresManualPlacement: boolean;
  reliabilityNote: string;
  georeferencedDetections: DetectionRecord[];
  nearbyFacilities: FacilityInfo[];
  facilitiesSource:
    | 'chennai_reference_haversine'
    | 'imported_gis_and_reference'
    | 'google_places_api'
    | 'unavailable_no_coordinates'
    | 'pending_maps_api';
  notes: string[];
}

/**
 * Projects a normalized bounding-box center onto a local meter offset around a
 * known UAV/EXIF/GIS/geolocation coordinate. Never fabricates positional accuracy.
 */
function offsetFromIncidentCenter(
  center: GeoCoordinate,
  det: DetectionRecord
): GeoCoordinate {
  const cx = (det.boundingBox.xMin + det.boundingBox.xMax) / 2 - 0.5;
  const cy = (det.boundingBox.yMin + det.boundingBox.yMax) / 2 - 0.5;
  const dLat = (-cy * 120) / 111320;
  const dLng =
    (cx * 120) / (111320 * Math.max(0.2, Math.cos((center.lat * Math.PI) / 180)));
  return {
    lat: Number((center.lat + dLat).toFixed(6)),
    lng: Number((center.lng + dLng).toFixed(6)),
  };
}

/**
 * Agent 3: GeospatialIntelligenceAgent
 * Extracts EXIF GPS when available, honors drone telemetry / imported GIS /
 * browser geolocation / manual placement provenance, calculates nearby Chennai
 * facility distances, and never fabricates coordinates or accuracy figures.
 */
export async function runGeospatialAgent(
  rawInput: GeospatialAgentInput
): Promise<GeospatialAgentOutput> {
  GeospatialAgentInputSchema.parse({
    incidentId: rawInput.incidentId,
    locationLabel: rawInput.locationLabel,
    providedCoordinates: rawInput.providedCoordinates ?? null,
    coordinateSourceHint: rawInput.coordinateSourceHint,
    detections: rawInput.detections,
  });

  const notes: string[] = [];
  let coordinates: GeoCoordinate | null = null;
  let coordinateSource: CoordinateSource = 'unavailable';
  let georeferencingStatus: GeoreferencingStatus = 'ungeoreferenced';
  let reliabilityNote =
    'No EXIF GPS, drone telemetry, browser geolocation, or GIS dataset coordinates provided. Manual map placement is required (not GPS-verified).';

  if (rawInput.imageBuffer && rawInput.imageBuffer.length > 0) {
    const exif = await extractImageExifMetadata(rawInput.imageBuffer);
    if (exif.coordinates) {
      coordinates = exif.coordinates;
      coordinateSource = 'exif_gps';
      georeferencingStatus = 'georeferenced';
      reliabilityNote = `Extracted directly from image EXIF GPS metadata${
        exif.cameraModel ? ` (${exif.cameraModel})` : ''
      }.`;
      notes.push('EXIF GPS tags verified and extracted.');
    }
  }

  if (!coordinates && rawInput.providedCoordinates) {
    const supplied = rawInput.providedCoordinates;
    coordinateSource = rawInput.coordinateSourceHint ?? 'uav_telemetry';
    if (coordinateSource === 'manual_pin' || coordinateSource === 'manual_placement') {
      // Manual coordinates are never GPS-verified and never carry fabricated accuracy.
      coordinates = {
        lat: supplied.lat,
        lng: supplied.lng,
      };
      georeferencingStatus = 'manual';
      reliabilityNote = 'Manually entered or pinned by operator — NOT GPS-verified.';
    } else if (coordinateSource === 'browser_geolocation') {
      coordinates = {
        lat: supplied.lat,
        lng: supplied.lng,
        ...(typeof supplied.accuracyMeters === 'number' &&
        Number.isFinite(supplied.accuracyMeters) &&
        supplied.accuracyMeters > 0
          ? { accuracyMeters: Number(supplied.accuracyMeters.toFixed(1)) }
          : {}),
      };
      georeferencingStatus = 'georeferenced';
      reliabilityNote = 'Captured via explicit user-permitted browser geolocation.';
    } else if (coordinateSource === 'imported_gis_dataset') {
      coordinates = {
        lat: supplied.lat,
        lng: supplied.lng,
      };
      georeferencingStatus = 'georeferenced';
      reliabilityNote = 'Derived from imported Chennai GIS dataset (CSV / GeoJSON / KML).';
    } else {
      coordinates = supplied;
      georeferencingStatus = 'georeferenced';
      reliabilityNote = 'Derived from supplied drone/UAV GPS telemetry.';
    }
    notes.push(`Using ${coordinateSource} coordinates provided with incident submission.`);
  }

  const requiresManualPlacement = coordinates === null;
  if (requiresManualPlacement) {
    notes.push(
      'Coordinate fabrication blocked: detections left ungeoreferenced until operator pins incident location.'
    );
  }

  const georeferencedDetections: DetectionRecord[] = rawInput.detections.map((det) => {
    if (!coordinates) {
      return {
        ...det,
        coordinates: null,
        coordinateSource: 'unavailable',
        georeferencingStatus: 'ungeoreferenced',
      };
    }
    return {
      ...det,
      coordinates: offsetFromIncidentCenter(coordinates, det),
      coordinateSource: 'incident_centroid_estimate',
      georeferencingStatus: 'estimated_centroid',
    };
  });

  const importedFacilities =
    coordinates && rawInput.importedDatasets && rawInput.importedDatasets.length > 0
      ? extractImportedFacilities(rawInput.importedDatasets, coordinates)
      : [];
  const referenceFacilities = coordinates ? getNearbyChennaiFacilities(coordinates) : [];
  const nearbyFacilities = [...importedFacilities, ...referenceFacilities].sort(
    (a, b) => a.distanceKm - b.distanceKm
  );

  const facilitiesSource: GeospatialAgentOutput['facilitiesSource'] = !coordinates
    ? 'unavailable_no_coordinates'
    : importedFacilities.length > 0
    ? 'imported_gis_and_reference'
    : 'chennai_reference_haversine';

  if (importedFacilities.length > 0) {
    notes.push(
      `Incorporated ${importedFacilities.length} imported Chennai GIS emergency facilities into spatial routing context.`
    );
  }

  const output: GeospatialAgentOutput = {
    incidentId: rawInput.incidentId,
    coordinates,
    coordinateSource,
    georeferencingStatus,
    requiresManualPlacement,
    reliabilityNote,
    georeferencedDetections,
    nearbyFacilities,
    facilitiesSource,
    notes,
  };

  GeospatialAgentOutputSchema.parse(output);
  return output;
}
