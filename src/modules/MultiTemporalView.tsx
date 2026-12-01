import { GitCompareArrows, Loader2, Sparkles } from 'lucide-react';
import { ChangeEvent, useState } from 'react';
import { SectionPanel } from '../components/ui/SectionPanel';
import { DataOriginText } from '../components/ui/SeverityLabel';
import { EmptyState, NoticeBanner } from '../components/ui/States';
import { ObjectClass, TemporalComparisonResult } from '../types/disaster';
import {
  apiUrl,
  getOptionalOperatorHeaders,
  parseApiJson,
} from '../utils/apiClient';
import { prepareDisasterImageForUpload } from '../utils/imageOptimizer';
import { validateDisasterMediaFile } from '../utils/validation';

interface MultiTemporalViewProps {
  demoComparison: TemporalComparisonResult;
  demoModeEnabled: boolean;
}

export function MultiTemporalView({
  demoComparison,
  demoModeEnabled,
}: MultiTemporalViewProps) {
  const [sliderPercent, setSliderPercent] = useState(50);
  const [viewMode, setViewMode] = useState<'slider' | 'side_by_side'>('slider');
  const [customBeforeFile, setCustomBeforeFile] = useState<File | null>(null);
  const [customAfterFile, setCustomAfterFile] = useState<File | null>(null);
  const [customBeforeUrl, setCustomBeforeUrl] = useState<string | null>(null);
  const [customAfterUrl, setCustomAfterUrl] = useState<string | null>(null);
  const [liveResult, setLiveResult] = useState<TemporalComparisonResult | null>(null);
  const [isComparing, setIsComparing] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const beforeSrc = customBeforeUrl ?? demoComparison.beforeImageUrl;
  const afterSrc = customAfterUrl ?? demoComparison.afterImageUrl;
  const isUsingCustom = Boolean(customBeforeUrl || customAfterUrl);
  const activeComparison = liveResult ?? demoComparison;

  const handleImagePick = (
    e: ChangeEvent<HTMLInputElement>,
    slot: 'before' | 'after'
  ) => {
    setUploadNotice(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const validation = validateDisasterMediaFile(file);
    if (!validation.valid || validation.mediaKind !== 'image') {
      setUploadNotice(
        validation.error ?? 'Please select a valid JPEG, PNG, or WebP image.'
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (slot === 'before') {
          setCustomBeforeFile(file);
          setCustomBeforeUrl(reader.result);
        } else {
          setCustomAfterFile(file);
          setCustomAfterUrl(reader.result);
        }
        setLiveResult(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRunAiCompare = async () => {
    if (!customBeforeFile || !customAfterFile) {
      setUploadNotice('Please select both a Before and After image to run Gemini change analysis.');
      return;
    }
    setUploadNotice(null);
    setIsComparing(true);
    try {
      const [prepBefore, prepAfter] = await Promise.all([
        prepareDisasterImageForUpload(customBeforeFile),
        prepareDisasterImageForUpload(customAfterFile),
      ]);

      const formData = new FormData();
      formData.append('beforeImage', prepBefore.blob, prepBefore.filename);
      formData.append('afterImage', prepAfter.blob, prepAfter.filename);
      formData.append('title', 'Operator Multi-Temporal Comparison');
      formData.append('beforeTimestamp', new Date(customBeforeFile.lastModified).toISOString());
      formData.append('afterTimestamp', new Date(customAfterFile.lastModified).toISOString());

      const res = await fetch(apiUrl('/api/temporal-compare'), {
        method: 'POST',
        headers: {
          ...getOptionalOperatorHeaders(),
        },
        body: formData,
      });
      const parsed = await parseApiJson<TemporalComparisonResult>(res);
      if (!res.ok || !parsed.data?.comparisonId) {
        throw new Error(parsed.error || `Temporal comparison failed (HTTP ${res.status}).`);
      }
      setLiveResult(parsed.data);
    } catch (err) {
      setUploadNotice(
        err instanceof Error ? err.message : 'Unable to analyze temporal imagery.'
      );
    } finally {
      setIsComparing(false);
    }
  };

  const objectClasses: ObjectClass[] = ['Building', 'Road', 'Vehicle', 'Debris', 'Boat'];

  return (
    <div className="space-y-6">
      <NoticeBanner
        variant="warning"
        title="Analytical Scope Notice"
        message={activeComparison.disclaimer}
      />

      <SectionPanel
        title={isUsingCustom ? activeComparison.title : demoModeEnabled ? demoComparison.title : 'Multi-Temporal Before / After Imagery Comparison'}
        subtitle={
          liveResult
            ? `Live Gemini Change Analysis · ${new Date(liveResult.beforeTimestamp).toLocaleDateString()} vs ${new Date(
                liveResult.afterTimestamp
              ).toLocaleDateString()}`
            : isUsingCustom
            ? 'Operator-loaded imagery pair — click Run Gemini Change Analysis'
            : demoModeEnabled
            ? `Before: ${new Date(demoComparison.beforeTimestamp).toLocaleString()} · After: ${new Date(
                demoComparison.afterTimestamp
              ).toLocaleString()} · Demo Sample Data`
            : 'Upload a Before baseline image and an After disaster image to run Gemini visual change analysis'
        }
        action={
          <div className="flex items-center gap-3">
            <DataOriginText origin={liveResult ? 'real_ai' : isUsingCustom ? 'manual_entry' : 'demo_sample'} />
            <div className="flex items-center gap-1 p-1 bg-[#090E1A] border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('slider')}
                className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
                  viewMode === 'slider'
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Split Slider
              </button>
              <button
                type="button"
                onClick={() => setViewMode('side_by_side')}
                className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
                  viewMode === 'side_by_side'
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Side by Side
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-700 bg-[#090E1A] hover:bg-slate-800 cursor-pointer text-slate-200">
              <span>{customBeforeFile ? `Before: ${customBeforeFile.name}` : 'Load Before Image'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => handleImagePick(e, 'before')}
                className="sr-only"
              />
            </label>
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-700 bg-[#090E1A] hover:bg-slate-800 cursor-pointer text-slate-200">
              <span>{customAfterFile ? `After: ${customAfterFile.name}` : 'Load After Image'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => handleImagePick(e, 'after')}
                className="sr-only"
              />
            </label>
            {customBeforeFile && customAfterFile && (
              <button
                type="button"
                onClick={handleRunAiCompare}
                disabled={isComparing}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold"
              >
                {isComparing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Comparing...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Run Gemini Change Analysis</span>
                  </>
                )}
              </button>
            )}
            {isUsingCustom && (
              <button
                type="button"
                onClick={() => {
                  setCustomBeforeFile(null);
                  setCustomAfterFile(null);
                  setCustomBeforeUrl(null);
                  setCustomAfterUrl(null);
                  setLiveResult(null);
                }}
                className="text-sky-400 hover:text-sky-300 font-medium"
              >
                Restore Demo Pair
              </button>
            )}
          </div>

          {uploadNotice && (
            <NoticeBanner variant="error" title="Comparison Error" message={uploadNotice} />
          )}

          {!demoModeEnabled && !customBeforeUrl && !customAfterUrl ? (
            <EmptyState
              Icon={GitCompareArrows}
              title="No Real Before / After Imagery Loaded"
              description="Demo imagery is hidden in Live / Imported Data mode. Use Load Before Image and Load After Image above to run Gemini multi-temporal comparison, or toggle Demo Mode in the header."
            />
          ) : viewMode === 'slider' ? (
            <div className="space-y-3">
              <div className="relative w-full max-w-4xl mx-auto overflow-hidden rounded-xl border border-slate-800 bg-[#070B14] aspect-[4/3]">
                <img
                  src={afterSrc}
                  alt="Post-disaster satellite imagery"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover select-none"
                />
                <div
                  style={{ clipPath: `inset(0 ${100 - sliderPercent}% 0 0)` }}
                  className="absolute inset-0"
                >
                  <img
                    src={beforeSrc}
                    alt="Pre-disaster baseline satellite imagery"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover select-none"
                  />
                </div>
                <div
                  style={{ left: `${sliderPercent}%` }}
                  className="absolute top-0 bottom-0 w-0.5 bg-sky-400 pointer-events-none"
                />
                <span className="absolute top-3 left-3 px-2 py-1 rounded bg-[#090E1A]/85 border border-slate-700 text-[11px] font-medium text-slate-100">
                  Before Baseline
                </span>
                <span className="absolute top-3 right-3 px-2 py-1 rounded bg-[#090E1A]/85 border border-slate-700 text-[11px] font-medium text-amber-200">
                  After Disaster
                </span>
              </div>

              <div className="max-w-4xl mx-auto flex items-center gap-3">
                <label
                  htmlFor="temporal-split-range"
                  className="text-xs text-slate-300 whitespace-nowrap"
                >
                  Comparison Wipe:
                </label>
                <input
                  id="temporal-split-range"
                  type="range"
                  min={0}
                  max={100}
                  value={sliderPercent}
                  onChange={(e) => setSliderPercent(Number(e.target.value))}
                  className="w-full accent-sky-500"
                />
                <span className="text-xs font-mono tabular-nums text-slate-300 w-10 text-right">
                  {sliderPercent}%
                </span>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl overflow-hidden border border-slate-800 bg-[#070B14]">
                <div className="px-3 py-2 border-b border-slate-800 text-xs font-medium text-slate-200">
                  Before Baseline
                </div>
                <img
                  src={beforeSrc}
                  alt="Pre-disaster baseline imagery"
                  referrerPolicy="no-referrer"
                  className="w-full h-72 object-cover"
                />
              </div>
              <div className="rounded-xl overflow-hidden border border-slate-800 bg-[#070B14]">
                <div className="px-3 py-2 border-b border-slate-800 text-xs font-medium text-amber-200">
                  After Disaster
                </div>
                <img
                  src={afterSrc}
                  alt="Post-disaster imagery"
                  referrerPolicy="no-referrer"
                  className="w-full h-72 object-cover"
                />
              </div>
            </div>
          )}
        </div>
      </SectionPanel>

      {((demoModeEnabled && !isUsingCustom) || liveResult) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {!liveResult && (
            <SectionPanel
              title="Object Detection Count Delta"
              subtitle="Comparison between baseline and post-overflow frames"
              className="lg:col-span-5"
            >
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                    <th className="py-2 pr-3">Object Class</th>
                    <th className="py-2 px-2 text-right">Before</th>
                    <th className="py-2 px-2 text-right">After</th>
                    <th className="py-2 pl-2 text-right">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                  {objectClasses.map((cls) => {
                    const before = demoComparison.beforeCounts[cls];
                    const after = demoComparison.afterCounts[cls];
                    const delta = after - before;
                    return (
                      <tr key={cls}>
                        <td className="py-2.5 pr-3 font-sans font-medium text-slate-100">
                          {cls}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-300">{before}</td>
                        <td className="py-2.5 px-2 text-right text-slate-300">{after}</td>
                        <td
                          className={`py-2.5 pl-2 text-right font-semibold ${
                            delta > 0
                              ? 'text-orange-300'
                              : delta < 0
                              ? 'text-sky-300'
                              : 'text-slate-400'
                          }`}
                        >
                          {delta > 0 ? `+${delta}` : delta}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </SectionPanel>
          )}

          <SectionPanel
            title="Visible Changes & Uncertainty Notes"
            subtitle="Newly affected areas and comparability caveats"
            className={liveResult ? 'lg:col-span-12' : 'lg:col-span-7'}
          >
            <div className="space-y-4 text-xs">
              <div>
                <h3 className="font-semibold text-slate-200 mb-1.5">
                  Observed Visual Changes
                </h3>
                <ul className="space-y-1 text-slate-300 list-disc pl-4">
                  {activeComparison.visibleChanges.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="font-semibold text-slate-200 mb-1.5">
                  Newly Affected Areas
                </h3>
                <ul className="space-y-1 text-slate-300 list-disc pl-4">
                  {activeComparison.newlyAffectedAreas.map((area) => (
                    <li key={area}>{area}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="font-semibold text-amber-300 mb-1.5">
                  Imagery Comparability Uncertainties
                </h3>
                <ul className="space-y-1 text-slate-300 list-disc pl-4">
                  {activeComparison.uncertainties.map((unc) => (
                    <li key={unc}>{unc}</li>
                  ))}
                </ul>
              </div>
            </div>
          </SectionPanel>
        </div>
      )}
    </div>
  );
}
