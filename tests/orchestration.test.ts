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

  it('deduplicates identical image analyses via SHA-256 cache and integrates imported GIS facilities into Agents 3 & 5', async () => {
    const generateMock = vi
      .fn()
      .mockResolvedValueOnce({
        detections: [
          {
            objectClass: 'Vehicle',
            labelDetail: 'Stranded bus',
            confidence: 0.9,
            xMin: 0.2,
            yMin: 0.3,
            xMax: 0.4,
            yMax: 0.5,
          },
        ],
        notes: ['Vehicle localized.'],
      })
      .mockResolvedValueOnce({
        damageLevel: 'high',
        floodExtentSummary: 'Main junction inundated',
        damagedBuildingsEstimate: 1,
        blockedRoadSegments: ['Velachery Main Rd'],
        observations: [],
        evidence: ['Water surrounds stranded vehicle'],
        uncertainties: ['Depth unverified'],
        confidence: 0.86,
      })
      .mockResolvedValueOnce({
        recommendations: [
          {
            priority: 'high',
            recommendedAction: 'Stage rescue team at imported shelter',
            teamType: 'Swift-Water Team',
            resources: ['Rescue Boat'],
            reason: 'Stranded vehicle in flooded junction',
            supportingEvidence: ['VisionAgent Vehicle detection'],
            uncertaintyNote: 'Confirm road access prior to dispatch.',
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
    store.saveDataset({
      datasetId: 'DS-GIS-TEST',
      datasetName: 'GCC Shelters & Flooded Roads',
      sourcePortal: 'chennai_corporation',
      sourceLabel: 'Greater Chennai Corporation',
      sourceUrl: 'https://www.chennaicorporation.gov.in/',
      format: 'csv',
      collectionDate: '2026-11-30',
      lastUpdated: '2026-11-30T10:00:00Z',
      importedAt: '2026-11-30T10:05:00Z',
      dataStatus: 'imported',
      recordCount: 2,
      features: [
        {
          featureId: 'F1',
          title: 'Velachery Relief Shelter Hub',
          category: 'emergency_shelter',
          layerType: 'emergency_facility',
          geometryType: 'Point',
          coordinates: { lat: 12.976, lng: 80.221 },
          properties: {},
        },
        {
          featureId: 'F2',
          title: '100ft Bypass Approach',
          category: 'road',
          layerType: 'road',
          roadAccessibility: 'flooded_impassable',
          geometryType: 'Point',
          coordinates: { lat: 12.977, lng: 80.222 },
          properties: {},
        },
      ],
      notes: 'Test GIS dataset',
    });

    const reqPayload = {
      incidentName: 'Cache & GIS Test',
      locationLabel: 'Velachery',
      disasterType: 'urban_flood' as const,
      mediaType: 'uav_image' as const,
      captureTime: '2026-11-30T16:00:00Z',
      imageBuffer: SAMPLE_JPEG_BUFFER,
      mimeType: 'image/jpeg' as const,
      imagePreviewDataUrl: 'data:image/jpeg;base64,test',
      providedCoordinates: { lat: 12.9756, lng: 80.2207 },
    };

    const first = await runDisasterAssessmentPipeline(reqPayload, {
      geminiClient,
      cloudVisionClient,
      store,
    });
    expect(first.cachedHit).toBeUndefined();
    expect(generateMock).toHaveBeenCalledTimes(3);

    const agent3Exec = first.agentExecutions.find(
      (e) => e.agentName === 'GeospatialIntelligenceAgent'
    );
    expect(agent3Exec?.output.facilitiesSource).toBe('imported_gis_and_reference');

    const agent5Exec = first.agentExecutions.find(
      (e) => e.agentName === 'EmergencyResponsePlanningAgent'
    );
    expect(agent5Exec?.input.nearbyFacilitiesConsidered).toContain('Velachery Relief Shelter Hub');
    expect(agent5Exec?.input.importedRoadDisruptionsCount).toBe(1);

    // Repeat identical submission hits cache instead of burning duplicate Gemini API calls
    const second = await runDisasterAssessmentPipeline(reqPayload, {
      geminiClient,
      cloudVisionClient,
      store,
    });
    expect(second.cachedHit).toBe(true);
    expect(second.incident.incidentId).toBe(first.incident.incidentId);
    expect(generateMock).toHaveBeenCalledTimes(3);
  });
});
