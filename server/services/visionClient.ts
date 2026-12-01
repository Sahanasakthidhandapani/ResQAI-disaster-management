import { BoundingBox, ObjectClass } from '../../src/types/disaster';
import { getServerConfig } from '../config/env';

export interface CloudVisionDetection {
  rawName: string;
  mappedClass: ObjectClass | null;
  confidence: number;
  boundingBox: BoundingBox;
}

export interface VisionLocalizationResponse {
  configured: boolean;
  provider: 'google_cloud_vision' | 'unconfigured';
  detections: CloudVisionDetection[];
  warning?: string;
}

export interface CloudVisionClient {
  isConfigured(): boolean;
  localizeObjects(imageBase64: string): Promise<VisionLocalizationResponse>;
}

const VISION_CLASS_MAP: Record<string, ObjectClass> = {
  person: 'Person',
  human: 'Person',
  man: 'Person',
  woman: 'Person',
  child: 'Person',
  car: 'Vehicle',
  vehicle: 'Vehicle',
  truck: 'Vehicle',
  bus: 'Vehicle',
  van: 'Vehicle',
  motorcycle: 'Vehicle',
  ambulance: 'Vehicle',
  building: 'Building',
  house: 'Building',
  apartment: 'Building',
  skyscraper: 'Building',
  bridge: 'Building',
  road: 'Road',
  street: 'Road',
  highway: 'Road',
  boat: 'Boat',
  ship: 'Boat',
};

export function mapVisionLabelToObjectClass(label: string): ObjectClass | null {
  const normalized = label.trim().toLowerCase();
  return VISION_CLASS_MAP[normalized] ?? null;
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, Number(val.toFixed(4))));
}

function verticesToBoundingBox(
  vertices: Array<{ x?: number; y?: number }> | undefined
): BoundingBox | null {
  if (!vertices || vertices.length < 2) return null;
  const xs = vertices.map((v) => v.x ?? 0);
  const ys = vertices.map((v) => v.y ?? 0);
  const xMin = clamp01(Math.min(...xs));
  const yMin = clamp01(Math.min(...ys));
  const xMax = clamp01(Math.max(...xs));
  const yMax = clamp01(Math.max(...ys));
  if (xMax <= xMin || yMax <= yMin) return null;
  return { xMin, yMin, xMax, yMax };
}

export function createCloudVisionClient(): CloudVisionClient {
  return {
    isConfigured() {
      return Boolean(getServerConfig().cloudVisionApiKey);
    },

    async localizeObjects(imageBase64: string): Promise<VisionLocalizationResponse> {
      const { cloudVisionApiKey, aiTimeoutMs } = getServerConfig();
      if (!cloudVisionApiKey) {
        return {
          configured: false,
          provider: 'unconfigured',
          detections: [],
          warning:
            'GOOGLE_CLOUD_VISION_API_KEY is not set; using Gemini multimodal localization directly.',
        };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(aiTimeoutMs, 15000));

      try {
        const response = await fetch(
          'https://vision.googleapis.com/v1/images:annotate',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Goog-Api-Key': cloudVisionApiKey,
            },
            body: JSON.stringify({
              requests: [
                {
                  image: { content: imageBase64 },
                  features: [{ type: 'OBJECT_LOCALIZATION', maxResults: 30 }],
                },
              ],
            }),
            signal: controller.signal,
          }
        );

        if (!response.ok) {
          const text = await response.text().catch(() => '');
          return {
            configured: true,
            provider: 'google_cloud_vision',
            detections: [],
            warning: `Cloud Vision API returned HTTP ${response.status}${text ? `: ${text.slice(0, 120)}` : ''}. Falling back to Gemini multimodal localization.`,
          };
        }

        const payload = (await response.json()) as {
          responses?: Array<{
            localizedObjectAnnotations?: Array<{
              name?: string;
              score?: number;
              boundingPoly?: {
                normalizedVertices?: Array<{ x?: number; y?: number }>;
              };
            }>;
          }>;
        };

        const annotations =
          payload.responses?.[0]?.localizedObjectAnnotations ?? [];

        const detections: CloudVisionDetection[] = [];
        for (const ann of annotations) {
          const bbox = verticesToBoundingBox(ann.boundingPoly?.normalizedVertices);
          if (!bbox || !ann.name) continue;
          detections.push({
            rawName: ann.name,
            mappedClass: mapVisionLabelToObjectClass(ann.name),
            confidence: Number((ann.score ?? 0).toFixed(3)),
            boundingBox: bbox,
          });
        }

        return {
          configured: true,
          provider: 'google_cloud_vision',
          detections,
        };
      } catch (err) {
        return {
          configured: true,
          provider: 'google_cloud_vision',
          detections: [],
          warning: `Cloud Vision request failed (${
            err instanceof Error ? err.message : 'network error'
          }). Proceeding with Gemini multimodal localization.`,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
