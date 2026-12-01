import exifr from 'exifr';
import { GeoCoordinate } from '../types/disaster';

export interface PreparedUploadImage {
  blob: Blob;
  filename: string;
  mimeType: string;
  exifCoordinates: GeoCoordinate | null;
  wasOptimized: boolean;
  originalBytes: number;
  finalBytes: number;
}

/**
 * Extracts genuine EXIF GPS coordinates (and horizontal positioning error when present)
 * prior to any client-side canvas downscaling. Never fabricates coordinates.
 */
export async function extractBrowserExifGps(file: Blob): Promise<GeoCoordinate | null> {
  try {
    const parsed = await exifr.parse(file, {
      gps: true,
      pick: ['GPSLatitude', 'GPSLongitude', 'GPSLatitudeRef', 'GPSLongitudeRef', 'GPSHPositioningError'],
    });
    const lat = typeof parsed?.latitude === 'number' ? parsed.latitude : NaN;
    const lng = typeof parsed?.longitude === 'number' ? parsed.longitude : NaN;
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return null;
    }

    const posError =
      typeof parsed?.GPSHPositioningError === 'number' &&
      Number.isFinite(parsed.GPSHPositioningError) &&
      parsed.GPSHPositioningError > 0
        ? Number(parsed.GPSHPositioningError.toFixed(1))
        : undefined;

    return {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      ...(posError !== undefined ? { accuracyMeters: posError } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Extracts EXIF GPS before downscaling large images (>1600px or >1.2 MB) to fast
 * uploadable JPEG payloads while preserving original quality for smaller/TIFF files.
 */
export async function prepareDisasterImageForUpload(
  file: File,
  maxDimension = 1600
): Promise<PreparedUploadImage> {
  const exifCoordinates = await extractBrowserExifGps(file);
  const lowerName = file.name.toLowerCase();
  const isTiff = file.type === 'image/tiff' || /\.tiff?$/.test(lowerName);

  if (isTiff || typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return {
      blob: file,
      filename: file.name,
      mimeType: file.type || 'image/jpeg',
      exifCoordinates,
      wasOptimized: false,
      originalBytes: file.size,
      finalBytes: file.size,
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Browser image decode skipped'));
      el.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    const needsResize =
      Math.max(width, height) > maxDimension || file.size > 1_200_000;

    if (!needsResize || width <= 0 || height <= 0) {
      return {
        blob: file,
        filename: file.name,
        mimeType: file.type || 'image/jpeg',
        exifCoordinates,
        wasOptimized: false,
        originalBytes: file.size,
        finalBytes: file.size,
      };
    }

    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        blob: file,
        filename: file.name,
        mimeType: file.type || 'image/jpeg',
        exifCoordinates,
        wasOptimized: false,
        originalBytes: file.size,
        finalBytes: file.size,
      };
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);
    const resizedBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85)
    );

    if (resizedBlob && resizedBlob.size > 0 && resizedBlob.size < file.size) {
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'disaster_media';
      return {
        blob: resizedBlob,
        filename: `${baseName}.jpg`,
        mimeType: 'image/jpeg',
        exifCoordinates,
        wasOptimized: true,
        originalBytes: file.size,
        finalBytes: resizedBlob.size,
      };
    }
  } catch {
    // Gracefully keep original file if browser canvas decoding fails
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  return {
    blob: file,
    filename: file.name,
    mimeType: file.type || 'image/jpeg',
    exifCoordinates,
    wasOptimized: false,
    originalBytes: file.size,
    finalBytes: file.size,
  };
}
