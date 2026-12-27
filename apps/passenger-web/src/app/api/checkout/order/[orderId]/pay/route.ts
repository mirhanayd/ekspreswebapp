import { checkoutService } from '@ekspres/database';
import { NextRequest } from 'next/server';
import { requirePassenger } from '@/lib/server-auth';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  try {
    const [principal, { orderId }] = await Promise.all([requirePassenger(request), context.params]);
    return json(await checkoutService.processPayment(orderId, principal.id));
  } catch (error) {
    return errorResponse(error, 'checkout');
  }
}
