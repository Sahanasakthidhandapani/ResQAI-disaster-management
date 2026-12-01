import { haversineKm } from '../data/chennaiData';
import {
  CoordinateSource,
  DataFreshnessStatus,
  FacilityInfo,
  GeoCoordinate,
  ImportedDatasetRecord,
  ImportedFloodFeature,
  ImportedLayerType,
  IncidentRecord,
  SeverityLevel,
} from '../types/disaster';

export interface MapFilterState {
  severity: 'all' | SeverityLevel;
  locationSource: 'all' | CoordinateSource;
  dateRange: 'all' | 'today' | 'last_7_days';
  status: 'all' | IncidentRecord['status'];
  datasetId: 'all' | string;
}

export interface MapLayerVisibility {
  incidents: boolean;
  detections: boolean;
  importedFloodLocations: boolean;
  importedRoads: boolean;
  importedWaterbodies: boolean;
  importedFacilities: boolean;
  referenceWaterbodies: boolean;
  adminZones: boolean;
  roadConditions: boolean;
  facilities: boolean;
}

export const DEFAULT_MAP_FILTERS: MapFilterState = {
  severity: 'all',
  locationSource: 'all',
  dateRange: 'all',
  status: 'all',
  datasetId: 'all',
};

export const DEFAULT_MAP_LAYERS: MapLayerVisibility = {
  incidents: true,
  detections: true,
  importedFloodLocations: true,
  importedRoads: true,
  importedWaterbodies: true,
  importedFacilities: true,
  referenceWaterbodies: false,
  adminZones: false,
  roadConditions: true,
  facilities: true,
};

export function resolveFeatureLayerType(
  feature: ImportedFloodFeature,
  datasetDefault?: ImportedLayerType | 'auto'
): ImportedLayerType {
  if (feature.layerType) return feature.layerType;
  if (datasetDefault && datasetDefault !== 'auto') return datasetDefault;

  const haystack = `${feature.category} ${feature.title}`.toLowerCase();
  if (
    /\b(hospital|clinic|medical|fire[\s_-]*station|rescue[\s_-]*station|emergency[\s_-]*shelter|shelter|relief[\s_-]*camp|relief|camp|rescue|staging|ambulance)\b/.test(
      haystack
    )
  ) {
    return 'emergency_facility';
  }
  if (
    /\b(river|canal|lake|marsh|marshland|pond|tank|reservoir|estuary|waterbody|water_body|drain|channel|adyar|cooum|buckingham|pallikaranai)\b/.test(
      haystack
    )
  ) {
    return 'waterbody';
  }
  if (
    /\b(road|street|highway|bridge|flyover|subway|underpass|causeway|bypass|avenue|corridor|lane|junction|arterial)\b/.test(
      haystack
    ) ||
    feature.geometryType === 'LineString'
  ) {
    return 'road';
  }
  return 'flood_location';
}

export function extractImportedFacilities(
  datasets: ImportedDatasetRecord[],
  origin: GeoCoordinate | null
): FacilityInfo[] {
  const results: FacilityInfo[] = [];
  for (const ds of datasets) {
    for (const feat of ds.features) {
      const layer = resolveFeatureLayerType(feat, ds.defaultLayerType);
      if (layer !== 'emergency_facility') continue;
      const coord = Array.isArray(feat.coordinates) ? feat.coordinates[0] : feat.coordinates;
      if (!coord) continue;
      const lower = `${feat.category} ${feat.title}`.toLowerCase();
      const type: FacilityInfo['type'] = lower.includes('fire')
        ? 'fire_station'
        : lower.includes('shelter') || lower.includes('relief') || lower.includes('camp')
        ? 'emergency_shelter'
        : lower.includes('staging')
        ? 'staging_area'
        : 'hospital';

      results.push({
        facilityId: `${ds.datasetId}:${feat.featureId}`,
        name: feat.title,
        type,
        zoneName: String(feat.properties?.zone || feat.properties?.ward || ds.datasetName),
        coordinates: coord,
        distanceKm: origin ? haversineKm(origin, coord) : 0,
        statusNote: `Imported from ${ds.sourceLabel} (Collected ${ds.collectionDate})`,
        source: 'opencity_reference',
        dataStatus: ds.dataStatus,
      });
    }
  }
  return origin ? results.sort((a, b) => a.distanceKm - b.distanceKm) : results;
}

export function filterIncidentsForMap(
  incidents: IncidentRecord[],
  filters: MapFilterState,
  referenceNowMs: number = Date.now()
): IncidentRecord[] {
  return incidents.filter((inc) => {
    if (filters.severity !== 'all' && inc.severity !== filters.severity) {
      return false;
    }
    if (
      filters.locationSource !== 'all' &&
      inc.location.coordinateSource !== filters.locationSource
    ) {
      return false;
    }
    if (filters.status !== 'all' && inc.status !== filters.status) {
      return false;
    }
    if (filters.dateRange !== 'all') {
      const ts = new Date(inc.captureTime || inc.createdAt).getTime();
      if (!Number.isFinite(ts)) return false;
      const ageMs = referenceNowMs - ts;
      if (filters.dateRange === 'today' && ageMs > 24 * 60 * 60 * 1000) {
        return false;
      }
      if (filters.dateRange === 'last_7_days' && ageMs > 7 * 24 * 60 * 60 * 1000) {
        return false;
      }
    }
    return true;
  });
}

export function formatFreshnessLabel(status?: DataFreshnessStatus): string {
  switch (status) {
    case 'live':
      return 'Live Telemetry';
    case 'historical':
      return 'Historical Reference';
    case 'imported':
      return 'Imported GIS Dataset';
    case 'demo_simulated':
    default:
      return 'Simulated Demo Fixture';
  }
}

export function isQuotaExceededError(err: unknown): boolean {
  const text =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'string'
      ? err
      : JSON.stringify(err ?? '');
  return (
    text.includes('429') ||
    text.includes('RESOURCE_EXHAUSTED') ||
    text.includes('OVER_QUERY_LIMIT') ||
    text.includes('OverQuotaMapError') ||
    text.includes('QuotaExceededError')
  );
}
