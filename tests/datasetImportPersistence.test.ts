import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createExpressApp } from '../server/app';
import {
  parseAndImportChennaiDataset,
  previewChennaiDataset,
} from '../server/services/datasetImportService';
import { GeminiClient } from '../server/services/geminiClient';
import { IncidentStore } from '../server/services/incidentStore';
import { CloudVisionClient } from '../server/services/visionClient';
import {
  extractImportedFacilities,
  resolveFeatureLayerType,
} from '../src/utils/mapFiltering';

function makeAppWithStore(store = new IncidentStore()) {
  const geminiClient: GeminiClient = {
    isConfigured: () => false,
    generateStructuredJson: vi.fn() as GeminiClient['generateStructuredJson'],
  };
  const cloudVisionClient: CloudVisionClient = {
    isConfigured: () => false,
    localizeObjects: vi.fn() as CloudVisionClient['localizeObjects'],
  };
  return {
    app: createExpressApp({ geminiClient, cloudVisionClient, store }),
    store,
  };
}

describe('Real Chennai Dataset Import, Column Mapping, Persistence & Clean Default State', () => {
  const tmpFiles: string[] = [];

  afterEach(() => {
    for (const filePath of tmpFiles) {
      if (fs.existsSync(filePath)) {
        fs.rmSync(filePath, { force: true });
      }
    }
    tmpFiles.length = 0;
  });

  it('starts with an empty IncidentStore containing zero demo/seeded datasets or road conditions', () => {
    const store = new IncidentStore();
    const state = store.getAllState();
    expect(state.incidents).toHaveLength(0);
    expect(state.importedDatasets).toHaveLength(0);
    expect(state.roadConditions).toHaveLength(0);
    expect(state.recommendations).toHaveLength(0);
  });

  it('previews and imports CSV with custom mapped latitude/longitude columns and flags invalid coordinate rows', () => {
    const csvPayload = [
      'station_name,facility_kind,y_coord,x_coord,risk_tier,road_state',
      'Velachery Government Relief Shelter,emergency_shelter,12.9815,80.2314,high,passable_unverified',
      'Broken Empty Coords,hospital,,,medium,unknown',
      'OutOfRange Row,hospital,191.5,80.2,low,unknown',
      'Adyar River Gauge Station,river_waterbody,13.0124,80.2355,critical,unknown',
    ].join('\n');

    const preview = previewChennaiDataset({
      format: 'csv',
      rawContent: csvPayload,
      columnMapping: {
        latColumn: 'y_coord',
        lngColumn: 'x_coord',
        titleColumn: 'station_name',
        categoryColumn: 'facility_kind',
        severityColumn: 'risk_tier',
        roadAccessibilityColumn: 'road_state',
      },
    });

    expect(preview.headers).toContain('y_coord');
    expect(preview.validationSummary.totalRecords).toBe(4);
    expect(preview.validationSummary.validCount).toBe(2);
    expect(preview.validationSummary.invalidCount).toBe(2);
    expect(preview.validationSummary.errors[0].reason).toContain('Missing');

    const imported = parseAndImportChennaiDataset({
      datasetName: 'GCC Shelter & Waterbody Survey',
      sourcePortal: 'chennai_corporation',
      format: 'csv',
      collectionDate: '2026-11-30',
      rawContent: csvPayload,
      columnMapping: {
        latColumn: 'y_coord',
        lngColumn: 'x_coord',
        titleColumn: 'station_name',
        categoryColumn: 'facility_kind',
        severityColumn: 'risk_tier',
        roadAccessibilityColumn: 'road_state',
      },
    });

    expect(imported.recordCount).toBe(2);
    expect(imported.sourcePortal).toBe('chennai_corporation');
    expect(imported.features[0].layerType).toBe('emergency_facility');
    expect(imported.features[1].layerType).toBe('waterbody');

    const facilities = extractImportedFacilities([imported], { lat: 13.0, lng: 80.22 });
    expect(facilities).toHaveLength(1);
    expect(facilities[0].type).toBe('emergency_shelter');
    expect(facilities[0].distanceKm).toBeGreaterThan(0);
  });

  it('imports GeoJSON flood, road, waterbody, and facility layers and rejects malformed payloads', () => {
    const geojsonPayload = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [80.2209, 12.9762] },
          properties: { name: 'Velachery Vijayanagar Flood Hotspot', category: 'flood_hotspot', severity: 'critical' },
        },
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [80.2182, 12.9765],
              [80.2248, 12.9739],
            ],
          },
          properties: { name: 'Velachery Bypass Road', road_accessibility: 'flooded_impassable' },
        },
        {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [80.2085, 12.9845],
                [80.2195, 12.9845],
                [80.2195, 12.9742],
                [80.2085, 12.9742],
                [80.2085, 12.9845],
              ],
            ],
          },
          properties: { name: 'Velachery Lake', category: 'lake' },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [80.2768, 13.0814] },
          properties: { name: 'Rajiv Gandhi Government Hospital', amenity: 'hospital' },
        },
      ],
    });

    const ds = parseAndImportChennaiDataset({
      datasetName: 'OpenCity Chennai Multi-Layer GIS',
      sourcePortal: 'opencity_chennai',
      format: 'geojson',
      collectionDate: '2025-12-01',
      rawContent: geojsonPayload,
    });

    expect(ds.recordCount).toBe(4);
    expect(resolveFeatureLayerType(ds.features[0])).toBe('flood_location');
    expect(resolveFeatureLayerType(ds.features[1])).toBe('road');
    expect(resolveFeatureLayerType(ds.features[2])).toBe('waterbody');
    expect(resolveFeatureLayerType(ds.features[3])).toBe('emergency_facility');

    expect(() =>
      parseAndImportChennaiDataset({
        datasetName: 'Broken JSON',
        sourcePortal: 'custom_upload',
        format: 'geojson',
        collectionDate: '2026-11-30',
        rawContent: '{ not valid json',
      })
    ).toThrow(/Invalid GeoJSON syntax/i);
  });

  it('persists imported datasets to disk across IncidentStore restarts and supports preview/import/delete API', async () => {
    const dbPath = path.join(os.tmpdir(), `resqai-test-store-${Date.now()}.json`);
    tmpFiles.push(dbPath);

    const store1 = new IncidentStore({ persistFilePath: dbPath });
    const { app } = makeAppWithStore(store1);

    // Preview endpoint validates custom CSV column mapping before saving
    const previewRes = await request(app)
      .post('/api/datasets/preview')
      .send({
        format: 'csv',
        defaultLayerType: 'flood_location',
        columnMapping: { latColumn: 'lat_y', lngColumn: 'lng_x', titleColumn: 'spot' },
        rawContent: 'spot,lat_y,lng_x,severity\nMambalam Subway,13.0384,80.2286,high',
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.validationSummary.validCount).toBe(1);

    // Import endpoint saves to store + disk
    const importRes = await request(app)
      .post('/api/datasets/import')
      .send({
        datasetName: 'Mambalam Flood Points',
        sourcePortal: 'tn_flood_monitor',
        format: 'csv',
        defaultLayerType: 'flood_location',
        columnMapping: { latColumn: 'lat_y', lngColumn: 'lng_x', titleColumn: 'spot' },
        collectionDate: '2026-11-30',
        rawContent: 'spot,lat_y,lng_x,severity\nMambalam Subway,13.0384,80.2286,high',
      });
    expect(importRes.status).toBe(201);
    const createdId = importRes.body.datasetId as string;

    // Re-instantiate store from the same file path (simulating server restart / refresh)
    const store2 = new IncidentStore({ persistFilePath: dbPath });
    expect(store2.getDatasets()).toHaveLength(1);
    expect(store2.getDatasets()[0].datasetName).toBe('Mambalam Flood Points');

    // Delete endpoint removes dataset from store and disk
    const delRes = await request(app).delete(`/api/datasets/${createdId}`);
    expect(delRes.status).toBe(200);

    const store3 = new IncidentStore({ persistFilePath: dbPath });
    expect(store3.getDatasets()).toHaveLength(0);
  });

  it('correctly auto-detects lat/lng columns without matching category/colony/index and supports semicolon & WKT CSVs', () => {
    const semiCsv = [
      'index;category;colony;point_y;point_x',
      '1;waterlogging;Anna Nagar Colony;13.0850;80.2101',
    ].join('\n');

    const semiImported = parseAndImportChennaiDataset({
      datasetName: 'Semicolon Ward Survey',
      sourcePortal: 'opencity_chennai',
      format: 'csv',
      collectionDate: '2026-11-30',
      rawContent: semiCsv,
    });
    expect(semiImported.recordCount).toBe(1);
    expect(semiImported.features[0].coordinates).toEqual({ lat: 13.085, lng: 80.2101 });

    const wktCsv = [
      'name,category,the_geom',
      'Saidapet Causeway,road,"POINT (80.2239 13.0213)"',
    ].join('\n');

    const wktImported = parseAndImportChennaiDataset({
      datasetName: 'WKT Road Survey',
      sourcePortal: 'chennai_corporation',
      format: 'csv',
      collectionDate: '2026-11-30',
      rawContent: wktCsv,
    });
    expect(wktImported.recordCount).toBe(1);
    expect(wktImported.features[0].coordinates).toEqual({ lat: 13.0213, lng: 80.2239 });
    expect(wktImported.features[0].layerType).toBe('road');
  });
});
