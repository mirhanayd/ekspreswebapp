import { transportService } from '@ekspres/database';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return json(await transportService.getLocations());
  } catch (error) {
    return errorResponse(error, 'transport query');
  }
}
