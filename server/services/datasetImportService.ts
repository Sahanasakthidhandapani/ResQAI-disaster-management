import { CHENNAI_PORTAL_CATALOG } from '../../src/data/chennaiData';
import {
  ChennaiPortalSource,
  CsvColumnMapping,
  DataFreshnessStatus,
  DatasetValidationSummary,
  GeoCoordinate,
  ImportedDatasetRecord,
  ImportedFloodFeature,
  ImportedLayerType,
  RoadAccessibilityStatus,
  SeverityLevel,
} from '../../src/types/disaster';

export interface DatasetImportInput {
  datasetName: string;
  sourcePortal: ChennaiPortalSource;
  format: 'csv' | 'geojson' | 'kml';
  rawContent: string;
  collectionDate: string;
  lastUpdated?: string;
  dataStatus?: DataFreshnessStatus;
  defaultLayerType?: ImportedLayerType | 'auto';
  columnMapping?: CsvColumnMapping;
  notes?: string;
}

export interface DatasetPreviewResult {
  format: 'csv' | 'geojson' | 'kml';
  headers: string[];
  suggestedMapping: CsvColumnMapping | null;
  sampleRows: Array<Record<string, string | number | boolean | null>>;
  features: ImportedFloodFeature[];
  validationSummary: DatasetValidationSummary;
}

const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
const MAX_FEATURES = 2000;

function toFiniteCoord(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return NaN;
    return Number(trimmed);
  }
  return NaN;
}

export function isValidWgs84(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function isWithinChennaiMetroBounds(lat: number, lng: number): boolean {
  return lat >= 12.65 && lat <= 13.45 && lng >= 79.85 && lng <= 80.45;
}

function normalizeSeverity(raw: unknown): SeverityLevel | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim().toLowerCase();
  if (v === 'critical' || v === 'severe' || v === 'high_risk') return 'critical';
  if (v === 'high') return 'high';
  if (v === 'medium' || v === 'moderate') return 'medium';
  if (v === 'low' || v === 'minor') return 'low';
  return undefined;
}

function normalizeRoadAccessibility(raw: unknown): RoadAccessibilityStatus {
  if (typeof raw !== 'string') return 'unknown';
  const v = raw.trim().toLowerCase();
  if (
    v === 'flooded_impassable' ||
    v === 'impassable' ||
    v === 'closed' ||
    v === 'blocked'
  ) {
    return 'flooded_impassable';
  }
  if (v === 'partially_blocked' || v === 'partial' || v === 'restricted') {
    return 'partially_blocked';
  }
  if (v === 'passable_unverified' || v === 'passable' || v === 'open') {
    return 'passable_unverified';
  }
  return 'unknown';
}

export function classifyImportedLayerType(
  category: string,
  title: string,
  geometryType: ImportedFloodFeature['geometryType'],
  explicitDefault?: ImportedLayerType | 'auto'
): ImportedLayerType {
  if (explicitDefault && explicitDefault !== 'auto') {
    return explicitDefault;
  }
  const haystack = `${category} ${title}`.toLowerCase();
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
    geometryType === 'LineString'
  ) {
    return 'road';
  }
  return 'flood_location';
}

function detectCsvDelimiter(cleaned: string): ',' | ';' | '\t' {
  const firstLine = cleaned.split(/\r?\n/, 1)[0] ?? '';
  let inQuotes = false;
  let commas = 0;
  let semis = 0;
  let tabs = 0;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semis++;
      else if (ch === '\t') tabs++;
    }
  }
  if (tabs > commas && tabs >= semis) return '\t';
  if (semis > commas && semis > tabs) return ';';
  return ',';
}

export function parseCsvRows(raw: string): string[][] {
  const cleaned = raw.replace(/^\uFEFF/, '');
  const delimiter = detectCsvDelimiter(cleaned);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }
  return rows;
}

