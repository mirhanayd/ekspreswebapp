'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Ticket } from 'lucide-react';
import { Notice } from '@/components/Notice';
import type { ListedTicket } from '@/lib/ticket-view';

const LISTS = ['Aktif', 'Geçmiş'] as const;

/** Aktif / Geçmiş: the white thumb springs across and the lists slide past each other. */
export function TicketsList({ coming, over }: { coming: ListedTicket[]; over: ListedTicket[] }) {
  const [shown, setShown] = useState<0 | 1>(0);

  /** The hidden list takes no room, so the page is exactly as long as the one on screen. */
  const panel = (index: 0 | 1) => {
    const on = shown === index;
    return {
      'aria-hidden': !on,
      className: `flex flex-col gap-3 ${on ? 'relative' : 'absolute inset-0 overflow-hidden'}`,
      style: {
        opacity: on ? 1 : 0,
        transform: `translateX(${on ? 0 : index ? 24 : -24}px)`,
        visibility: on ? 'visible' : 'hidden',
        transition: `opacity 300ms ease, transform 460ms cubic-bezier(.32,.72,0,1), visibility 0s linear ${on ? 0 : 460}ms`,
      } as React.CSSProperties,
    };
  };

  return (
    <>
      <div
        role="group"
        aria-label="Bilet listesi"
        className="relative grid grid-cols-2 rounded-[18px] bg-[#E6E6E2] p-1"
      >
        <span
          aria-hidden
          className="absolute left-1 top-1 h-11 w-[calc(50%-4px)] rounded-[14px] bg-white"
          style={{
            boxShadow: '0 2px 8px rgba(22,23,27,.08)',
            transform: `translateX(${shown * 100}%)`,
            transition: 'transform 420ms cubic-bezier(.34,1.3,.64,1)',
          }}
        />
        {LISTS.map((label, index) => (
          <button
            key={label}
            type="button"
            aria-pressed={shown === index}
            onClick={() => setShown(index as 0 | 1)}
            className="relative h-11 border-0 bg-transparent text-[15px] font-extrabold"
          >
            {label}
          </button>
        ))}
      </div>

      <div className="relative">
        <div {...panel(0)}>
          {coming.length ? (
            coming.map((ticket) => <ComingTicket key={ticket.id} ticket={ticket} />)
          ) : (
            <Notice
              icon={Ticket}
              title="Aktif biletin yok"
              text="Yeni bir sefer arayıp koltuğunu seçebilirsin."
            >
              <Link href="/" className="btn btn-brand h-12 text-base no-underline">
                Sefer ara
              </Link>
            </Notice>
          )}
        </div>
        <div {...panel(1)}>
          {over.length ? (
            over.map((ticket) => <PastTicket key={ticket.id} ticket={ticket} />)
          ) : (
            <Notice
              icon={Ticket}
              title="Geçmiş yolculuk yok"
              text="Tamamlanan yolculukların burada listelenir."
            />
          )}
        </div>
      </div>
    </>
  );
}

function ComingTicket({ ticket }: { ticket: ListedTicket }) {
  const live = ticket.phase === 'live';
  const cancelled = ticket.phase === 'cancelled';
  return (
    <Link
      href={`/tickets/${ticket.id}`}
      className="flex overflow-hidden rounded-[22px] border border-sk-line bg-white text-inherit no-underline"
    >
      <span
        className={`flex w-[82px] flex-none flex-col items-center justify-center gap-0.5 py-4 ${
          live ? 'bg-sk-dark text-white' : 'bg-sk-bg text-sk-ink'
        } ${cancelled ? '!text-sk-ink3 line-through' : ''}`}
      >
        <span className="text-[11px] font-extrabold uppercase tracking-[0.1em]">{ticket.day}</span>
        <span className="num-md text-[22px] leading-[1.1] [font-stretch:118%]">
          {ticket.departure}
        </span>
      </span>
      <span className="relative flex min-w-0 flex-1 flex-col justify-center gap-1 border-l-2 border-dashed border-[#E1E1DC] py-3.5 pl-4 pr-3.5">
        <span className="text-[17px] font-extrabold">{ticket.route}</span>
        <span className="text-[13px] text-sk-ink2">
          Koltuk {ticket.seatNo} · {ticket.plate}
        </span>
        {ticket.status ? (
          <span className="inline-flex h-[22px] items-center gap-1.5 self-start rounded-[11px] bg-sk-tint px-2 text-[11px] font-extrabold uppercase tracking-[0.06em] text-sk-brandInk">
            {live ? <span aria-hidden className="live-dot h-1.5 w-1.5 text-sk-brand" /> : null}
            {ticket.status}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

function PastTicket({ ticket }: { ticket: ListedTicket }) {
  const [day, month] = ticket.date.split(' ');
  return (
    <Link
      href={`/tickets/${ticket.id}`}
      className="flex min-h-[72px] items-center gap-[14px] rounded-[22px] border border-sk-line bg-white px-4 text-inherit no-underline"
    >
      <span className="flex w-12 flex-none flex-col items-center">
        <span className="num-md text-xl leading-none [font-stretch:115%]">{day}</span>
        <span className="text-xs font-bold uppercase text-sk-ink3">{month}</span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <span className="text-base font-bold">{ticket.route}</span>
        <span className="text-[13px] text-sk-ink2">
          {ticket.departure} · Koltuk {ticket.seatNo} · {ticket.plate}
        </span>
      </span>
      <span
        className={`chip flex-none ${ticket.phase === 'cancelled' ? 'bg-sk-tint text-sk-brandInk' : 'bg-sk-okBg text-sk-ok'}`}
      >
        {ticket.status}
      </span>
    </Link>
  );
}
