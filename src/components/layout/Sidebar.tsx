import {
  Activity,
  Bot,
  ClipboardCheck,
  Database,
  FileDown,
  GitCompareArrows,
  LayoutDashboard,
  Map as MapIcon,
  ScanSearch,
  ShieldAlert,
  X,
} from 'lucide-react';
import { NavSectionId } from '../../types/disaster';

export interface NavItem {
  id: NavSectionId;
  label: string;
  subtitle: string;
  Icon: typeof LayoutDashboard;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Command Dashboard',
    subtitle: 'Chennai Overview & Metrics',
    Icon: LayoutDashboard,
  },
  {
    id: 'analysis',
    label: 'Image & Video Analysis',
    subtitle: 'UAV / Satellite Detection',
    Icon: ScanSearch,
  },
  {
    id: 'agents',
    label: 'Multi-Agent Pipeline',
    subtitle: '5-Agent JSON Orchestration',
    Icon: Bot,
  },
  {
    id: 'map',
    label: 'Chennai Disaster Map',
    subtitle: 'Zones, Rivers, Facilities & Routes',
    Icon: MapIcon,
  },
  {
    id: 'datasets',
    label: 'Chennai Flood Data',
    subtitle: 'GIS Imports & Location Methods',
    Icon: Database,
  },
  {
    id: 'recommendations',
    label: 'Response Recommendations',
    subtitle: 'Risk & Approval Workflow',
    Icon: ClipboardCheck,
  },
  {
    id: 'temporal',
    label: 'Multi-Temporal Comparison',
    subtitle: 'Before / After Change Analysis',
    Icon: GitCompareArrows,
  },
  {
    id: 'exports',
    label: 'Reports & Exports',
    subtitle: 'CSV, GeoJSON & Accuracy',
    Icon: FileDown,
  },
];

interface SidebarProps {
  activeSection: NavSectionId;
  onSelectSection: (section: NavSectionId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  incidentCount: number;
  pendingApprovalsCount: number;
}

export function Sidebar({
  activeSection,
  onSelectSection,
  mobileOpen,
  onCloseMobile,
  incidentCount,
  pendingApprovalsCount,
}: SidebarProps) {
  const handleNavClick = (id: NavSectionId) => {
    onSelectSection(id);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex flex-col h-full bg-[#0B1120] border-r border-slate-800/90 w-64">
      <div className="flex items-center justify-between px-5 py-5 border-b border-slate-800/90">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-sky-600/20 border border-sky-500/40 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-sky-400" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="block text-base font-bold text-slate-100 tracking-tight whitespace-nowrap">
              ResQAI Chennai
            </span>
            <span className="block text-[11px] text-slate-400 truncate">
              Flood &amp; Rescue Command
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Primary modules" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const isActive = activeSection === item.id;
          const Icon = item.Icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${
                isActive
                  ? 'bg-sky-600/15 text-sky-100 border border-sky-500/40'
                  : 'text-slate-300 hover:bg-slate-800/60 hover:text-slate-100 border border-transparent'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-400' : 'text-slate-400'}`}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">{item.label}</span>
                  {item.id === 'recommendations' && pendingApprovalsCount > 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-amber-300">
                      {pendingApprovalsCount}
                    </span>
                  )}
                </div>
                <span className="block text-[11px] text-slate-400 truncate mt-0.5">
                  {item.subtitle}
                </span>
              </div>
            </button>
          );
        })}
      </nav>

      <div className="px-4 py-4 border-t border-slate-800/90 text-xs text-slate-400 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-slate-300 font-medium">
            <Activity className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>Chennai Incidents</span>
          </span>
          <span className="font-mono tabular-nums text-slate-300">{incidentCount}</span>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          Extensible to Earthquakes &amp; Cyclones · Explicit Data Provenance.
        </p>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full">{navContent}</aside>
        </div>
      )}
    </>
  );
}
