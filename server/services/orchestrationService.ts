import crypto from 'node:crypto';
import { ThinkingLevel, Type } from '@google/genai';
import {
  AgentExecution,
  AgentName,
  DisasterType,
  GeoCoordinate,
  IncidentRecord,
  TemporalComparisonResult,
} from '../../src/types/disaster';
import { runDamageAssessmentAgent } from '../agents/damageAssessmentAgent';
import { runGeospatialAgent } from '../agents/geospatialAgent';
import { runPriorityAssessmentAgent } from '../agents/priorityAgent';
import { runResponsePlanningAgent } from '../agents/responsePlanningAgent';
import { runVisionAgent } from '../agents/visionAgent';
import { GeminiClient } from './geminiClient';
import { IncidentStore, StoredAnalysisBundle } from './incidentStore';
import { CloudVisionClient } from './visionClient';

export interface OrchestrationRequest {
  incidentId?: string;
  incidentName: string;
  locationLabel: string;
  pilotZoneId?: string;
  disasterType: DisasterType;
  mediaType: 'uav_image' | 'satellite_image';
  captureTime: string;
  imageBuffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/tiff';
  imagePreviewDataUrl: string;
  providedCoordinates?: GeoCoordinate | null;
  coordinateSourceHint?:
    | 'drone_gps'
    | 'uav_telemetry'
    | 'exif_gps'
    | 'browser_geolocation'
    | 'imported_gis_dataset'
    | 'manual_placement'
    | 'manual_pin';
  verifiedPopulationExposed?: number | null;
  forceReanalyze?: boolean;
}

export interface OrchestrationDeps {
  geminiClient: GeminiClient;
  cloudVisionClient: CloudVisionClient;
  store: IncidentStore;
}

function buildAnalysisCacheKey(req: OrchestrationRequest): string {
  const imageHash = crypto.createHash('sha256').update(req.imageBuffer).digest('hex');
  const latPart = req.providedCoordinates ? req.providedCoordinates.lat.toFixed(6) : 'none';
  const lngPart = req.providedCoordinates ? req.providedCoordinates.lng.toFixed(6) : 'none';
  return `${imageHash}:${req.disasterType}:${req.mediaType}:${latPart}:${lngPart}:${req.coordinateSourceHint ?? 'none'}`;
}

function makeExecutionRecord(params: {
  incidentId: string;
  agentName: AgentName;
  roleTitle: string;
  executionStatus: AgentExecution['executionStatus'];
  durationMs: number;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  notes: string[];
}): AgentExecution {
  return {
    executionId: `EXEC-${params.incidentId.slice(-4)}-${params.agentName.slice(0, 4).toUpperCase()}`,
    incidentId: params.incidentId,
    agentName: params.agentName,
    roleTitle: params.roleTitle,
    executionStatus: params.executionStatus,
    durationMs: params.durationMs,
    timestamp: new Date().toISOString(),
    input: params.input,
    output: params.output,
    notes: params.notes,
  };
}

/**
 * Coordinates all 5 specialized AI agents through structured JSON contracts,
 * manages inter-agent dependencies, deduplicates identical media submissions,
 * logs per-agent execution telemetry, and persists the resulting incident bundle.
 */
