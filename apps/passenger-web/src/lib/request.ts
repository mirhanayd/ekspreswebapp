export type RequestError = Error & {
  status?: number;
  code?: string;
  details?: Record<string, unknown>;
};

export const OFFLINE_MESSAGE = 'Sunucuya ulaşılamadı. Bağlantını kontrol edip tekrar dene.';

/**
 * Calls one of the app's own routes. Every failure arrives as an error the passenger can read; one
 * without a `status` means that no answer came back, so the request may still have gone through.
 */
export async function request<T = unknown>(
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET',
  value?: object,
): Promise<T> {
  let response: Response;
  let body: { message?: unknown; code?: string; details?: Record<string, unknown> };
  try {
    response = await fetch(`/api/${path}`, {
      method,
      cache: 'no-store',
      headers: value ? { 'Content-Type': 'application/json' } : undefined,
      body: value ? JSON.stringify(value) : undefined,
    });
    body = await response.json();
  } catch {
    throw new Error(OFFLINE_MESSAGE);
  }
  if (response.ok) return body as T;
  const error = new Error(
    typeof body.message === 'string' ? body.message : 'İşlem tamamlanamadı.',
  ) as RequestError;
  throw Object.assign(error, { status: response.status, code: body.code, details: body.details });
}
