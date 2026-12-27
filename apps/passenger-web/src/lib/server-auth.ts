import { NextRequest } from 'next/server';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  authService,
  clientAddress,
  readJsonBody,
  ServerError,
  signAccessToken,
} from '@ekspres/database';
import { ACCESS_TOKEN_COOKIE } from './auth';
import { errorResponse, json } from './server-response';

export async function requirePassenger(request: NextRequest) {
  return requirePassengerToken(request.cookies.get(ACCESS_TOKEN_COOKIE)?.value);
}

export async function requirePassengerToken(token: string | undefined) {
  const principal = await authService.session(token);
  if (principal.role !== 'passenger') throw new ServerError(403, 'Bu işlem yolcular içindir.');
  return principal;
}

export async function authenticateRequest(request: NextRequest, operation: 'login' | 'register') {
  try {
    const body = await readJsonBody(request);
    const user =
      operation === 'login'
        ? await authService.login(body, 'passenger', clientAddress(request.headers))
        : await authService.register(body);
    const response = json({ authenticated: true });
    response.cookies.set(ACCESS_TOKEN_COOKIE, signAccessToken(user), {
      httpOnly: true,
      sameSite: 'lax',
      secure:
        request.nextUrl.protocol === 'https:' ||
        request.headers.get('x-forwarded-proto') === 'https',
      path: '/',
      maxAge: ACCESS_TOKEN_TTL_SECONDS,
    });
    return response;
  } catch (error) {
    return errorResponse(error, operation);
  }
}

export async function sessionResponse(token: string | undefined) {
  try {
    return json(await authService.session(token));
  } catch (error) {
    return errorResponse(error, 'session');
  }
}
