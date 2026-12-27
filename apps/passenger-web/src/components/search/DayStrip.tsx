'use client';

import Link, { useLinkStatus } from 'next/link';
import { useEffect, useRef } from 'react';

export type StripDay = {
  key: string;
  href: string;
  top: string;
  main: string;
  /** What the chip leaves out, for screen readers: the month and the number of trips. */
  more?: string;
  /** Days without a trip stay selectable but step back visually. */
  quiet: boolean;
};

/** Days to pick from; the selected one is always scrolled into view. */
export function DayStrip({ days, selected }: { days: StripDay[]; selected: string }) {
  const strip = useRef<HTMLElement>(null);

  useEffect(() => {
    const chip = strip.current?.querySelector<HTMLElement>('[aria-current]');
    if (!strip.current || !chip) return;
    strip.current.scrollLeft = chip.offsetLeft - (strip.current.clientWidth - chip.offsetWidth) / 2;
  }, [selected]);

  return (
    <nav ref={strip} aria-label="Gün seç" className="scroll-x snap-none -mx-4 px-4 pb-0.5">
      {days.map((day) => (
        <Link
          key={day.key}
          href={day.href}
          replace
          scroll={false}
          aria-current={day.key === selected ? 'date' : undefined}
          className="flex-none rounded-2xl no-underline"
        >
          <Face day={day} on={day.key === selected} />
        </Link>
      ))}
    </nav>
  );
}

function Face({ day, on }: { day: StripDay; on: boolean }) {
  // The tapped day lights up at once; its trips follow when the server has answered.
  const dark = useLinkStatus().pending || on;
  const quiet = day.quiet && !dark;
  // `relative` keeps the hidden text inside the strip; else it would widen the whole page.
  return (
    <span
      className={`relative flex h-[54px] min-w-[54px] flex-col items-center justify-center gap-px rounded-2xl border px-1.5 transition-colors duration-[240ms] ${
        dark
          ? 'border-sk-dark bg-sk-dark text-white'
          : quiet
            ? 'border-transparent bg-[#E9E9E5] text-sk-ink2'
            : 'border-sk-line bg-white text-sk-ink'
      }`}
    >
      <span className={`text-[11px] font-bold ${quiet ? '' : 'opacity-80'}`}>{day.top}</span>
      <span className="text-lg font-extrabold leading-[1.1]">
        {day.main}
        {day.more ? <span className="sr-only"> {day.more}</span> : null}
      </span>
    </span>
  );
}
