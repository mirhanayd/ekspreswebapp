export type RequestError = Error & { status?: number; code?: string };

/** Calls an admin route from the browser; failures arrive as an error with a Turkish message. */
export async function request<T = unknown>(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE' = 'GET',
  value?: object,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/admin/${path}`, {
      method,
      cache: 'no-store',
      headers: value ? { 'Content-Type': 'application/json' } : undefined,
      body: value ? JSON.stringify(value) : undefined,
    });
  } catch {
    throw new Error('Sunucuya ulaşılamadı. Bağlantıyı kontrol edip tekrar deneyin.');
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    window.location.replace('/api/auth/logout');
    throw new Error('Oturum süresi doldu.');
  }
  if (!response.ok) {
    throw Object.assign(new Error(data.message || 'İşlem tamamlanamadı.'), {
      status: response.status,
      code: typeof data.code === 'string' ? data.code : undefined,
    }) as RequestError;
  }
  return data as T;
}

export const messageOf = (cause: unknown, fallback = 'İşlem tamamlanamadı.') =>
  cause instanceof Error && cause.message ? cause.message : fallback;
