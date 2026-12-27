import { notificationService, readJsonBody } from '@ekspres/database';
import { NextRequest } from 'next/server';
import { requirePassenger } from '@/lib/server-auth';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const principal = await requirePassenger(request);
    return json(await notificationService.getPreferences(principal.id));
  } catch (error) {
    return errorResponse(error, 'notification operation');
  }
}

export async function PUT(request: NextRequest) {
  try {
    const principal = await requirePassenger(request);
    return json(
      await notificationService.setPreferences(principal.id, await readJsonBody(request)),
    );
  } catch (error) {
    return errorResponse(error, 'notification operation');
  }
}
