'use client';

import { X } from 'lucide-react';
import { useNav } from '@/components/nav/NavProvider';
import { useNotifications } from './NotificationProvider';

/** Drops in from the top with a spring when an alighting alert arrives while the app is open. */
export function AlightingBanner() {
  const { banner, bannerVisible, dismissBanner } = useNotifications();
  const nav = useNav();

  function open() {
    dismissBanner();
    const target = banner && new URL(banner.url, window.location.href);
    if (target && target.pathname !== window.location.pathname) nav.push(banner.url);
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed-col z-[70] px-[10px]"
      style={{
        top: 'calc(10px + var(--safe-top))',
        transform: bannerVisible ? 'translateY(0) scale(1)' : 'translateY(-150px) scale(.94)',
        opacity: bannerVisible ? 1 : 0,
        visibility: bannerVisible ? 'visible' : 'hidden',
        transition: `transform 700ms cubic-bezier(.34,1.45,.64,1), opacity 260ms ease, visibility 0s linear ${
          bannerVisible ? 0 : 700
        }ms`,
        pointerEvents: bannerVisible ? 'auto' : 'none',
      }}
    >
      {banner ? (
        <div
          className="flex items-start rounded-[24px] bg-white/[0.97] text-sk-ink"
          style={{
            boxShadow: '0 22px 44px -14px rgba(22,23,27,.45), 0 0 0 1px rgba(22,23,27,.06)',
          }}
        >
          <button
            type="button"
            onClick={open}
            aria-label={`${banner.title}. ${banner.body} Haritayı aç`}
            className="flex min-w-0 flex-1 items-start gap-3 rounded-[24px] border-0 bg-transparent py-[14px] pl-3 text-left text-inherit"
          >
            <span
              className={`flex h-[46px] w-[46px] flex-none flex-col items-center justify-center rounded-[14px] text-white ${
                banner.threshold === 1 ? 'bg-sk-brand' : 'bg-sk-dark'
              }`}
            >
              <span className="num-md text-[19px] leading-none">{banner.threshold}</span>
              <span className="text-[9px] font-extrabold tracking-[0.06em]">KM</span>
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
              <span className="text-xs font-extrabold tracking-[0.06em] text-sk-ink2">
                KURTALAN EKSPRES
              </span>
              <span className="text-[15px] font-extrabold leading-tight">{banner.title}</span>
              <span className="text-sm leading-snug text-[#3F434B]">{banner.body}</span>
            </span>
          </button>
          <button
            type="button"
            aria-label="Uyarıyı kapat"
            onClick={dismissBanner}
            className="grid h-12 w-12 flex-none place-items-center rounded-full border-0 bg-transparent text-sk-ink2"
          >
            <X size={18} strokeWidth={2.4} aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  );
}
