import { errorResponse, json } from '@/lib/server-response';
import { getTripDetails } from '@/lib/server-transport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    return json(await getTripDetails(id));
  } catch (error) {
    return errorResponse(error, 'transport query');
  }
}
