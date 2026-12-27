import type { NotificationPrefs } from '@/lib/alerts';

/** The last stretch of road that the bar shows. */
const APPROACH_KM = 8;
/** Room on the right for half of the pin. */
const TRACK = '(100% - 9px)';
const left = (km: number, shift = 0) =>
  `calc(${TRACK} * ${Math.min(1, Math.max(0, (APPROACH_KM - km) / APPROACH_KM))} - ${shift}px)`;

/** The last 8 km to the stop: the bus moves along it past the points where the alerts go out. */
export function ApproachBar({
  km,
  prefs,
  passing,
}: {
  km: number;
  prefs: NotificationPrefs;
  /** The alert point the bus is passing right now, which pops for a moment. */
  passing: 5 | 1 | null;
}) {
  const marks = [
    { at: 5, on: prefs.km5 },
    { at: 1, on: prefs.km1 },
  ];
  return (
    <div aria-hidden className="relative h-11">
      <span className="absolute left-0 right-[9px] top-[9px] h-1.5 rounded-sm bg-[#ECECE8]" />
      <span
        className="absolute left-0 top-[9px] h-1.5 rounded-sm bg-sk-ink"
        style={{ width: left(km), transition: 'width 900ms linear' }}
      />
      {marks.map(({ at, on }) => (
        <span
          key={at}
          className={`absolute top-[3px] box-border h-[18px] w-[18px] rounded-full border-[2.5px] ${
            on ? 'border-sk-brand' : 'border-[#C9C9C3]'
          } ${on && km <= at ? 'bg-sk-brand' : 'bg-white'}`}
          style={{
            left: left(at, 9),
            transform: `scale(${passing === at ? 1.35 : 1})`,
            transition: 'background 300ms ease, transform 420ms var(--ease-spring)',
          }}
        />
      ))}
      <svg width="18" height="22" viewBox="0 0 34 40" className="absolute -top-0.5 right-0">
        <path d="M17 39S32 26.5 32 15.5A15 15 0 0 0 2 15.5C2 26.5 17 39 17 39z" fill="#C8231B" />
        <circle cx="17" cy="15.5" r="6" fill="#fff" />
      </svg>
      <span
        className="absolute top-0.5 box-border h-5 w-5 rounded-full border-[3px] border-white bg-sk-ink"
        style={{
          left: left(km, 10),
          boxShadow: '0 2px 8px rgba(22,23,27,.35)',
          transition: 'left 900ms linear',
        }}
      />
      <span className="absolute left-0 top-[26px] text-[11px] font-bold text-sk-ink3">8 km</span>
      {marks.map(({ at, on }) => (
        <span
          key={at}
          className={`absolute top-[26px] text-[11px] font-extrabold ${
            on ? 'text-sk-brandInk' : 'text-sk-ink3'
          }`}
          style={{ left: left(at, 14) }}
        >
          {at} km
        </span>
      ))}
    </div>
  );
}