export function detectCsvColumnMapping(rawHeaders: string[]): CsvColumnMapping {
  const normalized = rawHeaders.map((h) =>
    h
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
  );

  const findCol = (exactCandidates: string[], tokenCandidates: string[]): string => {
    const exactIdx = normalized.findIndex((h) => exactCandidates.includes(h));
    if (exactIdx >= 0) return rawHeaders[exactIdx];

    const tokenIdx = normalized.findIndex((h) => {
      const tokens = h.split('_').filter(Boolean);
      return tokenCandidates.some((cand) =>
        cand.includes('_') ? h.includes(cand) : tokens.includes(cand)
      );
    });
    if (tokenIdx >= 0) return rawHeaders[tokenIdx];

    const safeSubstrIdx = normalized.findIndex((h) =>
      tokenCandidates.some((cand) => cand.length >= 4 && h.includes(cand))
    );
    return safeSubstrIdx >= 0 ? rawHeaders[safeSubstrIdx] : '';
  };

  return {
    latColumn: findCol(
      ['lat', 'latitude', 'y', 'lat_deg', 'centroid_lat', 'y_coord', 'point_y', 'lat_dd', 'northing'],
      ['lat', 'latitude', 'lat_deg', 'centroid_lat', 'y_coord', 'point_y', 'lat_dd']
    ),
    lngColumn: findCol(
      [
        'lng',
        'lon',
        'long',
        'longitude',
        'x',
        'lon_deg',
        'lng_deg',
        'centroid_lng',
        'centroid_lon',
        'x_coord',
        'point_x',
        'lon_dd',
        'lng_dd',
        'easting',
      ],
      ['lng', 'lon', 'long', 'longitude', 'lon_deg', 'lng_deg', 'centroid_lng', 'x_coord', 'point_x']
    ),
    titleColumn:
      findCol(
        ['name', 'title', 'location', 'ward', 'area', 'hotspot', 'road_name', 'facility_name', 'shelter_name', 'place'],
        ['name', 'title', 'location', 'ward', 'area', 'hotspot', 'road', 'facility', 'shelter', 'place']
      ) || undefined,
    categoryColumn:
      findCol(
        ['category', 'type', 'feature_type', 'hazard', 'layer', 'status', 'amenity'],
        ['category', 'type', 'hazard', 'layer', 'amenity']
      ) || undefined,
    severityColumn:
      findCol(['severity', 'risk', 'level', 'priority'], ['severity', 'risk', 'level', 'priority']) ||
      undefined,
    roadAccessibilityColumn:
      findCol(
        ['road_accessibility', 'accessibility', 'road_status'],
        ['road_accessibility', 'accessibility', 'road_status']
      ) || undefined,
    dateColumn:
      findCol(
        ['date', 'observed_at', 'timestamp', 'collection_date', 'updated_at'],
        ['date', 'observed_at', 'timestamp', 'collection_date', 'updated_at']
      ) || undefined,
  };
}

function resolveColumnIndex(headers: string[], target?: string): number {
  if (!target) return -1;
  const exact = headers.indexOf(target);
  if (exact >= 0) return exact;
  const normTarget = target
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return headers.findIndex(
    (h) =>
      h
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') === normTarget
  );
}

function parseCombinedCoordString(raw: string): GeoCoordinate | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // WKT POINT (lng lat) or POINT Z (lng lat z)
  const wktMatch = /POINT(?:\s+[ZM]+)?\s*\(\s*([-+]?\d+(?:\.\d+)?)\s+([-+]?\d+(?:\.\d+)?)/i.exec(
    trimmed
  );
  if (wktMatch) {
    const lng = Number(wktMatch[1]);
    const lat = Number(wktMatch[2]);
    if (isValidWgs84(lat, lng)) {
      return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }
  }
  // Comma or whitespace separated "lat, lng"
  const pairMatch = /^([-+]?\d+(?:\.\d+)?)\s*[,;\s]\s*([-+]?\d+(?:\.\d+)?)$/.exec(trimmed);
  if (pairMatch) {
    const a = Number(pairMatch[1]);
    const b = Number(pairMatch[2]);
    if (isValidWgs84(a, b)) {
      return { lat: Number(a.toFixed(6)), lng: Number(b.toFixed(6)) };
    }
  }
  return null;
}

