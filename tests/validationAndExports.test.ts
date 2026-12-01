import { describe, expect, it } from 'vitest';
import {
  sanitizeServerFilename,
  validateUploadedImageBuffer,
} from '../server/utils/fileValidation';
import { DetectionRecord, IncidentRecord } from '../src/types/disaster';
import {
  escapeCsvCell,
  generateDetectionsCsv,
  generateDetectionsGeoJson,
} from '../src/utils/exportUtils';
import { calculateZoneRiskScore } from '../src/utils/riskScoring';
import {
  evaluatePositionalAccuracy,
  haversineDistanceMeters,
  validateCoordinates,
} from '../src/utils/validation';

describe('Security: File Upload & Coordinate Validation', () => {
  it('blocks spoofed image uploads whose magic bytes do not match JPEG', () => {
    const maliciousText = Buffer.from('<script>alert(1)</script>not-a-jpeg');
    const result = validateUploadedImageBuffer(
      maliciousText,
      'image/jpeg',
      '../../etc/passwd.jpg'
    );
    expect(result.valid).toBe(false);
    expect(result.error).toContain('signature');
    expect(result.sanitizedFilename).not.toContain('..');
  });

  it('accepts valid PNG signature and sanitizes traversal characters', () => {
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const result = validateUploadedImageBuffer(
      validPng,
      'image/png',
      '../drone/capture 01.png'
    );
    expect(result.valid).toBe(true);
    expect(result.sanitizedFilename).toBe('capture_01.png');
    expect(sanitizeServerFilename('../../evil\\file.jpg')).toBe('file.jpg');
  });

  it('rejects out-of-range WGS84 coordinates', () => {
    expect(validateCoordinates('95.1', '80.2').valid).toBe(false);
    expect(validateCoordinates('13.0068', '181.5').valid).toBe(false);
    expect(validateCoordinates('13.0068', '80.2564').valid).toBe(true);
  });
});

describe('Risk Scoring & Positional Accuracy', () => {
  it('computes documented weighted risk score and clamps out-of-range inputs', () => {
    const res = calculateZoneRiskScore(
      'Z1',
      'Test Zone',
      {
        humanSafetyRisk: 120, // clamped to 100
        infrastructureDamage: 50,
        accessibilityRisk: -10, // clamped to 0
        populationExposure: 100,
      },
      'Test'
    );
    // 0.40*100 + 0.30*50 + 0.20*0 + 0.10*100 = 40 + 15 + 0 + 10 = 65
    expect(res.totalRiskScore).toBe(65);
    expect(res.severity).toBe('high');
  });

  it('computes Haversine mean positional error and RMSE accurately', () => {
    const dist = haversineDistanceMeters(
      { lat: 13.0, lng: 80.0 },
      { lat: 13.0, lng: 80.0 }
    );
    expect(dist).toBe(0);

    const summary = evaluatePositionalAccuracy([
      {
        sampleId: 'S1',
        label: 'Point A',
        estimated: { lat: 13.0001, lng: 80.0 },
        groundTruth: { lat: 13.0, lng: 80.0 },
        source: 'uav_telemetry',
      },
    ]);
    expect(summary.sampleCount).toBe(1);
    expect(summary.meanErrorMeters).toBeGreaterThan(10);
    expect(summary.meanErrorMeters).toBeLessThan(12);
    expect(summary.rmseMeters).toBe(summary.meanErrorMeters);
  });
});

describe('Exports: CSV & GeoJSON', () => {
  const incident: IncidentRecord = {
    incidentId: 'INC-1',
    incidentName: '=CMD() Sector',
    disasterType: 'urban_flood',
    location: {
      label: 'North Ward',
      district: 'Ward 1',
      coordinates: { lat: 13.0, lng: 80.25 },
      coordinateSource: 'uav_telemetry',
      reliabilityNote: 'Test',
    },
    createdAt: '2026-11-30T12:00:00Z',
    captureTime: '2026-11-30T12:00:00Z',
    status: 'analyzed',
    severity: 'high',
    dataOrigin: 'real_ai',
    imageUrl: 'data:image/jpeg;base64,abc',
    mediaType: 'uav_image',
    blockedRoadsCount: 1,
    estimatedPopulationExposed: 500,
    summary: 'Flooding',
  };

  const detections: DetectionRecord[] = [
    {
      detectionId: 'D1',
      incidentId: 'INC-1',
      objectClass: 'Person',
      labelDetail: 'Stranded person',
      confidence: 0.92,
      boundingBox: { xMin: 0.1, yMin: 0.2, xMax: 0.3, yMax: 0.4 },
      coordinates: { lat: 13.001, lng: 80.251, accuracyMeters: 8 },
      coordinateSource: 'incident_centroid_estimate',
      timestamp: '2026-11-30T12:00:00Z',
    },
    {
      detectionId: 'D2',
      incidentId: 'INC-1',
      objectClass: 'Vehicle',
      labelDetail: 'Unlocated car',
      confidence: 0.85,
      boundingBox: { xMin: 0.5, yMin: 0.5, xMax: 0.6, yMax: 0.6 },
      coordinates: null,
      coordinateSource: 'unavailable',
      timestamp: '2026-11-30T12:00:00Z',
    },
  ];

  it('neutralizes CSV formula injection payloads', () => {
    expect(escapeCsvCell('=1+1')).toBe("'=1+1");
    const csv = generateDetectionsCsv(detections, { 'INC-1': incident });
    expect(csv).toContain("'=CMD() Sector");
    expect(csv.split('\n')).toHaveLength(3);
  });

  it('builds valid GeoJSON FeatureCollection and omits unlocated detections without fabricating coords', () => {
    const geojson = generateDetectionsGeoJson(detections, { 'INC-1': incident });
    expect(geojson.type).toBe('FeatureCollection');
    expect(geojson.features).toHaveLength(1);
    expect(geojson.metadata.excludedUngeoreferencedCount).toBe(1);
    expect(geojson.features[0].geometry.coordinates).toEqual([80.251, 13.001]);
    expect(geojson.features[0].properties.coordinateSource).toBe(
      'incident_centroid_estimate'
    );
  });
});
