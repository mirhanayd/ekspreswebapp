import { checkoutService, readJsonBody } from '@ekspres/database';
import { NextRequest } from 'next/server';
import { requirePassenger } from '@/lib/server-auth';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const principal = await requirePassenger(request);
    const input = await readJsonBody(request);
    return json(await checkoutService.createOrder(input, principal.id));
  } catch (error) {
    return errorResponse(error, 'checkout');
  }
}
