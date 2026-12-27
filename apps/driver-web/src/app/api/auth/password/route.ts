import { authService, readJsonBody, ServerError } from '@ekspres/database';
import { NextRequest } from 'next/server';
import { ACCESS_TOKEN_COOKIE } from '@/lib/auth';
import { driverErrorResponse, driverSessionResponse } from '@/lib/server-auth';

export const runtime = 'nodejs';

/** Open to a driver with a temporary password, unlike the other driver routes. */
export async function POST(request: NextRequest) {
  try {
    const user = await authService.session(request.cookies.get(ACCESS_TOKEN_COOKIE)?.value);
    if (user.role !== 'driver') {
      throw new ServerError(403, 'Bu hesap sürücü uygulamasına yetkili değil.');
    }
    const principal = await authService.changePassword(user.id, await readJsonBody(request));
    return driverSessionResponse(request, principal, { changed: true });
  } catch (error) {
    return driverErrorResponse(error);
  }
}
