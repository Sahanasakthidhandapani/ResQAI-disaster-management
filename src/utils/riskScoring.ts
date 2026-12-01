import {
  PriorityScoreBreakdown,
  PriorityScoreInputs,
  SeverityLevel,
} from '../types/disaster';

export const RISK_WEIGHTS = {
  humanSafetyRisk: 0.4,
  infrastructureDamage: 0.3,
  accessibilityRisk: 0.2,
  populationExposure: 0.1,
} as const;

/** Clamps a numeric input to the normalized 0–100 scale. */
export function normalizeScoreInput(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 100) / 100));
}

/** Maps a 0–100 composite risk score to a discrete severity classification. */
export function classifyRiskSeverity(score: number): SeverityLevel {
  if (score >= 75) return 'critical';
  if (score >= 55) return 'high';
  if (score >= 30) return 'medium';
  return 'low';
}

/**
 * Calculates the transparent ResQAI weighted Risk Score:
 * Risk Score = 0.40 * Human Safety + 0.30 * Infrastructure Damage
 *            + 0.20 * Accessibility Risk + 0.10 * Population Exposure
 */
export function calculateZoneRiskScore(
  zoneId: string,
  zoneName: string,
  rawInputs: PriorityScoreInputs,
  justification: string,
  priorityRank = 1
): PriorityScoreBreakdown {
  const inputs: PriorityScoreInputs = {
    humanSafetyRisk: normalizeScoreInput(rawInputs.humanSafetyRisk),
    infrastructureDamage: normalizeScoreInput(rawInputs.infrastructureDamage),
    accessibilityRisk: normalizeScoreInput(rawInputs.accessibilityRisk),
    populationExposure: normalizeScoreInput(rawInputs.populationExposure),
  };

  const weightedContributions: PriorityScoreInputs = {
    humanSafetyRisk: Number((inputs.humanSafetyRisk * RISK_WEIGHTS.humanSafetyRisk).toFixed(2)),
    infrastructureDamage: Number(
      (inputs.infrastructureDamage * RISK_WEIGHTS.infrastructureDamage).toFixed(2)
    ),
    accessibilityRisk: Number(
      (inputs.accessibilityRisk * RISK_WEIGHTS.accessibilityRisk).toFixed(2)
    ),
    populationExposure: Number(
      (inputs.populationExposure * RISK_WEIGHTS.populationExposure).toFixed(2)
    ),
  };

  const totalRiskScore = Number(
    (
      weightedContributions.humanSafetyRisk +
      weightedContributions.infrastructureDamage +
      weightedContributions.accessibilityRisk +
      weightedContributions.populationExposure
    ).toFixed(1)
  );

  return {
    zoneId,
    zoneName,
    inputs,
    weightedContributions,
    totalRiskScore,
    priorityRank,
    severity: classifyRiskSeverity(totalRiskScore),
    justification,
  };
}

/** Ranks an array of zones in descending order of totalRiskScore. */
export function rankPriorityZones(zones: PriorityScoreBreakdown[]): PriorityScoreBreakdown[] {
  return [...zones]
    .sort((a, b) => b.totalRiskScore - a.totalRiskScore)
    .map((zone, index) => ({
      ...zone,
      priorityRank: index + 1,
    }));
}
