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

  // Secure CORS policy (respects configured allowlist; same-origin works without wildcard)
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (cfg.allowedOrigins.length === 0) {
          // Allow localhost and Cloud Run preview same-host origins in dev
          if (
            origin.startsWith('http://localhost:') ||
            origin.startsWith('http://127.0.0.1:') ||
            origin.endsWith('.run.app')
          ) {
            return callback(null, true);
          }
          return callback(new Error('Origin not allowed by CORS policy.'));
        }
        if (cfg.allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS policy.'));
      },
      credentials: false,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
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

  return app;
}
