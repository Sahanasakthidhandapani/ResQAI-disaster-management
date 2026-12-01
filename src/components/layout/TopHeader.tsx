import { Database, FlaskConical, Menu, ShieldCheck, Upload } from 'lucide-react';
import { IncidentRecord, NavSectionId } from '../../types/disaster';
import { NAV_ITEMS } from './Sidebar';

interface TopHeaderProps {
  activeSection: NavSectionId;
  incidents: IncidentRecord[];
  selectedIncidentId: string;
  onSelectIncident: (incidentId: string) => void;
  onOpenMobileMenu: () => void;
  onQuickAnalyze: () => void;
  onQuickImportData: () => void;
  demoModeEnabled: boolean;
  onToggleDemoMode: () => void;
}

export function TopHeader({
  activeSection,
  incidents,
  selectedIncidentId,
  onSelectIncident,
  onOpenMobileMenu,
  onQuickAnalyze,
  onQuickImportData,
  demoModeEnabled,
  onToggleDemoMode,
}: TopHeaderProps) {
  const currentNav = NAV_ITEMS.find((item) => item.id === activeSection);
  const selectedIncident = incidents.find((i) => i.incidentId === selectedIncidentId);

  return (
    <header className="sticky top-0 z-30 bg-[#090E1A]/95 backdrop-blur border-b border-slate-800/90 px-4 sm:px-6 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden p-2 rounded-lg border border-slate-800 text-slate-300 hover:bg-slate-800 shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="whitespace-nowrap font-medium text-sky-300">ResQAI Chennai</span>
              <span aria-hidden="true">/</span>
              <span className="text-slate-200 font-medium truncate">
                {currentNav?.label ?? 'Command Dashboard'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate mt-0.5">
              {demoModeEnabled
                ? 'Mode: Demo Sample Fixtures (Isolated from Live/Imported Data)'
                : selectedIncident
                ? `Active Incident: ${selectedIncident.incidentName} · ${
                    selectedIncident.dataOrigin === 'manual_entry'
                      ? 'Manual Upload'
                      : 'Live AI Analysis'
                  }`
                : 'Mode: Live & Imported Real Chennai Data'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleDemoMode}
            aria-pressed={demoModeEnabled}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
              demoModeEnabled
                ? 'bg-amber-500/20 border-amber-500/60 text-amber-200 hover:bg-amber-500/30'
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25'
            }`}
            title="Switch between Live/Imported Data (default) and Sample Demo Mode"
          >
            {demoModeEnabled ? (
              <>
                <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Demo Mode: ON</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Live / Imported Data</span>
              </>
            )}
          </button>

          {incidents.length > 0 && (
            <div className="hidden xl:flex items-center gap-2">
              <label
                htmlFor="header-incident-select"
                className="text-xs text-slate-400 whitespace-nowrap"
              >
                Incident:
              </label>
              <select
                id="header-incident-select"
                value={selectedIncidentId}
                onChange={(e) => onSelectIncident(e.target.value)}
                className="bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 max-w-[210px] truncate"
              >
                {incidents.map((inc) => (
                  <option key={inc.incidentId} value={inc.incidentId}>
                    {inc.incidentId} · {inc.incidentName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={onQuickImportData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Database className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>Import Chennai Data</span>
          </button>

          <button
            type="button"
            onClick={onQuickAnalyze}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Analyze Media</span>
          </button>
        </div>
      </div>
    </header>
  );
}
