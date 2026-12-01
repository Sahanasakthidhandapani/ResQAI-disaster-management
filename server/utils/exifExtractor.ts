import exifr from 'exifr';
import { GeoCoordinate } from '../../src/types/disaster';

export interface ExifExtractionResult {
  coordinates: GeoCoordinate | null;
  captureTimestamp: string | null;
  cameraModel: string | null;
}

/**
 * Extracts genuine GPS coordinates and capture timestamp from image EXIF metadata.
 * Never fabricates coordinates or unvalidated accuracy figures when EXIF tags are missing.
 */
export async function extractImageExifMetadata(
  buffer: Buffer
): Promise<ExifExtractionResult> {
  try {
    const parsed = await exifr.parse(buffer, {
      gps: true,
      exif: true,
      tiff: true,
    });

    if (!parsed) {
      return { coordinates: null, captureTimestamp: null, cameraModel: null };
    }

    let coordinates: GeoCoordinate | null = null;
    if (
      typeof parsed.latitude === 'number' &&
      typeof parsed.longitude === 'number' &&
      Number.isFinite(parsed.latitude) &&
      Number.isFinite(parsed.longitude) &&
      parsed.latitude >= -90 &&
      parsed.latitude <= 90 &&
      parsed.longitude >= -180 &&
      parsed.longitude <= 180
    ) {
      const hasGenuineAccuracy =
        typeof parsed.GPSHPositioningError === 'number' &&
        Number.isFinite(parsed.GPSHPositioningError) &&
        parsed.GPSHPositioningError > 0;

      coordinates = {
        lat: Number(parsed.latitude.toFixed(6)),
        lng: Number(parsed.longitude.toFixed(6)),
        ...(hasGenuineAccuracy
          ? { accuracyMeters: Number(parsed.GPSHPositioningError.toFixed(1)) }
          : {}),
      };
    }

    const rawDate = parsed.DateTimeOriginal || parsed.CreateDate;
    const captureTimestamp =
      rawDate instanceof Date && !Number.isNaN(rawDate.getTime())
        ? rawDate.toISOString()
        : null;

    const cameraModel =
      typeof parsed.Model === 'string' && parsed.Model.trim()
        ? parsed.Model.trim().slice(0, 64)
        : null;

    return { coordinates, captureTimestamp, cameraModel };
  } catch {
    return { coordinates: null, captureTimestamp: null, cameraModel: null };
  }
}
