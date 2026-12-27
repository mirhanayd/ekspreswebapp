import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { authService, ServerError } from '@ekspres/database';
import { ACCESS_TOKEN_COOKIE } from './auth';

/** The signed-in driver for server components, or null. Read once per request. */
export const currentDriver = cache(async () => {
  const token = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!token) return null;
  try {
    const user = await authService.session(token);
    return user.role === 'driver' ? user : null;
  } catch (error) {
    if (error instanceof ServerError) return null;
    throw error;
  }
});

/** A driver with a temporary password has to choose their own before anything else. */
export async function requireOwnPassword() {
  if ((await currentDriver())?.mustChangePassword) redirect('/password');
}
