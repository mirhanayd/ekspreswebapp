export const ACCESS_TOKEN_COOKIE = 'ekspres_access_token';

/**
 * Where to go on after signing in. Only addresses inside this app count, so the address is resolved
 * the way browsers do it before it is trusted: for them "/\host" and what is left of "/.//host"
 * name another site too.
 */
export function safeReturnTo(value?: string): string {
  const here = 'https://app.invalid';
  if (!value?.startsWith('/') || !URL.canParse(value, here)) return '/';
  const { origin, pathname, search, hash } = new URL(value, here);
  return origin === here && !pathname.startsWith('//') ? `${pathname}${search}${hash}` : '/';
}
