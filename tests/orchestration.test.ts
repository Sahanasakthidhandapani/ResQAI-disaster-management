import { describe, expect, it, vi } from 'vitest';
import { ApiConfigurationError, GeminiClient } from '../server/services/geminiClient';
import { IncidentStore } from '../server/services/incidentStore';
import { runDisasterAssessmentPipeline } from '../server/services/orchestrationService';
import { CloudVisionClient } from '../server/services/visionClient';

const SAMPLE_JPEG_BUFFER = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);

describe('OrchestrationService end-to-end 5-agent pipeline', () => {
  it('coordinates all 5 agents, logs 5 AgentExecutions, and saves bundle to store', async () => {
    const generateMock = vi
      .fn()
      // Call 1: VisionAgent
      .mockResolvedValueOnce({
        detections: [
          {
            objectClass: 'Person',
            labelDetail: '2 people on roof',
            confidence: 0.92,
            xMin: 0.45,
            yMin: 0.4,
            xMax: 0.55,
            yMax: 0.5,
          },
        ],
        notes: ['Rooftop occupancy confirmed.'],
      })
      // Call 2: DamageAssessmentAgent
      .mockResolvedValueOnce({
        damageLevel: 'critical',
        floodExtentSummary: 'Street inundated around apartment block.',
        damagedBuildingsEstimate: 4,
        blockedRoadSegments: ['North Corridor Rd'],
        observations: [
          {
            target: 'Apartment Block',
            condition: 'Water against ground floor',
            severity: 'high',
            evidenceType: 'visible_evidence',
            rationale: 'Standing water surrounds perimeter.',
          },
        ],
        evidence: ['Two persons stranded on rooftop.'],
        uncertainties: ['Depth unverified.'],
        confidence: 0.88,
      })
      // Call 3: ResponsePlanningAgent
      .mockResolvedValueOnce({
        recommendations: [
          {
            priority: 'critical',
            recommendedAction: 'Deploy swift-water rescue boat',
            teamType: 'Water Rescue',
            resources: ['1 Inflatable Boat'],
            reason: 'Stranded rooftop occupants.',
            supportingEvidence: ['VisionAgent Person detection'],
            uncertaintyNote: 'Verify current speed on arrival.',
          },
        ],
      });

    const geminiClient: GeminiClient = {
      isConfigured: () => true,
      generateStructuredJson: generateMock as GeminiClient['generateStructuredJson'],
    };

    const cloudVisionClient: CloudVisionClient = {
      isConfigured: () => false,
      localizeObjects: vi.fn().mockResolvedValue({
        configured: false,
        provider: 'unconfigured',
        detections: [],
      }),
    };

    const store = new IncidentStore();

    const bundle = await runDisasterAssessmentPipeline(
      {
        incidentId: 'INC-ORCH-01',
        incidentName: 'Orch Test Flood',
        locationLabel: 'Sector 9',
        disasterType: 'urban_flood',
        mediaType: 'uav_image',
        captureTime: '2026-11-30T16:00:00Z',
        imageBuffer: SAMPLE_JPEG_BUFFER,
        mimeType: 'image/jpeg',
        imagePreviewDataUrl: 'data:image/jpeg;base64,test',
        providedCoordinates: { lat: 13.01, lng: 80.26 },
      },
      { geminiClient, cloudVisionClient, store }
    );

    expect(bundle.agentExecutions.map((e) => e.agentName)).toEqual([
      'VisionAgent',
      'DamageAssessmentAgent',
      'GeospatialIntelligenceAgent',
      'PriorityAssessmentAgent',
      'EmergencyResponsePlanningAgent',
    ]);
    expect(bundle.incident.dataOrigin).toBe('real_ai');
    expect(bundle.detections[0].coordinateSource).toBe('incident_centroid_estimate');
    expect(bundle.recommendations[0].approvalStatus).toBe('pending_review');
    expect(store.getAllState().incidents).toHaveLength(1);
  });

  it('propagates missing API key errors honestly without fabricating detections', async () => {
    const geminiClient: GeminiClient = {
      isConfigured: () => false,
      generateStructuredJson: vi
        .fn()
        .mockRejectedValue(new ApiConfigurationError('GEMINI_API_KEY missing')),
    };
    const cloudVisionClient: CloudVisionClient = {
      isConfigured: () => false,
      localizeObjects: vi.fn().mockResolvedValue({
        configured: false,
        provider: 'unconfigured',
        detections: [],
      }),
    };
    const store = new IncidentStore();

    await expect(
      runDisasterAssessmentPipeline(
        {
          incidentName: 'Missing Key Test',
          locationLabel: 'Sector 1',
          disasterType: 'urban_flood',
          mediaType: 'uav_image',
          captureTime: '2026-11-30T16:00:00Z',
          imageBuffer: SAMPLE_JPEG_BUFFER,
          mimeType: 'image/jpeg',
          imagePreviewDataUrl: 'data:image/jpeg;base64,test',
        },
        { geminiClient, cloudVisionClient, store }
      )
    ).rejects.toThrow('GEMINI_API_KEY missing');
    expect(store.getAllState().incidents).toHaveLength(0);
  });
});
