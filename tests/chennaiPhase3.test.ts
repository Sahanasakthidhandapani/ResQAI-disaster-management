import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runGeospatialAgent } from '../server/agents/geospatialAgent';
import { createExpressApp } from '../server/app';
import { getServerConfig } from '../server/config/env';
import { parseAndImportChennaiDataset } from '../server/services/datasetImportService';
import { GeminiClient } from '../server/services/geminiClient';
import { IncidentStore } from '../server/services/incidentStore';
import { LocationProviderRegistry } from '../server/services/locationProviderService';
import { CloudVisionClient } from '../server/services/visionClient';
import { DEMO_DETECTIONS, DEMO_INCIDENTS } from '../src/data/demoData';
import {
  generateDetectionsCsv,
  generateDetectionsGeoJson,
} from '../src/utils/exportUtils';
import { filterIncidentsForMap } from '../src/utils/mapFiltering';

const VALID_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
]);

function makeTestApp() {
  const store = new IncidentStore();
  const geminiClient: GeminiClient = {
    isConfigured: () => false,
    generateStructuredJson: vi.fn() as GeminiClient['generateStructuredJson'],
  };
  const cloudVisionClient: CloudVisionClient = {
    isConfigured: () => false,
    localizeObjects: vi.fn() as CloudVisionClient['localizeObjects'],
  };
  return {
    app: createExpressApp({
      geminiClient,
      cloudVisionClient,
      store,
      locationProviders: new LocationProviderRegistry(),
    }),
    store,
  };
}

