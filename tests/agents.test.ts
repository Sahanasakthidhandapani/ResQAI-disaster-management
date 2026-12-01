import { describe, expect, it, vi } from 'vitest';
import { runDamageAssessmentAgent } from '../server/agents/damageAssessmentAgent';
import { runGeospatialAgent } from '../server/agents/geospatialAgent';
import { runPriorityAssessmentAgent } from '../server/agents/priorityAgent';
import { runResponsePlanningAgent } from '../server/agents/responsePlanningAgent';
import { runVisionAgent } from '../server/agents/visionAgent';
import { GeminiClient } from '../server/services/geminiClient';
import { CloudVisionClient } from '../server/services/visionClient';

const SAMPLE_JPEG_BASE64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]).toString('base64');

function createMockGeminiClient(payload: unknown): GeminiClient {
  return {
    isConfigured: () => true,
    generateStructuredJson: vi.fn().mockResolvedValue(payload) as GeminiClient['generateStructuredJson'],
  };
}

describe('Agent 1: VisionAgent', () => {
  it('combines Cloud Vision object hints with Gemini multimodal detections', async () => {
    const cloudVisionClient: CloudVisionClient = {
      isConfigured: () => true,
      localizeObjects: vi.fn().mockResolvedValue({
        configured: true,
        provider: 'google_cloud_vision',
        detections: [
          {
            rawName: 'Person',
            mappedClass: 'Person',
            confidence: 0.91,
            boundingBox: { xMin: 0.4, yMin: 0.3, xMax: 0.48, yMax: 0.38 },
          },
        ],
      }),
    };

    const geminiClient = createMockGeminiClient({
      detections: [
        {
          objectClass: 'Person',
          labelDetail: 'Stranded individual on rooftop',
          confidence: 0.93,
          xMin: 0.4,
          yMin: 0.3,
          xMax: 0.48,
          yMax: 0.38,
        },
        {
          objectClass: 'Vehicle',
          labelDetail: 'Submerged sedan',
          confidence: 0.88,
          xMin: 0.1,
          yMin: 0.7,
          xMax: 0.2,
          yMax: 0.8,
        },
      ],
      notes: ['Two targets verified in flooded street corridor.'],
    });

    const result = await runVisionAgent(
      {
        incidentId: 'INC-TEST-01',
        imageBase64: SAMPLE_JPEG_BASE64,
        mimeType: 'image/jpeg',
        captureTime: '2026-11-30T12:00:00Z',
      },
      { geminiClient, cloudVisionClient }
    );

    expect(result.visionApiUsed).toBe(true);
    expect(result.rawVisionDetectionsCount).toBe(1);
    expect(result.detections).toHaveLength(2);
    expect(result.classCounts).toEqual({ Person: 1, Vehicle: 1 });
    expect(result.detections[0].coordinateSource).toBe('unavailable');
    expect(result.detections[0].coordinates).toBeNull();
  });

  it('works cleanly when Cloud Vision API is unconfigured without inventing detections', async () => {
    const cloudVisionClient: CloudVisionClient = {
      isConfigured: () => false,
      localizeObjects: vi.fn().mockResolvedValue({
        configured: false,
        provider: 'unconfigured',
        detections: [],
        warning: 'Cloud Vision not configured.',
      }),
    };

    const geminiClient = createMockGeminiClient({
      detections: [],
      notes: ['No persons or vehicles visible in empty sky/water frame.'],
    });

    const result = await runVisionAgent(
      {
        incidentId: 'INC-TEST-02',
        imageBase64: SAMPLE_JPEG_BASE64,
        mimeType: 'image/jpeg',
        captureTime: '2026-11-30T12:00:00Z',
      },
      { geminiClient, cloudVisionClient }
    );

    expect(result.visionApiUsed).toBe(false);
    expect(result.detections).toHaveLength(0);
  });
});

