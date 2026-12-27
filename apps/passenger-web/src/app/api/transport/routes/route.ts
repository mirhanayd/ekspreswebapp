import { errorResponse, json } from '@/lib/server-response';
import { getRoutes } from '@/lib/server-transport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return json(await getRoutes());
  } catch (error) {
    return errorResponse(error, 'transport query');
  }
}