export async function runDisasterAssessmentPipeline(
  req: OrchestrationRequest,
  deps: OrchestrationDeps
): Promise<StoredAnalysisBundle & { cachedHit?: boolean }> {
  const cacheKey = buildAnalysisCacheKey(req);
  if (!req.forceReanalyze && !req.incidentId) {
    const cached = deps.store.getCachedAnalysis(cacheKey);
    if (cached) {
      return { ...cached, cachedHit: true };
    }
  }

  const incidentId =
    req.incidentId ??
    `INC-AI-${Date.now().toString(36).toUpperCase().slice(-5)}`;
  const imageBase64 = req.imageBuffer.toString('base64');
  const executions: AgentExecution[] = [];
  const importedDatasets = deps.store.getDatasets();
  const importedRoadDisruptions = deps.store.getImportedRoadDisruptions();

  // 1. Agent 1: VisionAgent
  const t1 = Date.now();
  const visionOutput = await runVisionAgent(
    {
      incidentId,
      imageBase64,
      mimeType: req.mimeType,
      captureTime: req.captureTime,
    },
    {
      geminiClient: deps.geminiClient,
      cloudVisionClient: deps.cloudVisionClient,
    }
  );
  executions.push(
    makeExecutionRecord({
      incidentId,
      agentName: 'VisionAgent',
      roleTitle: 'Agent 1 · Multimodal Object Localization',
      executionStatus: 'completed',
      durationMs: Date.now() - t1,
      input: {
        incidentId,
        mimeType: req.mimeType,
        captureTime: req.captureTime,
        cloudVisionConfigured: deps.cloudVisionClient.isConfigured(),
      },
      output: {
        visionApiUsed: visionOutput.visionApiUsed,
        rawVisionDetectionsCount: visionOutput.rawVisionDetectionsCount,
        detectionCount: visionOutput.detections.length,
        classCounts: visionOutput.classCounts,
      },
      notes: visionOutput.notes,
    })
  );

  // 2 & 3. Run DamageAssessmentAgent and GeospatialIntelligenceAgent concurrently
  const t23 = Date.now();
  const [damageAssessment, geospatialContext] = await Promise.all([
    runDamageAssessmentAgent(
      {
        incidentId,
        disasterType: req.disasterType,
        imageBase64,
        mimeType: req.mimeType,
        detectionsSummary: visionOutput.detections.map((d) => ({
          detectionId: d.detectionId,
          objectClass: d.objectClass,
          labelDetail: d.labelDetail,
          confidence: d.confidence,
        })),
      },
      { geminiClient: deps.geminiClient }
    ),
    runGeospatialAgent({
      incidentId,
      locationLabel: req.locationLabel,
      imageBuffer: req.imageBuffer,
      providedCoordinates: req.providedCoordinates ?? null,
      coordinateSourceHint:
        req.coordinateSourceHint ?? (req.providedCoordinates ? 'uav_telemetry' : undefined),
      detections: visionOutput.detections,
      importedDatasets,
    }),
  ]);
  const elapsed23 = Date.now() - t23;

  executions.push(
    makeExecutionRecord({
      incidentId,
      agentName: 'DamageAssessmentAgent',
      roleTitle: 'Agent 2 · Disaster Condition & Evidence Analysis',
      executionStatus: 'completed',
      durationMs: elapsed23,
      input: {
        incidentId,
        disasterType: req.disasterType,
        detectionsCount: visionOutput.detections.length,
      },
      output: {
        damageLevel: damageAssessment.damageLevel,
        damagedBuildingsEstimate: damageAssessment.damagedBuildingsEstimate,
        blockedRoadSegmentsCount: damageAssessment.blockedRoadSegments.length,
        confidence: damageAssessment.confidence,
      },
      notes: [
        `Separated ${damageAssessment.observations.length} observations into visible evidence vs. uncertain inference.`,
      ],
    })
  );

  executions.push(
    makeExecutionRecord({
      incidentId,
      agentName: 'GeospatialIntelligenceAgent',
      roleTitle: 'Agent 3 · Georeferencing & Spatial Provenance',
      executionStatus: 'completed',
      durationMs: elapsed23,
      input: {
        incidentId,
        locationLabel: req.locationLabel,
        providedCoordinates: req.providedCoordinates ?? null,
        coordinateSourceHint: req.coordinateSourceHint ?? null,
        importedDatasetsCount: importedDatasets.length,
      },
      output: {
        coordinates: geospatialContext.coordinates,
        coordinateSource: geospatialContext.coordinateSource,
        georeferencingStatus: geospatialContext.georeferencingStatus,
        requiresManualPlacement: geospatialContext.requiresManualPlacement,
        facilitiesSource: geospatialContext.facilitiesSource,
        nearbyFacilitiesCount: geospatialContext.nearbyFacilities.length,
      },
      notes: geospatialContext.notes,
    })
  );

  // 4. Agent 4: PriorityAssessmentAgent
  const t4 = Date.now();
  const priorityBreakdown = runPriorityAssessmentAgent({
    incidentId,
    zoneName: req.locationLabel,
    detections: geospatialContext.georeferencedDetections,
    damageAssessment,
    geospatialContext,
    verifiedPopulationExposed: req.verifiedPopulationExposed,
  });
  executions.push(
    makeExecutionRecord({
      incidentId,
      agentName: 'PriorityAssessmentAgent',
      roleTitle: 'Agent 4 · Transparent Weighted Risk Scoring',
      executionStatus: 'completed',
      durationMs: Date.now() - t4,
      input: {
        formula: '0.40*HumanSafety + 0.30*InfraDamage + 0.20*Accessibility + 0.10*Exposure',
        inputs: priorityBreakdown.inputs,
      },
      output: {
        totalRiskScore: priorityBreakdown.totalRiskScore,
        severity: priorityBreakdown.severity,
        priorityRank: priorityBreakdown.priorityRank,
      },
      notes: [priorityBreakdown.justification],
    })
  );

  // 5. Agent 5: EmergencyResponsePlanningAgent
  const t5 = Date.now();
  const recommendations = await runResponsePlanningAgent(
    {
      incidentId,
      disasterType: req.disasterType,
      locationLabel: req.locationLabel,
      detections: geospatialContext.georeferencedDetections,
      damageAssessment,
      geospatialContext,
      priorityBreakdown,
      importedRoadDisruptions,
    },
    { geminiClient: deps.geminiClient }
  );
  executions.push(
    makeExecutionRecord({
      incidentId,
      agentName: 'EmergencyResponsePlanningAgent',
      roleTitle: 'Agent 5 · Rescue Dispatch & Resource Allocation',
      executionStatus: 'completed',
      durationMs: Date.now() - t5,
      input: {
        incidentId,
        riskScore: priorityBreakdown.totalRiskScore,
        severity: priorityBreakdown.severity,
        nearbyFacilitiesConsidered: geospatialContext.nearbyFacilities.slice(0, 5).map((f) => f.name),
        importedRoadDisruptionsCount: importedRoadDisruptions.length,
      },
      output: {
        recommendationsCount: recommendations.length,
        requiresHumanApproval: true,
      },
      notes: [
        'All generated response actions default to pending_review pending human commander confirmation.',
      ],
    })
  );

  const incident: IncidentRecord = {
    incidentId,
    incidentName: req.incidentName,
    disasterType: req.disasterType,
    location: {
      label: req.locationLabel,
      district: req.pilotZoneId ? `Chennai · ${req.pilotZoneId}` : 'Chennai AI Analyzed Sector',
      pilotZoneId: req.pilotZoneId,
      coordinates: geospatialContext.coordinates,
      coordinateSource: geospatialContext.coordinateSource,
      georeferencingStatus: geospatialContext.georeferencingStatus,
      reliabilityNote: geospatialContext.reliabilityNote,
    },
    createdAt: new Date().toISOString(),
    captureTime: req.captureTime,
    status: geospatialContext.requiresManualPlacement ? 'requires_location' : 'analyzed',
    severity: priorityBreakdown.severity,
    dataOrigin: 'real_ai',
    dataStatus: 'live',
    datasetSource: 'Live AI Media Upload',
    roadAccessibility:
      damageAssessment.blockedRoadSegments.length > 0 ? 'partially_blocked' : 'unknown',
    imageUrl: req.imagePreviewDataUrl,
    mediaType: req.mediaType,
    blockedRoadsCount: damageAssessment.blockedRoadSegments.length,
    estimatedPopulationExposed: req.verifiedPopulationExposed ?? null,
    summary: damageAssessment.floodExtentSummary,
  };

  const bundle: StoredAnalysisBundle = {
    incident,
    detections: geospatialContext.georeferencedDetections,
    damageAssessment,
    priorityBreakdown,
    recommendations,
    agentExecutions: executions,
  };

  deps.store.saveBundle(bundle);
  deps.store.setCachedAnalysis(cacheKey, bundle);
  return bundle;
}

