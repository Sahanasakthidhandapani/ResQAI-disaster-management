import { AlertCircle, CheckCircle2, Info, LucideIcon, TriangleAlert } from 'lucide-react';
import { ReactNode } from 'react';

interface NoticeBannerProps {
  variant: 'info' | 'warning' | 'error' | 'success';
  title: string;
  message: string;
  action?: ReactNode;
}

const BANNER_MAP: Record<
  NoticeBannerProps['variant'],
  { container: string; Icon: LucideIcon; iconColor: string }
> = {
  info: {
    container: 'bg-sky-950/40 border-sky-800/70 text-sky-100',
    Icon: Info,
    iconColor: 'text-sky-400',
  },
  warning: {
    container: 'bg-amber-950/40 border-amber-800/70 text-amber-100',
    Icon: TriangleAlert,
    iconColor: 'text-amber-400',
  },
  error: {
    container: 'bg-red-950/40 border-red-800/70 text-red-100',
    Icon: AlertCircle,
    iconColor: 'text-red-400',
  },
  success: {
    container: 'bg-emerald-950/40 border-emerald-800/70 text-emerald-100',
    Icon: CheckCircle2,
    iconColor: 'text-emerald-400',
  },
};

export function NoticeBanner({ variant, title, message, action }: NoticeBannerProps) {
  const style = BANNER_MAP[variant];
  const Icon = style.Icon;
  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      aria-live="polite"
      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl border ${style.container}`}
    >
      <div className="flex items-start gap-3">
        <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${style.iconColor}`} aria-hidden="true" />
        <div className="text-xs sm:text-sm leading-relaxed">
          <span className="font-semibold">{title}: </span>
          <span className="opacity-90">{message}</span>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

interface EmptyStateProps {
  Icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  Icon,
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6 border border-dashed border-slate-800 rounded-xl bg-[#0B1221]">
      <div className="w-11 h-11 rounded-lg bg-slate-800/80 border border-slate-700 flex items-center justify-center mb-3">
        <Icon className="w-5 h-5 text-slate-300" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
      <p className="text-xs text-slate-400 max-w-md mt-1.5 leading-relaxed">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function LoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading disaster records">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="h-11 rounded-lg bg-slate-800/60 border border-slate-800 animate-pulse"
        />
      ))}
    </div>
  );
}
