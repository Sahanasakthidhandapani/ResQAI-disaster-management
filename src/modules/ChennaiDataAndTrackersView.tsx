import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Database,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileUp,
  Info,
  MapPin,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { SectionPanel } from '../components/ui/SectionPanel';
import { EmptyState, NoticeBanner } from '../components/ui/States';
import { CHENNAI_PORTAL_CATALOG } from '../data/chennaiData';
import {
  ChennaiPortalSource,
  CsvColumnMapping,
  DataFreshnessStatus,
  DatasetValidationSummary,
  GeoCoordinate,
  ImportedDatasetRecord,
  ImportedFloodFeature,
  ImportedLayerType,
  LocationProviderCapability,
  NavSectionId,
} from '../types/disaster';
import { apiUrl, getOptionalOperatorHeaders } from '../utils/apiClient';
import { formatFreshnessLabel } from '../utils/mapFiltering';

interface ChennaiDataAndTrackersViewProps {
  datasets: ImportedDatasetRecord[];
  onDatasetImported: (dataset: ImportedDatasetRecord) => void;
  onDatasetDeleted: (datasetId: string) => void;
  locationProviders: LocationProviderCapability[];
  onNavigate: (section: NavSectionId) => void;
  demoModeEnabled: boolean;
}

interface PreviewResponsePayload {
  format: 'csv' | 'geojson' | 'kml';
  headers: string[];
  suggestedMapping: CsvColumnMapping | null;
  sampleRows: Array<Record<string, string | number | boolean | null>>;
  validationSummary: DatasetValidationSummary;
  previewFeatures: ImportedFloodFeature[];
  error?: string;
}

const LAYER_TYPE_LABELS: Record<ImportedLayerType | 'auto', string> = {
  auto: 'Auto-classify per feature (Recommended)',
  flood_location: 'Flood-Prone Locations & Hotspots',
  road: 'Roads & Transport Corridors',
  waterbody: 'Waterbodies, Rivers & Canals',
  emergency_facility: 'Emergency Facilities (Hospitals, Fire, Shelters)',
};