function parseCsvFeatures(
  raw: string,
  mappingOverride?: CsvColumnMapping,
  defaultLayerType?: ImportedLayerType | 'auto'
): {
  headers: string[];
  suggestedMapping: CsvColumnMapping;
  sampleRows: Array<Record<string, string | number | boolean | null>>;
  features: ImportedFloodFeature[];
  validationSummary: DatasetValidationSummary;
} {
  const rows = parseCsvRows(raw);
  if (rows.length < 2) {
    throw new Error('CSV dataset must contain a header row and at least one data row.');
  }

  const rawHeaders = rows[0].map((h) => h.trim());
  const detected = detectCsvColumnMapping(rawHeaders);
  const effectiveMapping: CsvColumnMapping = {
    latColumn: mappingOverride?.latColumn || detected.latColumn,
    lngColumn: mappingOverride?.lngColumn || detected.lngColumn,
    titleColumn: mappingOverride?.titleColumn ?? detected.titleColumn,
    categoryColumn: mappingOverride?.categoryColumn ?? detected.categoryColumn,
    severityColumn: mappingOverride?.severityColumn ?? detected.severityColumn,
    roadAccessibilityColumn:
      mappingOverride?.roadAccessibilityColumn ?? detected.roadAccessibilityColumn,
    dateColumn: mappingOverride?.dateColumn ?? detected.dateColumn,
  };

  const latIdx = resolveColumnIndex(rawHeaders, effectiveMapping.latColumn);
  const lngIdx = resolveColumnIndex(rawHeaders, effectiveMapping.lngColumn);
  const combinedGeomIdx = rawHeaders.findIndex((h) =>
    /^(the_geom|wkt|geom|geometry|coordinates|coord|lat_lng|latlong|geo_point_2d)$/i.test(
      h.trim().replace(/[^a-z0-9]+/gi, '_')
    )
  );

  if ((latIdx === -1 || lngIdx === -1) && combinedGeomIdx === -1) {
    throw new Error(
      `CSV dataset requires Latitude and Longitude column mappings (found headers: ${rawHeaders
        .slice(0, 8)
        .join(', ')}). Select them in the CSV Column Mapping panel.`
    );
  }

  const titleIdx = resolveColumnIndex(rawHeaders, effectiveMapping.titleColumn);
  const categoryIdx = resolveColumnIndex(rawHeaders, effectiveMapping.categoryColumn);
  const severityIdx = resolveColumnIndex(rawHeaders, effectiveMapping.severityColumn);
  const roadIdx = resolveColumnIndex(rawHeaders, effectiveMapping.roadAccessibilityColumn);
  const dateIdx = resolveColumnIndex(rawHeaders, effectiveMapping.dateColumn);

  const features: ImportedFloodFeature[] = [];
  const sampleRows: Array<Record<string, string | number | boolean | null>> = [];
  const errors: Array<{ row: number; reason: string }> = [];
  let outsideChennaiCount = 0;
  let invalidCount = 0;
  const totalRecords = Math.min(rows.length - 1, MAX_FEATURES);

  for (let r = 1; r < rows.length && r <= MAX_FEATURES; r++) {
    const cols = rows[r];
    const rowProps: Record<string, string | number | boolean | null> = {};
    rawHeaders.forEach((header, idx) => {
      if (header) {
        rowProps[header] = idx < cols.length ? cols[idx].slice(0, 240) : null;
      }
    });
    if (sampleRows.length < 8) {
      sampleRows.push(rowProps);
    }

    let lat = NaN;
    let lng = NaN;
    let rawLat = '';
    let rawLng = '';

    if (latIdx !== -1 && lngIdx !== -1) {
      rawLat = (cols[latIdx] ?? '').trim();
      rawLng = (cols[lngIdx] ?? '').trim();
      if (rawLat && rawLng) {
        lat = Number(rawLat);
        lng = Number(rawLng);
      }
    } else if (combinedGeomIdx !== -1) {
      const parsedCombined = parseCombinedCoordString(cols[combinedGeomIdx] ?? '');
      if (parsedCombined) {
        lat = parsedCombined.lat;
        lng = parsedCombined.lng;
        rawLat = String(lat);
        rawLng = String(lng);
      }
    }

    if (!rawLat || !rawLng) {
      invalidCount += 1;
      if (errors.length < 25) {
        errors.push({ row: r, reason: 'Missing latitude or longitude value.' });
      }
      continue;
    }

    if (!isValidWgs84(lat, lng)) {
      invalidCount += 1;
      if (errors.length < 25) {
        errors.push({
          row: r,
          reason: `Invalid WGS84 coordinates ("${rawLat}", "${rawLng}").`,
        });
      }
      continue;
    }

    if (!isWithinChennaiMetroBounds(lat, lng)) {
      outsideChennaiCount += 1;
    }

    const title = (titleIdx >= 0 ? cols[titleIdx] : '')?.trim() || `Imported Record #${r}`;
    const category =
      (categoryIdx >= 0 ? cols[categoryIdx] : '')?.trim() || 'flood_observation';
    const layerType = classifyImportedLayerType(
      category,
      title,
      'Point',
      defaultLayerType
    );

    features.push({
      featureId: `CSV-${r}`,
      title,
      category,
      layerType,
      geometryType: 'Point',
      coordinates: { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) },
      severity: severityIdx >= 0 ? normalizeSeverity(cols[severityIdx]) : undefined,
      roadAccessibility:
        roadIdx >= 0 ? normalizeRoadAccessibility(cols[roadIdx]) : 'unknown',
      observedAt: dateIdx >= 0 && cols[dateIdx] ? cols[dateIdx] : undefined,
      properties: rowProps,
    });
  }

  return {
    headers: rawHeaders,
    suggestedMapping: effectiveMapping,
    sampleRows,
    features,
    validationSummary: {
      totalRecords,
      validCount: features.length,
      invalidCount,
      outsideChennaiCount,
      errors,
    },
  };
}

