import { ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import { DetectionRecord, ObjectClass } from '../../src/types/disaster';
import { GeminiClient } from '../services/geminiClient';
import { CloudVisionClient } from '../services/visionClient';

export const VisionAgentInputSchema = z.object({
  incidentId: z.string().min(1),
  imageBase64: z.string().min(10),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/tiff']),
  captureTime: z.string().min(1),
});

export type VisionAgentInput = z.infer<typeof VisionAgentInputSchema>;

export const VisionDetectionItemSchema = z.object({
  objectClass: z.enum(['Person', 'Vehicle', 'Building', 'Road', 'Debris', 'Boat']),
  labelDetail: z.string().min(1).max(160),
  confidence: z.number().min(0).max(1),
  boundingBox: z.object({
    xMin: z.number().min(0).max(1),
    yMin: z.number().min(0).max(1),
    xMax: z.number().min(0).max(1),
    yMax: z.number().min(0).max(1),
  }),
});

export const VisionAgentOutputSchema = z.object({
  visionApiUsed: z.boolean(),
  visionApiWarning: z.string().optional(),
  rawVisionDetectionsCount: z.number().int().min(0),
  detections: z.array(
    z.object({
      detectionId: z.string(),
      incidentId: z.string(),
      objectClass: z.enum(['Person', 'Vehicle', 'Building', 'Road', 'Debris', 'Boat']),
      labelDetail: z.string(),
      confidence: z.number().min(0).max(1),
      boundingBox: z.object({
        xMin: z.number().min(0).max(1),
        yMin: z.number().min(0).max(1),
        xMax: z.number().min(0).max(1),
        yMax: z.number().min(0).max(1),
      }),
      coordinates: z.null(),
      coordinateSource: z.literal('unavailable'),
      timestamp: z.string(),
    })
  ),
  classCounts: z.record(z.string(), z.number().int().min(0)),
  notes: z.array(z.string()),
});

export type VisionAgentOutput = z.infer<typeof VisionAgentOutputSchema>;

const GEMINI_VISION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    detections: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          objectClass: {
            type: Type.STRING,
            enum: ['Person', 'Vehicle', 'Building', 'Road', 'Debris', 'Boat'],
          },
          labelDetail: { type: Type.STRING },
          confidence: { type: Type.NUMBER },
          xMin: { type: Type.NUMBER },
          yMin: { type: Type.NUMBER },
          xMax: { type: Type.NUMBER },
          yMax: { type: Type.NUMBER },
        },
        required: ['objectClass', 'labelDetail', 'confidence', 'xMin', 'yMin', 'xMax', 'yMax'],
      },
    },
    notes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: ['detections', 'notes'],
};

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, Number(n.toFixed(4))));
}

/**
 * Agent 1: VisionAgent
 * Combines Google Cloud Vision Object Localization (when configured) with
 * Gemini multimodal object detection to return validated bounding boxes.
 */
export async function runVisionAgent(
  rawInput: VisionAgentInput,
  deps: { geminiClient: GeminiClient; cloudVisionClient: CloudVisionClient }
): Promise<VisionAgentOutput> {
  const input = VisionAgentInputSchema.parse(rawInput);

  const visionResult = await deps.cloudVisionClient.localizeObjects(input.imageBase64);

  const cloudHintsText =
    visionResult.detections.length > 0
      ? `Google Cloud Vision Object Localization detected ${visionResult.detections.length} candidate objects:\n` +
        JSON.stringify(visionResult.detections.slice(0, 20), null, 2)
      : 'No Cloud Vision candidate bounding boxes were supplied.';

  const geminiResult = await deps.geminiClient.generateStructuredJson<{
    detections: Array<{
      objectClass: ObjectClass;
      labelDetail: string;
      confidence: number;
      xMin: number;
      yMin: number;
      xMax: number;
      yMax: number;
    }>;
    notes: string[];
  }>({
    systemInstruction:
      'You are Agent 1 (VisionAgent) for a disaster intelligence system. ' +
      'Identify ONLY objects that are clearly visible in the aerial/satellite image across classes: Person, Vehicle, Building, Road, Debris, Boat. ' +
      'Return normalized bounding boxes [0..1] where xMin < xMax and yMin < yMax. ' +
      'NEVER invent or hallucinate objects that are not genuinely visible in the image. Limit to at most 20 high-value detections.',
    prompt:
      `Analyze this disaster image (capture time: ${input.captureTime}).\n${cloudHintsText}\n` +
      'Verify visible objects and return structured detections with calibrated confidence (0..1) and normalized coordinates.',
    responseSchema: GEMINI_VISION_RESPONSE_SCHEMA,
    images: [{ base64: input.imageBase64, mimeType: input.mimeType }],
    thinkingLevel: ThinkingLevel.LOW,
  });

  const normalizedDetections: DetectionRecord[] = [];
  const classCounts: Record<string, number> = {};

  for (let i = 0; i < (geminiResult.detections ?? []).length; i += 1) {
    const raw = geminiResult.detections[i];
    const xMin = clamp01(Math.min(raw.xMin, raw.xMax));
    const xMax = clamp01(Math.max(raw.xMin, raw.xMax));
    const yMin = clamp01(Math.min(raw.yMin, raw.yMax));
    const yMax = clamp01(Math.max(raw.yMin, raw.yMax));
    if (xMax - xMin < 0.005 || yMax - yMin < 0.005) continue;

    const parsedItem = VisionDetectionItemSchema.safeParse({
      objectClass: raw.objectClass,
      labelDetail: (raw.labelDetail || raw.objectClass).slice(0, 160),
      confidence: Math.max(0, Math.min(1, Number((raw.confidence ?? 0.5).toFixed(3)))),
      boundingBox: { xMin, yMin, xMax, yMax },
    });
    if (!parsedItem.success) continue;

    classCounts[parsedItem.data.objectClass] =
      (classCounts[parsedItem.data.objectClass] ?? 0) + 1;

    normalizedDetections.push({
      detectionId: `DET-${input.incidentId.slice(-4)}-${String(
        normalizedDetections.length + 1
      ).padStart(2, '0')}`,
      incidentId: input.incidentId,
      objectClass: parsedItem.data.objectClass,
      labelDetail: parsedItem.data.labelDetail,
      confidence: parsedItem.data.confidence,
      boundingBox: parsedItem.data.boundingBox,
      coordinates: null,
      coordinateSource: 'unavailable',
      timestamp: input.captureTime,
    });
  }

  const notes = [
    ...(geminiResult.notes ?? []).slice(0, 4),
    visionResult.configured
      ? `Cloud Vision API executed (${visionResult.detections.length} raw objects).`
      : 'Cloud Vision API key not configured; Gemini multimodal localization performed.',
  ];
  if (visionResult.warning) {
    notes.push(visionResult.warning);
  }

  return VisionAgentOutputSchema.parse({
    visionApiUsed: visionResult.configured && visionResult.detections.length > 0,
    visionApiWarning: visionResult.warning,
    rawVisionDetectionsCount: visionResult.detections.length,
    detections: normalizedDetections,
    classCounts,
    notes,
  });
}
