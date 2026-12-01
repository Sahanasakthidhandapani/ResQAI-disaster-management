import fs from 'node:fs';
import path from 'node:path';
import {
  AgentExecution,
  ApprovalStatus,
  DamageAssessment,
  DetectionRecord,
  GeoCoordinate,
  GeoreferencingStatus,
  ImportedDatasetRecord,
  IncidentRecord,
  PriorityScoreBreakdown,
  ResponseRecommendation,
  RoadConditionRecord,
} from '../../src/types/disaster';

export interface StoredAnalysisBundle {
  incident: IncidentRecord;
  detections: DetectionRecord[];
  damageAssessment: DamageAssessment;
  priorityBreakdown: PriorityScoreBreakdown;
  recommendations: ResponseRecommendation[];
  agentExecutions: AgentExecution[];
}

interface PersistedStoreSnapshot {
  version: number;
  incidents: IncidentRecord[];
  detections: Record<string, DetectionRecord[]>;
  damageAssessments: Record<string, DamageAssessment>;
  priorityBreakdowns: Record<string, PriorityScoreBreakdown>;
  agentExecutions: Record<string, AgentExecution[]>;
  recommendations: ResponseRecommendation[];
  importedDatasets: ImportedDatasetRecord[];
  roadConditions: RoadConditionRecord[];
}

export interface IncidentStoreOptions {
  /**
   * Optional JSON file path for durable disk persistence across server restarts.
   * When omitted or null, operates purely in-memory (ideal for isolated unit tests).
   */
  persistFilePath?: string | null;
}

/**
 * Structured disaster intelligence store mirroring Firestore collections
 * (incidents, detections, damageAssessments, agentExecutions, responseRecommendations,
 * importedDatasets, roadConditions).
 * Starts empty of demo/fictional fixtures by default; persists real imported datasets
 * and AI-analyzed incidents durably to disk when persistFilePath is configured.
 */
export class IncidentStore {
  private incidents = new Map<string, IncidentRecord>();
  private detections = new Map<string, DetectionRecord[]>();
  private damageAssessments = new Map<string, DamageAssessment>();
  private priorityBreakdowns = new Map<string, PriorityScoreBreakdown>();
  private agentExecutions = new Map<string, AgentExecution[]>();
  private recommendations = new Map<string, ResponseRecommendation>();
  private importedDatasets = new Map<string, ImportedDatasetRecord>();
  private roadConditions = new Map<string, RoadConditionRecord>();
  private analysisCache = new Map<string, StoredAnalysisBundle>();
  private readonly persistFilePath: string | null;

  constructor(options: IncidentStoreOptions = {}) {
    this.persistFilePath = options.persistFilePath ?? null;
    if (this.persistFilePath) {
      this.loadFromDisk();
    }
  }

  getCachedAnalysis(cacheKey: string): StoredAnalysisBundle | undefined {
    const cached = this.analysisCache.get(cacheKey);
    if (!cached) return undefined;
    if (!this.incidents.has(cached.incident.incidentId)) {
      this.analysisCache.delete(cacheKey);
      return undefined;
    }
    return cached;
  }

  setCachedAnalysis(cacheKey: string, bundle: StoredAnalysisBundle): void {
    if (this.analysisCache.size > 100) {
      const oldestKey = this.analysisCache.keys().next().value;
      if (oldestKey) this.analysisCache.delete(oldestKey);
    }
    this.analysisCache.set(cacheKey, bundle);
  }

  getImportedRoadDisruptions(): string[] {
    const items: string[] = [];
    for (const ds of this.importedDatasets.values()) {
      for (const feat of ds.features) {
        if (
          feat.roadAccessibility === 'flooded_impassable' ||
          feat.roadAccessibility === 'partially_blocked'
        ) {
          items.push(`${feat.title} (${feat.roadAccessibility}, ${ds.sourceLabel})`);
        }
      }
    }
    return items.slice(0, 12);
  }

