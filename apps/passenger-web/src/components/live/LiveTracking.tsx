'use client';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Bell, Check, ChevronRight } from 'lucide-react';
import type { TrackingBootstrap } from '@ekspres/database';
import { BackButton } from '@/components/nav/BackButton';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { useNotifications } from '@/components/notifications/NotificationProvider';
import type { NotificationPrefs } from '@/lib/alerts';
import { formatDuration, formatKm, formatTime, placeShortName } from '@/lib/format';
import { ApproachBar } from './ApproachBar';
import { useApproach, useTripRoad } from './useApproach';
import { useLivePosition, type TrackingEnd } from './useLivePosition';

/** The map is the heaviest part of the app; the panel with the remaining road does not wait for it. */
const LiveMap = dynamic(() => import('./LiveMap'), { ssr: false });

/** A position is good to some fifty metres and a terminal is a large place. */
const ARRIVED_KM = 0.15;
/** Shorter screens start with the small panel, so that some of the map is left. */
const SHORT_SCREEN_PX = 640;
/** With less map than this in view, the name under the pin would lie behind the camera button. */
const NAMED_MAP_PX = 350;

/**
 * Live tracking of the passenger's own bus: the map, and a panel with the distance left, the time
 * of arrival and the alerts that are still to come.
 */
