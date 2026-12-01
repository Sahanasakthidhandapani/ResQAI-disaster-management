import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  PauseCircle,
  Send,
} from 'lucide-react';
import { ApprovalStatus, DataOrigin, SeverityLevel } from '../../types/disaster';

interface SeverityLabelProps {
  severity: SeverityLevel;
}

const SEVERITY_STYLES: Record<
  SeverityLevel,
  { text: string; classes: string; Icon: typeof AlertOctagon }
> = {
  critical: {
    text: 'Critical',
    classes: 'bg-red-950/60 text-red-200 border-red-800/80',
    Icon: AlertOctagon,
  },
  high: {
    text: 'High',
    classes: 'bg-orange-950/60 text-orange-200 border-orange-800/80',
    Icon: AlertTriangle,
  },
  medium: {
    text: 'Medium',
    classes: 'bg-amber-950/60 text-amber-200 border-amber-800/80',
    Icon: Info,
  },
  low: {
    text: 'Low',
    classes: 'bg-emerald-950/60 text-emerald-200 border-emerald-800/80',
    Icon: CheckCircle2,
  },
};

export function SeverityLabel({ severity }: SeverityLabelProps) {
  const config = SEVERITY_STYLES[severity];
  const Icon = config.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-medium whitespace-nowrap ${config.classes}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{config.text}</span>
    </span>
  );
}

const APPROVAL_STYLES: Record<
  ApprovalStatus,
  { text: string; classes: string; Icon: typeof Clock }
> = {
  pending_review: {
    text: 'Pending Review',
    classes: 'bg-amber-950/60 text-amber-200 border-amber-800/80',
    Icon: Clock,
  },
  approved: {
    text: 'Approved',
    classes: 'bg-emerald-950/60 text-emerald-200 border-emerald-800/80',
    Icon: CheckCircle2,
  },
  dispatched: {
    text: 'Dispatched',
    classes: 'bg-sky-950/60 text-sky-200 border-sky-800/80',
    Icon: Send,
  },
  held: {
    text: 'On Hold',
    classes: 'bg-slate-800 text-slate-300 border-slate-700',
    Icon: PauseCircle,
  },
};

export function ApprovalStatusLabel({ status }: { status: ApprovalStatus }) {
  const config = APPROVAL_STYLES[status];
  const Icon = config.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-medium whitespace-nowrap ${config.classes}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{config.text}</span>
    </span>
  );
}

export function DataOriginText({ origin }: { origin: DataOrigin }) {
  if (origin === 'demo_sample') {
    return <span className="text-amber-300 font-medium">Demo Sample Data</span>;
  }
  if (origin === 'manual_entry') {
    return <span className="text-sky-300 font-medium">Operator Manual Entry</span>;
  }
  return <span className="text-emerald-300 font-medium">Live AI Analysis</span>;
}
