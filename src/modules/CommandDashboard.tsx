import { ArrowRight, Database, FileSpreadsheet, FlaskConical, MapPin, Search, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  DetectionCategoryChart,
  IncidentTimelineChart,
  SeverityDistributionChart,
} from '../components/charts/DashboardCharts';
import { SectionPanel } from '../components/ui/SectionPanel';
import { DataOriginText, SeverityLabel } from '../components/ui/SeverityLabel';
import { EmptyState, NoticeBanner } from '../components/ui/States';
import {
  DamageAssessment,
  DetectionRecord,
  ImportedDatasetRecord,
  IncidentRecord,
  NavSectionId,
  PriorityScoreBreakdown,
  SeverityLevel,
} from '../types/disaster';
import { formatFreshnessLabel } from '../utils/mapFiltering';

interface CommandDashboardProps {
  incidents: IncidentRecord[];
  detections: DetectionRecord[];
  damageAssessments: Record<string, DamageAssessment>;
  priorityZones: PriorityScoreBreakdown[];
  importedDatasets: ImportedDatasetRecord[];
  demoModeEnabled: boolean;
  onToggleDemoMode: () => void;
  onSelectIncident: (incidentId: string) => void;
  onNavigate: (section: NavSectionId) => void;
}

export function CommandDashboard({
  incidents,
  detections,
  damageAssessments,
  priorityZones,
  importedDatasets,
  demoModeEnabled,
  onToggleDemoMode,
  onSelectIncident,
  onNavigate,
}: CommandDashboardProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<SeverityLevel | 'all'>('all');

  const metrics = useMemo(() => {
    const peopleDetections = detections.filter((d) => d.objectClass === 'Person').length;
    const buildingsDetections = detections.filter((d) => d.objectClass === 'Building').length;
    const vehiclesDetections = detections.filter((d) => d.objectClass === 'Vehicle').length;
    const damagedBuildings = Object.values(damageAssessments).reduce(
      (sum, item) => sum + item.damagedBuildingsEstimate,
      0
    );
    const blockedRoads = incidents.reduce((sum, inc) => sum + inc.blockedRoadsCount, 0);
    const totalImportedFeatures = importedDatasets.reduce((sum, ds) => sum + ds.recordCount, 0);

    const priorityCounts: Record<SeverityLevel, number> = {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
    };
    for (const zone of priorityZones) {
      priorityCounts[zone.severity] += 1;
    }

    return {
      totalIncidents: incidents.length,
      peopleDetections,
      buildingsDetections,
      vehiclesDetections,
      damagedBuildings,
      blockedRoads,
      totalImportedFeatures,
      priorityCounts,
    };
  }, [incidents, detections, damageAssessments, priorityZones, importedDatasets]);

  const filteredIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (severityFilter !== 'all' && inc.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        inc.incidentName.toLowerCase().includes(q) ||
        inc.incidentId.toLowerCase().includes(q) ||
        inc.location.label.toLowerCase().includes(q) ||
        inc.disasterType.toLowerCase().includes(q)
      );
    });
  }, [incidents, searchQuery, severityFilter]);

  const kpiCards = [
    {
      label: 'Imported Chennai Datasets',
      value: importedDatasets.length,
      detail: `${metrics.totalImportedFeatures} georeferenced GIS features`,
    },
    {
      label: 'Incidents Analysed',
      value: metrics.totalIncidents,
      detail: demoModeEnabled ? 'Demo sample records' : 'Real AI-processed records',
    },
    {
      label: 'People Detections',
      value: metrics.peopleDetections,
      detail: 'Bounding-box person clusters',
    },
    {
      label: 'Buildings Detected',
      value: metrics.buildingsDetections,
      detail: `${metrics.damagedBuildings} potentially damaged`,
    },
    {
      label: 'Blocked Roads',
      value: metrics.blockedRoads,
      detail: 'Potentially inaccessible routes',
    },
    {
      label: 'Critical Priority Zones',
      value: metrics.priorityCounts.critical,
      detail: `${metrics.priorityCounts.high} high · ${metrics.priorityCounts.medium} medium · ${metrics.priorityCounts.low} low`,
    },
  ];

  const isCleanEmptyState =
    !demoModeEnabled && importedDatasets.length === 0 && incidents.length === 0;

  return (
    <div className="space-y-6">
      {demoModeEnabled ? (
        <NoticeBanner
          variant="warning"
          title="Demo Mode Active (Sample Fixtures)"
          message="Viewing simulated Chennai urban flood sample fixtures strictly for demonstration/testing. Switch back to Live / Imported Data to work exclusively with real uploaded Chennai datasets and live Gemini/Cloud Vision analyses."
          action={
            <button
              type="button"
              onClick={onToggleDemoMode}
              className="px-3 py-1.5 rounded-lg bg-emerald-600/30 hover:bg-emerald-600/40 border border-emerald-500/50 text-xs font-semibold text-emerald-100 whitespace-nowrap"
            >
              Return to Live / Imported Data
            </button>
          }
        />
      ) : isCleanEmptyState ? (
        <NoticeBanner
          variant="info"
          title="Live / Imported Data Mode · Ready for Real Chennai Datasets"
          message="Demo data is disabled by default so fictional sample incidents are never mixed with operational data. Import a real Chennai CSV, GeoJSON, or KML dataset (flood locations, roads, waterbodies, hospitals, fire stations, shelters) or upload disaster imagery for AI analysis."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('datasets')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white whitespace-nowrap"
              >
                <Database className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Import Chennai Data</span>
              </button>
              <button
                type="button"
                onClick={onToggleDemoMode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 whitespace-nowrap"
              >
                <FlaskConical className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                <span>Enable Demo Mode</span>
              </button>
            </div>
          }
        />
      ) : (
        <NoticeBanner
          variant="success"
          title="Live / Imported Data Active"
          message={`Displaying ${importedDatasets.length} imported Chennai dataset(s) (${metrics.totalImportedFeatures} features) and ${incidents.length} real analyzed incident(s). Zero fictional demo fixtures are mixed into this view.`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('datasets')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white whitespace-nowrap"
              >
                <Database className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Import Chennai Data</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('map')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100 whitespace-nowrap"
              >
                <MapPin className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <span>Inspect Map</span>
              </button>
            </div>
          }
        />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {kpiCards.map((kpi) => (
          <div
            key={kpi.label}
            className="bg-[#0F172A] border border-slate-800 rounded-xl p-5 flex flex-col justify-between"
          >
            <span className="text-xs font-medium text-slate-400">{kpi.label}</span>
            <div className="mt-2 text-3xl font-bold text-slate-100 font-mono tabular-nums">
              {kpi.value}
            </div>
            <span className="mt-2 text-xs text-slate-400">{kpi.detail}</span>
          </div>
        ))}
      </div>

      {/* Imported Chennai Datasets Overview */}
      <SectionPanel
        title={
          demoModeEnabled
            ? 'Demo Reference Datasets'
            : 'Imported Chennai Geographical Datasets'
        }
        subtitle="Real uploaded CSV, GeoJSON, and KML layers mapped onto Chennai flood, road, waterbody, and emergency facility layers"
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('datasets')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Import Chennai Data</span>
            </button>
            {importedDatasets.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('map')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100 whitespace-nowrap"
              >
                <span>Open Map</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        }
      >
        {importedDatasets.length === 0 ? (
          <EmptyState
            Icon={Database}
            title="No Chennai GIS Datasets Imported Yet"
            description="Upload verified Chennai CSV or GeoJSON files from OpenCity Chennai, TN Flood Monitor, ISRO Bhuvan, or Greater Chennai Corporation with explicit latitude/longitude column mapping and validation."
            actionLabel="Import Chennai Data"
            onAction={() => onNavigate('datasets')}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {importedDatasets.map((ds) => (
              <div
                key={ds.datasetId}
                className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                    <span className="truncate">{ds.datasetName}</span>
                  </div>
                  <span className="text-[10px] font-mono text-sky-300 whitespace-nowrap">
                    {ds.recordCount} pts
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  {ds.sourceLabel} · {ds.format.toUpperCase()} · {formatFreshnessLabel(ds.dataStatus)}
                </div>
                <div className="text-[11px] font-mono text-slate-500">
                  Collected: {ds.collectionDate}
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionPanel>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionPanel
          title="Disaster Severity Distribution"
          subtitle="Derived from active incident records"
        >
          <SeverityDistributionChart incidents={incidents} />
        </SectionPanel>

        <SectionPanel
          title="Detection Category Breakdown"
          subtitle="Object classes localized across analysed imagery"
        >
          <DetectionCategoryChart detections={detections} />
        </SectionPanel>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <SectionPanel
          title="Incident Timeline"
          subtitle="Detections vs. blocked roads by capture timestamp"
          className="xl:col-span-2"
        >
          <IncidentTimelineChart incidents={incidents} detections={detections} />
        </SectionPanel>

        <SectionPanel
          title="Priority Zone Summary"
          subtitle="Ranked via weighted 0–100 risk formula"
          action={
            <button
              type="button"
              onClick={() => onNavigate('recommendations')}
              className="text-xs font-medium text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>View Plan</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          }
        >
          {priorityZones.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No priority zones scored yet. Analyze UAV/satellite imagery to rank zones.
            </div>
          ) : (
            <div className="space-y-3">
              {priorityZones.map((zone) => (
                <div
                  key={zone.zoneId}
                  className="flex items-center justify-between gap-3 py-2 border-b border-slate-800/80 last:border-b-0"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      #{zone.priorityRank} · {zone.zoneName}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                      Score {zone.totalRiskScore.toFixed(1)} / 100
                    </div>
                  </div>
                  <SeverityLabel severity={zone.severity} />
                </div>
              ))}
            </div>
          )}
        </SectionPanel>
      </div>

      <SectionPanel
        title="Analyzed Incident History"
        subtitle="Filter by severity or search location, ID, or disaster type"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search incidents..."
                aria-label="Search incidents"
                className="pl-8 pr-3 py-1.5 bg-[#090E1A] border border-slate-700 rounded-lg text-xs text-slate-100 placeholder:text-slate-500 w-44 sm:w-56"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#090E1A] border border-slate-800 rounded-lg">
              {(['all', 'critical', 'high', 'medium', 'low'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setSeverityFilter(lvl)}
                  className={`px-2.5 py-1 rounded text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                    severityFilter === lvl
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>
        }
      >
        {incidents.length === 0 ? (
          <EmptyState
            Icon={Upload}
            title="No Real Incidents Analyzed Yet"
            description="Upload a UAV or satellite disaster image in Image & Video Analysis to run the 5-agent Gemini & Cloud Vision assessment pipeline."
            actionLabel="Open Image & Video Analysis"
            onAction={() => onNavigate('analysis')}
          />
        ) : filteredIncidents.length === 0 ? (
          <EmptyState
            Icon={Search}
            title="No matching incidents"
            description="Adjust your search query or severity filter to view processed disaster incidents."
            actionLabel="Reset Filters"
            onAction={() => {
              setSearchQuery('');
              setSeverityFilter('all');
            }}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                  <th className="py-2.5 pr-4">Incident</th>
                  <th className="py-2.5 px-3">Disaster Type</th>
                  <th className="py-2.5 px-3">Location &amp; Coordinates</th>
                  <th className="py-2.5 px-3">Data Provenance</th>
                  <th className="py-2.5 px-3">Severity</th>
                  <th className="py-2.5 pl-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-xs">
                {filteredIncidents.map((inc) => (
                  <tr key={inc.incidentId} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-slate-100">{inc.incidentName}</div>
                      <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                        {inc.incidentId} ·{' '}
                        {new Date(inc.captureTime).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-slate-300 capitalize">
                      {inc.disasterType.replace('_', ' ')}
                    </td>
                    <td className="py-3 px-3">
                      <div className="text-slate-200">{inc.location.label}</div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                        {inc.location.coordinates
                          ? `${inc.location.coordinates.lat.toFixed(4)}, ${inc.location.coordinates.lng.toFixed(4)}`
                          : 'Manual pin required'}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <DataOriginText origin={inc.dataOrigin} />
                    </td>
                    <td className="py-3 px-3">
                      <SeverityLabel severity={inc.severity} />
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectIncident(inc.incidentId);
                          onNavigate('analysis');
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-medium text-sky-300 whitespace-nowrap"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionPanel>
    </div>
  );
}
