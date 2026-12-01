import {
  GeoCoordinate,
  PositionalAccuracySample,
  PositionalAccuracySummary,
} from '../types/disaster';

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/tiff',
] as const;

export const ALLOWED_VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'] as const;

export const MAX_IMAGE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_VIDEO_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

export interface FileValidationResult {
  valid: boolean;
  mediaKind: 'image' | 'video' | null;
  sanitizedFilename: string;
  error?: string;
}

/**
 * Sanitizes an uploaded filename to prevent path traversal and unsafe characters.
 */
export function sanitizeFilename(rawName: string): string {
  const baseName = rawName.split(/[/\\]/).pop() || 'upload';
  const cleaned = baseName
    .replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 96);
  return cleaned || 'disaster_media';
}

/**
 * Validates file type, MIME type, extension, and size before processing.
 */
export function validateDisasterMediaFile(file: File): FileValidationResult {
  const sanitizedFilename = sanitizeFilename(file.name);
  const lowerName = sanitizedFilename.toLowerCase();
  const normalizedType =
    file.type === 'image/jpg' || file.type === 'image/pjpeg'
      ? 'image/jpeg'
      : file.type;

  const validImageExt = /\.(jpe?g|png|webp|tiff?)$/i.test(lowerName);
  const validVideoExt = /\.(mp4|webm)$/i.test(lowerName);
  const isGenericMime = !normalizedType || normalizedType === 'application/octet-stream';

  const isImageMime =
    (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(normalizedType) ||
    (isGenericMime && validImageExt);
  const isVideoMime =
    (ALLOWED_VIDEO_MIME_TYPES as readonly string[]).includes(normalizedType) ||
    (isGenericMime && validVideoExt);

  if (!isImageMime && !isVideoMime) {
    return {
      valid: false,
      mediaKind: null,
      sanitizedFilename,
      error: `Unsupported MIME type "${file.type || 'unknown'}". Allowed: JPEG, PNG, WebP, GeoTIFF, MP4, WebM.`,
    };
  }

  if (isImageMime) {
    if (!validImageExt) {
      return {
        valid: false,
        mediaKind: null,
        sanitizedFilename,
        error: 'Image file extension does not match an allowed image format.',
      };
    }
    if (file.size === 0 || file.size > MAX_IMAGE_SIZE_BYTES) {
      return {
        valid: false,
        mediaKind: null,
        sanitizedFilename,
        error: `Image size must be between 1 byte and ${MAX_IMAGE_SIZE_BYTES / (1024 * 1024)} MB.`,
      };
    }
    return { valid: true, mediaKind: 'image', sanitizedFilename };
  }

  if (!validVideoExt) {
    return {
      valid: false,
      mediaKind: null,
      sanitizedFilename,
      error: 'Video file extension does not match .mp4 or .webm.',
    };
  }
  if (file.size === 0 || file.size > MAX_VIDEO_SIZE_BYTES) {
    return {
      valid: false,
      mediaKind: null,
      sanitizedFilename,
      error: `Video size must be between 1 byte and ${MAX_VIDEO_SIZE_BYTES / (1024 * 1024)} MB.`,
    };
  }
  return { valid: true, mediaKind: 'video', sanitizedFilename };
}

/** Validates geographic WGS84 latitude and longitude bounds. */
export function validateCoordinates(latStr: string, lngStr: string): {
  valid: boolean;
  coordinates: GeoCoordinate | null;
  error?: string;
} {
  if (!latStr.trim() && !lngStr.trim()) {
    return { valid: true, coordinates: null };
  }
  const lat = Number(latStr);
  const lng = Number(lngStr);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      valid: false,
      coordinates: null,
      error: 'Latitude and longitude must be valid decimal numbers.',
    };
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return {
      valid: false,
      coordinates: null,
      error: 'Latitude must be between -90 and 90; longitude between -180 and 180.',
    };
  }
  return {
    valid: true,
    coordinates: { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) },
  };
}

/** Computes Haversine surface distance in meters between two WGS84 coordinates. */
export function haversineDistanceMeters(a: GeoCoordinate, b: GeoCoordinate): number {
  const earthRadiusMeters = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return earthRadiusMeters * c;
}

/**
 * Evaluates mean positional error, RMSE, and max error against known ground-truth coordinates.
 */
export function evaluatePositionalAccuracy(
  samples: PositionalAccuracySample[]
): PositionalAccuracySummary {
  if (samples.length === 0) {
    return {
      sampleCount: 0,
      meanErrorMeters: 0,
      rmseMeters: 0,
      maxErrorMeters: 0,
      results: [],
    };
  }

  const results = samples.map((sample) => {
    const errorMeters = Number(
      haversineDistanceMeters(sample.estimated, sample.groundTruth).toFixed(2)
    );
    return { ...sample, errorMeters };
  });

  const sumError = results.reduce((acc, item) => acc + item.errorMeters, 0);
  const sumSqError = results.reduce((acc, item) => acc + item.errorMeters * item.errorMeters, 0);
  const maxErrorMeters = Math.max(...results.map((item) => item.errorMeters));

  return {
    sampleCount: results.length,
    meanErrorMeters: Number((sumError / results.length).toFixed(2)),
    rmseMeters: Number(Math.sqrt(sumSqError / results.length).toFixed(2)),
    maxErrorMeters: Number(maxErrorMeters.toFixed(2)),
    results,
  };
}
