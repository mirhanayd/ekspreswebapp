import { redirect } from 'next/navigation';
import { ServerError } from '@ekspres/database';
import { getAccessToken } from './server-api';
import { requirePassengerToken } from './server-auth';

/** The signed-in passenger, or null; pages decide whether that means a redirect. */
export async function getSessionUser() {
  try {
    const token = await getAccessToken();
    if (!token) return null;
    return await requirePassengerToken(token);
  } catch {
    return null;
  }
}

/** The passenger of a page that needs one; everyone else signs in first and then comes back. */
export async function requireSession(returnTo: string) {
  try {
    return await requirePassengerToken(await getAccessToken());
  } catch (error) {
    if (error instanceof ServerError && [401, 403].includes(error.status)) {
      redirect(`/login?returnTo=${encodeURIComponent(returnTo)}`);
    }
    throw error;
  }
}
