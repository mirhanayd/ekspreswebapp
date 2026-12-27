import { ServerError } from '@ekspres/database';
import { NextResponse } from 'next/server';
import { ACCESS_TOKEN_COOKIE } from './auth';

/** Everything here is personal or changes by the second, so nothing may be cached on the way. */
const NO_STORE = { 'Cache-Control': 'no-store' };

export function json(body: unknown) {
  return NextResponse.json(body, { headers: NO_STORE });
}

/**
 * What a passenger may read of a failure. Only rule violations explain themselves; a raw database
 * or configuration error may carry credentials or submitted data, so only its kind is logged.
 */
export function errorResponse(error: unknown, operation: string) {
  if (!(error instanceof ServerError)) {
    console.error(`Passenger ${operation} failed`, failureKind(error));
    return NextResponse.json(
      { message: 'İşlem şu anda tamamlanamıyor.' },
      { status: 500, headers: NO_STORE },
    );
  }
  const response = NextResponse.json(
    { message: error.message, code: error.code, details: error.details },
    { status: error.status, headers: NO_STORE },
  );
  if (error.status === 401) response.cookies.delete(ACCESS_TOKEN_COOKIE);
  return response;
}

function failureKind(error: unknown) {
  if (!(error instanceof Error)) return 'unknown';
  if (error.message === 'DATABASE_URL is missing in environment variables or configuration.') {
    return 'missing_database_url';
  }
  if (error.message === 'JWT_SECRET is not configured.') return 'missing_jwt_secret';

  // Drizzle wraps the driver's error, which holds the PostgreSQL code.
  const { code } = (error.cause ?? error) as { code?: unknown };
  return typeof code === 'string' && /^[A-Z0-9_]{2,20}$/.test(code)
    ? `database_${code}`
    : 'unexpected';
}
