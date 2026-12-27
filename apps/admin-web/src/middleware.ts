import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_ACCESS_TOKEN_COOKIE } from './lib/auth';

export function middleware(request: NextRequest) {
  const hasSession = request.cookies.has(ADMIN_ACCESS_TOKEN_COOKIE);
  const isLogin = request.nextUrl.pathname === '/login';

  if (!hasSession && !isLogin) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  if (hasSession && isLogin) {
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Files of the app itself stay public: the sign-in page shows the logo and the tab icon too.
  matcher: ['/((?!api/|_next/static|_next/image|icon.svg|brand/|maplibre/).*)'],
};
