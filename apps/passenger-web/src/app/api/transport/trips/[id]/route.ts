import { transportService } from '@ekspres/database';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    return json(await transportService.getTripDetails(id));
  } catch (error) {
    return errorResponse(error, 'transport query');
  }
}
