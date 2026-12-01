export function getApiBaseUrl(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const raw = env?.VITE_API_BASE_URL?.trim() ?? '';
  return raw.replace(/\/+$/, '');
}

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export function getOptionalOperatorHeaders(): Record<string, string> {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const token = env?.VITE_OPERATOR_ACCESS_TOKEN?.trim();
  return token ? { 'X-Operator-Token': token } : {};
}

export async function parseApiJson<T>(
  response: Response
): Promise<{ data: T | null; error?: string }> {
  const text = await response.text().catch(() => '');
  if (!text.trim()) {
    return {
      data: null,
      error: response.ok
        ? undefined
        : `Server returned empty response (HTTP ${response.status}).`,
    };
  }

  try {
    const parsed = JSON.parse(text) as T & { error?: string; details?: string[] };
    const detailText =
      Array.isArray(parsed.details) && parsed.details.length > 0
        ? ` (${parsed.details.join('; ')})`
        : '';
    return {
      data: parsed,
      error: parsed.error ? `${parsed.error}${detailText}` : undefined,
    };
  } catch {
    const looksLikeHtml = /^\s*</.test(text);
    return {
      data: null,
      error: looksLikeHtml
        ? `API endpoint returned HTML instead of JSON (HTTP ${response.status}). Verify VITE_API_BASE_URL points to the running ResQAI backend.`
        : `Server returned malformed response (HTTP ${response.status}).`,
    };
  }
}
