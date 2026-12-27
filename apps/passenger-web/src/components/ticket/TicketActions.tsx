'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Bell, BellRing, Check, ChevronRight, Clock3, Share2 } from 'lucide-react';
import { useNotifications } from '@/components/notifications/NotificationProvider';
import { alertDistances } from '@/lib/alerts';

/** Opens the phone's share sheet, or copies the text where there is none and says so. */
export function ShareTicketButton({ title, text }: { title: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function share() {
    try {
      if (navigator.share) {
        await navigator.share({ title, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Dismissing the share sheet is not an error.
    }
  }

  return (
    <span className="relative">
      <button
        type="button"
        aria-label="Bileti paylaş"
        onClick={() => void share()}
        className="round-btn"
      >
        {copied ? (
          <Check size={19} strokeWidth={2.6} aria-hidden className="text-sk-ok" />
        ) : (
          <Share2 size={19} strokeWidth={2.2} aria-hidden />
        )}
      </button>
      <span
        role="status"
        className={
          copied
            ? 'absolute right-0 top-[50px] z-10 whitespace-nowrap rounded-xl bg-sk-dark px-3 py-2 text-[13px] font-bold text-white'
            : 'sr-only'
        }
      >
        {copied ? 'Bilet bilgisi kopyalandı' : ''}
      </span>
    </span>
  );
}

/** The ticket's "İniş bildirimleri" row, the live-tracking button and the not-yet-live note. */
export function TicketActions({
  stopName,
  seatNo,
  live,
  trackHref,
}: {
  stopName: string;
  seatNo: string;
  live: boolean;
  trackHref: string;
}) {
  const { prefs, notifyAny, permission, openSettings, allowDevice } = useNotifications();

  return (
    <>
      <div className="flex-none overflow-hidden rounded-[22px] border border-sk-line bg-white">
        <button
          type="button"
          onClick={() => openSettings(`${stopName} · Koltuk ${seatNo}`)}
          className="flex min-h-[66px] w-full items-center gap-3 border-0 bg-transparent px-3.5 py-3 text-left"
        >
          <span className="grid h-[42px] w-[42px] flex-none place-items-center rounded-[13px] bg-sk-tint text-sk-brand">
            <Bell size={20} strokeWidth={2} aria-hidden />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-[15px] font-extrabold">
              {notifyAny ? 'İniş bildirimleri açık' : 'İniş bildirimleri kapalı'}
            </span>
            <span className="text-[13px] leading-snug text-sk-ink2">
              {notifyAny
                ? `${stopName} durağına ${alertDistances(prefs)} kala`
                : 'İneceğin durağa yaklaşınca haber verelim'}
            </span>
          </span>
          <ChevronRight size={16} strokeWidth={2.4} aria-hidden className="text-[#9A9EA5]" />
        </button>
        {notifyAny && permission === 'default' ? (
          <button
            type="button"
            onClick={allowDevice}
            className="flex min-h-[52px] w-full items-center gap-2.5 border-0 border-t border-solid border-[#F0F0ED] bg-transparent px-4 text-left text-sm font-extrabold text-sk-brandInk"
          >
            <BellRing size={18} aria-hidden className="flex-none" />
            Telefon kilitliyken de haber ver
          </button>
        ) : null}
      </div>

      {live ? (
        <Link href={trackHref} className="btn btn-brand h-[58px] flex-none no-underline">
          <span aria-hidden className="live-dot h-2 w-2 text-white" />
          Canlı izle
        </Link>
      ) : (
        <div className="flex flex-none items-center gap-3 rounded-[20px] bg-[#E9E9E5] px-4 py-3.5 text-sm leading-snug text-[#3F434B]">
          <Clock3 size={18} aria-hidden className="flex-none" />
          Canlı takip, biniş başlayınca bu ekranda açılır.
        </div>
      )}
    </>
  );
}
