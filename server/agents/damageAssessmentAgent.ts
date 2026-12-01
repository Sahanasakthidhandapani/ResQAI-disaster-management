import { ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import { DamageAssessment, SeverityLevel } from '../../src/types/disaster';
import { GeminiClient } from '../services/geminiClient';

export const DamageAgentInputSchema = z.object({
  incidentId: z.string().min(1),
  disasterType: z.enum(['urban_flood', 'earthquake', 'cyclone', 'landslide']),
  imageBase64: z.string().min(10),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/tiff']),
  detectionsSummary: z.array(
    z.object({
      detectionId: z.string(),
      objectClass: z.string(),
      labelDetail: z.string(),
      confidence: z.number(),
    })
  ),
});

export type DamageAgentInput = z.infer<typeof DamageAgentInputSchema>;

export const DamageAgentOutputSchema = z.object({
  assessmentId: z.string(),
  incidentId: z.string(),
  damageLevel: z.enum(['low', 'medium', 'high', 'critical']),
  floodExtentSummary: z.string().min(1),
  damagedBuildingsEstimate: z.number().int().min(0),
  blockedRoadSegments: z.array(z.string()),
  observations: z.array(
    z.object({
      id: z.string(),
      target: z.string(),
      condition: z.string(),
      severity: z.enum(['low', 'medium', 'high', 'critical']),
      evidenceType: z.enum(['visible_evidence', 'uncertain_inference']),
      rationale: z.string(),
    })
  ),
  evidence: z.array(z.string()),
  uncertainties: z.array(z.string()),
  confidence: z.number().min(0).max(1),
});

const GEMINI_DAMAGE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    damageLevel: { type: Type.STRING, enum: ['low', 'medium', 'high', 'critical'] },
    floodExtentSummary: { type: Type.STRING },
    damagedBuildingsEstimate: { type: Type.INTEGER },
    blockedRoadSegments: { type: Type.ARRAY, items: { type: Type.STRING } },
    observations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          target: { type: Type.STRING },
          condition: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['low', 'medium', 'high', 'critical'] },
          evidenceType: {
            type: Type.STRING,
            enum: ['visible_evidence', 'uncertain_inference'],
          },
          rationale: { type: Type.STRING },
        },
        required: ['target', 'condition', 'severity', 'evidenceType', 'rationale'],
      },
    },
    evidence: { type: Type.ARRAY, items: { type: Type.STRING } },
    uncertainties: { type: Type.ARRAY, items: { type: Type.STRING } },
    confidence: { type: Type.NUMBER },
  },
  required: [
    'damageLevel',
    'floodExtentSummary',
    'damagedBuildingsEstimate',
    'blockedRoadSegments',
    'observations',
    'evidence',
    'uncertainties',
    'confidence',
  ],
};

/**
 * Agent 2: DamageAssessmentAgent
 * Interprets visible disaster conditions and separates direct visual evidence
 * from uncertain inference.
 */
export async function runDamageAssessmentAgent(
  rawInput: DamageAgentInput,
  deps: { geminiClient: GeminiClient }
): Promise<DamageAssessment> {
  const input = DamageAgentInputSchema.parse(rawInput);

  const result = await deps.geminiClient.generateStructuredJson<{
    damageLevel: SeverityLevel;
    floodExtentSummary: string;
    damagedBuildingsEstimate: number;
    blockedRoadSegments: string[];
    observations: Array<{
      target: string;
      condition: string;
      severity: SeverityLevel;
      evidenceType: 'visible_evidence' | 'uncertain_inference';
      rationale: string;
    }>;
    evidence: string[];
    uncertainties: string[];
    confidence: number;
  }>({
    systemInstruction:
      'You are Agent 2 (DamageAssessmentAgent) for ResQAI. ' +
      'Assess visible disaster damage, flooding, structural hazards, and road blockages from the imagery and VisionAgent detections. ' +
      'Strictly distinguish directly visible evidence ("visible_evidence") from non-observable inferences ("uncertain_inference"), such as water depth or interior damage. ' +
      'Never overstate certainty.',
    prompt:
      `Disaster type: ${input.disasterType}\n` +
      `VisionAgent detections (${input.detectionsSummary.length}):\n` +
      JSON.stringify(input.detectionsSummary.slice(0, 20), null, 2),
    responseSchema: GEMINI_DAMAGE_SCHEMA,
    images: [{ base64: input.imageBase64, mimeType: input.mimeType }],
    thinkingLevel: ThinkingLevel.MEDIUM,
  });

  return DamageAgentOutputSchema.parse({
    assessmentId: `DMG-${input.incidentId.slice(-4)}`,
    incidentId: input.incidentId,
    damageLevel: result.damageLevel,
    floodExtentSummary: result.floodExtentSummary,
    damagedBuildingsEstimate: Math.max(0, Math.round(result.damagedBuildingsEstimate ?? 0)),
    blockedRoadSegments: (result.blockedRoadSegments ?? []).slice(0, 8),
    observations: (result.observations ?? []).slice(0, 8).map((obs, idx) => ({
      id: `OBS-${idx + 1}`,
      target: obs.target,
      condition: obs.condition,
      severity: obs.severity,
      evidenceType: obs.evidenceType,
      rationale: obs.rationale,
    })),
    evidence: (result.evidence ?? []).slice(0, 8),
    uncertainties: (result.uncertainties ?? []).slice(0, 8),
    confidence: Math.max(0, Math.min(1, Number((result.confidence ?? 0.5).toFixed(3)))),
  });
}
