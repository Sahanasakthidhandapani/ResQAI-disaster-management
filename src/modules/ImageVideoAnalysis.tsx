import {
  Bot,
  Film,
  ImagePlus,
  Loader2,
  LocateFixed,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { ChangeEvent, FormEvent, useMemo, useRef, useState } from 'react';
import { SectionPanel } from '../components/ui/SectionPanel';
import { DataOriginText, SeverityLabel } from '../components/ui/SeverityLabel';
import { NoticeBanner } from '../components/ui/States';
import { AnnotatedImageViewer } from '../components/vision/AnnotatedImageViewer';
import { CHENNAI_PILOT_ZONES } from '../data/chennaiData';
import {
  AgentExecution,
  DamageAssessment,
  DetectionRecord,
  DisasterType,
  ImportedDatasetRecord,
  IncidentRecord,
  NavSectionId,
  PriorityScoreBreakdown,
  ResponseRecommendation,
} from '../types/disaster';
import {
  apiUrl,
  getOptionalOperatorHeaders,
  parseApiJson,
} from '../utils/apiClient';
import {
  extractBrowserExifGps,
  prepareDisasterImageForUpload,
} from '../utils/imageOptimizer';
import { validateCoordinates, validateDisasterMediaFile } from '../utils/validation';

export interface AnalysisBundleResponse {
  incident: IncidentRecord;
  detections: DetectionRecord[];
  damageAssessment: DamageAssessment;
  priorityBreakdown: PriorityScoreBreakdown;
  recommendations: ResponseRecommendation[];
  agentExecutions: AgentExecution[];
}

interface ImageVideoAnalysisProps {
  incidents: IncidentRecord[];
  selectedIncidentId: string;
  onSelectIncident: (incidentId: string) => void;
  detections: DetectionRecord[];
  damageAssessments: Record<string, DamageAssessment>;
  onAnalysisCompleted: (bundle: AnalysisBundleResponse) => void;
  onNavigate: (section: NavSectionId) => void;
  backendCapabilities: {
    geminiConfigured: boolean;
    cloudVisionConfigured: boolean;
  } | null;
  importedDatasets?: ImportedDatasetRecord[];
}

interface ExtractedFrame {
  timestampSeconds: number;
  dataUrl: string;
}

export function ImageVideoAnalysis({
  incidents,
  selectedIncidentId,
  onSelectIncident,
  detections,
  damageAssessments,
  onAnalysisCompleted,
  onNavigate,
  backendCapabilities,
  importedDatasets = [],
}: ImageVideoAnalysisProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [incidentName, setIncidentName] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [pilotZoneId, setPilotZoneId] = useState('velachery');
  const [disasterType, setDisasterType] = useState<DisasterType>('urban_flood');
  const [mediaType, setMediaType] = useState<'uav_image' | 'satellite_image' | 'uav_video'>(
    'uav_image'
  );
  const [coordinateSource, setCoordinateSource] = useState<
    | 'uav_telemetry'
    | 'drone_gps'
    | 'exif_gps'
    | 'imported_gis_dataset'
    | 'browser_geolocation'
    | 'manual_placement'
  >('uav_telemetry');
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [browserAccuracyMeters, setBrowserAccuracyMeters] = useState<number | null>(null);
  const [geoStatusMessage, setGeoStatusMessage] = useState<string | null>(null);
  const [geoErrorMessage, setGeoErrorMessage] = useState<string | null>(null);
  const [isLocatingBrowser, setIsLocatingBrowser] = useState(false);
  const [captureTime, setCaptureTime] = useState('2026-11-30T17:00');
  const [frameIntervalSec, setFrameIntervalSec] = useState(2);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [sanitizedFile, setSanitizedFile] = useState<string | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [extractedFrames, setExtractedFrames] = useState<ExtractedFrame[]>([]);
  const [isExtractingFrames, setIsExtractingFrames] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  const [selectedDetectionId, setSelectedDetectionId] = useState<string | null>(null);

  const importedPointOptions = useMemo(() => {
    return importedDatasets.flatMap((ds) =>
      ds.features
        .map((feat) => {
          const coord = Array.isArray(feat.coordinates)
            ? feat.coordinates[0]
            : feat.coordinates;
          if (!coord) return null;
          return {
            key: `${ds.datasetId}:${feat.featureId}`,
            label: `${feat.title} (${ds.sourceLabel})`,
            lat: coord.lat,
            lng: coord.lng,
          };
        })
        .filter((item): item is { key: string; label: string; lat: number; lng: number } => item !== null)
    );
  }, [importedDatasets]);

  const handleRequestBrowserLocation = () => {
    setGeoErrorMessage(null);
    setGeoStatusMessage(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoErrorMessage('Browser geolocation is unavailable in this environment.');
      return;
    }
    setIsLocatingBrowser(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        const hasAcc =
          typeof position.coords.accuracy === 'number' &&
          Number.isFinite(position.coords.accuracy) &&
          position.coords.accuracy > 0;
        const acc = hasAcc ? Number(position.coords.accuracy.toFixed(1)) : null;

        setLatInput(String(lat));
        setLngInput(String(lng));
        setCoordinateSource('browser_geolocation');
        setBrowserAccuracyMeters(acc);
        setGeoStatusMessage(
          acc !== null
            ? `Browser location captured (±${acc} m reported accuracy).`
            : 'Browser location captured (positional accuracy not reported by device).'
        );
        setIsLocatingBrowser(false);
      },
      (err) => {
        setIsLocatingBrowser(false);
        setGeoErrorMessage(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission declined. Enter coordinates manually or drop a map pin instead.'
            : 'Unable to obtain browser geolocation. Try manual entry or EXIF GPS.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const activeIncident =
    incidents.find((i) => i.incidentId === selectedIncidentId) ?? incidents[0];
  const activeDetections = detections.filter(
    (d) => d.incidentId === activeIncident?.incidentId
  );
  const activeDamage = activeIncident
    ? damageAssessments[activeIncident.incidentId]
    : undefined;

  const extractVideoFrames = async (file: File, intervalSeconds: number) => {
    setIsExtractingFrames(true);
    setExtractedFrames([]);
    const videoUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.src = videoUrl;

    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error('Unable to decode uploaded video stream.'));
      });

      const duration = Math.min(video.duration || 0, 30);
      const step = Math.max(1, intervalSeconds);
      const timestamps: number[] = [];
      for (let t = 0; t <= duration && timestamps.length < 6; t += step) {
        timestamps.push(Number(t.toFixed(1)));
      }
      if (timestamps.length === 0) timestamps.push(0);

      const frames: ExtractedFrame[] = [];
      const canvas = document.createElement('canvas');
      const targetWidth = Math.min(video.videoWidth || 960, 960);
      const aspect = (video.videoHeight || 540) / (video.videoWidth || 960);
      canvas.width = targetWidth;
      canvas.height = Math.round(targetWidth * aspect);
      const ctx = canvas.getContext('2d');

      for (const ts of timestamps) {
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            video.onseeked = null;
            clearTimeout(timeoutId);
            resolve();
          };
          const timeoutId = window.setTimeout(finish, 2500);
          video.onseeked = finish;
          if (Math.abs(video.currentTime - ts) < 0.05 && video.readyState >= 2) {
            finish();
          } else {
            video.currentTime = ts;
          }
        });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          frames.push({
            timestampSeconds: ts,
            dataUrl: canvas.toDataURL('image/jpeg', 0.85),
          });
        }
      }
      setExtractedFrames(frames);
      if (frames[0]) {
        setPreviewDataUrl(frames[0].dataUrl);
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Video frame extraction failed.'
      );
    } finally {
      URL.revokeObjectURL(videoUrl);
      setIsExtractingFrames(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    setUploadSuccess(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateDisasterMediaFile(file);
    if (!validation.valid) {
      setUploadError(validation.error ?? 'Invalid media file.');
      setSelectedFile(null);
      setSanitizedFile(null);
      setPreviewDataUrl(null);
      setExtractedFrames([]);
      return;
    }

    setSelectedFile(file);
    setSanitizedFile(validation.sanitizedFilename);
    if (validation.mediaKind === 'video') {
      setMediaType('uav_video');
      void extractVideoFrames(file, frameIntervalSec);
    } else {
      setExtractedFrames([]);
      if (mediaType === 'uav_video') {
        setMediaType('uav_image');
      }
      void extractBrowserExifGps(file).then((exifCoords) => {
        if (exifCoords) {
          setLatInput((prev) => (prev.trim() ? prev : String(exifCoords.lat)));
          setLngInput((prev) => (prev.trim() ? prev : String(exifCoords.lng)));
          setCoordinateSource('exif_gps');
          setBrowserAccuracyMeters(exifCoords.accuracyMeters ?? null);
          setGeoErrorMessage(null);
          setGeoStatusMessage(
            exifCoords.accuracyMeters !== undefined
              ? `EXIF GPS extracted from image metadata (±${exifCoords.accuracyMeters} m).`
              : 'EXIF GPS coordinates extracted from image metadata.'
          );
        }
      });
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setPreviewDataUrl(reader.result);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    setUploadSuccess(null);

    if (!incidentName.trim() || !locationLabel.trim()) {
      setUploadError('Please enter both an incident name and a location description.');
      return;
    }

    const coordCheck = validateCoordinates(latInput, lngInput);
    if (!coordCheck.valid) {
      setUploadError(coordCheck.error ?? 'Invalid coordinates.');
      return;
    }

    const parsedCaptureDate = captureTime ? new Date(captureTime) : new Date();
    if (Number.isNaN(parsedCaptureDate.getTime())) {
      setUploadError('Please enter a valid capture date and time.');
      return;
    }

    let uploadBlob: Blob | null = selectedFile;
    let uploadFilename = sanitizedFile ?? 'disaster_frame.jpg';
    let effectiveCoords = coordCheck.coordinates;
    let effectiveSource = coordinateSource;
    let submittedMediaType: 'uav_image' | 'satellite_image' =
      mediaType === 'satellite_image' ? 'satellite_image' : 'uav_image';

    if (mediaType === 'uav_video') {
      if (!previewDataUrl) {
        setUploadError('Select a UAV video and wait for keyframe extraction to complete.');
        return;
      }
      const frameRes = await fetch(previewDataUrl);
      uploadBlob = await frameRes.blob();
      uploadFilename = `${(sanitizedFile ?? 'uav_video').replace(/\.[^.]+$/, '')}_keyframe.jpg`;
      submittedMediaType = 'uav_image';
    } else if (selectedFile) {
      const prepared = await prepareDisasterImageForUpload(selectedFile);
      uploadBlob = prepared.blob;
      uploadFilename = prepared.filename;
      if (!effectiveCoords && prepared.exifCoordinates) {
        effectiveCoords = prepared.exifCoordinates;
        effectiveSource = 'exif_gps';
      }
    }

    if (!uploadBlob) {
      setUploadError('Please upload a satellite image, UAV image, or UAV video frame to analyze.');
      return;
    }

    setIsAnalyzing(true);
    try {
      const formData = new FormData();
      formData.append('media', uploadBlob, uploadFilename);
      formData.append('incidentName', incidentName.trim());
      formData.append('locationLabel', locationLabel.trim());
      formData.append('pilotZoneId', pilotZoneId);
      formData.append('disasterType', disasterType);
      formData.append('mediaType', submittedMediaType);
      formData.append('captureTime', parsedCaptureDate.toISOString());
      if (effectiveCoords) {
        formData.append('lat', String(effectiveCoords.lat));
        formData.append('lng', String(effectiveCoords.lng));
        formData.append('coordinateSource', effectiveSource);
        const accuracy =
          effectiveSource === 'browser_geolocation'
            ? browserAccuracyMeters
            : effectiveCoords.accuracyMeters ?? null;
        if (accuracy !== null && accuracy !== undefined) {
          formData.append('accuracyMeters', String(accuracy));
        }
      }

      const response = await fetch(apiUrl('/api/analyze'), {
        method: 'POST',
        headers: {
          ...getOptionalOperatorHeaders(),
        },
        body: formData,
      });

      const parsed = await parseApiJson<AnalysisBundleResponse>(response);

      if (!response.ok || !parsed.data?.incident) {
        throw new Error(
          parsed.error || `Server returned HTTP ${response.status} during AI analysis.`
        );
      }

      const body = parsed.data;
      onAnalysisCompleted(body);
      onSelectIncident(body.incident.incidentId);
      setUploadSuccess(
        `Multi-agent AI analysis completed for ${body.incident.incidentId} (${
          body.detections?.length ?? 0
        } objects localized).`
      );
      setIncidentName('');
      setLocationLabel('');
      setSelectedFile(null);
      setSanitizedFile(null);
      setPreviewDataUrl(null);
      setExtractedFrames([]);
      setBrowserAccuracyMeters(null);
      setGeoStatusMessage(null);
      setGeoErrorMessage(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to complete multi-agent analysis.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="space-y-6">
      {backendCapabilities && !backendCapabilities.geminiConfigured && (
        <NoticeBanner
          variant="warning"
          title="Server AI Credentials Notice"
          message="GEMINI_API_KEY is not currently configured on the server. Live AI analysis requests will return a configuration error until GEMINI_API_KEY is set in Settings > Secrets. Demo Mode records remain inspectable."
        />
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <SectionPanel
          title="Disaster Media Ingestion & AI Pipeline"
          subtitle={
            backendCapabilities?.cloudVisionConfigured
              ? 'Server-side Cloud Vision Object Localization + Gemini multimodal analysis active'
              : 'Server-side Gemini multimodal localization & 5-agent analysis ready'
          }
          className="xl:col-span-5"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="media-file-input"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Satellite / UAV Image or Short Video
              </label>
              <input
                ref={fileInputRef}
                id="media-file-input"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/tiff,video/mp4,video/webm"
                onChange={handleFileChange}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex flex-col items-center justify-center gap-2 px-4 py-6 rounded-xl border border-dashed border-slate-700 hover:border-sky-500/60 bg-[#090E1A] transition-colors text-center"
              >
                <ImagePlus className="w-6 h-6 text-sky-400" aria-hidden="true" />
                <span className="text-xs font-medium text-slate-200">
                  {sanitizedFile
                    ? `Validated: ${sanitizedFile}`
                    : 'Choose JPEG, PNG, WebP, GeoTIFF (max 15 MB) or MP4/WebM (max 50 MB)'}
                </span>
                <span className="text-[11px] text-slate-400">
                  Client + server magic-byte, MIME, size &amp; EXIF checks enforced
                </span>
              </button>
            </div>

            {mediaType === 'uav_video' && (
              <div>
                <label
                  htmlFor="frame-interval"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Video Keyframe Extraction Interval (seconds)
                </label>
                <input
                  id="frame-interval"
                  type="number"
                  min={1}
                  max={10}
                  value={frameIntervalSec}
                  onChange={(e) => setFrameIntervalSec(Number(e.target.value) || 2)}
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono tabular-nums"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="disaster-type"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Disaster Type
                </label>
                <select
                  id="disaster-type"
                  value={disasterType}
                  onChange={(e) => setDisasterType(e.target.value as DisasterType)}
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                >
                  <option value="urban_flood">Urban Flooding</option>
                  <option value="earthquake">Earthquake</option>
                  <option value="cyclone">Cyclone / Storm Surge</option>
                  <option value="landslide">Landslide</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="media-source-type"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Media Source
                </label>
                <select
                  id="media-source-type"
                  value={mediaType}
                  onChange={(e) =>
                    setMediaType(
                      e.target.value as 'uav_image' | 'satellite_image' | 'uav_video'
                    )
                  }
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                >
                  <option value="uav_image">UAV / Drone Image</option>
                  <option value="satellite_image">Satellite Imagery</option>
                  <option value="uav_video">Short UAV Video</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="incident-name"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Incident Name
              </label>
              <input
                id="incident-name"
                type="text"
                value={incidentName}
                onChange={(e) => setIncidentName(e.target.value)}
                placeholder="e.g., South Canal Embankment Breach"
                maxLength={120}
                className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="pilot-zone-upload"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Chennai Pilot Zone
                </label>
                <select
                  id="pilot-zone-upload"
                  value={pilotZoneId}
                  onChange={(e) => setPilotZoneId(e.target.value)}
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                >
                  {CHENNAI_PILOT_ZONES.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="location-label"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Location / Street Corridor
                </label>
                <input
                  id="location-label"
                  type="text"
                  value={locationLabel}
                  onChange={(e) => setLocationLabel(e.target.value)}
                  placeholder="e.g., Vijayanagar Junction, Velachery"
                  maxLength={120}
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="coord-source-select"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Location / Georeferencing Source
                </label>
                <select
                  id="coord-source-select"
                  value={coordinateSource}
                  onChange={(e) => {
                    const next = e.target.value as
                      | 'uav_telemetry'
                      | 'drone_gps'
                      | 'exif_gps'
                      | 'imported_gis_dataset'
                      | 'browser_geolocation'
                      | 'manual_placement';
                    setCoordinateSource(next);
                    if (next !== 'browser_geolocation') {
                      setBrowserAccuracyMeters(null);
                      setGeoStatusMessage(null);
                    }
                  }}
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                >
                  <option value="uav_telemetry">UAV Telemetry / EXIF</option>
                  <option value="drone_gps">Drone GPS Log</option>
                  <option value="exif_gps">Image EXIF GPS</option>
                  <option value="imported_gis_dataset">Imported Chennai GIS Data</option>
                  <option value="browser_geolocation">Browser Geolocation (Opt-In)</option>
                  <option value="manual_placement">Manual Coordinate Entry</option>
                </select>
              </div>
              {importedPointOptions.length > 0 && (
                <div>
                  <label
                    htmlFor="gis-attach-select"
                    className="block text-xs font-medium text-slate-300 mb-1"
                  >
                    Use Imported GIS Coordinates
                  </label>
                  <select
                    id="gis-attach-select"
                    defaultValue=""
                    onChange={(e) => {
                      const opt = importedPointOptions.find((o) => o.key === e.target.value);
                      if (opt) {
                        setLatInput(String(opt.lat));
                        setLngInput(String(opt.lng));
                        setCoordinateSource('imported_gis_dataset');
                        setBrowserAccuracyMeters(null);
                        setGeoStatusMessage(`Linked GIS record: ${opt.label}`);
                        setGeoErrorMessage(null);
                      }
                    }}
                    className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                  >
                    <option value="">Optional: pick GIS feature...</option>
                    {importedPointOptions.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleRequestBrowserLocation}
                disabled={isLocatingBrowser}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100"
              >
                <LocateFixed className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <span>
                  {isLocatingBrowser
                    ? 'Requesting Location...'
                    : 'Use My Current Location (Permission)'}
                </span>
              </button>
              {coordinateSource === 'manual_placement' && (
                <span className="text-[11px] text-amber-300">
                  Manual coordinates are NOT GPS-verified.
                </span>
              )}
            </div>

            {geoStatusMessage && (
              <p className="text-[11px] text-emerald-300">{geoStatusMessage}</p>
            )}
            {geoErrorMessage && (
              <p className="text-[11px] text-amber-300">{geoErrorMessage}</p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="uav-lat"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Latitude (Optional · EXIF auto-checked)
                </label>
                <input
                  id="uav-lat"
                  type="text"
                  inputMode="decimal"
                  value={latInput}
                  onChange={(e) => {
                    setLatInput(e.target.value);
                    setBrowserAccuracyMeters(null);
                  }}
                  placeholder="e.g., 12.9756"
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono placeholder:text-slate-500"
                />
              </div>
              <div>
                <label
                  htmlFor="uav-lng"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Longitude (Optional · EXIF auto-checked)
                </label>
                <input
                  id="uav-lng"
                  type="text"
                  inputMode="decimal"
                  value={lngInput}
                  onChange={(e) => {
                    setLngInput(e.target.value);
                    setBrowserAccuracyMeters(null);
                  }}
                  placeholder="e.g., 80.2207"
                  className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono placeholder:text-slate-500"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="capture-time"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Image Capture Timestamp
              </label>
              <input
                id="capture-time"
                type="datetime-local"
                value={captureTime}
                onChange={(e) => setCaptureTime(e.target.value)}
                className="w-full bg-[#090E1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
              />
            </div>

            {uploadError && (
              <NoticeBanner variant="error" title="Analysis Error" message={uploadError} />
            )}
            {uploadSuccess && (
              <NoticeBanner
                variant="success"
                title="Pipeline Complete"
                message={uploadSuccess}
                action={
                  <button
                    type="button"
                    onClick={() => onNavigate('agents')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-500/40 text-xs font-semibold text-emerald-100 whitespace-nowrap"
                  >
                    <Bot className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Inspect Agents</span>
                  </button>
                }
              />
            )}

            <button
              type="submit"
              disabled={isAnalyzing}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Running 5-Agent AI Pipeline...</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>Run Multi-Agent AI Analysis</span>
                </>
              )}
            </button>
          </form>

          {isExtractingFrames && (
            <p className="mt-3 text-xs text-sky-300" role="status">
              Extracting sampled video keyframes...
            </p>
          )}
          {extractedFrames.length > 0 && (
            <div className="mt-4 pt-4 border-t border-slate-800 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Film className="w-4 h-4 text-sky-400" aria-hidden="true" />
                <span>Select Keyframe for AI Analysis ({extractedFrames.length})</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {extractedFrames.map((frame) => (
                  <button
                    key={frame.timestampSeconds}
                    type="button"
                    onClick={() => setPreviewDataUrl(frame.dataUrl)}
                    className={`rounded-lg overflow-hidden border text-left bg-[#090E1A] ${
                      previewDataUrl === frame.dataUrl
                        ? 'border-sky-400 ring-1 ring-sky-400'
                        : 'border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <img
                      src={frame.dataUrl}
                      alt={`Extracted UAV frame at ${frame.timestampSeconds}s`}
                      className="w-full h-16 object-cover"
                    />
                    <span className="block px-1.5 py-1 text-[10px] font-mono text-slate-300">
                      t = {frame.timestampSeconds}s
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </SectionPanel>

        <SectionPanel
          title={activeIncident ? activeIncident.incidentName : 'Detection Visualizer'}
          subtitle={
            activeIncident
              ? `${activeIncident.incidentId} · ${activeIncident.location.label} · ${new Date(
                  activeIncident.captureTime
                ).toLocaleString()}`
              : 'Select an incident to inspect detections'
          }
          action={
            activeIncident && (
              <div className="flex items-center gap-3">
                <DataOriginText origin={activeIncident.dataOrigin} />
                <SeverityLabel severity={activeIncident.severity} />
              </div>
            )
          }
          className="xl:col-span-7"
        >
          {!activeIncident ? (
            <div className="py-12 px-6 border border-dashed border-slate-800 rounded-xl bg-[#0B1221] text-center space-y-2">
              <ImagePlus className="w-8 h-8 text-sky-400 mx-auto" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-100">
                No Real Incident Selected Yet
              </h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                Upload a UAV image, satellite frame, or short drone video on the left to execute the
                5-agent Gemini &amp; Cloud Vision localization pipeline. You can also attach coordinates
                from your imported Chennai GIS datasets.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <AnnotatedImageViewer
                imageUrl={activeIncident.imageUrl}
                imageAlt={`${activeIncident.incidentName} aerial disaster imagery`}
                detections={activeDetections}
                selectedDetectionId={selectedDetectionId}
                onSelectDetection={setSelectedDetectionId}
                exportFilename={`${activeIncident.incidentId.toLowerCase()}_annotated.png`}
              />

              {activeDamage && (
                <div className="pt-4 border-t border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">
                      Damage Observations &amp; Evidence Separation
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-slate-400">
                      Model Confidence {(activeDamage.confidence * 100).toFixed(0)}%
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {activeDamage.floodExtentSummary}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {activeDamage.observations.map((obs) => (
                      <div
                        key={obs.id}
                        className="p-3 rounded-lg bg-[#090E1A] border border-slate-800 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100">
                            {obs.target}
                          </span>
                          <SeverityLabel severity={obs.severity} />
                        </div>
                        <p className="text-xs text-slate-300">{obs.condition}</p>
                        <p className="text-[11px] text-slate-400">
                          {obs.evidenceType === 'visible_evidence'
                            ? 'Visible Evidence: '
                            : 'Uncertain Inference: '}
                          {obs.rationale}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </SectionPanel>
      </div>

      {activeDetections.length > 0 && (
        <SectionPanel
          title="Georeferenced Detection Records"
          subtitle="Bounding boxes, confidence scores, timestamps, and coordinate provenance"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                  <th className="py-2.5 pr-4">ID</th>
                  <th className="py-2.5 px-3">Class &amp; Observation</th>
                  <th className="py-2.5 px-3">Confidence</th>
                  <th className="py-2.5 px-3">Normalized BBox</th>
                  <th className="py-2.5 px-3">Coordinates &amp; Source</th>
                  <th className="py-2.5 pl-3 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-xs">
                {activeDetections.map((det) => {
                  const isHighlighted = selectedDetectionId === det.detectionId;
                  return (
                    <tr
                      key={det.detectionId}
                      tabIndex={0}
                      role="button"
                      aria-pressed={isHighlighted}
                      onClick={() =>
                        setSelectedDetectionId(isHighlighted ? null : det.detectionId)
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedDetectionId(isHighlighted ? null : det.detectionId);
                        }
                      }}
                      className={`cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                        isHighlighted ? 'bg-sky-950/40' : 'hover:bg-slate-800/30'
                      }`}
                    >
                      <td className="py-2.5 pr-4 font-mono text-slate-300">
                        {det.detectionId}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-semibold text-slate-100">
                          {det.objectClass}
                        </span>
                        <span className="text-slate-400"> · {det.labelDetail}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-emerald-300">
                        {(det.confidence * 100).toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-300">
                        [{det.boundingBox.xMin.toFixed(2)}, {det.boundingBox.yMin.toFixed(2)},{' '}
                        {det.boundingBox.xMax.toFixed(2)}, {det.boundingBox.yMax.toFixed(2)}]
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono tabular-nums text-slate-200">
                          {det.coordinates
                            ? `${det.coordinates.lat.toFixed(5)}, ${det.coordinates.lng.toFixed(5)}`
                            : 'Unavailable'}
                        </div>
                        <div className="text-[11px] text-slate-400 flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 text-sky-400" aria-hidden="true" />
                          <span>{det.coordinateSource}</span>
                        </div>
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-slate-400">
                        {new Date(det.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </SectionPanel>
      )}
    </div>
  );
}
