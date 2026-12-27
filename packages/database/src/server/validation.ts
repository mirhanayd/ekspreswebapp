import { ServerError } from './errors.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

export function requireUuid(value: string, field: string) {
  if (!isUuid(value)) throw new ServerError(400, `${field} geçerli bir UUID olmalıdır.`);
  return value;
}

/** Reads a small JSON object, so a broken or oversized body is answered as a client mistake. */
export async function readJsonBody(request: { text(): Promise<string> }, maxBytes = 16 * 1024) {
  const text = await request.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new ServerError(413, 'İstek çok büyük.');
  try {
    const body: unknown = JSON.parse(text);
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch {
    // Not JSON at all: the same answer as JSON of the wrong shape.
  }
  throw new ServerError(400, 'Geçersiz istek.');
}
