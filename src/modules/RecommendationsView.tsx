import { CheckCircle2, ClipboardCheck, PauseCircle, Send, ShieldCheck } from 'lucide-react';
import { SectionPanel } from '../components/ui/SectionPanel';
import { ApprovalStatusLabel, SeverityLabel } from '../components/ui/SeverityLabel';
import { EmptyState, NoticeBanner } from '../components/ui/States';
import {
  ApprovalStatus,
  FacilityInfo,
  IncidentRecord,
  PriorityScoreBreakdown,
  ResponseRecommendation,
} from '../types/disaster';

interface RecommendationsViewProps {
  incidents: IncidentRecord[];
  recommendations: ResponseRecommendation[];
  priorityZones: PriorityScoreBreakdown[];
  facilities: FacilityInfo[];
  onUpdateApproval: (recommendationId: string, status: ApprovalStatus) => void;
}

export function RecommendationsView({
  incidents,
  recommendations,
  priorityZones,
  facilities,
  onUpdateApproval,
}: RecommendationsViewProps) {
  return (
    <div className="space-y-6">
      <NoticeBanner
        variant="info"
        title="Human-in-the-Loop Dispatch Gate"
        message="All AI-generated emergency response recommendations require explicit operator approval before dispatch status can be confirmed."
      />

      <div className="space-y-4">
        {recommendations.length === 0 ? (
          <EmptyState
            Icon={ClipboardCheck}
            title="No Emergency Recommendations Generated Yet"
            description="Analyze disaster imagery in Image & Video Analysis to generate prioritized rescue recommendations requiring human commander approval."
          />
        ) : (
          recommendations.map((rec) => {
            const incident = incidents.find((i) => i.incidentId === rec.incidentId);
            return (
            <SectionPanel
              key={rec.recommendationId}
              title={`Priority #${rec.priorityRank} · ${rec.recommendedAction}`}
              subtitle={`${rec.recommendationId} · ${incident?.incidentName ?? rec.incidentId} · Target: ${rec.targetZone}`}
              action={
                <div className="flex items-center gap-2">
                  <SeverityLabel severity={rec.priority} />
                  <ApprovalStatusLabel status={rec.approvalStatus} />
                </div>
              }
            >
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-8 space-y-3 text-xs">
                  <div>
                    <h3 className="font-semibold text-slate-200 mb-1">
                      Operational Rationale
                    </h3>
                    <p className="text-slate-300 leading-relaxed">{rec.reason}</p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                    <div>
                      <h4 className="font-semibold text-slate-200 mb-1.5">
                        Supporting Agent Evidence
                      </h4>
                      <ul className="space-y-1 text-slate-300 list-disc pl-4">
                        {rec.supportingEvidence.map((ev) => (
                          <li key={ev}>{ev}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h4 className="font-semibold text-slate-200 mb-1.5">
                        Recommended Resources ({rec.teamType})
                      </h4>
                      <ul className="space-y-1 text-slate-300 list-disc pl-4">
                        {rec.resources.map((res) => (
                          <li key={res}>{res}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <p className="text-[11px] text-amber-300 pt-1">
                    Confidence &amp; Uncertainty: {rec.uncertaintyNote}
                  </p>
                </div>

                <div className="lg:col-span-4 flex flex-col justify-between p-4 rounded-xl bg-[#090E1A] border border-slate-800 space-y-4">
                  <div className="space-y-1 text-xs">
                    <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-sky-400" aria-hidden="true" />
                      <span>Commander Authorization</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {rec.reviewedBy
                        ? `Reviewed by ${rec.reviewedBy} at ${new Date(
                            rec.reviewedAt!
                          ).toLocaleTimeString()}`
                        : 'Awaiting human verification prior to unit dispatch.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateApproval(rec.recommendationId, 'approved')}
                      disabled={rec.approvalStatus === 'approved' || rec.approvalStatus === 'dispatched'}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateApproval(rec.recommendationId, 'held')}
                      disabled={rec.approvalStatus === 'held'}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 disabled:opacity-40 text-slate-200 text-xs font-medium whitespace-nowrap"
                    >
                      <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Hold</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateApproval(rec.recommendationId, 'dispatched')}
                      disabled={rec.approvalStatus !== 'approved'}
                      title={
                        rec.approvalStatus !== 'approved'
                          ? 'Approve recommendation before marking dispatched'
                          : 'Mark unit dispatched'
                      }
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Confirm Unit Dispatch</span>
                    </button>
                  </div>
                </div>
              </div>
            </SectionPanel>
            );
          })
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionPanel
          title="Zone Priority Ranking Breakdown"
          subtitle="Weighted inputs across all assessed disaster sectors"
        >
          {priorityZones.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">
              No priority zones scored yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                    <th className="py-2 pr-3">Rank &amp; Zone</th>
                    <th className="py-2 px-2 text-right">Human</th>
                    <th className="py-2 px-2 text-right">Infra</th>
                    <th className="py-2 px-2 text-right">Access</th>
                    <th className="py-2 px-2 text-right">Pop</th>
                    <th className="py-2 pl-2 text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                  {priorityZones.map((z) => (
                    <tr key={z.zoneId}>
                      <td className="py-2.5 pr-3 font-sans font-medium text-slate-100">
                        #{z.priorityRank} · {z.zoneName}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-300">
                        {z.inputs.humanSafetyRisk}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-300">
                        {z.inputs.infrastructureDamage}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-300">
                        {z.inputs.accessibilityRisk}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-300">
                        {z.inputs.populationExposure}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-semibold text-sky-300">
                        {z.totalRiskScore.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionPanel>

        <SectionPanel
          title="Nearby Emergency Facilities"
          subtitle="Imported hospitals, relief shelters, and fire stations referenced in plan"
        >
          {facilities.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">
              No emergency facility dataset imported yet. Upload Chennai hospitals, fire stations,
              or relief shelters in Chennai Flood Data to list nearby facilities here.
            </p>
          ) : (
            <div className="space-y-2.5">
              {facilities.map((fac) => (
                <div
                  key={fac.facilityId}
                  className="flex items-center justify-between gap-3 py-2 border-b border-slate-800/70 last:border-b-0 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-100 truncate">{fac.name}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {fac.type.replace('_', ' ')} · {fac.statusNote}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-emerald-300 whitespace-nowrap">
                    {fac.distanceKm.toFixed(1)} km
                  </span>
                </div>
              ))}
            </div>
          )}
        </SectionPanel>
      </div>
    </div>
  );
}