const TEMPORAL_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    visibleChanges: { type: Type.ARRAY, items: { type: Type.STRING } },
    newlyAffectedAreas: { type: Type.ARRAY, items: { type: Type.STRING } },
    uncertainties: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['visibleChanges', 'newlyAffectedAreas', 'uncertainties'],
};

/**
 * Compares two disaster images across timestamps using Gemini multimodal vision.
 */
export async function runTemporalComparisonAnalysis(
  params: {
    title: string;
    beforeBuffer: Buffer;
    beforeMime: string;
    beforeTimestamp: string;
    beforeDataUrl: string;
    afterBuffer: Buffer;
    afterMime: string;
    afterTimestamp: string;
    afterDataUrl: string;
  },
  geminiClient: GeminiClient
): Promise<TemporalComparisonResult> {
  const aiResult = await geminiClient.generateStructuredJson<{
    visibleChanges: string[];
    newlyAffectedAreas: string[];
    uncertainties: string[];
  }>({
    systemInstruction:
      'You are a remote-sensing disaster change analyst. Compare Image 1 (before) and Image 2 (after). ' +
      'Describe only clearly visible surface changes, newly inundated or damaged zones, and comparability uncertainties (clouds, shadows, angle mismatch). ' +
      'Never claim exact flood water depth from RGB imagery.',
    prompt: `Compare before (${params.beforeTimestamp}) vs after (${params.afterTimestamp}) imagery for "${params.title}".`,
    responseSchema: TEMPORAL_SCHEMA,
    images: [
      { base64: params.beforeBuffer.toString('base64'), mimeType: params.beforeMime },
      { base64: params.afterBuffer.toString('base64'), mimeType: params.afterMime },
    ],
    thinkingLevel: ThinkingLevel.LOW,
  });

  return {
    comparisonId: `TEMP-AI-${Date.now().toString(36).toUpperCase().slice(-5)}`,
    title: params.title,
    beforeTimestamp: params.beforeTimestamp,
    afterTimestamp: params.afterTimestamp,
    beforeImageUrl: params.beforeDataUrl,
    afterImageUrl: params.afterDataUrl,
    beforeCounts: { Person: 0, Vehicle: 0, Building: 0, Road: 0, Debris: 0, Boat: 0 },
    afterCounts: { Person: 0, Vehicle: 0, Building: 0, Road: 0, Debris: 0, Boat: 0 },
    visibleChanges: aiResult.visibleChanges.slice(0, 6),
    newlyAffectedAreas: aiResult.newlyAffectedAreas.slice(0, 6),
    uncertainties: aiResult.uncertainties.slice(0, 6),
    disclaimer:
      'Image-based visual change analysis only — NOT an authoritative hydrological flood-depth measurement.',
    dataOrigin: 'real_ai',
  };
}
