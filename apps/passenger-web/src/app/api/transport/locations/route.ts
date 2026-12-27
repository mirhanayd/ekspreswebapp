import { errorResponse, json } from '@/lib/server-response';
import { getLocations } from '@/lib/server-transport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return json(await getLocations());
  } catch (error) {
    return errorResponse(error, 'transport query');
  }
}
