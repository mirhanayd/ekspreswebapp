import { ACCESS_TOKEN_TTL_SECONDS, ServerError, signAccessToken } from '@ekspres/database';
import { NextRequest, NextResponse } from 'next/server';
import { ACCESS_TOKEN_COOKIE } from './auth';

export function driverJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function driverErrorResponse(error: unknown) {
  if (!(error instanceof ServerError)) {
    // Raw database errors can carry submitted data, so only the kind of failure is logged.
    console.error('Driver request failed', error instanceof Error ? error.name : 'unknown');
    return driverJson({ message: 'İşlem şu anda tamamlanamıyor.' }, 500);
  }
  const response = driverJson({ message: error.message, code: error.code }, error.status);
  // A revoked or expired session must not leave a stale cookie that bounces / <-> /login.
  if (error.status === 401) response.cookies.delete(ACCESS_TOKEN_COOKIE);
  return response;
}

/** Answers `body` and signs the browser in as this driver. */
export function driverSessionResponse(
  request: NextRequest,
  principal: Parameters<typeof signAccessToken>[0],
  body: unknown,
) {
  const response = driverJson(body);
  response.cookies.set(ACCESS_TOKEN_COOKIE, signAccessToken(principal), {
    httpOnly: true,
    sameSite: 'lax',
    secure:
      request.nextUrl.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https',
    path: '/',
    maxAge: ACCESS_TOKEN_TTL_SECONDS,
  });
  return response;
}
