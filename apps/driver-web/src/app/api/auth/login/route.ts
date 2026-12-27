import { authService, clientAddress, readJsonBody } from '@ekspres/database';
import { NextRequest } from 'next/server';
import { driverErrorResponse, driverSessionResponse } from '@/lib/server-auth';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const principal = await authService.login(
      await readJsonBody(request),
      'driver',
      clientAddress(request.headers),
    );
    return driverSessionResponse(request, principal, { authenticated: true });
  } catch (error) {
    return driverErrorResponse(error);
  }
}
