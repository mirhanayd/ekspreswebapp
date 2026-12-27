import { NextRequest, NextResponse } from 'next/server';
import { ACCESS_TOKEN_COOKIE } from './lib/auth';

/** Tickets, seats and live tracking need a passenger; the pages and routes check who it is. */
export function middleware(request: NextRequest) {
  if (request.cookies.has(ACCESS_TOKEN_COOKIE)) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  const login = new URL('/login', request.url);
  login.searchParams.set('returnTo', `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/tickets/:path*', '/trips/:path*'],
};
