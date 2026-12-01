import { ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import {
  DamageAssessment,
  DetectionRecord,
  DisasterType,
  PriorityScoreBreakdown,
  ResponseRecommendation,
  SeverityLevel,
} from '../../src/types/disaster';
import { GeminiClient } from '../services/geminiClient';
import { GeospatialAgentOutput } from './geospatialAgent';

export interface ResponsePlanningInput {
  incidentId: string;
  disasterType: DisasterType;
  locationLabel: string;
  detections: DetectionRecord[];
  damageAssessment: DamageAssessment;
  geospatialContext: GeospatialAgentOutput;
  priorityBreakdown: PriorityScoreBreakdown;
  importedRoadDisruptions?: string[];
}

export const ResponseRecommendationItemSchema = z.object({
  recommendationId: z.string(),
  incidentId: z.string(),
  priority: z.enum(['low', 'medium', 'high', 'critical']),
  priorityRank: z.number().int().min(1),
  recommendedAction: z.string().min(1),
  teamType: z.string().min(1),
  resources: z.array(z.string()).min(1),
  targetZone: z.string().min(1),
  reason: z.string().min(1),
  supportingEvidence: z.array(z.string()).min(1),
  uncertaintyNote: z.string().min(1),
  approvalStatus: z.literal('pending_review'),
});

export const ResponsePlanningOutputSchema = z.object({
  recommendations: z.array(ResponseRecommendationItemSchema).min(1),
});

const GEMINI_RESPONSE_PLAN_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    recommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          priority: { type: Type.STRING, enum: ['low', 'medium', 'high', 'critical'] },
          recommendedAction: { type: Type.STRING },
          teamType: { type: Type.STRING },
          resources: { type: Type.ARRAY, items: { type: Type.STRING } },
          reason: { type: Type.STRING },
          supportingEvidence: { type: Type.ARRAY, items: { type: Type.STRING } },
          uncertaintyNote: { type: Type.STRING },
        },
        required: [
          'priority',
          'recommendedAction',
          'teamType',
          'resources',
          'reason',
          'supportingEvidence',
          'uncertaintyNote',
        ],
      },
    },
  },
  required: ['recommendations'],
};

/**
 * Agent 5: EmergencyResponsePlanningAgent
 * Consumes outputs from Agents 1-4 and produces evidence-grounded,
 * human-approval-gated emergency response recommendations.
 */
export async function runResponsePlanningAgent(
  input: ResponsePlanningInput,
  deps: { geminiClient: GeminiClient }
): Promise<ResponseRecommendation[]> {
  const payload = await deps.geminiClient.generateStructuredJson<{
    recommendations: Array<{
      priority: SeverityLevel;
      recommendedAction: string;
      teamType: string;
      resources: string[];
      reason: string;
      supportingEvidence: string[];
      uncertaintyNote: string;
    }>;
  }>({
    systemInstruction:
      'You are Agent 5 (EmergencyResponsePlanningAgent) for ResQAI. ' +
      'Generate 1 to 3 concrete, prioritized emergency response actions grounded strictly in the outputs of Agents 1-4. ' +
      'Include team types, concrete equipment (e.g., inflatable rescue boats, ALS ambulances, structural engineers), ' +
      'explicit supporting evidence, and field uncertainty caveats (never claim an estimated route is verified safe).',
    prompt: JSON.stringify(
      {
        incidentId: input.incidentId,
        disasterType: input.disasterType,
        locationLabel: input.locationLabel,
        detectionsCount: input.detections.length,
        damageLevel: input.damageAssessment.damageLevel,
        blockedRoadSegments: input.damageAssessment.blockedRoadSegments,
        importedRoadDisruptions: (input.importedRoadDisruptions ?? []).slice(0, 6),
        evidence: input.damageAssessment.evidence,
        uncertainties: input.damageAssessment.uncertainties,
        coordinatesAvailable: !input.geospatialContext.requiresManualPlacement,
        nearbyFacilities: input.geospatialContext.nearbyFacilities.slice(0, 5).map((f) => ({
          name: f.name,
          type: f.type,
          distanceKm: f.distanceKm,
          dataStatus: f.dataStatus ?? 'reference',
        })),
        priorityScore: input.priorityBreakdown.totalRiskScore,
        priorityJustification: input.priorityBreakdown.justification,
      },
      null,
      2
    ),
    responseSchema: GEMINI_RESPONSE_PLAN_SCHEMA,
    thinkingLevel: ThinkingLevel.LOW,
  });

  const mapped: ResponseRecommendation[] = (payload.recommendations ?? [])
    .slice(0, 4)
    .map((item, idx) => ({
      recommendationId: `REC-${input.incidentId.slice(-4)}-${idx + 1}`,
      incidentId: input.incidentId,
      priority: item.priority,
      priorityRank: idx + 1,
      recommendedAction: item.recommendedAction,
      teamType: item.teamType,
      resources: item.resources.length > 0 ? item.resources : ['Emergency Field Kit'],
      targetZone: input.priorityBreakdown.zoneName,
      reason: item.reason,
      supportingEvidence:
        item.supportingEvidence.length > 0
          ? item.supportingEvidence
          : [input.priorityBreakdown.justification],
      uncertaintyNote:
        item.uncertaintyNote ||
        'Field conditions and road passability must be confirmed by deployed teams.',
      approvalStatus: 'pending_review',
    }));

  ResponsePlanningOutputSchema.parse({ recommendations: mapped });
  return mapped;
}
