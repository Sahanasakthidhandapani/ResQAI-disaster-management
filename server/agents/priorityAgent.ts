import { z } from 'zod';
import {
  DamageAssessment,
  DetectionRecord,
  PriorityScoreBreakdown,
} from '../../src/types/disaster';
import { calculateZoneRiskScore } from '../../src/utils/riskScoring';
import { GeospatialAgentOutput } from './geospatialAgent';

export const PriorityAgentInputSchema = z.object({
  incidentId: z.string().min(1),
  zoneName: z.string().min(1),
  detections: z.array(z.any()),
  damageAssessment: z.any(),
  geospatialContext: z.any(),
  verifiedPopulationExposed: z.number().nonnegative().nullable().optional(),
});

export interface PriorityAgentInput {
  incidentId: string;
  zoneName: string;
  detections: DetectionRecord[];
  damageAssessment: DamageAssessment;
  geospatialContext: GeospatialAgentOutput;
  verifiedPopulationExposed?: number | null;
}

export const PriorityAgentOutputSchema = z.object({
  zoneId: z.string(),
  zoneName: z.string(),
  inputs: z.object({
    humanSafetyRisk: z.number().min(0).max(100),
    infrastructureDamage: z.number().min(0).max(100),
    accessibilityRisk: z.number().min(0).max(100),
    populationExposure: z.number().min(0).max(100),
  }),
  weightedContributions: z.object({
    humanSafetyRisk: z.number(),
    infrastructureDamage: z.number(),
    accessibilityRisk: z.number(),
    populationExposure: z.number(),
  }),
  totalRiskScore: z.number().min(0).max(100),
  priorityRank: z.number().int().min(1),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  justification: z.string().min(1),
});

const SEVERITY_BASE_SCORE = {
  low: 20,
  medium: 48,
  high: 74,
  critical: 92,
} as const;

/**
 * Agent 4: PriorityAssessmentAgent
 * Derives normalized 0-100 risk dimensions from Agents 1-3 and computes the
 * transparent weighted Risk Score with full justification.
 */
export function runPriorityAssessmentAgent(
  rawInput: PriorityAgentInput
): PriorityScoreBreakdown {
  PriorityAgentInputSchema.parse(rawInput);

  const personCount = rawInput.detections.filter((d) => d.objectClass === 'Person').length;
  const vehicleCount = rawInput.detections.filter((d) => d.objectClass === 'Vehicle').length;
  const baseDamage = SEVERITY_BASE_SCORE[rawInput.damageAssessment.damageLevel];

  const humanSafetyRisk = Math.min(
    100,
    Math.round(
      personCount > 0
        ? Math.max(baseDamage * 0.85, 55 + Math.min(personCount * 10, 45))
        : baseDamage * 0.65
    )
  );

  const infrastructureDamage = Math.min(
    100,
    Math.round(
      baseDamage * 0.75 +
        Math.min(rawInput.damageAssessment.damagedBuildingsEstimate * 4, 25)
    )
  );

  const blockedCount = rawInput.damageAssessment.blockedRoadSegments.length;
  const accessibilityRisk = Math.min(
    100,
    Math.round(
      blockedCount * 22 +
        Math.min(vehicleCount * 6, 24) +
        (rawInput.geospatialContext.requiresManualPlacement ? 10 : 0)
    )
  );

  const populationExposure =
    typeof rawInput.verifiedPopulationExposed === 'number'
      ? Math.min(100, Math.round((rawInput.verifiedPopulationExposed / 2500) * 100))
      : Math.min(
          100,
          Math.round(
            20 +
              Math.min(rawInput.damageAssessment.damagedBuildingsEstimate * 5, 50) +
              Math.min(personCount * 8, 30)
          )
        );

  const justification =
    `Calculated from ${personCount} person detections, damage level "${rawInput.damageAssessment.damageLevel}" ` +
    `(${rawInput.damageAssessment.damagedBuildingsEstimate} est. buildings affected), and ${blockedCount} blocked road segments.`;

  const result = calculateZoneRiskScore(
    `ZONE-${rawInput.incidentId.slice(-4)}`,
    rawInput.zoneName,
    {
      humanSafetyRisk,
      infrastructureDamage,
      accessibilityRisk,
      populationExposure,
    },
    justification,
    1
  );

  return PriorityAgentOutputSchema.parse(result);
}
