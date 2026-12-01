import cors from 'cors';
import express, { Express } from 'express';
import { getServerConfig } from './config/env';
import { createApiRouter } from './routes/api';
import { createGeminiClient, GeminiClient } from './services/geminiClient';
import { defaultIncidentStore, IncidentStore } from './services/incidentStore';
import {
  defaultLocationProviderRegistry,
  LocationProviderRegistry,
} from './services/locationProviderService';
import { CloudVisionClient, createCloudVisionClient } from './services/visionClient';

export interface CreateAppOptions {
  geminiClient?: GeminiClient;
  cloudVisionClient?: CloudVisionClient;
  store?: IncidentStore;
  locationProviders?: LocationProviderRegistry;
}

function isAllowedDefaultOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.run.app') ||
      host.endsWith('.vercel.app') ||
      host.endsWith('.onrender.com')
    );
  } catch {
    return false;
  }
}

export function createExpressApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const cfg = getServerConfig();

  app.set('trust proxy', 1);

  // Baseline security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=()');
    next();
  });

  // Secure CORS policy (respects configured allowlist; supports Vercel + Render/Cloud Run split deployments)
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (cfg.allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        if (!cfg.hasCustomAllowedOrigins && isAllowedDefaultOrigin(origin)) {
          return callback(null, true);
        }
        if (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS policy.'));
      },
      credentials: false,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Operator-Token', 'X-Requested-With'],
    })
  );

  app.use(express.json({ limit: '25mb' }));

  const router = createApiRouter({
    geminiClient: options.geminiClient ?? createGeminiClient(),
    cloudVisionClient: options.cloudVisionClient ?? createCloudVisionClient(),
    store: options.store ?? defaultIncidentStore,
    locationProviders: options.locationProviders ?? defaultLocationProviderRegistry,
  });

  app.use('/api', router);

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err instanceof Error && err.message === 'Origin not allowed by CORS policy.') {
        res.status(403).json({ error: err.message });
        return;
      }
      next(err);
    }
  );

  return app;
}
