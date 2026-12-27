import { ServerError } from './errors.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

export function requireUuid(value: string, field: string) {
  if (!isUuid(value)) throw new ServerError(400, `${field} geçerli bir UUID olmalıdır.`);
  return value;
}
