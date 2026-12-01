import { GoogleGenAI, Schema, ThinkingLevel } from '@google/genai';
import { getServerConfig } from '../config/env';

export class ApiConfigurationError extends Error {
  readonly statusCode = 503;
  constructor(message: string) {
    super(message);
    this.name = 'ApiConfigurationError';
  }
}

export class UpstreamAiError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'UpstreamAiError';
    this.statusCode = statusCode;
  }
}

export interface GeminiStructuredRequest {
  systemInstruction: string;
  prompt: string;
  responseSchema: Schema;
  images?: Array<{ base64: string; mimeType: string }>;
  thinkingLevel?: ThinkingLevel;
}

export interface GeminiClient {
  generateStructuredJson<T>(request: GeminiStructuredRequest): Promise<T>;
  isConfigured(): boolean;
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

function getGenAiInstance(): GoogleGenAI {
  const { geminiApiKey } = getServerConfig();
  if (!geminiApiKey || geminiApiKey === 'MY_GEMINI_API_KEY') {
    throw new ApiConfigurationError(
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  if (!cachedClient || cachedKey !== geminiApiKey) {
    cachedClient = new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedKey = geminiApiKey;
  }
  return cachedClient;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createGeminiClient(): GeminiClient {
  return {
    isConfigured() {
      const { geminiApiKey } = getServerConfig();
      return Boolean(geminiApiKey && geminiApiKey !== 'MY_GEMINI_API_KEY');
    },

    async generateStructuredJson<T>(request: GeminiStructuredRequest): Promise<T> {
      const ai = getGenAiInstance();
      const { aiTimeoutMs, geminiModel } = getServerConfig();

      const parts: Array<
        { inlineData: { mimeType: string; data: string } } | { text: string }
      > = [];

      if (request.images) {
        for (const img of request.images) {
          parts.push({
            inlineData: {
              mimeType: img.mimeType,
              data: img.base64,
            },
          });
        }
      }
      parts.push({ text: request.prompt });

      const maxAttempts = 2;
      let lastError: unknown;

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          const responsePromise = ai.models.generateContent({
            model: geminiModel,
            contents: { parts },
            config: {
              systemInstruction: request.systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: request.responseSchema,
              thinkingConfig: {
                thinkingLevel: request.thinkingLevel ?? ThinkingLevel.LOW,
              },
            },
          });

          const timeoutPromise = new Promise<never>((_, reject) => {
            setTimeout(() => {
              reject(new UpstreamAiError('Gemini request timed out.', 504));
            }, aiTimeoutMs);
          });

          const response = await Promise.race([responsePromise, timeoutPromise]);
          const text = (response.text ?? '').trim();
          if (!text) {
            throw new UpstreamAiError('Gemini returned an empty response.', 502);
          }

          return JSON.parse(text) as T;
        } catch (err) {
          lastError = err;
          const message = err instanceof Error ? err.message : String(err);
          const isAuthFailure =
            message.includes('API_KEY_INVALID') ||
            message.includes('PERMISSION_DENIED') ||
            message.includes('403') ||
            message.includes('401');
          if (isAuthFailure) {
            throw new UpstreamAiError(
              'Gemini API authentication failed. Please verify GEMINI_API_KEY in Settings > Secrets.',
              502
            );
          }
          if (attempt < maxAttempts) {
            await sleep(500 * attempt);
          }
        }
      }

      if (lastError instanceof UpstreamAiError || lastError instanceof ApiConfigurationError) {
        throw lastError;
      }
      throw new UpstreamAiError(
        lastError instanceof Error ? lastError.message : 'Gemini upstream failure.',
        502
      );
    },
  };
}
