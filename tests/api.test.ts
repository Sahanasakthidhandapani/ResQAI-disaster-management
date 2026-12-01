import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createExpressApp } from '../server/app';
import { ApiConfigurationError, GeminiClient } from '../server/services/geminiClient';
import { IncidentStore } from '../server/services/incidentStore';
import { CloudVisionClient } from '../server/services/visionClient';

const VALID_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
]);

function makeTestApp(geminiConfigured = true) {
  const store = new IncidentStore();
  const generateMock = vi
    .fn()
    .mockResolvedValueOnce({
      detections: [
        {
          objectClass: 'Person',
          labelDetail: 'Person on roof',
          confidence: 0.91,
          xMin: 0.4,
          yMin: 0.4,
          xMax: 0.5,
          yMax: 0.5,
        },
      ],
      notes: ['Detected person.'],
    })
    .mockResolvedValueOnce({
      damageLevel: 'high',
      floodExtentSummary: 'Road flooded',
      damagedBuildingsEstimate: 2,
      blockedRoadSegments: ['Main St'],
      observations: [],
      evidence: ['Standing water visible'],
      uncertainties: ['Depth unknown'],
      confidence: 0.85,
    })
    .mockResolvedValueOnce({
      recommendations: [
        {
          priority: 'high',
          recommendedAction: 'Deploy rescue boat',
          teamType: 'Swift-Water Squad',
          resources: ['1 Boat'],
          reason: 'Stranded person',
          supportingEvidence: ['DET-1'],
          uncertaintyNote: 'Verify current speed',
        },
      ],
    });

  const geminiClient: GeminiClient = {
    isConfigured: () => geminiConfigured,
    generateStructuredJson: (geminiConfigured
      ? generateMock
      : vi.fn().mockRejectedValue(
          new ApiConfigurationError('GEMINI_API_KEY not configured')
        )) as GeminiClient['generateStructuredJson'],
  };

  const cloudVisionClient: CloudVisionClient = {
    isConfigured: () => false,
    localizeObjects: vi.fn().mockResolvedValue({
      configured: false,
      provider: 'unconfigured',
      detections: [],
    }),
  };

  const app = createExpressApp({ geminiClient, cloudVisionClient, store });
  return { app, store };
}