function toCoordPairs(ring: unknown): GeoCoordinate[] {
  if (!Array.isArray(ring)) return [];
  const coords: GeoCoordinate[] = [];
  for (const pt of ring) {
    if (Array.isArray(pt) && pt.length >= 2) {
      const lng = toFiniteCoord(pt[0]);
      const lat = toFiniteCoord(pt[1]);
      if (isValidWgs84(lat, lng)) {
        coords.push({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
      }
    }
  }
  return coords;
}

function parseGeoJsonFeatures(
  raw: string,
  defaultLayerType?: ImportedLayerType | 'auto'
): {
  sampleRows: Array<Record<string, string | number | boolean | null>>;
  features: ImportedFloodFeature[];
  validationSummary: DatasetValidationSummary;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Invalid GeoJSON syntax: file could not be parsed as JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('GeoJSON payload must be a FeatureCollection or Feature object.');
  }

  const obj = parsed as Record<string, unknown>;
  const rawFeatures = Array.isArray(parsed)
    ? parsed
    : obj.type === 'FeatureCollection' && Array.isArray(obj.features)
    ? obj.features
    : obj.type === 'Feature'
    ? [obj]
    : obj.type === 'GeometryCollection' && Array.isArray(obj.geometries)
    ? obj.geometries.map((geometry, idx) => ({
        type: 'Feature',
        id: `GC-${idx + 1}`,
        geometry,
        properties: {},
      }))
    : obj.type && obj.coordinates
    ? [{ type: 'Feature', id: 'GJ-1', geometry: obj, properties: {} }]
    : [];

  if (rawFeatures.length === 0) {
    throw new Error('GeoJSON must contain at least one Feature in FeatureCollection.');
  }

  const features: ImportedFloodFeature[] = [];
  const sampleRows: Array<Record<string, string | number | boolean | null>> = [];
  const errors: Array<{ row: number; reason: string }> = [];
  let invalidCount = 0;
  let outsideChennaiCount = 0;

  const pushFeature = (
    baseId: string,
    title: string,
    category: string,
    geometryType: ImportedFloodFeature['geometryType'],
    coordinates: GeoCoordinate | GeoCoordinate[],
    severity: SeverityLevel | undefined,
    roadAccessibility: RoadAccessibilityStatus,
    observedAt: string | undefined,
    cleanProps: Record<string, string | number | boolean | null>
  ) => {
    const firstCoord = Array.isArray(coordinates) ? coordinates[0] : coordinates;
    if (firstCoord && !isWithinChennaiMetroBounds(firstCoord.lat, firstCoord.lng)) {
      outsideChennaiCount += 1;
    }
    const layerType = classifyImportedLayerType(
      category,
      title,
      geometryType,
      defaultLayerType
    );
    features.push({
      featureId: baseId,
      title,
      category,
      layerType,
      geometryType,
      coordinates,
      severity,
      roadAccessibility,
      observedAt,
      properties: cleanProps,
    });
  };

  for (let idx = 0; idx < rawFeatures.length && features.length < MAX_FEATURES; idx++) {
    const f = rawFeatures[idx] as Record<string, unknown>;
    const geom = (f?.geometry ?? {}) as Record<string, unknown>;
    const props = ((f?.properties ?? {}) as Record<string, unknown>) || {};

    const cleanProps: Record<string, string | number | boolean | null> = {};
    for (const [k, v] of Object.entries(props)) {
      if (
        typeof v === 'string' ||
        typeof v === 'number' ||
        typeof v === 'boolean' ||
        v === null
      ) {
        cleanProps[k] = typeof v === 'string' ? v.slice(0, 240) : v;
      }
    }

    if (sampleRows.length < 8) {
      sampleRows.push({
        geometry: String(geom.type ?? 'Unknown'),
        ...cleanProps,
      });
    }

    const title =
      String(
        props.name ||
          props.title ||
          props.ward ||
          props.road_name ||
          props.facility_name ||
          props.location ||
          ''
      ).trim() || `GeoJSON Feature #${idx + 1}`;
    const category = String(
      props.category || props.type || props.layer || props.amenity || 'gis_feature'
    ).trim();
    const severity = normalizeSeverity(props.severity ?? props.risk_level ?? props.level);
    const roadAccessibility = normalizeRoadAccessibility(
      props.road_accessibility ?? props.roadAccessibility ?? props.road_status
    );
    const observedAt =
      typeof props.observed_at === 'string'
        ? props.observed_at
        : typeof props.date === 'string'
        ? props.date
        : undefined;

    if (geom.type === 'Point' && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
      const lng = toFiniteCoord(geom.coordinates[0]);
      const lat = toFiniteCoord(geom.coordinates[1]);
      if (isValidWgs84(lat, lng)) {
        pushFeature(
          String(f.id ?? `GJ-${idx + 1}`),
          title,
          category,
          'Point',
          { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) },
          severity,
          roadAccessibility,
          observedAt,
          cleanProps
        );
      } else {
        invalidCount += 1;
        if (errors.length < 25) {
          errors.push({ row: idx + 1, reason: `Invalid Point coordinates for "${title}".` });
        }
      }
    } else if (geom.type === 'MultiPoint' && Array.isArray(geom.coordinates)) {
      const pts = toCoordPairs(geom.coordinates);
      if (pts.length > 0) {
        pts.forEach((pt, subIdx) => {
          if (features.length < MAX_FEATURES) {
            pushFeature(
              `${String(f.id ?? `GJ-${idx + 1}`)}-${subIdx + 1}`,
              title,
              category,
              'Point',
              pt,
              severity,
              roadAccessibility,
              observedAt,
              cleanProps
            );
          }
        });
      } else {
        invalidCount += 1;
        if (errors.length < 25) {
          errors.push({ row: idx + 1, reason: `MultiPoint "${title}" had no valid WGS84 coordinates.` });
        }
      }
    } else if (geom.type === 'LineString' && Array.isArray(geom.coordinates)) {
      const lineCoords = toCoordPairs(geom.coordinates);
      if (lineCoords.length >= 2) {
        pushFeature(
          String(f.id ?? `GJ-${idx + 1}`),
          title,
          category,
          'LineString',
          lineCoords,
          severity,
          roadAccessibility,
          observedAt,
          cleanProps
        );
      } else {
        invalidCount += 1;
        if (errors.length < 25) {
          errors.push({ row: idx + 1, reason: `LineString "${title}" needs at least 2 valid WGS84 vertices.` });
        }
      }
    } else if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
      let addedAny = false;
      geom.coordinates.forEach((lineRing, subIdx) => {
        const lineCoords = toCoordPairs(lineRing);
        if (lineCoords.length >= 2 && features.length < MAX_FEATURES) {
          addedAny = true;
          pushFeature(
            `${String(f.id ?? `GJ-${idx + 1}`)}-${subIdx + 1}`,
            title,
            category,
            'LineString',
            lineCoords,
            severity,
            roadAccessibility,
            observedAt,
            cleanProps
          );
        }
      });
      if (!addedAny) {
        invalidCount += 1;
        if (errors.length < 25) {
          errors.push({ row: idx + 1, reason: `MultiLineString "${title}" had no valid WGS84 line segments.` });
        }
      }
    } else if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
      const polyCoords = toCoordPairs(geom.coordinates[0]);
      if (polyCoords.length >= 3) {
        pushFeature(
          String(f.id ?? `GJ-${idx + 1}`),
          title,
          category,
          'Polygon',
          polyCoords,
          severity,
          roadAccessibility,
          observedAt,
          cleanProps
        );
      } else {
        invalidCount += 1;
        if (errors.length < 25) {
          errors.push({ row: idx + 1, reason: `Polygon "${title}" needs at least 3 valid WGS84 vertices.` });
        }
      }
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      let addedAny = false;
      geom.coordinates.forEach((polyPart, subIdx) => {
        if (Array.isArray(polyPart)) {
          const polyCoords = toCoordPairs(polyPart[0]);
          if (polyCoords.length >= 3 && features.length < MAX_FEATURES) {
            addedAny = true;
            pushFeature(
              `${String(f.id ?? `GJ-${idx + 1}`)}-${subIdx + 1}`,
              title,
              category,
              'Polygon',
              polyCoords,
              severity,
              roadAccessibility,
              observedAt,
              cleanProps
            );
          }
        }
      });
      if (!addedAny) {
        invalidCount += 1;
        if (errors.length < 25) {
          errors.push({ row: idx + 1, reason: `MultiPolygon "${title}" had no valid WGS84 rings.` });
        }
      }
    } else {
      invalidCount += 1;
      if (errors.length < 25) {
        errors.push({
          row: idx + 1,
          reason: `Unsupported or empty geometry "${String(geom.type ?? 'null')}" for "${title}".`,
        });
      }
    }
  }

  return {
    sampleRows,
    features,
    validationSummary: {
      totalRecords: Math.min(rawFeatures.length, MAX_FEATURES),
      validCount: features.length,
      invalidCount,
      outsideChennaiCount,
      errors,
    },
  };
}

