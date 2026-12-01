import { ReactNode } from 'react';

interface SectionPanelProps {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Single-elevation dark command-center structural panel with hairline border.
 */
export function SectionPanel({
  title,
  subtitle,
  action,
  children,
  className = '',
}: SectionPanelProps) {
  return (
    <section
      className={`bg-[#0F172A] border border-slate-800 rounded-xl p-5 ${className}`}
    >
      {(title || action) && (
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 mb-4 border-b border-slate-800/80">
          <div className="min-w-0">
            {title && (
              <h2 className="text-base font-semibold text-slate-100 tracking-tight">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">{subtitle}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
