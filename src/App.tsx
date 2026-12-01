/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AlertTriangle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Sidebar } from './components/layout/Sidebar';
import { TopHeader } from './components/layout/TopHeader';
import {
  CHENNAI_DEMO_ROAD_CONDITIONS,
  INITIAL_SEEDED_DATASETS,
  getNearbyChennaiFacilities,
} from './data/chennaiData';
import {
  DEMO_AGENT_EXECUTIONS,
  DEMO_DAMAGE_ASSESSMENTS,
  DEMO_DETECTIONS,
  DEMO_FACILITIES,
  DEMO_INCIDENTS,
  DEMO_POSITIONAL_SAMPLES,
  DEMO_PRIORITY_ZONES,
  DEMO_RECOMMENDATIONS,
  DEMO_ROUTE_ESTIMATES,
  DEMO_TEMPORAL_COMPARISON,
} from './data/demoData';
import { AgentPipelineView } from './modules/AgentPipelineView';
import { ChennaiDataAndTrackersView } from './modules/ChennaiDataAndTrackersView';
import { CommandDashboard } from './modules/CommandDashboard';
import { ExportsAndEvalView } from './modules/ExportsAndEvalView';
import {
  AnalysisBundleResponse,
  ImageVideoAnalysis,
} from './modules/ImageVideoAnalysis';
import { InteractiveMapView } from './modules/InteractiveMapView';
import { MultiTemporalView } from './modules/MultiTemporalView';
import { RecommendationsView } from './modules/RecommendationsView';
import {
  AgentExecution,
  ApprovalStatus,
  DamageAssessment,
  DetectionRecord,
  GeoCoordinate,
  ImportedDatasetRecord,
  IncidentRecord,
  LocationProviderCapability,
  NavSectionId,
  PriorityScoreBreakdown,
  ResponseRecommendation,
  RoadConditionRecord,
} from './types/disaster';
import { apiUrl, getOptionalOperatorHeaders } from './utils/apiClient';
import { extractImportedFacilities } from './utils/mapFiltering';
import { rankPriorityZones } from './utils/riskScoring';

