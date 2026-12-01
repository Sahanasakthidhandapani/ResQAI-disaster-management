import { DetectionRecord, GeoreferencingStatus, IncidentRecord } from '../types/disaster';

/**
 * Escapes CSV fields safely and neutralizes spreadsheet formula injection.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function deriveGeoreferencingStatus(det: DetectionRecord): GeoreferencingStatus {
  if (det.georeferencingStatus) return det.georeferencingStatus;
  if (!det.coordinates || det.coordinateSource === 'unavailable') return 'ungeoreferenced';
  if (det.coordinateSource === 'incident_centroid_estimate') return 'estimated_centroid';
  if (det.coordinateSource === 'manual_pin' || det.coordinateSource === 'manual_placement') {
    return 'manual';
  }
  return 'georeferenced';
}

/**
 * Generates RFC-4180 compliant CSV records of detections with bounding boxes,
 * confidence values, timestamps, geographic coordinates, and explicit provenance.
 */
export function generateDetectionsCsv(
  detections: DetectionRecord[],
  incidentsById: Record<string, IncidentRecord>
): string {
  const headers = [
    'detection_id',
    'incident_id',
    'incident_name',
    'disaster_type',
    'data_origin',
    'data_status',
    'dataset_source',
    'object_class',
    'label_detail',
    'confidence',
    'bbox_xmin',
    'bbox_ymin',
    'bbox_xmax',
    'bbox_ymax',
    'latitude',
    'longitude',
    'coordinate_source',
    'location_source',
    'georeferencing_status',
    'accuracy_meters',
    'road_accessibility',
    'timestamp',
  ];

  const rows = detections.map((det) => {
    const incident = incidentsById[det.incidentId];
    const geoStatus = deriveGeoreferencingStatus(det);
    const accuracy =
      det.coordinates?.accuracyMeters !== undefined
        ? det.coordinates.accuracyMeters.toFixed(1)
        : '';
    return [
      det.detectionId,
      det.incidentId,
      incident?.incidentName ?? '',
      incident?.disasterType ?? '',
      incident?.dataOrigin ?? '',
      incident?.dataStatus ?? (incident?.dataOrigin === 'demo_sample' ? 'demo_simulated' : 'live'),
      incident?.datasetSource ?? '',
      det.objectClass,
      det.labelDetail,
      det.confidence.toFixed(3),
      det.boundingBox.xMin.toFixed(4),
      det.boundingBox.yMin.toFixed(4),
      det.boundingBox.xMax.toFixed(4),
      det.boundingBox.yMax.toFixed(4),
      det.coordinates ? det.coordinates.lat.toFixed(6) : '',
      det.coordinates ? det.coordinates.lng.toFixed(6) : '',
      det.coordinateSource,
      det.coordinateSource,
      geoStatus,
      accuracy,
      incident?.roadAccessibility ?? 'unknown',
      det.timestamp,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  metadata: {
    generatedBy: string;
    generatedAt: string;
    totalFeatures: number;
    excludedUngeoreferencedCount: number;
    note: string;
  };
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: {
      type: 'Point';
      coordinates: [number, number];
    };
    properties: Record<string, unknown>;
  }>;
}

/**
 * Builds a valid RFC 7946 GeoJSON FeatureCollection for georeferenced detections.
 * Detections lacking coordinates are never fabricated and are counted in metadata.
 */
export function generateDetectionsGeoJson(
  detections: DetectionRecord[],
  incidentsById: Record<string, IncidentRecord>
): GeoJsonFeatureCollection {
  const georeferenced = detections.filter((d) => d.coordinates !== null);
  const excludedCount = detections.length - georeferenced.length;

  return {
    type: 'FeatureCollection',
    metadata: {
      generatedBy: 'ResQAI Chennai Geospatial Export Engine',
      generatedAt: new Date().toISOString(),
      totalFeatures: georeferenced.length,
      excludedUngeoreferencedCount: excludedCount,
      note: 'Coordinates preserve explicit provenance (drone_gps, exif_gps, uav_telemetry, browser_geolocation, imported_gis_dataset, manual_pin, manual_placement, or incident_centroid_estimate) and never fabricate accuracy.',
    },
    features: georeferenced.map((det) => {
      const incident = incidentsById[det.incidentId];
      const coords = det.coordinates!;
      const geoStatus = deriveGeoreferencingStatus(det);
      return {
        type: 'Feature',
        id: det.detectionId,
        geometry: {
          type: 'Point',
          coordinates: [coords.lng, coords.lat],
        },
        properties: {
          detectionId: det.detectionId,
          incidentId: det.incidentId,
          incidentName: incident?.incidentName ?? null,
          disasterType: incident?.disasterType ?? null,
          dataOrigin: incident?.dataOrigin ?? null,
          dataStatus:
            incident?.dataStatus ??
            (incident?.dataOrigin === 'demo_sample' ? 'demo_simulated' : 'live'),
          datasetSource: incident?.datasetSource ?? null,
          roadAccessibility: incident?.roadAccessibility ?? 'unknown',
          objectClass: det.objectClass,
          labelDetail: det.labelDetail,
          confidence: det.confidence,
          boundingBox: det.boundingBox,
          coordinateSource: det.coordinateSource,
          locationSource: det.coordinateSource,
          georeferencingStatus: geoStatus,
          accuracyMeters: coords.accuracyMeters ?? null,
          timestamp: det.timestamp,
        },
      };
    }),
  };
}

/** Triggers a safe client-side file download via Blob URL. */
export function triggerTextDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
