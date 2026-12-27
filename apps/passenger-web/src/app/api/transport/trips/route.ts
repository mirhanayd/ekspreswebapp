import { transportService } from '@ekspres/database';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    return json(
      await transportService.getTrips({
        date: params.get('date') || undefined,
        originId: params.get('originId') || undefined,
        destinationId: params.get('destinationId') || undefined,
      }),
    );
  } catch (error) {
    return errorResponse(error, 'transport query');
  }
}