export function LiveTracking({ bootstrap }: { bootstrap: TrackingBootstrap }) {
  const { ticketId, seatNo, trip, alighting } = bootstrap;
  const { prefs, openSettings, bannerVisible, dismissBanner } = useNotifications();
  const { position, signal, ended } = useLivePosition(bootstrap);
  const road = useTripRoad(bootstrap);
  const approach = useApproach(road, position);
  const passing = usePassing(approach?.km);
  const [screen, screenHeight] = useHeight<HTMLDivElement>();
  const [panel, panelHeight] = useHeight<HTMLElement>();
  const [details, setDetails] = useState(true);
  useEffect(() => {
    if (window.innerHeight < SHORT_SCREEN_PX) setDetails(false);
  }, []);

  const arrived =
    ended === 'finished' || (!ended && approach !== null && approach.km <= ARRIVED_KM);
  // "1 km kaldı" says nothing any more once the panel below says that the bus is there.
  useEffect(() => {
    if (arrived && bannerVisible) dismissBanner();
  }, [arrived, bannerVisible, dismissBanner]);
  const reached = (km: number) => approach !== null && approach.km <= km;
  const sent = { 5: prefs.km5 && reached(5), 1: prefs.km1 && reached(1) };
  const planned = formatTime(alighting.plannedTime);
  // Minutes counted from an old position would promise too much.
  const estimate =
    approach && position && signal.level !== 'stale'
      ? formatTime(new Date(Date.parse(position.recordedAt) + approach.minutes * 60_000))
      : null;
  const seat = `Koltuk ${seatNo}`;
  const subtitle = `${alighting.name} · ${seat}`;

  return (
    <div ref={screen} className="relative h-[100dvh] w-full overflow-hidden bg-[#ECECE6]">
      <LiveMap
        road={road}
        position={position}
        stopName={alighting.name}
        stopNote={`İnişin · ${planned}`}
        named={screenHeight - panelHeight >= NAMED_MAP_PX}
        bottomInset={panelHeight}
        sent={sent}
        flash={passing !== null}
      />

      <div
        className="absolute inset-x-4 z-[5] flex items-center gap-2.5"
        style={{ top: 'calc(14px + var(--safe-top))' }}
      >
        <BackButton fallback={`/tickets/${ticketId}`} className="!border-0" />
        <span
          className="inline-flex h-11 min-w-0 items-center gap-2 whitespace-nowrap rounded-full bg-white px-3.5 text-[13px] font-bold"
          style={{ boxShadow: '0 6px 16px rgba(22,23,27,.14)' }}
        >
          {signal.level === 'live' ? (
            <span aria-hidden className="live-dot h-2 w-2 flex-none text-sk-brand" />
          ) : (
            <span aria-hidden className="h-2 w-2 flex-none rounded-full bg-[#B9BAB5]" />
          )}
          <span className="truncate font-extrabold text-sk-brandInk">{signal.label}</span>
          <span className="flex-none">{trip.bus.plateNumber}</span>
        </span>
        <span className="ml-auto flex-none">
          <NotificationBell tone="light" subtitle={subtitle} />
        </span>
      </div>

      <section
        ref={panel}
        aria-label="Yolculuk durumu"
        className="fixed-col bottom-0 z-[6] box-border rounded-t-[30px] bg-white px-5 pt-[26px]"
        style={{
          paddingBottom: 'calc(24px + var(--safe-bottom))',
          boxShadow: '0 -18px 40px -16px rgba(22,23,27,.28)',
        }}
      >
        {arrived ? (
          <ArrivedPanel stopName={alighting.name} />
        ) : ended ? (
          <EndedPanel reason={ended} ticketId={ticketId} tripId={trip.id} />
        ) : (
          <>
            <button
              type="button"
              aria-expanded={details}
              aria-label={details ? 'Ayrıntıları gizle' : 'Ayrıntıları göster'}
              onClick={() => setDetails((current) => !current)}
              className="absolute inset-x-0 top-0 grid h-[26px] w-full place-items-center border-0 bg-transparent"
            >
              <span aria-hidden className="h-1 w-10 rounded-sm bg-[#DCDCD6]" />
            </button>
            <div className="flex flex-col gap-[14px]">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-[3px]">
                  <span className="eyebrow">İniş durağın</span>
                  <h1 className="m-0 text-[22px] font-extrabold leading-tight">{alighting.name}</h1>
                </div>
                <div className="flex flex-none flex-col items-end gap-[3px]">
                  <span className="eyebrow">{estimate ? 'Tahmini varış' : 'Planlanan varış'}</span>
                  <span className="num-md text-[22px] leading-tight [font-stretch:115%]">
                    {estimate ?? planned}
                  </span>
                </div>
              </div>

              {approach ? (
                <>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="num text-[62px] leading-[0.9] tracking-[-0.035em]">
                      {formatKm(approach.km)}
                    </span>
                    <span className="text-xl font-extrabold">km</span>
                    <span className="ml-auto whitespace-nowrap text-base font-bold text-sk-ink2">
                      {estimate ? `≈ ${formatDuration(approach.minutes)}` : 'son konuma göre'}
                    </span>
                  </div>
                  <ApproachBar km={approach.km} prefs={prefs} passing={passing} />
                </>
              ) : (
                <p className="m-0 rounded-[18px] bg-[#F4F4F1] px-4 py-3.5 text-sm leading-snug text-[#3F434B]">
                  <b className="mb-0.5 block text-[15px] text-sk-ink">
                    {trip.status === 'boarding' ? 'Biniş başladı' : 'Konum bekleniyor'}
                  </b>
                  Otobüs konum gönderince kalan yol ve tahmini varış burada görünür.
                </p>
              )}

              {details ? (
                <>
                  <button
                    type="button"
                    onClick={() => openSettings(subtitle)}
                    className="flex min-h-14 items-center gap-3 rounded-[18px] border-0 bg-[#F4F4F1] px-3 text-left"
                  >
                    <span className="grid h-9 w-9 flex-none place-items-center rounded-[11px] bg-sk-tint text-sk-brand">
                      <Bell size={18} strokeWidth={2} aria-hidden />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[15px] font-extrabold">İniş hatırlatıcı</span>
                      <span className="text-[13px] text-sk-ink2">{reminder(prefs, reached)}</span>
                    </span>
                    <ChevronRight
                      size={16}
                      strokeWidth={2.4}
                      aria-hidden
                      className="text-[#9A9EA5]"
                    />
                  </button>

                  <div className="flex items-center gap-3">
                    <Image
                      src="/brand/coach.jpg"
                      alt=""
                      width={64}
                      height={40}
                      className="h-10 w-16 flex-none rounded-[10px] object-cover [object-position:64%_62%]"
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-sm font-extrabold">{seat}</span>
                      <span className="truncate text-[13px] text-sk-ink2">
                        {[trip.bus.plateNumber, trip.bus.model].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </div>
                </>
              ) : null}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function reminder(prefs: NotificationPrefs, reached: (km: number) => boolean) {
  const state = (km: number, on: boolean) =>
    `${km} km ${!on ? 'kapalı' : reached(km) ? 'gönderildi' : 'bekliyor'}`;
  return `${state(5, prefs.km5)} · ${state(1, prefs.km1)}`;
}

function ArrivedPanel({ stopName }: { stopName: string }) {
  return (
    <div role="status" className="pop-in flex flex-col items-center gap-3 text-center">
      <span className="grid h-[76px] w-[76px] place-items-center rounded-full bg-sk-dark text-white">
        <Check size={34} strokeWidth={3} aria-hidden />
      </span>
      <h1 className="m-0 mt-1 text-2xl font-extrabold">
        {placeShortName(stopName)} durağına vardın
      </h1>
      <p className="m-0 max-w-[300px] text-[15px] leading-snug text-sk-ink2">
        İyi günler. İnerken eşyalarını unutma.
      </p>
      <Link href="/" data-nav="replace" className="btn btn-brand mt-2 w-full no-underline">
        Ana sayfaya dön
      </Link>
    </div>
  );
}

function EndedPanel({
  reason,
  ticketId,
  tripId,
}: {
  reason: Exclude<TrackingEnd, 'finished'>;
  ticketId: string;
  tripId: string;
}) {
  const signedOut = reason === 'signed-out';
  const back = encodeURIComponent(`/trips/${tripId}/live?ticketId=${ticketId}`);
  return (
    <div role="alert" className="flex flex-col gap-2 text-center">
      <h1 className="m-0 text-xl font-extrabold">
        {signedOut ? 'Oturumun kapandı' : 'Bu bilet artık geçerli değil'}
      </h1>
      <p className="m-0 text-[15px] leading-snug text-sk-ink2">
        {signedOut
          ? 'Otobüsü izlemeye devam etmek için yeniden giriş yap.'
          : 'Sefer ya da bilet iptal edildi. Ayrıntılar biletinde.'}
      </p>
      <Link
        href={signedOut ? `/login?returnTo=${back}` : `/tickets/${ticketId}`}
        data-nav="replace"
        className="btn btn-brand mt-3 w-full no-underline"
      >
        {signedOut ? 'Giriş yap' : 'Bilete git'}
      </Link>
    </div>
  );
}

/** The alert distance the bus is passing right now; also asks the server for its alert. */
function usePassing(km: number | undefined) {
  const { checkBanners } = useNotifications();
  const [passing, setPassing] = useState<5 | 1 | null>(null);
  const before = useRef<number | undefined>(undefined);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), []);
  useEffect(() => {
    const last = before.current;
    before.current = km;
    if (km === undefined || last === undefined) return;
    const passed = ([1, 5] as const).find((mark) => last > mark && km <= mark);
    if (!passed) return;
    setPassing(passed);
    timers.current.push(
      window.setTimeout(() => setPassing(null), 1400),
      window.setTimeout(checkBanners, 2000),
      window.setTimeout(checkBanners, 6000),
    );
  }, [checkBanners, km]);
  return passing;
}

/** The current height of an element, for the map that lies behind it. */
function useHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, height] as const;
}
