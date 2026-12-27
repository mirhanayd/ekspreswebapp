import { notificationService, readJsonBody } from '@ekspres/database';
import { NextRequest } from 'next/server';
import { requirePassenger } from '@/lib/server-auth';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const principal = await requirePassenger(request);
    await notificationService.saveSubscription(
      principal.id,
      await readJsonBody(request),
      request.headers.get('user-agent'),
    );
    return json({ subscribed: true });
  } catch (error) {
    return errorResponse(error, 'notification operation');
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const principal = await requirePassenger(request);
    const body = await readJsonBody(request);
    await notificationService.removeSubscription(principal.id, body.endpoint);
    return json({ subscribed: false });
  } catch (error) {
    return errorResponse(error, 'notification operation');
  }
}
