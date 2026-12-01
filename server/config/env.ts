import dotenv from 'dotenv';

dotenv.config();

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  geminiApiKey: string | undefined;
  cloudVisionApiKey: string | undefined;
  googleMapsApiKeyConfigured: boolean;
  allowedOrigins: string[];
  appUrl: string | undefined;
  aiTimeoutMs: number;
}

export function getServerConfig(): ServerConfig {
  const allowedRaw = process.env.ALLOWED_ORIGINS ?? '';
  const allowedOrigins = allowedRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (process.env.APP_URL) {
    allowedOrigins.push(process.env.APP_URL.trim());
  }

  return {
    port: Number(process.env.PORT) || 3000,
    nodeEnv: process.env.NODE_ENV || 'development',
    isProduction: process.env.NODE_ENV === 'production',
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() || undefined,
    cloudVisionApiKey: process.env.GOOGLE_CLOUD_VISION_API_KEY?.trim() || undefined,
    googleMapsApiKeyConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY?.trim()),
    allowedOrigins: Array.from(new Set(allowedOrigins)),
    appUrl: process.env.APP_URL?.trim() || undefined,
    aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS) || 30000,
  };
}