  private loadFromDisk(): void {
    if (!this.persistFilePath) return;
    try {
      if (!fs.existsSync(this.persistFilePath)) return;
      const raw = fs.readFileSync(this.persistFilePath, 'utf8');
      if (!raw.trim()) return;
      const snapshot = JSON.parse(raw) as Partial<PersistedStoreSnapshot>;

      if (Array.isArray(snapshot.incidents)) {
        for (const inc of snapshot.incidents) {
          this.incidents.set(inc.incidentId, inc);
        }
      }
      if (snapshot.detections && typeof snapshot.detections === 'object') {
        for (const [incId, list] of Object.entries(snapshot.detections)) {
          if (Array.isArray(list)) {
            this.detections.set(incId, list);
          }
        }
      }
      if (snapshot.damageAssessments && typeof snapshot.damageAssessments === 'object') {
        for (const [incId, dmg] of Object.entries(snapshot.damageAssessments)) {
          this.damageAssessments.set(incId, dmg);
        }
      }
      if (snapshot.priorityBreakdowns && typeof snapshot.priorityBreakdowns === 'object') {
        for (const [incId, pb] of Object.entries(snapshot.priorityBreakdowns)) {
          this.priorityBreakdowns.set(incId, pb);
        }
      }
      if (snapshot.agentExecutions && typeof snapshot.agentExecutions === 'object') {
        for (const [incId, execs] of Object.entries(snapshot.agentExecutions)) {
          if (Array.isArray(execs)) {
            this.agentExecutions.set(incId, execs);
          }
        }
      }
      if (Array.isArray(snapshot.recommendations)) {
        for (const rec of snapshot.recommendations) {
          this.recommendations.set(rec.recommendationId, rec);
        }
      }
      if (Array.isArray(snapshot.importedDatasets)) {
        for (const ds of snapshot.importedDatasets) {
          this.importedDatasets.set(ds.datasetId, ds);
        }
      }
      if (Array.isArray(snapshot.roadConditions)) {
        for (const rc of snapshot.roadConditions) {
          this.roadConditions.set(rc.roadId, rc);
        }
      }
    } catch {
      // Corrupt persistence file should not crash server startup; start clean
    }
  }