const DEFAULT_LOCATION_PROVIDERS: LocationProviderCapability[] = [
  {
    id: 'drone_exif_gps',
    name: 'Drone / Image EXIF GPS',
    enabled: true,
    statusMessage:
      'Extracts latitude, longitude, and genuine GPSHPositioningError from uploaded image EXIF headers when present.',
    supportedSources: ['exif_gps', 'drone_gps', 'uav_telemetry'],
  },
  {
    id: 'manual_location',
    name: 'Manual Chennai Map Pin & Coordinate Entry',
    enabled: true,
    statusMessage:
      'Operators can drop a pin on the Chennai map or enter WGS84 coordinates manually. Explicitly marked manual and NOT GPS-verified.',
    supportedSources: ['manual_pin', 'manual_placement'],
  },
  {
    id: 'imported_gis_data',
    name: 'Imported Chennai GIS Data (CSV / GeoJSON / KML)',
    enabled: true,
    statusMessage:
      'Resolves incident, flood, road, waterbody, and facility coordinates from imported Chennai GeoJSON, CSV, and KML datasets.',
    supportedSources: ['imported_gis_dataset'],
  },
  {
    id: 'browser_geolocation',
    name: 'Optional Browser Geolocation',
    enabled: true,
    requiresPermission: true,
    statusMessage:
      'Captures current device coordinates and browser-reported accuracy only when the user explicitly clicks to share location.',
    supportedSources: ['browser_geolocation'],
  },
  {
    id: 'external_fleet_tracker',
    name: 'External Fleet Tracker (Navixy Integration)',
    enabled: false,
    statusMessage:
      'Disabled. Modular location provider interface preserved for future integration; zero external tracker API calls or credentials required.',
    supportedSources: [],
  },
];

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSectionId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Demo Mode is strictly opt-in and OFF by default so real imported data is never mixed with sample fixtures
  const [demoModeEnabled, setDemoModeEnabled] = useState<boolean>(false);

  // Live / Imported State (starts empty; hydrated solely from backend persistence & real imports/analyses)
  const [realIncidents, setRealIncidents] = useState<IncidentRecord[]>([]);
  const [realDetections, setRealDetections] = useState<DetectionRecord[]>([]);
  const [realDamageAssessments, setRealDamageAssessments] = useState<
    Record<string, DamageAssessment>
  >({});
  const [realPriorityZones, setRealPriorityZones] = useState<PriorityScoreBreakdown[]>([]);
  const [realAgentExecutions, setRealAgentExecutions] = useState<AgentExecution[]>([]);
  const [realRecommendations, setRealRecommendations] = useState<ResponseRecommendation[]>([]);
  const [realImportedDatasets, setRealImportedDatasets] = useState<ImportedDatasetRecord[]>([]);
  const [realRoadConditions, setRealRoadConditions] = useState<RoadConditionRecord[]>([]);

  // Demo Mode local state (isolated from real DB)
  const [demoIncidents, setDemoIncidents] = useState<IncidentRecord[]>(DEMO_INCIDENTS);
  const [demoRecommendations, setDemoRecommendations] =
    useState<ResponseRecommendation[]>(DEMO_RECOMMENDATIONS);

  const [locationProviders, setLocationProviders] = useState<LocationProviderCapability[]>(
    DEFAULT_LOCATION_PROVIDERS
  );

  const [selectedPilotZoneId, setSelectedPilotZoneId] = useState<string>('chennai_all');
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>('');

  const [backendCapabilities, setBackendCapabilities] = useState<{
    geminiConfigured: boolean;
    cloudVisionConfigured: boolean;
  } | null>(null);

  // Tier 2 Google Maps Platform Quota Exceeded Banner State
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    let active = true;
    const loadServerState = async () => {
      try {
        const [healthRes, incidentsRes, datasetsRes, providersRes] = await Promise.all([
          fetch(apiUrl('/api/health')),
          fetch(apiUrl('/api/incidents')),
          fetch(apiUrl('/api/datasets')),
          fetch(apiUrl('/api/location-providers')),
        ]);
        if (!active) return;

        if (healthRes.ok) {
          const healthData = (await healthRes.json()) as {
            capabilities?: {
              geminiConfigured: boolean;
              cloudVisionConfigured: boolean;
            };
          };
          if (healthData.capabilities) {
            setBackendCapabilities(healthData.capabilities);
          }
        }

        if (incidentsRes.ok) {
          const serverData = (await incidentsRes.json()) as {
            incidents?: IncidentRecord[];
            detections?: DetectionRecord[];
            damageAssessments?: Record<string, DamageAssessment>;
            priorityZones?: PriorityScoreBreakdown[];
            agentExecutions?: AgentExecution[];
            recommendations?: ResponseRecommendation[];
            importedDatasets?: ImportedDatasetRecord[];
            roadConditions?: RoadConditionRecord[];
          };
          const loadedIncidents = serverData.incidents ?? [];
          setRealIncidents(loadedIncidents);
          setRealDetections(serverData.detections ?? []);
          setRealDamageAssessments(serverData.damageAssessments ?? {});
          setRealPriorityZones(rankPriorityZones(serverData.priorityZones ?? []));
          setRealAgentExecutions(serverData.agentExecutions ?? []);
          setRealRecommendations(serverData.recommendations ?? []);
          if (loadedIncidents[0]) {
            setSelectedIncidentId(loadedIncidents[0].incidentId);
          }
        }

        if (datasetsRes.ok) {
          const dsData = (await datasetsRes.json()) as {
            datasets?: ImportedDatasetRecord[];
            roadConditions?: RoadConditionRecord[];
          };
          setRealImportedDatasets(dsData.datasets ?? []);
          setRealRoadConditions(dsData.roadConditions ?? []);
        }

        if (providersRes.ok) {
          const provData = (await providersRes.json()) as {
            providers?: LocationProviderCapability[];
          };
          if (Array.isArray(provData.providers) && provData.providers.length > 0) {
            setLocationProviders(provData.providers);
          }
        }
      } catch {
        // Offline startup — remain in clean Live/Imported state without fabricating demo records
      }
    };

    void loadServerState();
    return () => {
      active = false;
    };
  }, []);

  const incidents = demoModeEnabled ? demoIncidents : realIncidents;
  const detections = demoModeEnabled ? DEMO_DETECTIONS : realDetections;
  const damageAssessments = demoModeEnabled ? DEMO_DAMAGE_ASSESSMENTS : realDamageAssessments;
  const priorityZones = demoModeEnabled ? DEMO_PRIORITY_ZONES : realPriorityZones;
  const agentExecutions = demoModeEnabled ? DEMO_AGENT_EXECUTIONS : realAgentExecutions;
  const recommendations = demoModeEnabled ? demoRecommendations : realRecommendations;
  const importedDatasets = demoModeEnabled
    ? INITIAL_SEEDED_DATASETS
    : realImportedDatasets;
  const roadConditions = demoModeEnabled
    ? CHENNAI_DEMO_ROAD_CONDITIONS
    : realRoadConditions;

  const activeIncident =
    incidents.find((i) => i.incidentId === selectedIncidentId) ?? incidents[0];

  const contextualFacilities = useMemo(() => {
    const origin = activeIncident?.location.coordinates ?? null;
    if (demoModeEnabled) {
      return getNearbyChennaiFacilities(origin, DEMO_FACILITIES);
    }
    return extractImportedFacilities(realImportedDatasets, origin);
  }, [demoModeEnabled, activeIncident, realImportedDatasets]);

  const handleToggleDemoMode = () => {
    setDemoModeEnabled((prev) => {
      const next = !prev;
      if (next) {
        setSelectedIncidentId(demoIncidents[0]?.incidentId ?? '');
      } else {
        setSelectedIncidentId(realIncidents[0]?.incidentId ?? '');
      }
      return next;
    });
  };

  const handleAnalysisCompleted = (bundle: AnalysisBundleResponse) => {
    setRealIncidents((prev) => [bundle.incident, ...prev]);
    setRealDetections((prev) => [...bundle.detections, ...prev]);
    setRealDamageAssessments((prev) => ({
      ...prev,
      [bundle.incident.incidentId]: bundle.damageAssessment,
    }));
    setRealPriorityZones((prev) =>
      rankPriorityZones([bundle.priorityBreakdown, ...prev])
    );
    setRealAgentExecutions(bundle.agentExecutions);
    setRealRecommendations((prev) => [...bundle.recommendations, ...prev]);
    setSelectedIncidentId(bundle.incident.incidentId);
    setDemoModeEnabled(false);
  };

  const handleDatasetImported = (ds: ImportedDatasetRecord) => {
    setRealImportedDatasets((prev) => [ds, ...prev]);
    setDemoModeEnabled(false);
  };

  const handleDatasetDeleted = (datasetId: string) => {
    setRealImportedDatasets((prev) => prev.filter((d) => d.datasetId !== datasetId));
  };

  const handleManualLocationUpdate = async (
    incidentId: string,
    coords: GeoCoordinate,
    source:
      | 'manual_pin'
      | 'manual_placement'
      | 'browser_geolocation'
      | 'imported_gis_dataset' = 'manual_pin',
    reliabilityNote?: string
  ) => {
    const isManual = source === 'manual_pin' || source === 'manual_placement';
    const sanitizedCoords: GeoCoordinate =
      source === 'browser_geolocation' &&
      typeof coords.accuracyMeters === 'number' &&
      Number.isFinite(coords.accuracyMeters) &&
      coords.accuracyMeters > 0
        ? {
            lat: coords.lat,
            lng: coords.lng,
            accuracyMeters: Number(coords.accuracyMeters.toFixed(1)),
          }
        : { lat: coords.lat, lng: coords.lng };

    const note =
      reliabilityNote ||
      (source === 'browser_geolocation'
        ? 'Updated via explicit user-permitted browser geolocation.'
        : source === 'imported_gis_dataset'
        ? 'Linked from imported Chennai GIS dataset coordinates.'
        : 'Manually placed by operator on Chennai map — NOT GPS-verified.');

    const updater = (prev: IncidentRecord[]) =>
      prev.map((inc) =>
        inc.incidentId === incidentId
          ? {
              ...inc,
              status: inc.status === 'requires_location' ? ('in_progress' as const) : inc.status,
              location: {
                ...inc.location,
                coordinates: sanitizedCoords,
                coordinateSource: source,
                georeferencingStatus: isManual
                  ? ('manual' as const)
                  : ('georeferenced' as const),
                reliabilityNote: note,
              },
            }
          : inc
      );

    if (incidentId.startsWith('INC-DEMO-')) {
      setDemoIncidents(updater);
    } else {
      setRealIncidents(updater);
      setSyncError(null);
      try {
        const res = await fetch(
          apiUrl(`/api/incidents/${encodeURIComponent(incidentId)}/location`),
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              ...getOptionalOperatorHeaders(),
            },
            body: JSON.stringify({
              lat: sanitizedCoords.lat,
              lng: sanitizedCoords.lng,
              coordinateSource: source,
              ...(sanitizedCoords.accuracyMeters !== undefined
                ? { accuracyMeters: sanitizedCoords.accuracyMeters }
                : {}),
              reliabilityNote: note,
            }),
          }
        );
        if (!res.ok) {
          const payload = (await res.json().catch(() => ({}))) as { error?: string };
          setSyncError(
            payload.error || `Unable to save updated location (HTTP ${res.status}).`
          );
        }
      } catch {
        setSyncError('Network error while persisting incident coordinates.');
      }
    }
  };

  const handleUpdateApproval = async (
    recommendationId: string,
    status: ApprovalStatus
  ) => {
    const updater = (prev: ResponseRecommendation[]) =>
      prev.map((rec) =>
        rec.recommendationId === recommendationId
          ? {
              ...rec,
              approvalStatus: status,
              reviewedBy: 'Duty Commander',
              reviewedAt: new Date().toISOString(),
            }
          : rec
      );

    if (recommendationId.startsWith('REC-00')) {
      setDemoRecommendations(updater);
    } else {
      setRealRecommendations(updater);
      setSyncError(null);
      try {
        const res = await fetch(
          apiUrl(`/api/recommendations/${encodeURIComponent(recommendationId)}/approval`),
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              ...getOptionalOperatorHeaders(),
            },
            body: JSON.stringify({ approvalStatus: status, reviewer: 'Duty Commander' }),
          }
        );
        if (!res.ok) {
          const payload = (await res.json().catch(() => ({}))) as { error?: string };
          setSyncError(
            payload.error || `Unable to save approval status (HTTP ${res.status}).`
          );
        }
      } catch {
        setSyncError('Network error while updating recommendation approval.');
      }
    }
  };

  const pendingApprovalsCount = recommendations.filter(
    (r) => r.approvalStatus === 'pending_review'
  ).length;

  return (
    <div className="min-h-screen flex flex-col bg-[#090E1A] text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-3 focus:py-2 focus:rounded-lg focus:bg-sky-600 focus:text-white focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>
      {syncError && (
        <div
          role="alert"
          aria-live="assertive"
          className="sticky top-0 z-50 bg-red-950/95 border-b border-red-500/50 px-4 py-2 text-xs text-red-100 flex items-center justify-between gap-2"
        >
          <span>{syncError}</span>
          <button
            type="button"
            onClick={() => setSyncError(null)}
            className="px-2 py-0.5 rounded border border-red-500/40 text-[11px] hover:bg-red-900"
          >
            Dismiss
          </button>
        </div>
      )}
      {gmpQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 bg-amber-950/95 border-b border-amber-500/50 px-4 py-2.5 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>
              Google Maps Platform quota or key authorization issue detected. Review demo key
              quota guidance:
            </span>
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-200 hover:text-white"
            >
              Google Maps AI Studio Quota Guide
            </a>
          </span>
          <button
            type="button"
            onClick={() => setGmpQuotaExceeded(false)}
            className="px-2 py-0.5 rounded border border-amber-500/40 text-[11px] hover:bg-amber-900"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex-1 flex min-w-0">
        <Sidebar
          activeSection={activeSection}
          onSelectSection={setActiveSection}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          incidentCount={incidents.length}
          pendingApprovalsCount={pendingApprovalsCount}
        />

        <div className="flex-1 flex flex-col min-w-0">
          <TopHeader
            activeSection={activeSection}
            incidents={incidents}
            selectedIncidentId={activeIncident?.incidentId ?? ''}
            onSelectIncident={setSelectedIncidentId}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onQuickAnalyze={() => setActiveSection('analysis')}
            onQuickImportData={() => setActiveSection('datasets')}
            demoModeEnabled={demoModeEnabled}
            onToggleDemoMode={handleToggleDemoMode}
          />

          <main id="main-content" className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
            {activeSection === 'dashboard' && (
              <CommandDashboard
                incidents={incidents}
                detections={detections}
                damageAssessments={damageAssessments}
                priorityZones={priorityZones}
                importedDatasets={importedDatasets}
                demoModeEnabled={demoModeEnabled}
                onToggleDemoMode={handleToggleDemoMode}
                onSelectIncident={setSelectedIncidentId}
                onNavigate={setActiveSection}
              />
            )}

            {activeSection === 'analysis' && (
              <ImageVideoAnalysis
                incidents={incidents}
                selectedIncidentId={activeIncident?.incidentId ?? ''}
                onSelectIncident={setSelectedIncidentId}
                detections={detections}
                damageAssessments={damageAssessments}
                onAnalysisCompleted={handleAnalysisCompleted}
                onNavigate={setActiveSection}
                backendCapabilities={backendCapabilities}
                importedDatasets={importedDatasets}
              />
            )}

            {activeSection === 'agents' && (
              <AgentPipelineView executions={agentExecutions} />
            )}

            {activeSection === 'map' && (
              <InteractiveMapView
                incidents={incidents}
                selectedIncidentId={activeIncident?.incidentId ?? ''}
                onSelectIncident={setSelectedIncidentId}
                detections={detections}
                facilities={contextualFacilities}
                routes={demoModeEnabled ? DEMO_ROUTE_ESTIMATES : []}
                roadConditions={roadConditions}
                importedDatasets={importedDatasets}
                selectedPilotZoneId={selectedPilotZoneId}
                onSelectPilotZone={setSelectedPilotZoneId}
                onManualLocationUpdate={handleManualLocationUpdate}
                demoModeEnabled={demoModeEnabled}
                onNavigate={setActiveSection}
              />
            )}

            {activeSection === 'datasets' && (
              <ChennaiDataAndTrackersView
                datasets={importedDatasets}
                onDatasetImported={handleDatasetImported}
                onDatasetDeleted={handleDatasetDeleted}
                locationProviders={locationProviders}
                onNavigate={setActiveSection}
                demoModeEnabled={demoModeEnabled}
              />
            )}

            {activeSection === 'recommendations' && (
              <RecommendationsView
                incidents={incidents}
                recommendations={recommendations}
                priorityZones={priorityZones}
                facilities={contextualFacilities}
                onUpdateApproval={handleUpdateApproval}
              />
            )}

            {activeSection === 'temporal' && (
              <MultiTemporalView
                demoComparison={DEMO_TEMPORAL_COMPARISON}
                demoModeEnabled={demoModeEnabled}
              />
            )}

            {activeSection === 'exports' && (
              <ExportsAndEvalView
                incidents={incidents}
                detections={detections}
                initialSamples={demoModeEnabled ? DEMO_POSITIONAL_SAMPLES : []}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