describe('Agent 2: DamageAssessmentAgent', () => {
  it('separates visible evidence from uncertain inference in structured JSON', async () => {
    const geminiClient = createMockGeminiClient({
      damageLevel: 'critical',
      floodExtentSummary: 'Primary roadway submerged with rooftop occupancy.',
      damagedBuildingsEstimate: 4,
      blockedRoadSegments: ['North Main Ave'],
      observations: [
        {
          target: 'Residential Rooftop',
          condition: 'People stranded above floodwater',
          severity: 'critical',
          evidenceType: 'visible_evidence',
          rationale: 'Clearly visible individuals standing on concrete slab.',
        },
        {
          target: 'Ground Floor Electrical',
          condition: 'Potential short-circuit hazard',
          severity: 'medium',
          evidenceType: 'uncertain_inference',
          rationale: 'Interior wiring state cannot be seen from UAV RGB view.',
        },
      ],
      evidence: ['Floodwater reaches lower building entrances.'],
      uncertainties: ['Exact water depth cannot be measured from monocular imagery.'],
      confidence: 0.87,
    });

    const output = await runDamageAssessmentAgent(
      {
        incidentId: 'INC-TEST-01',
        disasterType: 'urban_flood',
        imageBase64: SAMPLE_JPEG_BASE64,
        mimeType: 'image/jpeg',
        detectionsSummary: [
          {
            detectionId: 'DET-01',
            objectClass: 'Person',
            labelDetail: 'Stranded individual',
            confidence: 0.92,
          },
        ],
      },
      { geminiClient }
    );

    expect(output.damageLevel).toBe('critical');
    expect(output.damagedBuildingsEstimate).toBe(4);
    expect(output.observations.some((o) => o.evidenceType === 'visible_evidence')).toBe(true);
    expect(output.observations.some((o) => o.evidenceType === 'uncertain_inference')).toBe(true);
  });
});

describe('Agent 3: GeospatialIntelligenceAgent', () => {
  it('never fabricates coordinates when EXIF and telemetry are unavailable', async () => {
    const result = await runGeospatialAgent({
      incidentId: 'INC-TEST-03',
      locationLabel: 'Unknown Sector',
      imageBuffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      providedCoordinates: null,
      detections: [
        {
          detectionId: 'DET-1',
          incidentId: 'INC-TEST-03',
          objectClass: 'Person',
          labelDetail: 'Rooftop person',
          confidence: 0.9,
          boundingBox: { xMin: 0.4, yMin: 0.4, xMax: 0.5, yMax: 0.5 },
          coordinates: null,
          coordinateSource: 'unavailable',
          timestamp: '2026-11-30T12:00:00Z',
        },
      ],
    });

    expect(result.coordinates).toBeNull();
    expect(result.coordinateSource).toBe('unavailable');
    expect(result.requiresManualPlacement).toBe(true);
    expect(result.georeferencedDetections[0].coordinates).toBeNull();
  });

  it('associates detections with incident centroid estimate when UAV telemetry exists', async () => {
    const result = await runGeospatialAgent({
      incidentId: 'INC-TEST-04',
      locationLabel: 'Sector 4',
      providedCoordinates: { lat: 13.0068, lng: 80.2564, accuracyMeters: 8 },
      coordinateSourceHint: 'uav_telemetry',
      detections: [
        {
          detectionId: 'DET-2',
          incidentId: 'INC-TEST-04',
          objectClass: 'Vehicle',
          labelDetail: 'Stranded car',
          confidence: 0.91,
          boundingBox: { xMin: 0.2, yMin: 0.2, xMax: 0.3, yMax: 0.3 },
          coordinates: null,
          coordinateSource: 'unavailable',
          timestamp: '2026-11-30T12:00:00Z',
        },
      ],
    });

    expect(result.requiresManualPlacement).toBe(false);
    expect(result.coordinateSource).toBe('uav_telemetry');
    expect(result.georeferencedDetections[0].coordinates).not.toBeNull();
    expect(result.georeferencedDetections[0].coordinateSource).toBe(
      'incident_centroid_estimate'
    );
  });
});