function extractTagValue(xmlBlock: string, tagName: string): string | null {
  const openRe = new RegExp(`<${tagName}(?:\\s[^>]*)?>`, 'i');
  const openMatch = openRe.exec(xmlBlock);
  if (!openMatch) return null;
  const openEnd = openMatch.index + openMatch[0].length;
  const closeRe = new RegExp(`</${tagName}>`, 'i');
  const closeMatch = closeRe.exec(xmlBlock.slice(openEnd));
  if (!closeMatch) return null;
  return xmlBlock
    .slice(openEnd, openEnd + closeMatch.index)
    .replace(/<!\[CDATA\[/gi, '')
    .replace(/\]\]>/g, '')
    .trim();
}

function parseKmlCoordinateList(coordText: string): GeoCoordinate[] {
  const tokens = coordText
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const coords: GeoCoordinate[] = [];
  for (const token of tokens) {
    const parts = token.split(',');
    if (parts.length < 2) continue;
    const lng = toFiniteCoord(parts[0]);
    const lat = toFiniteCoord(parts[1]);
    if (isValidWgs84(lat, lng)) {
      coords.push({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
    }
  }
  return coords;
}

function parseKmlFeatures(
  raw: string,
  defaultLayerType?: ImportedLayerType | 'auto'
): {
  sampleRows: Array<Record<string, string | number | boolean | null>>;
  features: ImportedFloodFeature[];
  validationSummary: DatasetValidationSummary;
} {
  // Block XML external entity declarations to protect against XXE payloads
  const upper = raw.slice(0, 4096).toUpperCase();
  if (upper.includes('<!ENTITY')) {
    throw new Error('Unsafe XML ENTITY declarations are blocked in KML uploads.');
  }

  const placemarks: string[] = [];
  const placemarkRe = /<Placemark(?:\s[^>]*)?>[\s\S]*?<\/Placemark>/gi;
  let match: RegExpExecArray | null;
  while (placemarks.length < MAX_FEATURES && (match = placemarkRe.exec(raw)) !== null) {
    placemarks.push(match[0]);
  }

  if (placemarks.length === 0) {
    throw new Error('KML file must contain at least one <Placemark> element.');
  }

  const features: ImportedFloodFeature[] = [];
  const sampleRows: Array<Record<string, string | number | boolean | null>> = [];
  const errors: Array<{ row: number; reason: string }> = [];
  let invalidCount = 0;
  let outsideChennaiCount = 0;

  placemarks.forEach((block, idx) => {
    const name = extractTagValue(block, 'name') || `KML Placemark #${idx + 1}`;
    const desc = extractTagValue(block, 'description') || '';

    const pointBlock = extractTagValue(block, 'Point');
    const lineBlock = extractTagValue(block, 'LineString');
    const polyBlock = extractTagValue(block, 'Polygon');

    if (sampleRows.length < 8) {
      sampleRows.push({
        name: name.slice(0, 120),
        geometry: pointBlock ? 'Point' : lineBlock ? 'LineString' : polyBlock ? 'Polygon' : 'Unknown',
        description: desc.slice(0, 120),
      });
    }

    if (pointBlock) {
      const coordStr = extractTagValue(pointBlock, 'coordinates');
      const pts = coordStr ? parseKmlCoordinateList(coordStr) : [];
      if (pts[0]) {
        if (!isWithinChennaiMetroBounds(pts[0].lat, pts[0].lng)) outsideChennaiCount += 1;
        features.push({
          featureId: `KML-${idx + 1}`,
          title: name.slice(0, 120),
          category: 'kml_point',
          layerType: classifyImportedLayerType('kml_point', name, 'Point', defaultLayerType),
          geometryType: 'Point',
          coordinates: pts[0],
          roadAccessibility: 'unknown',
          properties: { description: desc.slice(0, 240) },
        });
      } else {
        invalidCount += 1;
        if (errors.length < 25) errors.push({ row: idx + 1, reason: `Invalid KML Point in "${name}".` });
      }
    } else if (lineBlock) {
      const coordStr = extractTagValue(lineBlock, 'coordinates');
      const pts = coordStr ? parseKmlCoordinateList(coordStr) : [];
      if (pts.length >= 2) {
        if (!isWithinChennaiMetroBounds(pts[0].lat, pts[0].lng)) outsideChennaiCount += 1;
        features.push({
          featureId: `KML-${idx + 1}`,
          title: name.slice(0, 120),
          category: 'kml_linestring',
          layerType: classifyImportedLayerType('kml_linestring', name, 'LineString', defaultLayerType),
          geometryType: 'LineString',
          coordinates: pts,
          roadAccessibility: 'unknown',
          properties: { description: desc.slice(0, 240) },
        });
      } else {
        invalidCount += 1;
        if (errors.length < 25) errors.push({ row: idx + 1, reason: `Invalid KML LineString in "${name}".` });
      }
    } else if (polyBlock) {
      const coordStr = extractTagValue(polyBlock, 'coordinates');
      const pts = coordStr ? parseKmlCoordinateList(coordStr) : [];
      if (pts.length >= 3) {
        if (!isWithinChennaiMetroBounds(pts[0].lat, pts[0].lng)) outsideChennaiCount += 1;
        features.push({
          featureId: `KML-${idx + 1}`,
          title: name.slice(0, 120),
          category: 'kml_polygon',
          layerType: classifyImportedLayerType('kml_polygon', name, 'Polygon', defaultLayerType),
          geometryType: 'Polygon',
          coordinates: pts,
          roadAccessibility: 'unknown',
          properties: { description: desc.slice(0, 240) },
        });
      } else {
        invalidCount += 1;
        if (errors.length < 25) errors.push({ row: idx + 1, reason: `Invalid KML Polygon in "${name}".` });
      }
    } else {
      invalidCount += 1;
      if (errors.length < 25) errors.push({ row: idx + 1, reason: `Placemark "${name}" has no supported geometry.` });
    }
  });

  return {
    sampleRows,
    features,
    validationSummary: {
      totalRecords: placemarks.length,
      validCount: features.length,
      invalidCount,
      outsideChennaiCount,
      errors,
    },
  };
}

export function previewChennaiDataset(input: {
  format: 'csv' | 'geojson' | 'kml';
  rawContent: string;
  defaultLayerType?: ImportedLayerType | 'auto';
  columnMapping?: CsvColumnMapping;
}): DatasetPreviewResult {
  if (!input.rawContent || Buffer.byteLength(input.rawContent, 'utf8') > MAX_IMPORT_BYTES) {
    throw new Error('Dataset payload is empty or exceeds the 25 MB safety limit.');
  }

  if (input.format === 'csv') {
    const parsed = parseCsvFeatures(
      input.rawContent,
      input.columnMapping,
      input.defaultLayerType
    );
    return {
      format: 'csv',
      headers: parsed.headers,
      suggestedMapping: parsed.suggestedMapping,
      sampleRows: parsed.sampleRows,
      features: parsed.features,
      validationSummary: parsed.validationSummary,
    };
  }

  if (input.format === 'geojson') {
    const parsed = parseGeoJsonFeatures(input.rawContent, input.defaultLayerType);
    const headers = Array.from(
      new Set(parsed.sampleRows.flatMap((row) => Object.keys(row)))
    );
    return {
      format: 'geojson',
      headers,
      suggestedMapping: null,
      sampleRows: parsed.sampleRows,
      features: parsed.features,
      validationSummary: parsed.validationSummary,
    };
  }

  if (input.format === 'kml') {
    const parsed = parseKmlFeatures(input.rawContent, input.defaultLayerType);
    return {
      format: 'kml',
      headers: ['name', 'geometry', 'description'],
      suggestedMapping: null,
      sampleRows: parsed.sampleRows,
      features: parsed.features,
      validationSummary: parsed.validationSummary,
    };
  }

  throw new Error('Unsupported GIS dataset format. Expected CSV, GeoJSON, or KML.');
}

export function parseAndImportChennaiDataset(
  input: DatasetImportInput
): ImportedDatasetRecord {
  const preview = previewChennaiDataset({
    format: input.format,
    rawContent: input.rawContent,
    defaultLayerType: input.defaultLayerType,
    columnMapping: input.columnMapping,
  });

  if (preview.features.length === 0) {
    const firstErr = preview.validationSummary.errors[0]?.reason;
    throw new Error(
      firstErr
        ? `No valid WGS84 features could be imported (${firstErr})`
        : 'No valid WGS84 coordinate records found in dataset.'
    );
  }

  const portalMeta =
    CHENNAI_PORTAL_CATALOG[input.sourcePortal] ?? CHENNAI_PORTAL_CATALOG.custom_upload;
  const nowIso = new Date().toISOString();
  const dataStatus: DataFreshnessStatus =
    input.dataStatus === 'historical' ||
    input.dataStatus === 'live' ||
    input.dataStatus === 'imported'
      ? input.dataStatus
      : 'imported';

  return {
    datasetId: `DS-${Date.now().toString(36).toUpperCase().slice(-6)}`,
    datasetName: input.datasetName.trim().slice(0, 120),
    sourcePortal: input.sourcePortal,
    sourceLabel: portalMeta.label,
    sourceUrl: portalMeta.url,
    format: input.format,
    defaultLayerType: input.defaultLayerType ?? 'auto',
    collectionDate: input.collectionDate.trim().slice(0, 32),
    lastUpdated: (input.lastUpdated || nowIso).trim().slice(0, 64),
    importedAt: nowIso,
    dataStatus,
    recordCount: preview.features.length,
    validationSummary: preview.validationSummary,
    features: preview.features,
    notes:
      input.notes?.trim().slice(0, 300) ||
      `Imported ${preview.features.length} geospatial records (${dataStatus}) from ${portalMeta.label}.`,
  };
}
