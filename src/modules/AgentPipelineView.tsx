import { ArrowRight, Bot, CheckCircle2, SlidersHorizontal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SectionPanel } from '../components/ui/SectionPanel';
import { SeverityLabel } from '../components/ui/SeverityLabel';
import { EmptyState } from '../components/ui/States';
import { AgentExecution, PriorityScoreInputs } from '../types/disaster';
import { calculateZoneRiskScore } from '../utils/riskScoring';

interface AgentPipelineViewProps {
  executions: AgentExecution[];
}

export function AgentPipelineView({ executions }: AgentPipelineViewProps) {
  const [selectedAgentId, setSelectedAgentId] = useState<string>(
    executions[0]?.executionId ?? ''
  );

  useEffect(() => {
    setSelectedAgentId((prev) =>
      executions.some((e) => e.executionId === prev)
        ? prev
        : executions[0]?.executionId ?? ''
    );
  }, [executions]);

  const [simInputs, setSimInputs] = useState<PriorityScoreInputs>({
    humanSafetyRisk: 95,
    infrastructureDamage: 78,
    accessibilityRisk: 92,
    populationExposure: 74,
  });

  const simulatedScore = calculateZoneRiskScore(
    'SIM-ZONE',
    'Interactive Risk Score Calibration',
    simInputs,
    'Live calculation using documented 40/30/20/10 weighting.'
  );

  const activeExecution =
    executions.find((e) => e.executionId === selectedAgentId) ?? executions[0];

  return (
    <div className="space-y-6">
      <SectionPanel
        title="Connected Five-Agent Orchestration Pipeline"
        subtitle="Agents exchange structured JSON payloads sequentially through the orchestration service"
      >
        {executions.length === 0 ? (
          <EmptyState
            Icon={Bot}
            title="No Real Agent Pipeline Traces Recorded Yet"
            description="Run a multi-agent analysis in Image & Video Analysis (or enable Demo Mode in the top header) to inspect the structured JSON handoffs across all 5 specialized AI agents."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            {executions.map((exec, idx) => {
              const isSelected = exec.executionId === activeExecution?.executionId;
              return (
                <div key={exec.executionId} className="flex items-stretch gap-2">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedAgentId(exec.executionId)}
                    className={`flex-1 text-left p-3.5 rounded-xl border transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                      isSelected
                        ? 'bg-sky-950/40 border-sky-500/70 text-slate-100'
                        : 'bg-[#090E1A] border-slate-800 hover:border-slate-700 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <Bot
                        className={`w-4 h-4 ${isSelected ? 'text-sky-400' : 'text-slate-400'}`}
                        aria-hidden="true"
                      />
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {exec.durationMs} ms
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-100">
                      {exec.agentName}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                      {exec.roleTitle}
                    </div>
                    <div className="mt-2.5 flex items-center gap-1 text-[11px] text-amber-300">
                      <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>
                        {exec.executionStatus === 'demo_sample'
                          ? 'Demo Sample Trace'
                          : exec.executionStatus}
                      </span>
                    </div>
                  </button>
                  {idx < executions.length - 1 && (
                    <div className="hidden md:flex items-center text-slate-600">
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SectionPanel>

      {activeExecution && (
        <SectionPanel
          title={`${activeExecution.agentName} · Structured JSON Contract`}
          subtitle={`${activeExecution.roleTitle} · Execution ID ${activeExecution.executionId}`}
        >
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-300 mb-2">
                Input Schema Payload
              </h3>
              <pre className="p-4 rounded-xl bg-[#070B14] border border-slate-800 text-xs font-mono text-sky-200 overflow-x-auto leading-relaxed">
                {JSON.stringify(activeExecution.input, null, 2)}
              </pre>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-slate-300 mb-2">
                Output Schema Payload
              </h3>
              <pre className="p-4 rounded-xl bg-[#070B14] border border-slate-800 text-xs font-mono text-emerald-200 overflow-x-auto leading-relaxed">
                {JSON.stringify(activeExecution.output, null, 2)}
              </pre>
            </div>
          </div>
          <ul className="mt-4 pt-4 border-t border-slate-800 space-y-1.5 text-xs text-slate-300 list-disc pl-5">
            {activeExecution.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </SectionPanel>
      )}

      <SectionPanel
        title="Agent 4 · Transparent Priority Risk Formula Verifier"
        subtitle="Risk Score = 0.40 × Human Safety + 0.30 × Infrastructure Damage + 0.20 × Accessibility Risk + 0.10 × Population Exposure"
        action={<SeverityLabel severity={simulatedScore.severity} />}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {(
              [
                { key: 'humanSafetyRisk', label: 'Human Safety Risk (40%)' },
                { key: 'infrastructureDamage', label: 'Infrastructure Damage (30%)' },
                { key: 'accessibilityRisk', label: 'Accessibility Risk (20%)' },
                { key: 'populationExposure', label: 'Population Exposure (10%)' },
              ] as const
            ).map((field) => (
              <div
                key={field.key}
                className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800 space-y-2"
              >
                <div className="flex items-center justify-between text-xs">
                  <label
                    htmlFor={`sim-${field.key}`}
                    className="font-medium text-slate-200 flex items-center gap-1.5"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                    <span>{field.label}</span>
                  </label>
                  <span className="font-mono tabular-nums text-sky-300">
                    {simInputs[field.key]} / 100
                  </span>
                </div>
                <input
                  id={`sim-${field.key}`}
                  type="range"
                  min={0}
                  max={100}
                  value={simInputs[field.key]}
                  onChange={(e) =>
                    setSimInputs((prev) => ({
                      ...prev,
                      [field.key]: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-sky-500"
                />
                <div className="text-[11px] font-mono tabular-nums text-slate-400">
                  Weighted contribution: +
                  {simulatedScore.weightedContributions[field.key].toFixed(2)}
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-4 p-6 rounded-xl bg-[#090E1A] border border-slate-800 text-center space-y-2">
            <span className="text-xs font-medium text-slate-400">
              Computed Composite Risk Score
            </span>
            <div className="text-4xl font-bold font-mono tabular-nums text-slate-100">
              {simulatedScore.totalRiskScore.toFixed(1)}
            </div>
            <div className="text-xs text-slate-400">Normalized 0–100 Scale</div>
          </div>
        </div>
      </SectionPanel>
    </div>
  );
}
