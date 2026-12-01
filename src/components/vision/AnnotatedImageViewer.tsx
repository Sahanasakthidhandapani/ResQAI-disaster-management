import { Download, Eye, EyeOff, Image as ImageIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DetectionRecord, ObjectClass } from '../../types/disaster';

interface AnnotatedImageViewerProps {
  imageUrl: string;
  imageAlt: string;
  detections: DetectionRecord[];
  selectedDetectionId: string | null;
  onSelectDetection: (id: string | null) => void;
  exportFilename?: string;
}

const CLASS_STROKE_COLORS: Record<ObjectClass, string> = {
  Person: '#EF4444',
  Vehicle: '#F97316',
  Building: '#38BDF8',
  Road: '#F59E0B',
  Debris: '#A855F7',
  Boat: '#10B981',
};

export function AnnotatedImageViewer({
  imageUrl,
  imageAlt,
  detections,
  selectedDetectionId,
  onSelectDetection,
  exportFilename = 'resqai_annotated.png',
}: AnnotatedImageViewerProps) {
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [activeClassFilter, setActiveClassFilter] = useState<ObjectClass | 'All'>('All');
  const [imageError, setImageError] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  useEffect(() => {
    setImageError(false);
  }, [imageUrl]);

  const visibleDetections =
    activeClassFilter === 'All'
      ? detections
      : detections.filter((d) => d.objectClass === activeClassFilter);

  const classesPresent = Array.from(new Set(detections.map((d) => d.objectClass)));

  const handleDownloadAnnotatedPng = () => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || 1200;
      canvas.height = img.naturalHeight || 900;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      for (const det of visibleDetections) {
        const { xMin, yMin, xMax, yMax } = det.boundingBox;
        const x = xMin * canvas.width;
        const y = yMin * canvas.height;
        const w = (xMax - xMin) * canvas.width;
        const h = (yMax - yMin) * canvas.height;
        const color = CLASS_STROKE_COLORS[det.objectClass] ?? '#38BDF8';

        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(3, Math.round(canvas.width * 0.003));
        ctx.strokeRect(x, y, w, h);

        const label = `${det.objectClass} ${(det.confidence * 100).toFixed(0)}%`;
        ctx.font = `600 ${Math.max(14, Math.round(canvas.width * 0.015))}px sans-serif`;
        const textWidth = ctx.measureText(label).width;
        const boxHeight = Math.max(22, Math.round(canvas.width * 0.022));
        const labelY = Math.max(0, y - boxHeight);

        ctx.fillStyle = color;
        ctx.fillRect(x, labelY, textWidth + 12, boxHeight);
        ctx.fillStyle = '#090E1A';
        ctx.fillText(label, x + 6, labelY + boxHeight - 6);
      }

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = exportFilename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setExportStatus('Annotated PNG downloaded.');
      setTimeout(() => setExportStatus(null), 3000);
    };
    img.onerror = () => {
      setExportStatus('Unable to export PNG for this image source.');
    };
    img.src = imageUrl;
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveClassFilter('All')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeClassFilter === 'All'
                ? 'bg-sky-600 text-white'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
            }`}
          >
            All ({detections.length})
          </button>
          {classesPresent.map((cls) => {
            const count = detections.filter((d) => d.objectClass === cls).length;
            return (
              <button
                key={cls}
                type="button"
                onClick={() => setActiveClassFilter(cls)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  activeClassFilter === cls
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {cls} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAnnotations((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap"
          >
            {showAnnotations ? (
              <>
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Original View</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Annotated View</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleDownloadAnnotatedPng}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export PNG</span>
          </button>
        </div>
      </div>

      {exportStatus && (
        <p role="status" className="text-xs text-emerald-300">
          {exportStatus}
        </p>
      )}

      <div className="relative w-full overflow-hidden rounded-xl border border-slate-800 bg-[#070B14]">
        {imageError ? (
          <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
            <ImageIcon className="w-8 h-8 text-slate-500 mb-2" aria-hidden="true" />
            <p className="text-xs text-slate-400">Preview image unavailable for {imageAlt}</p>
          </div>
        ) : (
          <div className="relative w-full">
            <img
              src={imageUrl}
              alt={imageAlt}
              referrerPolicy="no-referrer"
              onError={() => setImageError(true)}
              className="block w-full h-auto max-h-[520px] object-contain mx-auto select-none"
            />
            {showAnnotations && (
              <div className="absolute inset-0 pointer-events-none">
                {visibleDetections.map((det) => {
                  const { xMin, yMin, xMax, yMax } = det.boundingBox;
                  const color = CLASS_STROKE_COLORS[det.objectClass] ?? '#38BDF8';
                  const isSelected = selectedDetectionId === det.detectionId;
                  return (
                    <button
                      key={det.detectionId}
                      type="button"
                      onClick={() =>
                        onSelectDetection(isSelected ? null : det.detectionId)
                      }
                      aria-label={`${det.objectClass} detection ${det.detectionId}, confidence ${(
                        det.confidence * 100
                      ).toFixed(0)} percent`}
                      style={{
                        left: `${xMin * 100}%`,
                        top: `${yMin * 100}%`,
                        width: `${(xMax - xMin) * 100}%`,
                        height: `${(yMax - yMin) * 100}%`,
                        borderColor: color,
                      }}
                      className={`pointer-events-auto absolute border-2 transition-opacity ${
                        isSelected ? 'ring-2 ring-white bg-white/10' : 'hover:bg-white/5'
                      }`}
                    >
                      <span
                        style={{ backgroundColor: color }}
                        className="absolute -top-5 left-0 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-950 whitespace-nowrap rounded-t"
                      >
                        {det.objectClass} {(det.confidence * 100).toFixed(0)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
