import { CheckCircle2, Compass, Download, FileSpreadsheet, FileType } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { SectionPanel } from '../components/ui/SectionPanel';
import { NoticeBanner } from '../components/ui/States';
import { PROBLEM_ALIGNMENT_MATRIX } from '../data/demoData';
import {
  DetectionRecord,
  IncidentRecord,
  PositionalAccuracySample,
} from '../types/disaster';
import {
  generateDetectionsCsv,
  generateDetectionsGeoJson,
  triggerTextDownload,
} from '../utils/exportUtils';
import { evaluatePositionalAccuracy, validateCoordinates } from '../utils/validation';

interface ExportsAndEvalViewProps {
  incidents: IncidentRecord[];
  detections: DetectionRecord[];
  initialSamples: PositionalAccuracySample[];
}

export function ExportsAndEvalView({
  incidents,
  detections,
  initialSamples,
}: ExportsAndEvalViewProps) {
  const [samples, setSamples] = useState<PositionalAccuracySample[]>(initialSamples);
  useEffect(() => {
    setSamples(initialSamples);
  }, [initialSamples]);
  const [sampleLabel, setSampleLabel] = useState('');
  const [estLat, setEstLat] = useState('');
  const [estLng, setEstLng] = useState('');
  const [gtLat, setGtLat] = useState('');
  const [gtLng, setGtLng] = useState('');
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [downloadFeedback, setDownloadFeedback] = useState<string | null>(null);

  const incidentsById = useMemo(
    () =>
      incidents.reduce<Record<string, IncidentRecord>>((acc, item) => {
        acc[item.incidentId] = item;
        return acc;
      }, {}),
    [incidents]
  );

  const csvContent = useMemo(
    () => generateDetectionsCsv(detections, incidentsById),
    [detections, incidentsById]
  );

  const geoJsonObject = useMemo(
    () => generateDetectionsGeoJson(detections, incidentsById),
    [detections, incidentsById]
  );

  const geoJsonString = useMemo(
    () => JSON.stringify(geoJsonObject, null, 2),
    [geoJsonObject]
  );

  const accuracySummary = useMemo(
    () => evaluatePositionalAccuracy(samples),
    [samples]
  );

  const handleDownloadCsv = () => {
    triggerTextDownload(csvContent, 'resqai_detections.csv', 'text/csv;charset=utf-8;');
    setDownloadFeedback('CSV export downloaded (formula-injection protected).');
    setTimeout(() => setDownloadFeedback(null), 3500);
  };

  const handleDownloadGeoJson = () => {
    triggerTextDownload(
      geoJsonString,
      'resqai_detections.geojson',
      'application/geo+json;charset=utf-8;'
    );
    setDownloadFeedback('Valid RFC-7946 GeoJSON FeatureCollection downloaded.');
    setTimeout(() => setDownloadFeedback(null), 3500);
  };

  const handleAddSample = (e: FormEvent) => {
    e.preventDefault();
    setSampleError(null);
    if (!sampleLabel.trim()) {
      setSampleError('Enter a checkpoint label.');
      return;
    }
    const estCheck = validateCoordinates(estLat, estLng);
    const gtCheck = validateCoordinates(gtLat, gtLng);
    if (!estCheck.valid || !estCheck.coordinates) {
      setSampleError(estCheck.error ?? 'Valid estimated coordinates required.');
      return;
    }
    if (!gtCheck.valid || !gtCheck.coordinates) {
      setSampleError(gtCheck.error ?? 'Valid ground-truth coordinates required.');
      return;
    }

    setSamples((prev) => [
      ...prev,
      {
        sampleId: `GCP-${String(prev.length + 1).padStart(2, '0')}`,
        label: sampleLabel.trim(),
        estimated: estCheck.coordinates!,
        groundTruth: gtCheck.coordinates!,
        source: 'manual_pin',
      },
    ]);
    setSampleLabel('');
    setEstLat('');
    setEstLng('');
    setGtLat('');
    setGtLng('');
  };

  return (
    <div className="space-y-6">
      {downloadFeedback && (
        <NoticeBanner variant="success" title="Export Complete" message={downloadFeedback} />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionPanel
          title="CSV Detection Export"
          subtitle={`${detections.length} detection rows with bounding boxes, confidence, timestamps, and coordinate provenance`}
          action={
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download CSV</span>
            </button>
          }
        >
          <div className="flex items-center gap-2 text-xs text-slate-400 mb-2">
            <FileSpreadsheet className="w-4 h-4 text-sky-400" aria-hidden="true" />
            <span>RFC-4180 CSV Preview (first 8 lines)</span>
          </div>
          <pre className="p-3.5 rounded-xl bg-[#070B14] border border-slate-800 text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed">
            {csvContent.split('\n').slice(0, 8).join('\n')}
          </pre>
        </SectionPanel>

        <SectionPanel
          title="GeoJSON FeatureCollection Export"
          subtitle={`${geoJsonObject.metadata.totalFeatures} georeferenced features (${geoJsonObject.metadata.excludedUngeoreferencedCount} unlocated omitted)`}
          action={
            <button
              type="button"
              onClick={handleDownloadGeoJson}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download GeoJSON</span>
            </button>
          }
        >
          <div className="flex items-center gap-2 text-xs text-slate-400 mb-2">
            <FileType className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <span>RFC-7946 GeoJSON Preview</span>
          </div>
          <pre className="p-3.5 rounded-xl bg-[#070B14] border border-slate-800 text-[11px] font-mono text-emerald-200 overflow-x-auto leading-relaxed max-h-56">
            {geoJsonString.split('\n').slice(0, 26).join('\n')}
          </pre>
        </SectionPanel>
      </div>

      <SectionPanel
        title="Positional Accuracy Evaluation Framework"
        subtitle="Calculates real Haversine Mean Positional Error and RMSE against known ground-truth coordinates"
      >
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-5">
          <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800">
            <span className="text-xs text-slate-400">Ground Control Samples</span>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-100 mt-1">
              {accuracySummary.sampleCount}
            </div>
          </div>
          <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800">
            <span className="text-xs text-slate-400">Mean Positional Error</span>
            <div className="text-2xl font-bold font-mono tabular-nums text-sky-300 mt-1">
              {accuracySummary.meanErrorMeters.toFixed(2)} m
            </div>
          </div>
          <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800">
            <span className="text-xs text-slate-400">Horizontal RMSE</span>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-300 mt-1">
              {accuracySummary.rmseMeters.toFixed(2)} m
            </div>
          </div>
          <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800">
            <span className="text-xs text-slate-400">Max Observed Error</span>
            <div className="text-2xl font-bold font-mono tabular-nums text-amber-300 mt-1">
              {accuracySummary.maxErrorMeters.toFixed(2)} m
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                  <th className="py-2 pr-3">Checkpoint</th>
                  <th className="py-2 px-2">Estimated</th>
                  <th className="py-2 px-2">Ground Truth</th>
                  <th className="py-2 px-2">Source</th>
                  <th className="py-2 pl-2 text-right">Error (m)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                {accuracySummary.results.map((row) => (
                  <tr key={row.sampleId}>
                    <td className="py-2.5 pr-3 font-sans font-medium text-slate-100">
                      {row.sampleId} · {row.label}
                    </td>
                    <td className="py-2.5 px-2 text-slate-300">
                      {row.estimated.lat.toFixed(5)}, {row.estimated.lng.toFixed(5)}
                    </td>
                    <td className="py-2.5 px-2 text-slate-300">
                      {row.groundTruth.lat.toFixed(5)}, {row.groundTruth.lng.toFixed(5)}
                    </td>
                    <td className="py-2.5 px-2 font-sans text-slate-400">{row.source}</td>
                    <td className="py-2.5 pl-2 text-right font-semibold text-sky-300">
                      {row.errorMeters.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={handleAddSample}
            className="xl:col-span-5 p-4 rounded-xl bg-[#090E1A] border border-slate-800 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Compass className="w-4 h-4 text-sky-400" aria-hidden="true" />
              <span>Add Ground-Truth Evaluation Point</span>
            </div>
            <input
              type="text"
              value={sampleLabel}
              onChange={(e) => setSampleLabel(e.target.value)}
              placeholder="Checkpoint label (e.g., Canal Lock Gate)"
              aria-label="Checkpoint label"
              className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={estLat}
                onChange={(e) => setEstLat(e.target.value)}
                placeholder="Est. Lat (13.0070)"
                aria-label="Estimated latitude"
                className="bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500"
              />
              <input
                type="text"
                value={estLng}
                onChange={(e) => setEstLng(e.target.value)}
                placeholder="Est. Lng (80.2565)"
                aria-label="Estimated longitude"
                className="bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500"
              />
              <input
                type="text"
                value={gtLat}
                onChange={(e) => setGtLat(e.target.value)}
                placeholder="Truth Lat (13.00695)"
                aria-label="Ground truth latitude"
                className="bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500"
              />
              <input
                type="text"
                value={gtLng}
                onChange={(e) => setGtLng(e.target.value)}
                placeholder="Truth Lng (80.25645)"
                aria-label="Ground truth longitude"
                className="bg-[#0F172A] border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500"
              />
            </div>
            {sampleError && <p className="text-xs text-red-300">{sampleError}</p>}
            <button
              type="submit"
              className="w-full px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100"
            >
              Compute &amp; Append Checkpoint
            </button>
          </form>
        </div>
      </SectionPanel>

      <SectionPanel
        title="Problem Statement Alignment Matrix"
        subtitle="Traceability across all 12 core disaster intelligence capabilities"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                <th className="py-2 pr-3">#</th>
                <th className="py-2 px-3">Capability</th>
                <th className="py-2 px-3">Module</th>
                <th className="py-2 px-3">Phase 1 Status</th>
                <th className="py-2 pl-3">Verification Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {PROBLEM_ALIGNMENT_MATRIX.map((row) => (
                <tr key={row.id}>
                  <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-400">
                    {row.id}
                  </td>
                  <td className="py-2.5 px-3 font-semibold text-slate-100">
                    {row.capability}
                  </td>
                  <td className="py-2.5 px-3 text-slate-300">{row.moduleLocation}</td>
                  <td className="py-2.5 px-3">
                    <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {row.implementationStatus === 'implemented_demo_and_schema'
                          ? 'Active (Phase 1)'
                          : 'UI Ready · API Next Phase'}
                      </span>
                    </span>
                  </td>
                  <td className="py-2.5 pl-3 text-slate-400">{row.verificationNotes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionPanel>
    </div>
  );
}