describe('Phase 3 · Chennai Geospatial Intelligence, Datasets & Modular Location Providers', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('supports browser_geolocation with genuine accuracy and marks manual placements as NOT GPS-verified', async () => {
    const baseDetection = {
      detectionId: 'DET-CHN-1',
      incidentId: 'INC-CHN-TEST-1',
      objectClass: 'Person' as const,
      labelDetail: 'Stranded individual',
      confidence: 0.92,
      boundingBox: { xMin: 0.4, yMin: 0.4, xMax: 0.5, yMax: 0.5 },
      coordinates: null,
      coordinateSource: 'unavailable' as const,
      timestamp: '2026-11-30T14:00:00Z',
    };

    const browserOut = await runGeospatialAgent({
      incidentId: 'INC-CHN-TEST-1',
      locationLabel: 'Velachery Lake North',
      providedCoordinates: { lat: 12.9756, lng: 80.2207, accuracyMeters: 18.4 },
      coordinateSourceHint: 'browser_geolocation',
      detections: [baseDetection],
    });

    expect(browserOut.coordinateSource).toBe('browser_geolocation');
    expect(browserOut.georeferencingStatus).toBe('georeferenced');
    expect(browserOut.coordinates?.accuracyMeters).toBe(18.4);
    expect(browserOut.georeferencedDetections[0].coordinates?.accuracyMeters).toBeUndefined();
    expect(browserOut.georeferencedDetections[0].georeferencingStatus).toBe('estimated_centroid');
    expect(browserOut.nearbyFacilities.length).toBeGreaterThan(3);
    expect(browserOut.nearbyFacilities[0].distanceKm).toBeLessThanOrEqual(
      browserOut.nearbyFacilities[1].distanceKm
    );

    const manualOut = await runGeospatialAgent({
      incidentId: 'INC-CHN-TEST-2',
      locationLabel: 'Saidapet Manual Pin',
      providedCoordinates: { lat: 13.0213, lng: 80.2231, accuracyMeters: 99 },
      coordinateSourceHint: 'manual_pin',
      detections: [baseDetection],
    });

    expect(manualOut.coordinateSource).toBe('manual_pin');
    expect(manualOut.georeferencingStatus).toBe('manual');
    expect(manualOut.coordinates?.accuracyMeters).toBeUndefined();
    expect(manualOut.reliabilityNote).toContain('NOT GPS-verified');

    const gisOut = await runGeospatialAgent({
      incidentId: 'INC-CHN-TEST-3',
      locationLabel: 'Mudichur GIS Record',
      providedCoordinates: { lat: 12.9134, lng: 80.0695 },
      coordinateSourceHint: 'imported_gis_dataset',
      detections: [baseDetection],
    });

    expect(gisOut.coordinateSource).toBe('imported_gis_dataset');
    expect(gisOut.georeferencingStatus).toBe('georeferenced');
    expect(gisOut.coordinates?.accuracyMeters).toBeUndefined();
  });

  it('requires zero Navixy credentials, disables Navixy endpoints, and serves modular location providers', async () => {
    delete process.env.NAVIXY_API_BASE_URL;
    delete process.env.NAVIXY_API_KEY;

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const cfg = getServerConfig();
    expect(cfg).not.toHaveProperty('navixyApiBaseUrl');
    expect(cfg).not.toHaveProperty('navixyApiKey');

    const { app } = makeTestApp();

    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.integrations.externalTrackersEnabled).toBe(false);
    expect(healthRes.body.integrations).not.toHaveProperty('navixyConfigured');

    const providersRes = await request(app).get('/api/location-providers');
    expect(providersRes.status).toBe(200);
    expect(providersRes.body.externalTrackersEnabled).toBe(false);
    expect(
      providersRes.body.providers.find(
        (p: { id: string; enabled: boolean }) => p.id === 'external_fleet_tracker'
      )?.enabled
    ).toBe(false);
    expect(
      providersRes.body.providers.some(
        (p: { id: string; enabled: boolean }) => p.id === 'browser_geolocation' && p.enabled
      )
    ).toBe(true);

    const legacyNavixyRes = await request(app).get('/api/navixy/trackers');
    expect(legacyNavixyRes.status).toBe(404);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('updates incident location provenance cleanly via PATCH /api/incidents/:id/location', async () => {
    const { app, store } = makeTestApp();
    store.saveBundle({
      incident: {
        ...DEMO_INCIDENTS[0],
        incidentId: 'INC-LOC-TEST',
        dataOrigin: 'real_ai',
        location: {
          ...DEMO_INCIDENTS[0].location,
          coordinates: null,
          coordinateSource: 'unavailable',
          georeferencingStatus: 'ungeoreferenced',
          reliabilityNote: 'Missing GPS',
        },
        status: 'requires_location',
      },
      detections: [],
      damageAssessment: {
        assessmentId: 'DMG-LOC',
        incidentId: 'INC-LOC-TEST',
        damageLevel: 'medium',
        floodExtentSummary: 'Test',
        damagedBuildingsEstimate: 0,
        blockedRoadSegments: [],
        observations: [],
        evidence: [],
        uncertainties: [],
        confidence: 0.8,
      },
      priorityBreakdown: {
        zoneId: 'INC-LOC-TEST',
        zoneName: 'Velachery',
        inputs: {
          humanSafetyRisk: 20,
          infrastructureDamage: 20,
          accessibilityRisk: 20,
          populationExposure: 20,
        },
        weightedContributions: {
          humanSafetyRisk: 8,
          infrastructureDamage: 6,
          accessibilityRisk: 4,
          populationExposure: 2,
        },
        totalRiskScore: 20,
        priorityRank: 1,
        severity: 'low',
        justification: 'Test',
      },
      recommendations: [],
      agentExecutions: [],
    });

    const manualPatch = await request(app)
      .patch('/api/incidents/INC-LOC-TEST/location')
      .send({
        lat: 12.9756,
        lng: 80.2207,
        accuracyMeters: 5,
        coordinateSource: 'manual_pin',
      });
    expect(manualPatch.status).toBe(200);
    expect(manualPatch.body.location.georeferencingStatus).toBe('manual');
    expect(manualPatch.body.location.coordinates.accuracyMeters).toBeUndefined();
    expect(manualPatch.body.location.reliabilityNote).toContain('NOT GPS-verified');

    const browserPatch = await request(app)
      .patch('/api/incidents/INC-LOC-TEST/location')
      .send({
        lat: 12.976,
        lng: 80.221,
        accuracyMeters: 12.6,
        coordinateSource: 'browser_geolocation',
      });
    expect(browserPatch.status).toBe(200);
    expect(browserPatch.body.location.georeferencingStatus).toBe('georeferenced');
    expect(browserPatch.body.location.coordinates.accuracyMeters).toBe(12.6);
  });

  it('parses Chennai CSV, GeoJSON, and KML datasets while blocking XXE XML entities', () => {
    const csvDataset = parseAndImportChennaiDataset({
      datasetName: 'OpenCity Velachery Hotspots',
      sourcePortal: 'opencity_chennai',
      format: 'csv',
      collectionDate: '2023-12-04',
      dataStatus: 'historical',
      rawContent:
        'name,category,latitude,longitude,severity,road_accessibility\nVelachery Bypass,flood,12.9756,80.2207,critical,impassable\n',
    });
    expect(csvDataset.recordCount).toBe(1);
    expect(csvDataset.dataStatus).toBe('historical');
    expect(csvDataset.features[0].roadAccessibility).toBe('flooded_impassable');

    const geoJsonDataset = parseAndImportChennaiDataset({
      datasetName: 'TN Flood Monitor Saidapet',
      sourcePortal: 'tn_flood_monitor',
      format: 'geojson',
      collectionDate: '2024-11-28',
      rawContent: JSON.stringify({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [80.2231, 13.0213] },
            properties: { name: 'Saidapet Bridge', severity: 'high' },
          },
        ],
      }),
    });
    expect(geoJsonDataset.recordCount).toBe(1);
    expect(geoJsonDataset.dataStatus).toBe('imported');

    const kmlDataset = parseAndImportChennaiDataset({
      datasetName: 'Bhuvan Mudichur Polygon',
      sourcePortal: 'isro_bhuvan',
      format: 'kml',
      collectionDate: '2023-12-05',
      rawContent: `<kml><Document><Placemark><name>Mudichur Tank</name><Polygon><outerBoundaryIs><LinearRing><coordinates>80.06,12.91,0 80.07,12.91,0 80.07,12.90,0 80.06,12.91,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`,
    });
    expect(kmlDataset.recordCount).toBe(1);
    expect(kmlDataset.features[0].geometryType).toBe('Polygon');

    expect(() =>
      parseAndImportChennaiDataset({
        datasetName: 'Malicious XXE',
        sourcePortal: 'custom_upload',
        format: 'kml',
        collectionDate: '2026-11-30',
        rawContent: '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><kml></kml>',
      })
    ).toThrow(/DOCTYPE|ENTITY/i);
  });

  it('persists imported datasets via API and preserves provenance in CSV/GeoJSON exports and map filters', async () => {
    const { app } = makeTestApp();
    const importRes = await request(app).post('/api/datasets/import').send({
      datasetName: 'Saidapet Survey CSV',
      sourcePortal: 'tn_flood_monitor',
      format: 'csv',
      collectionDate: '2026-11-30',
      dataStatus: 'imported',
      rawContent: 'name,lat,lng,severity\nSaidapet Gate,13.0213,80.2231,high',
    });
    expect(importRes.status).toBe(201);
    expect(importRes.body.recordCount).toBe(1);

    const listRes = await request(app).get('/api/datasets');
    expect(listRes.status).toBe(200);
    expect(
      listRes.body.datasets.some(
        (d: { datasetName: string }) => d.datasetName === 'Saidapet Survey CSV'
      )
    ).toBe(true);

    const filtered = filterIncidentsForMap(DEMO_INCIDENTS, {
      severity: 'critical',
      locationSource: 'uav_telemetry',
      dateRange: 'all',
      status: 'all',
      datasetId: 'all',
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].incidentId).toBe('INC-DEMO-001');

    const incidentsById = Object.fromEntries(
      DEMO_INCIDENTS.map((i) => [i.incidentId, i])
    );
    const csv = generateDetectionsCsv(DEMO_DETECTIONS, incidentsById);
    expect(csv.split('\n')[0]).toContain('georeferencing_status');
    expect(csv.split('\n')[0]).toContain('road_accessibility');
    expect(csv.split('\n')[0]).toContain('accuracy_meters');

    const geojson = generateDetectionsGeoJson(DEMO_DETECTIONS, incidentsById);
    expect(geojson.features[0].properties.georeferencingStatus).toBe('estimated_centroid');
    expect(geojson.features[0].properties.accuracyMeters).toBeNull();
    expect(geojson.features[0].properties.roadAccessibility).toBe('flooded_impassable');
    expect(VALID_JPEG.length).toBeGreaterThan(0);
  });
});
