import { ticketService } from '@ekspres/database';
import { NextRequest } from 'next/server';
import { qrSvgPath } from '@/lib/qr';
import { requirePassenger } from '@/lib/server-auth';
import { errorResponse, json } from '@/lib/server-response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ ticketId: string }> },
) {
  try {
    const [principal, { ticketId }] = await Promise.all([
      requirePassenger(request),
      context.params,
    ]);
    const code = await ticketService.getTicketQr(ticketId, principal.id);
    return json({ ...code, drawing: qrSvgPath(code.payload) });
  } catch (error) {
    return errorResponse(error, 'ticket operation');
  }
}