describe('Agent 4: PriorityAssessmentAgent', () => {
  it('computes transparent 0-100 risk score using 40/30/20/10 weights', () => {
    const score = runPriorityAssessmentAgent({
      incidentId: 'INC-TEST-05',
      zoneName: 'Sector 4 North',
      detections: [
        {
          detectionId: 'DET-1',
          incidentId: 'INC-TEST-05',
          objectClass: 'Person',
          labelDetail: 'Rooftop person',
          confidence: 0.94,
          boundingBox: { xMin: 0.4, yMin: 0.4, xMax: 0.5, yMax: 0.5 },
          coordinates: null,
          coordinateSource: 'unavailable',
          timestamp: '2026-11-30T12:00:00Z',
        },
      ],
      damageAssessment: {
        assessmentId: 'DMG-1',
        incidentId: 'INC-TEST-05',
        damageLevel: 'critical',
        floodExtentSummary: 'Severe inundation',
        damagedBuildingsEstimate: 5,
        blockedRoadSegments: ['Main St', '2nd Ave'],
        observations: [],
        evidence: [],
        uncertainties: [],
        confidence: 0.9,
      },
      geospatialContext: {
        incidentId: 'INC-TEST-05',
        coordinates: { lat: 13.0068, lng: 80.2564 },
        coordinateSource: 'uav_telemetry',
        georeferencingStatus: 'georeferenced',
        requiresManualPlacement: false,
        reliabilityNote: 'Telemetry',
        georeferencedDetections: [],
        nearbyFacilities: [],
        facilitiesSource: 'pending_maps_api',
        notes: [],
      },
      verifiedPopulationExposed: 1500,
    });

    const expectedTotal = Number(
      (
        score.inputs.humanSafetyRisk * 0.4 +
        score.inputs.infrastructureDamage * 0.3 +
        score.inputs.accessibilityRisk * 0.2 +
        score.inputs.populationExposure * 0.1
      ).toFixed(1)
    );
    expect(score.totalRiskScore).toBe(expectedTotal);
    expect(score.severity).toBe('high');
    expect(score.justification).toContain('1 person detections');
  });
});

describe('Agent 5: EmergencyResponsePlanningAgent', () => {
  it('generates human-gated pending_review recommendations grounded in prior agents', async () => {
    const geminiClient = createMockGeminiClient({
      recommendations: [
        {
          priority: 'critical',
          recommendedAction: 'Deploy 2 inflatable swift-water boats',
          teamType: 'Swift-Water Rescue Team',
          resources: ['2 Inflatable Boats', 'Trauma Kit'],
          reason: 'Persons stranded on rooftop with flooded approach roads.',
          supportingEvidence: ['VisionAgent detected Person DET-1'],
          uncertaintyNote: 'Confirm submerged obstacles before entry.',
        },
      ],
    });

    const recs = await runResponsePlanningAgent(
      {
        incidentId: 'INC-TEST-06',
        disasterType: 'urban_flood',
        locationLabel: 'Sector 4',
        detections: [],
        damageAssessment: {
          assessmentId: 'DMG-6',
          incidentId: 'INC-TEST-06',
          damageLevel: 'critical',
          floodExtentSummary: 'Road submerged',
          damagedBuildingsEstimate: 3,
          blockedRoadSegments: ['Main Rd'],
          observations: [],
          evidence: ['Floodwater visible'],
          uncertainties: ['Depth unknown'],
          confidence: 0.85,
        },
        geospatialContext: {
          incidentId: 'INC-TEST-06',
          coordinates: { lat: 13.0068, lng: 80.2564 },
          coordinateSource: 'uav_telemetry',
          georeferencingStatus: 'georeferenced',
          requiresManualPlacement: false,
          reliabilityNote: 'UAV',
          georeferencedDetections: [],
          nearbyFacilities: [],
          facilitiesSource: 'pending_maps_api',
          notes: [],
        },
        priorityBreakdown: {
          zoneId: 'ZONE-6',
          zoneName: 'Sector 4',
          inputs: {
            humanSafetyRisk: 90,
            infrastructureDamage: 80,
            accessibilityRisk: 70,
            populationExposure: 60,
          },
          weightedContributions: {
            humanSafetyRisk: 36,
            infrastructureDamage: 24,
            accessibilityRisk: 14,
            populationExposure: 6,
          },
          totalRiskScore: 80,
          priorityRank: 1,
          severity: 'critical',
          justification: 'Critical rooftop rescue need.',
        },
      },
      { geminiClient }
    );

    expect(recs).toHaveLength(1);
    expect(recs[0].approvalStatus).toBe('pending_review');
    expect(recs[0].supportingEvidence).toContain('VisionAgent detected Person DET-1');
  });
});