  private persistToDisk(): void {
    if (!this.persistFilePath) return;
    try {
      const dir = path.dirname(this.persistFilePath);
      fs.mkdirSync(dir, { recursive: true });
      const snapshot: PersistedStoreSnapshot = {
        version: 1,
        incidents: Array.from(this.incidents.values()),
        detections: Object.fromEntries(this.detections.entries()),
        damageAssessments: Object.fromEntries(this.damageAssessments.entries()),
        priorityBreakdowns: Object.fromEntries(this.priorityBreakdowns.entries()),
        agentExecutions: Object.fromEntries(this.agentExecutions.entries()),
        recommendations: Array.from(this.recommendations.values()),
        importedDatasets: Array.from(this.importedDatasets.values()),
        roadConditions: Array.from(this.roadConditions.values()),
      };
      const tmpPath = `${this.persistFilePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.persistFilePath);
    } catch {
      // Non-fatal fallback if disk write fails in restricted container
    }
  }

  saveBundle(bundle: StoredAnalysisBundle): void {
    const id = bundle.incident.incidentId;
    this.incidents.set(id, bundle.incident);
    this.detections.set(id, bundle.detections);
    this.damageAssessments.set(id, bundle.damageAssessment);
    this.priorityBreakdowns.set(id, bundle.priorityBreakdown);
    this.agentExecutions.set(id, bundle.agentExecutions);
    for (const rec of bundle.recommendations) {
      this.recommendations.set(rec.recommendationId, rec);
    }
    this.persistToDisk();
  }

  saveDataset(dataset: ImportedDatasetRecord): void {
    this.importedDatasets.set(dataset.datasetId, dataset);
    this.persistToDisk();
  }

  deleteDataset(datasetId: string): boolean {
    const deleted = this.importedDatasets.delete(datasetId);
    if (deleted) {
      this.persistToDisk();
    }
    return deleted;
  }

  getDatasets(): ImportedDatasetRecord[] {
    return Array.from(this.importedDatasets.values()).sort(
      (a, b) => new Date(b.importedAt).getTime() - new Date(a.importedAt).getTime()
    );
  }

  getRoadConditions(): RoadConditionRecord[] {
    return Array.from(this.roadConditions.values());
  }

  getAllState() {
    return {
      incidents: Array.from(this.incidents.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
      detections: Array.from(this.detections.values()).flat(),
      damageAssessments: Object.fromEntries(this.damageAssessments.entries()),
      priorityZones: Array.from(this.priorityBreakdowns.values()).sort(
        (a, b) => b.totalRiskScore - a.totalRiskScore
      ),
      agentExecutions: Array.from(this.agentExecutions.values()).flat(),
      recommendations: Array.from(this.recommendations.values()).sort(
        (a, b) => a.priorityRank - b.priorityRank
      ),
      importedDatasets: this.getDatasets(),
      roadConditions: this.getRoadConditions(),
    };
  }

  updateRecommendationApproval(
    recommendationId: string,
    nextStatus: ApprovalStatus,
    reviewer: string
  ):
    | { ok: true; recommendation: ResponseRecommendation }
    | { ok: false; error: string; status: number } {
    const existing = this.recommendations.get(recommendationId);
    if (!existing) {
      return { ok: false, error: 'Recommendation not found.', status: 404 };
    }
    if (nextStatus === 'dispatched' && existing.approvalStatus !== 'approved') {
      return {
        ok: false,
        error: 'Recommendation must be explicitly approved before dispatch.',
        status: 409,
      };
    }

    const updated: ResponseRecommendation = {
      ...existing,
      approvalStatus: nextStatus,
      reviewedBy: reviewer,
      reviewedAt: new Date().toISOString(),
    };
    this.recommendations.set(recommendationId, updated);
    this.persistToDisk();
    return { ok: true, recommendation: updated };
  }

  updateIncidentLocation(
    incidentId: string,
    coordinates: GeoCoordinate,
    options?: {
      coordinateSource?:
        | 'manual_pin'
        | 'manual_placement'
        | 'browser_geolocation'
        | 'imported_gis_dataset';
      reliabilityNote?: string;
    }
  ): IncidentRecord | null {
    const existing = this.incidents.get(incidentId);
    if (!existing) return null;

    const source = options?.coordinateSource ?? 'manual_pin';
    const isManual = source === 'manual_pin' || source === 'manual_placement';
    const georeferencingStatus: GeoreferencingStatus = isManual ? 'manual' : 'georeferenced';

    const sanitizedCoordinates: GeoCoordinate =
      source === 'browser_geolocation' &&
      typeof coordinates.accuracyMeters === 'number' &&
      Number.isFinite(coordinates.accuracyMeters) &&
      coordinates.accuracyMeters > 0
        ? {
            lat: coordinates.lat,
            lng: coordinates.lng,
            accuracyMeters: Number(coordinates.accuracyMeters.toFixed(1)),
          }
        : {
            lat: coordinates.lat,
            lng: coordinates.lng,
          };

    const defaultNote =
      source === 'browser_geolocation'
        ? 'Updated via explicit user-permitted browser geolocation.'
        : source === 'imported_gis_dataset'
        ? 'Linked from imported Chennai GIS dataset coordinates.'
        : 'Manually placed by operator on Chennai map — NOT GPS-verified.';

    const updated: IncidentRecord = {
      ...existing,
      status: existing.status === 'requires_location' ? 'in_progress' : existing.status,
      location: {
        ...existing.location,
        coordinates: sanitizedCoordinates,
        coordinateSource: source,
        georeferencingStatus,
        reliabilityNote: options?.reliabilityNote || defaultNote,
      },
    };
    this.incidents.set(incidentId, updated);
    this.persistToDisk();
    return updated;
  }
}

export const defaultIncidentStore = new IncidentStore({
  persistFilePath: path.resolve(process.cwd(), '.data/resqai-store.json'),
});
