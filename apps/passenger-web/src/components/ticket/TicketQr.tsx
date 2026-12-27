'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { TicketPhase } from '@ekspres/database';
import type { qrSvgPath } from '@/lib/qr';
import { request, type RequestError } from '@/lib/request';

type Drawing = ReturnType<typeof qrSvgPath>;

/** A signed code is good for five minutes, so an open ticket always shows a fresh one. */
const RENEW_MS = 60_000;
const VALID_MS = 5 * 60_000;

/**
 * The boarding code. Renewing it also tells where the ticket stands, so the page follows when the
 * bus leaves or the trip is cancelled. Without a connection the ticket simply stays on screen.
 */
export function TicketQr({
  ticketId,
  phase,
  initial,
}: {
  ticketId: string;
  phase: TicketPhase;
  initial: Drawing;
}) {
  const router = useRouter();
  const [drawing, setDrawing] = useState(initial);
  const [expired, setExpired] = useState(false);
  const renewedAt = useRef(0);

  useEffect(() => {
    let stopped = false;
    renewedAt.current = Date.now();
    const renew = async () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - renewedAt.current > VALID_MS) setExpired(true);
      try {
        const next = await request<{ phase: TicketPhase; drawing: Drawing }>(
          `tickets/${ticketId}/qr`,
        );
        if (stopped) return;
        renewedAt.current = Date.now();
        setDrawing(next.drawing);
        setExpired(false);
        if (next.phase !== phase) router.refresh();
      } catch (cause) {
        // 409: the ticket is no longer valid. Anything else is tried again in a minute.
        if (!stopped && (cause as RequestError).status === 409) router.refresh();
      }
    };
    const timer = window.setInterval(renew, RENEW_MS);
    document.addEventListener('visibilitychange', renew);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', renew);
    };
  }, [phase, router, ticketId]);

  return (
    <div className="flex items-center gap-4 rounded-[20px] bg-[#F6F6F3] p-3">
      <svg
        width="112"
        height="112"
        viewBox={`0 0 ${drawing.size} ${drawing.size}`}
        role="img"
        aria-label="Bilet QR kodu"
        shapeRendering="crispEdges"
        className="flex-none rounded-[10px]"
      >
        <rect width={drawing.size} height={drawing.size} fill="#FFFFFF" />
        <path d={drawing.path} fill="#15161A" opacity={expired ? 0.25 : 1} />
      </svg>
      <div className="flex flex-col gap-1">
        <span className="text-base font-extrabold">Binişte göster</span>
        <span className="text-[13px] leading-[1.4] text-sk-ink2">
          {expired
            ? 'Kod yenilenemedi. Bağlantı gelince kendiliğinden yenilenir; bilet numaran geçerli.'
            : 'Şoför adını ve koltuğunu listeden işaretler. Kod kendiliğinden yenilenir.'}
        </span>
      </div>
    </div>
  );
}