export function ChennaiDataAndTrackersView({
  datasets,
  onDatasetImported,
  onDatasetDeleted,
  locationProviders,
  onNavigate,
  demoModeEnabled,
}: ChennaiDataAndTrackersViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [datasetName, setDatasetName] = useState('');
  const [sourcePortal, setSourcePortal] = useState<ChennaiPortalSource>('opencity_chennai');
  const [format, setFormat] = useState<'csv' | 'geojson' | 'kml'>('csv');
  const [defaultLayerType, setDefaultLayerType] = useState<ImportedLayerType | 'auto'>('auto');
  const [collectionDate, setCollectionDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [dataStatus, setDataStatus] = useState<DataFreshnessStatus>('imported');
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawContent, setRawContent] = useState('');

  // Column mapping state (for CSV)
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [columnMapping, setColumnMapping] = useState<CsvColumnMapping>({
    latColumn: '',
    lngColumn: '',
  });

  // Preview & validation state
  const [previewData, setPreviewData] = useState<PreviewResponsePayload | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [importing, setImporting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  const runPreview = async (opts: {
    file: File | null;
    raw: string;
    fmt: 'csv' | 'geojson' | 'kml';
    layerType: ImportedLayerType | 'auto';
    mapping?: CsvColumnMapping;
  }) => {
    if (!opts.file && !opts.raw.trim()) {
      setPreviewData(null);
      setCsvHeaders([]);
      setPreviewError(null);
      return;
    }

    setPreviewLoading(true);
    setPreviewError(null);
    try {
      let res: Response;
      if (opts.file) {
        const fd = new FormData();
        fd.append('datasetFile', opts.file);
        fd.append('format', opts.fmt);
        fd.append('defaultLayerType', opts.layerType);
        if (opts.mapping?.latColumn && opts.mapping?.lngColumn) {
          fd.append('columnMapping', JSON.stringify(opts.mapping));
        }
        res = await fetch(apiUrl('/api/datasets/preview'), {
          method: 'POST',
          headers: { ...getOptionalOperatorHeaders() },
          body: fd,
        });
      } else {
        res = await fetch(apiUrl('/api/datasets/preview'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getOptionalOperatorHeaders(),
          },
          body: JSON.stringify({
            format: opts.fmt,
            defaultLayerType: opts.layerType,
            columnMapping:
              opts.mapping?.latColumn && opts.mapping?.lngColumn
                ? opts.mapping
                : undefined,
            rawContent: opts.raw,
          }),
        });
      }

      const contentType = res.headers.get('content-type') || '';
      const rawPayload: unknown = contentType.includes('application/json')
        ? await res.json().catch(() => null)
        : await res.text().then((txt) => {
            try {
              return JSON.parse(txt) as unknown;
            } catch {
              return null;
            }
          });
      const payload = (rawPayload && typeof rawPayload === 'object'
        ? rawPayload
        : {}) as Partial<PreviewResponsePayload>;

      if (!res.ok) {
        setPreviewData(null);
        // Extract headers manually if CSV lat/lng columns were not auto-detected so user can still map them
        if (opts.fmt === 'csv') {
          const text = opts.file ? await opts.file.text() : opts.raw;
          const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/)[0] ?? '';
          const delim = firstLine.includes('\t')
            ? '\t'
            : firstLine.split(';').length > firstLine.split(',').length
            ? ';'
            : ',';
          const parsedHeaders = firstLine
            .split(delim)
            .map((h) => h.replace(/^"|"$/g, '').trim())
            .filter(Boolean);
          if (parsedHeaders.length > 0) {
            setCsvHeaders(parsedHeaders);
          }
        }
        throw new Error(payload.error || `Preview failed (HTTP ${res.status}).`);
      }

      if (
        !payload.validationSummary ||
        typeof payload.validationSummary.validCount !== 'number'
      ) {
        setPreviewData(null);
        throw new Error(
          payload.error || 'Server returned an incomplete dataset preview response. Please retry.'
        );
      }

      const normalizedPreview: PreviewResponsePayload = {
        format: payload.format ?? opts.fmt,
        headers: Array.isArray(payload.headers) ? payload.headers : [],
        suggestedMapping: payload.suggestedMapping ?? null,
        sampleRows: Array.isArray(payload.sampleRows) ? payload.sampleRows : [],
        validationSummary: {
          totalRecords: payload.validationSummary.totalRecords ?? 0,
          validCount: payload.validationSummary.validCount ?? 0,
          invalidCount: payload.validationSummary.invalidCount ?? 0,
          outsideChennaiCount: payload.validationSummary.outsideChennaiCount ?? 0,
          errors: Array.isArray(payload.validationSummary.errors)
            ? payload.validationSummary.errors
            : [],
        },
        previewFeatures: Array.isArray(payload.previewFeatures)
          ? payload.previewFeatures
          : [],
      };

      setPreviewData(normalizedPreview);
      if (normalizedPreview.headers.length > 0) {
        setCsvHeaders(normalizedPreview.headers);
      }
      if (normalizedPreview.suggestedMapping && !opts.mapping?.latColumn) {
        setColumnMapping(normalizedPreview.suggestedMapping);
      }
    } catch (err) {
      setPreviewError(
        err instanceof Error ? err.message : 'Unable to preview uploaded dataset.'
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedFile && !rawContent.trim()) {
      setPreviewData(null);
      setPreviewError(null);
      return;
    }
    const timer = setTimeout(() => {
      void runPreview({
        file: selectedFile,
        raw: rawContent,
        fmt: format,
        layerType: defaultLayerType,
        mapping:
          format === 'csv' && columnMapping.latColumn && columnMapping.lngColumn
            ? columnMapping
            : undefined,
      });
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFile, rawContent, format, defaultLayerType]);

  const handleFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    setImportSuccess(null);
    setPreviewError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setImportError('Dataset file exceeds 25 MB limit.');
      return;
    }
    const lower = file.name.toLowerCase();
    let detectedFormat: 'csv' | 'geojson' | 'kml' = 'csv';
    if (lower.endsWith('.geojson') || lower.endsWith('.json')) {
      detectedFormat = 'geojson';
    } else if (lower.endsWith('.kml')) {
      detectedFormat = 'kml';
    } else if (lower.endsWith('.csv')) {
      detectedFormat = 'csv';
    } else {
      setImportError('Supported formats are .csv, .geojson/.json, and .kml only.');
      return;
    }
    setFormat(detectedFormat);
    setSelectedFile(file);
    setRawContent('');
    setPreviewData(null);
    setCsvHeaders([]);
    setColumnMapping({ latColumn: '', lngColumn: '' });
    if (!datasetName) {
      setDatasetName(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleApplyMappingPreview = () => {
    void runPreview({
      file: selectedFile,
      raw: rawContent,
      fmt: format,
      layerType: defaultLayerType,
      mapping: format === 'csv' ? columnMapping : undefined,
    });
  };

  const handleImportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setImportError(null);
    setImportSuccess(null);

    if (!datasetName.trim()) {
      setImportError('Enter a descriptive dataset title.');
      return;
    }
    if (!selectedFile && !rawContent.trim()) {
      setImportError('Choose a CSV, GeoJSON, or KML file (or paste dataset content) first.');
      return;
    }
    if (
      format === 'csv' &&
      csvHeaders.length > 0 &&
      !previewData &&
      Boolean(previewError) &&
      (!columnMapping.latColumn || !columnMapping.lngColumn)
    ) {
      setImportError(
        'Map both Latitude and Longitude CSV columns in the CSV Column Mapping panel before importing.'
      );
      return;
    }

    setImporting(true);
    try {
      let res: Response;
      if (selectedFile) {
        const formData = new FormData();
        formData.append('datasetFile', selectedFile);
        formData.append('datasetName', datasetName.trim());
        formData.append('sourcePortal', sourcePortal);
        formData.append('format', format);
        formData.append('defaultLayerType', defaultLayerType);
        formData.append('collectionDate', collectionDate || new Date().toISOString().slice(0, 10));
        formData.append('dataStatus', dataStatus === 'demo_simulated' ? 'imported' : dataStatus);
        if (format === 'csv' && columnMapping.latColumn && columnMapping.lngColumn) {
          formData.append('columnMapping', JSON.stringify(columnMapping));
        }
        if (notes.trim()) formData.append('notes', notes.trim());
        res = await fetch(apiUrl('/api/datasets/import'), {
          method: 'POST',
          headers: { ...getOptionalOperatorHeaders() },
          body: formData,
        });
      } else {
        res = await fetch(apiUrl('/api/datasets/import'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getOptionalOperatorHeaders(),
          },
          body: JSON.stringify({
            datasetName: datasetName.trim(),
            sourcePortal,
            format,
            defaultLayerType,
            columnMapping:
              format === 'csv' && columnMapping.latColumn && columnMapping.lngColumn
                ? columnMapping
                : undefined,
            collectionDate: collectionDate || new Date().toISOString().slice(0, 10),
            dataStatus: dataStatus === 'demo_simulated' ? 'imported' : dataStatus,
            notes: notes.trim() || undefined,
            rawContent,
          }),
        });
      }

      const body = (await res.json().catch(() => ({}))) as Partial<ImportedDatasetRecord> & {
        error?: string;
        details?: string[];
      };
      if (!res.ok || !body.datasetId) {
        const detailText =
          Array.isArray(body.details) && body.details.length > 0
            ? ` (${body.details.join('; ')})`
            : '';
        throw new Error((body.error || `Import failed (HTTP ${res.status}).`) + detailText);
      }

      onDatasetImported(body as ImportedDatasetRecord);
      setImportSuccess(
        `Saved "${body.datasetName}" to database (${body.recordCount} valid WGS84 features imported, ${
          body.validationSummary?.invalidCount ?? 0
        } invalid skipped).`
      );
      setDatasetName('');
      setSelectedFile(null);
      setRawContent('');
      setNotes('');
      setPreviewData(null);
      setCsvHeaders([]);
      setColumnMapping({ latColumn: '', lngColumn: '' });
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to import dataset.');
    } finally {
      setImporting(false);
    }
  };

  const handleDeleteDataset = async (datasetId: string) => {
    setDeletingId(datasetId);
    try {
      const res = await fetch(apiUrl(`/api/datasets/${encodeURIComponent(datasetId)}`), {
        method: 'DELETE',
        headers: { ...getOptionalOperatorHeaders() },
      });
      if (res.ok) {
        onDatasetDeleted(datasetId);
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <NoticeBanner
        variant="info"
        title="Verified Chennai Data Integration Status"
        message="Direct unauthenticated live APIs are NOT exposed by TN Flood Monitor, ISRO Bhuvan FEWS, or Greater Chennai Corporation portals, and OpenCity Chennai blocks automated server requests via Cloudflare protection. Download genuine CSV, GeoJSON, or KML files from these portals and import them below with full column mapping and coordinate validation."
      />

      {/* 4 Official Chennai Portals Directory */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {(
          [
            'tn_flood_monitor',
            'opencity_chennai',
            'isro_bhuvan',
            'chennai_corporation',
          ] as ChennaiPortalSource[]
        ).map((key) => {
          const portal = CHENNAI_PORTAL_CATALOG[key];
          return (
            <div
              key={key}
              className="p-4 rounded-xl bg-[#0F172A] border border-slate-800 space-y-2 flex flex-col justify-between"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">{portal.label}</h3>
                  {portal.url && (
                    <a
                      href={portal.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  )}
                </div>
                <p className="text-[11px] font-mono text-amber-300">
                  Manual Download Required · {portal.supportedFormats}
                </p>
                <p className="text-xs text-slate-300 leading-relaxed">{portal.accessNote}</p>
              </div>
              <button
                type="button"
                onClick={() => setSourcePortal(key)}
                className={`mt-2 w-full px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                  sourcePortal === key
                    ? 'bg-sky-600/20 border-sky-500/60 text-sky-200'
                    : 'bg-[#090E1A] border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {sourcePortal === key ? 'Selected as Import Source' : 'Use as Import Source'}
              </button>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Manual GIS Dataset Import + Column Mapper + Preview */}
        <SectionPanel
          title="Import Chennai Data (CSV / GeoJSON / KML)"
          subtitle="Upload real Chennai files, map latitude/longitude columns, preview validation, and save to database"
          className="xl:col-span-6"
        >
          <form onSubmit={handleImportSubmit} className="space-y-3.5">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.geojson,.json,.kml"
                onChange={handleFilePick}
                className="sr-only"
                id="gis-dataset-file-input"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex flex-col items-center justify-center gap-1.5 px-4 py-4 rounded-xl border border-dashed border-slate-700 hover:border-sky-500/60 bg-[#090E1A] text-xs font-medium text-slate-200"
              >
                <FileUp className="w-5 h-5 text-sky-400" aria-hidden="true" />
                <span>
                  {selectedFile
                    ? `Selected: ${selectedFile.name} (${(selectedFile.size / 1024).toFixed(1)} KB)`
                    : 'Upload Chennai CSV, GeoJSON, or KML file (max 25 MB)'}
                </span>
                <span className="text-[11px] text-slate-400">
                  Supports flood locations, roads, waterbodies, rivers, hospitals, fire stations &amp; shelters
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="ds-name" className="block text-xs font-medium text-slate-300 mb-1">
                  Dataset Title
                </label>
                <input
                  id="ds-name"
                  type="text"
                  value={datasetName}
                  onChange={(e) => setDatasetName(e.target.value)}
                  placeholder="e.g., GCC Flood Shelters 2024"
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="ds-layer" className="block text-xs font-medium text-slate-300 mb-1">
                  Chennai Map Layer Category
                </label>
                <select
                  id="ds-layer"
                  value={defaultLayerType}
                  onChange={(e) =>
                    setDefaultLayerType(e.target.value as ImportedLayerType | 'auto')
                  }
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                >
                  {(Object.keys(LAYER_TYPE_LABELS) as Array<ImportedLayerType | 'auto'>).map(
                    (k) => (
                      <option key={k} value={k}>
                        {LAYER_TYPE_LABELS[k]}
                      </option>
                    )
                  )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="ds-portal" className="block text-xs font-medium text-slate-300 mb-1">
                  Source Portal
                </label>
                <select
                  id="ds-portal"
                  value={sourcePortal}
                  onChange={(e) => setSourcePortal(e.target.value as ChennaiPortalSource)}
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                >
                  <option value="opencity_chennai">OpenCity Chennai</option>
                  <option value="tn_flood_monitor">TN Flood Monitoring System</option>
                  <option value="isro_bhuvan">ISRO Bhuvan Flood Layer</option>
                  <option value="chennai_corporation">Greater Chennai Corporation (GCC)</option>
                  <option value="custom_upload">Custom GIS Upload</option>
                </select>
              </div>
              <div>
                <label htmlFor="ds-format" className="block text-xs font-medium text-slate-300 mb-1">
                  File Format
                </label>
                <select
                  id="ds-format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as 'csv' | 'geojson' | 'kml')}
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                >
                  <option value="csv">CSV (tabular lat/lng)</option>
                  <option value="geojson">GeoJSON (FeatureCollection)</option>
                  <option value="kml">KML (Placemarks)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="ds-date" className="block text-xs font-medium text-slate-300 mb-1">
                  Collection Date
                </label>
                <input
                  id="ds-date"
                  type="date"
                  value={collectionDate}
                  onChange={(e) => setCollectionDate(e.target.value)}
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="ds-status" className="block text-xs font-medium text-slate-300 mb-1">
                  Data Classification
                </label>
                <select
                  id="ds-status"
                  value={dataStatus}
                  onChange={(e) => setDataStatus(e.target.value as DataFreshnessStatus)}
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                >
                  <option value="imported">Imported Real Dataset</option>
                  <option value="historical">Historical Reference Dataset</option>
                  <option value="live">Verified Live Feed</option>
                </select>
              </div>
            </div>

            {!selectedFile && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="ds-raw" className="block text-xs font-medium text-slate-300">
                    Or Paste CSV / GeoJSON / KML Content
                  </label>
                  {rawContent.trim() && (
                    <button
                      type="button"
                      onClick={handleApplyMappingPreview}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-400 hover:text-sky-300"
                    >
                      <Eye className="w-3 h-3" aria-hidden="true" />
                      <span>Preview &amp; Validate</span>
                    </button>
                  )}
                </div>
                <textarea
                  id="ds-raw"
                  rows={4}
                  value={rawContent}
                  onChange={(e) => setRawContent(e.target.value)}
                  placeholder="Paste CSV rows, GeoJSON FeatureCollection, or KML Placemarks..."
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-[11px] font-mono text-slate-200"
                />
              </div>
            )}

            {/* CSV Column Mapping Controls */}
            {format === 'csv' && csvHeaders.length > 0 && (
              <div className="p-3.5 rounded-xl bg-[#090E1A] border border-sky-500/30 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-sky-200">
                    CSV Column Mapping ({csvHeaders.length} columns detected)
                  </span>
                  <button
                    type="button"
                    onClick={handleApplyMappingPreview}
                    className="px-2.5 py-1 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-[11px] font-semibold text-sky-200"
                  >
                    Re-validate Preview
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <label htmlFor="map-lat-col" className="block text-[11px] text-slate-400 mb-1">
                      Latitude Column *
                    </label>
                    <select
                      id="map-lat-col"
                      value={columnMapping.latColumn}
                      onChange={(e) =>
                        setColumnMapping((prev) => ({ ...prev, latColumn: e.target.value }))
                      }
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                    >
                      <option value="">-- Select Latitude column --</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="map-lng-col" className="block text-[11px] text-slate-400 mb-1">
                      Longitude Column *
                    </label>
                    <select
                      id="map-lng-col"
                      value={columnMapping.lngColumn}
                      onChange={(e) =>
                        setColumnMapping((prev) => ({ ...prev, lngColumn: e.target.value }))
                      }
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                    >
                      <option value="">-- Select Longitude column --</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="map-title-col" className="block text-[11px] text-slate-400 mb-1">
                      Name / Location Column
                    </label>
                    <select
                      id="map-title-col"
                      value={columnMapping.titleColumn ?? ''}
                      onChange={(e) =>
                        setColumnMapping((prev) => ({
                          ...prev,
                          titleColumn: e.target.value || undefined,
                        }))
                      }
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                    >
                      <option value="">(Auto-number if omitted)</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="map-cat-col" className="block text-[11px] text-slate-400 mb-1">
                      Category / Type Column
                    </label>
                    <select
                      id="map-cat-col"
                      value={columnMapping.categoryColumn ?? ''}
                      onChange={(e) =>
                        setColumnMapping((prev) => ({
                          ...prev,
                          categoryColumn: e.target.value || undefined,
                        }))
                      }
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                    >
                      <option value="">(Default category)</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="map-sev-col" className="block text-[11px] text-slate-400 mb-1">
                      Severity Column (Optional)
                    </label>
                    <select
                      id="map-sev-col"
                      value={columnMapping.severityColumn ?? ''}
                      onChange={(e) =>
                        setColumnMapping((prev) => ({
                          ...prev,
                          severityColumn: e.target.value || undefined,
                        }))
                      }
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                    >
                      <option value="">(None)</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="map-road-col" className="block text-[11px] text-slate-400 mb-1">
                      Road Accessibility Column (Optional)
                    </label>
                    <select
                      id="map-road-col"
                      value={columnMapping.roadAccessibilityColumn ?? ''}
                      onChange={(e) =>
                        setColumnMapping((prev) => ({
                          ...prev,
                          roadAccessibilityColumn: e.target.value || undefined,
                        }))
                      }
                      className="w-full bg-[#0F172A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                    >
                      <option value="">(Defaults to unknown)</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* Validation & Dataset Preview Table */}
            {previewLoading && (
              <p className="text-xs text-sky-300" role="status">
                Parsing dataset &amp; validating WGS84 coordinates...
              </p>
            )}
            {previewError && (
              <NoticeBanner variant="error" title="Validation Error" message={previewError} />
            )}
            {previewData?.validationSummary && (
              <div className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-100 flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                    <span>
                      Dataset Preview ({previewData.validationSummary.validCount ?? 0} valid /{' '}
                      {previewData.validationSummary.totalRecords ?? 0} total)
                    </span>
                  </span>
                  {(previewData.validationSummary.invalidCount ?? 0) > 0 && (
                    <span className="text-[11px] font-mono text-amber-300">
                      {previewData.validationSummary.invalidCount} invalid coordinate rows skipped
                    </span>
                  )}
                </div>

                {(previewData.validationSummary.outsideChennaiCount ?? 0) > 0 && (
                  <p className="text-[11px] text-amber-300 flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {previewData.validationSummary.outsideChennaiCount} feature(s) fall outside
                      the Greater Chennai Metro bounding box (12.65–13.45°N, 79.85–80.45°E). Verify
                      lat/lng column order before importing.
                    </span>
                  </p>
                )}

                {(previewData.validationSummary.errors?.length ?? 0) > 0 && (
                  <div className="text-[11px] text-red-300 space-y-0.5 max-h-20 overflow-y-auto">
                    {previewData.validationSummary.errors.slice(0, 4).map((err, i) => (
                      <div key={i}>
                        Row {err.row}: {err.reason}
                      </div>
                    ))}
                  </div>
                )}

                {(previewData.previewFeatures?.length ?? 0) > 0 && (
                  <div className="overflow-x-auto max-h-48">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-1.5 pr-2">Feature Name</th>
                          <th className="py-1.5 px-2">Map Layer</th>
                          <th className="py-1.5 px-2">Geometry</th>
                          <th className="py-1.5 pl-2 text-right">Coordinates</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {previewData.previewFeatures.slice(0, 6).map((feat) => {
                          const coord: GeoCoordinate | undefined = Array.isArray(feat.coordinates)
                            ? feat.coordinates[0]
                            : feat.coordinates;
                          return (
                            <tr key={feat.featureId}>
                              <td className="py-1.5 pr-2 text-slate-200 font-medium truncate max-w-[140px]">
                                {feat.title}
                              </td>
                              <td className="py-1.5 px-2 text-sky-300 capitalize">
                                {(feat.layerType ?? 'flood_location').replace('_', ' ')}
                              </td>
                              <td className="py-1.5 px-2 text-slate-400">{feat.geometryType}</td>
                              <td className="py-1.5 pl-2 text-right font-mono text-slate-300">
                                {coord ? `${coord.lat.toFixed(4)}, ${coord.lng.toFixed(4)}` : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {importError && <NoticeBanner variant="error" title="Import Error" message={importError} />}
            {importSuccess && (
              <NoticeBanner
                variant="success"
                title="Dataset Saved"
                message={importSuccess}
                action={
                  <button
                    type="button"
                    onClick={() => onNavigate('map')}
                    className="px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-500/40 text-xs font-semibold text-emerald-100 whitespace-nowrap"
                  >
                    View on Chennai Map
                  </button>
                }
              />
            )}

            <button
              type="submit"
              disabled={importing || (!selectedFile && !rawContent.trim())}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold"
            >
              <Database className="w-4 h-4" aria-hidden="true" />
              <span>
                {importing
                  ? 'Validating & Saving to Database...'
                  : 'Import & Save Dataset to Database'}
              </span>
            </button>
          </form>
        </SectionPanel>

        {/* Registered Datasets & Modular Location Providers */}
        <div className="xl:col-span-6 space-y-6">
          <SectionPanel
            title={
              demoModeEnabled
                ? 'Sample Reference Datasets (Demo Mode)'
                : 'Imported Chennai Datasets (Database)'
            }
            subtitle="Source portal, collection date, last updated time, and map layer classification"
          >
            {datasets.length === 0 ? (
              <EmptyState
                Icon={Database}
                title="No Real Chennai Datasets Imported Yet"
                description="ResQAI starts clean without fictional demo datasets. Upload a genuine Chennai CSV, GeoJSON, or KML file on the left from OpenCity Chennai, TN Flood Monitor, ISRO Bhuvan, or GCC to populate the Chennai map."
              />
            ) : (
              <div className="space-y-3">
                {datasets.map((ds) => {
                  const layerCounts = (ds.features ?? []).reduce<Record<string, number>>((acc, f) => {
                    const key = f.layerType ?? 'flood_location';
                    acc[key] = (acc[key] ?? 0) + 1;
                    return acc;
                  }, {});
                  return (
                    <div
                      key={ds.datasetId}
                      className="p-3.5 rounded-xl bg-[#090E1A] border border-slate-800 space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                            <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                            <span>{ds.datasetName}</span>
                          </h4>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {ds.sourceLabel} · {ds.format.toUpperCase()} · {ds.recordCount} features
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[11px] font-semibold ${
                              ds.dataStatus === 'live'
                                ? 'text-emerald-300'
                                : ds.dataStatus === 'historical'
                                ? 'text-amber-300'
                                : ds.dataStatus === 'demo_simulated'
                                ? 'text-amber-400'
                                : 'text-sky-300'
                            }`}
                          >
                            {formatFreshnessLabel(ds.dataStatus)}
                          </span>
                          {ds.dataStatus !== 'demo_simulated' && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteDataset(ds.datasetId)}
                              disabled={deletingId === ds.datasetId}
                              aria-label={`Delete dataset ${ds.datasetName}`}
                              className="p-1.5 rounded-lg border border-slate-800 hover:border-red-500/50 hover:bg-red-950/30 text-slate-400 hover:text-red-300"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono text-slate-400">
                        <span>Collected: {ds.collectionDate}</span>
                        <span>Updated: {new Date(ds.lastUpdated).toLocaleString()}</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Layers:{' '}
                        {Object.entries(layerCounts)
                          .map(([k, v]) => `${k.replace('_', ' ')} (${v})`)
                          .join(' · ')}
                      </div>
                      <p className="text-xs text-slate-300">{ds.notes}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionPanel>

          <SectionPanel
            title="Location & Georeferencing Architecture"
            subtitle="Active Chennai location methods and modular external-tracker status"
            action={
              <button
                type="button"
                onClick={() => onNavigate('map')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100 whitespace-nowrap"
              >
                <Compass className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <span>Open Chennai Map</span>
              </button>
            }
          >
            <div className="space-y-3">
              {locationProviders.map((provider) => (
                <div
                  key={provider.id}
                  className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                    provider.enabled
                      ? 'bg-[#090E1A] border-slate-800'
                      : 'bg-slate-900/40 border-slate-800/80 opacity-85'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-slate-100">
                      {provider.enabled ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <ShieldOff className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      )}
                      <span>{provider.name}</span>
                    </div>
                    <span
                      className={`text-[11px] font-mono font-semibold ${
                        provider.enabled ? 'text-emerald-300' : 'text-slate-400'
                      }`}
                    >
                      {provider.enabled
                        ? provider.requiresPermission
                          ? 'ENABLED · OPT-IN'
                          : 'ACTIVE'
                        : 'DISABLED'}
                    </span>
                  </div>
                  <p className="text-slate-300 leading-relaxed">{provider.statusMessage}</p>
                  {provider.supportedSources.length > 0 && (
                    <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
                      <MapPin className="w-3 h-3 text-sky-400 shrink-0" aria-hidden="true" />
                      <span>Sources: {provider.supportedSources.join(', ')}</span>
                    </div>
                  )}
                </div>
              ))}

              <div className="p-3 rounded-lg bg-sky-950/20 border border-sky-500/30 text-[11px] text-slate-300 flex items-start gap-2">
                <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Every incident stores latitude/longitude (only when available), explicit location
                  source, timestamp, georeferencing status, and positional accuracy only when
                  genuinely reported by EXIF or browser geolocation. Manual selections are never
                  labelled GPS-verified.
                </span>
              </div>
            </div>
          </SectionPanel>
        </div>
      </div>
    </div>
  );
}