describe('Express API Endpoints', () => {
  it('GET /api/health returns service status without exposing secret values', async () => {
    const { app } = makeTestApp(true);
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.capabilities).toEqual({
      geminiConfigured: true,
      cloudVisionConfigured: false,
      environment: expect.any(String),
    });
  });

  it('POST /api/analyze rejects spoofed non-image uploads with HTTP 400', async () => {
    const { app } = makeTestApp(true);
    const res = await request(app)
      .post('/api/analyze')
      .field('incidentName', 'Bad Upload')
      .field('locationLabel', 'Ward 2')
      .field('disasterType', 'urban_flood')
      .field('captureTime', '2026-11-30T15:00:00Z')
      .attach('media', Buffer.from('not-an-image-payload'), {
        filename: 'spoof.jpg',
        contentType: 'image/jpeg',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('signature');
  });

  it('POST /api/analyze returns 503 when GEMINI_API_KEY is unconfigured', async () => {
    const { app } = makeTestApp(false);
    const res = await request(app)
      .post('/api/analyze')
      .field('incidentName', 'Flood Sector 1')
      .field('locationLabel', 'Ward 1')
      .field('disasterType', 'urban_flood')
      .field('captureTime', '2026-11-30T15:00:00Z')
      .attach('media', VALID_JPEG, {
        filename: 'flood.jpg',
        contentType: 'image/jpeg',
      });

    expect(res.status).toBe(503);
    expect(res.body.error).toContain('GEMINI_API_KEY');
  });

  it('POST /api/analyze runs full pipeline and enforces approval-before-dispatch gate', async () => {
    const { app } = makeTestApp(true);
    const analyzeRes = await request(app)
      .post('/api/analyze')
      .field('incidentName', 'Sector 5 Flood')
      .field('locationLabel', 'Ward 5')
      .field('disasterType', 'urban_flood')
      .field('captureTime', '2026-11-30T15:00:00Z')
      .field('lat', '13.0068')
      .field('lng', '80.2564')
      .attach('media', VALID_JPEG, {
        filename: 'sector5.jpg',
        contentType: 'image/jpeg',
      });

    expect(analyzeRes.status).toBe(201);
    expect(analyzeRes.body.agentExecutions).toHaveLength(5);
    const recId = analyzeRes.body.recommendations[0].recommendationId;

    // Dispatch before approval must fail with 409 Conflict
    const earlyDispatch = await request(app)
      .patch(`/api/recommendations/${recId}/approval`)
      .send({ approvalStatus: 'dispatched' });
    expect(earlyDispatch.status).toBe(409);

    // Approve then dispatch succeeds
    const approveRes = await request(app)
      .patch(`/api/recommendations/${recId}/approval`)
      .send({ approvalStatus: 'approved', reviewer: 'Commander A' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.approvalStatus).toBe('approved');

    const dispatchRes = await request(app)
      .patch(`/api/recommendations/${recId}/approval`)
      .send({ approvalStatus: 'dispatched', reviewer: 'Commander A' });
    expect(dispatchRes.status).toBe(200);
    expect(dispatchRes.body.approvalStatus).toBe('dispatched');
  });

  it('normalizes image/jpg MIME alias and rejects invalid captureTime cleanly with HTTP 400', async () => {
    const { app } = makeTestApp(true);

    const badTimeRes = await request(app)
      .post('/api/analyze')
      .field('incidentName', 'Time Check')
      .field('locationLabel', 'Adyar')
      .field('disasterType', 'urban_flood')
      .field('captureTime', 'not-a-valid-date')
      .attach('media', VALID_JPEG, {
        filename: 'adyar.jpg',
        contentType: 'image/jpg',
      });
    expect(badTimeRes.status).toBe(400);

    const validJpgAliasRes = await request(app)
      .post('/api/analyze')
      .field('incidentName', 'Adyar Crossing')
      .field('locationLabel', 'Adyar')
      .field('disasterType', 'urban_flood')
      .field('captureTime', '2026-11-30T15:00:00Z')
      .attach('media', VALID_JPEG, {
        filename: 'adyar.jpg',
        contentType: 'image/jpg',
      });
    expect(validJpgAliasRes.status).toBe(201);
    expect(validJpgAliasRes.body.incident.incidentName).toBe('Adyar Crossing');
  });

  it('allows Vercel frontend CORS origins and enforces OPERATOR_ACCESS_TOKEN when configured', async () => {
    const prevToken = process.env.OPERATOR_ACCESS_TOKEN;
    process.env.OPERATOR_ACCESS_TOKEN = 'secret-operator-token-123';
    try {
      const { app } = makeTestApp(true);

      const corsAllowed = await request(app)
        .get('/api/health')
        .set('Origin', 'https://resqai-chennai.vercel.app');
      expect(corsAllowed.status).toBe(200);
      expect(corsAllowed.headers['access-control-allow-origin']).toBe(
        'https://resqai-chennai.vercel.app'
      );

      const corsBlocked = await request(app)
        .get('/api/health')
        .set('Origin', 'https://evil.example.com');
      expect(corsBlocked.status).toBe(403);

      const unauthAnalyze = await request(app)
        .post('/api/analyze')
        .field('incidentName', 'Protected Upload')
        .field('locationLabel', 'Velachery')
        .field('disasterType', 'urban_flood')
        .field('captureTime', '2026-11-30T15:00:00Z')
        .attach('media', VALID_JPEG, {
          filename: 'velachery.jpg',
          contentType: 'image/jpeg',
        });
      expect(unauthAnalyze.status).toBe(401);

      const authAnalyze = await request(app)
        .post('/api/analyze')
        .set('Authorization', 'Bearer secret-operator-token-123')
        .field('incidentName', 'Authorized Upload')
        .field('locationLabel', 'Velachery')
        .field('disasterType', 'urban_flood')
        .field('captureTime', '2026-11-30T15:00:00Z')
        .attach('media', VALID_JPEG, {
          filename: 'velachery.jpg',
          contentType: 'image/jpeg',
        });
      expect(authAnalyze.status).toBe(201);
    } finally {
      if (prevToken === undefined) {
        delete process.env.OPERATOR_ACCESS_TOKEN;
      } else {
        process.env.OPERATOR_ACCESS_TOKEN = prevToken;
      }
    }
  });

  it('POST /api/temporal-compare analyzes valid before/after image pairs', async () => {
    const store = new IncidentStore();
    const geminiClient: GeminiClient = {
      isConfigured: () => true,
      generateStructuredJson: vi.fn().mockResolvedValue({
        visibleChanges: ['Expanded water coverage along arterial road'],
        newlyAffectedAreas: ['Low-lying residential block'],
        uncertainties: ['Minor oblique angle shift'],
      }) as GeminiClient['generateStructuredJson'],
    };
    const cloudVisionClient: CloudVisionClient = {
      isConfigured: () => false,
      localizeObjects: vi.fn() as CloudVisionClient['localizeObjects'],
    };
    const app = createExpressApp({ geminiClient, cloudVisionClient, store });

    const res = await request(app)
      .post('/api/temporal-compare')
      .field('title', 'Velachery Temporal Check')
      .attach('beforeImage', VALID_JPEG, { filename: 'before.jpg', contentType: 'image/jpeg' })
      .attach('afterImage', VALID_JPEG, { filename: 'after.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(200);
    expect(res.body.dataOrigin).toBe('real_ai');
    expect(res.body.visibleChanges).toHaveLength(1);
  });
});
