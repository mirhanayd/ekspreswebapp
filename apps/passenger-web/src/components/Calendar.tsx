'use client';

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { dayDate, monthGrid, monthOf, shiftMonth, today as currentDay } from '@/lib/days';
import { formatLongDate, formatMonthYear } from '@/lib/format';

const WEEKDAYS = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];

/** The app's own calendar: a brand-red selected day, an ink ring on today, past days muted. */
export function Calendar({
  value,
  onSelect,
  monthsAhead = 6,
}: {
  value: string;
  onSelect: (day: string) => void;
  monthsAhead?: number;
}) {
  const today = currentDay();
  const selected = value || today;
  const [month, setMonth] = useState(() => monthOf(selected));
  const cells = useMemo(() => monthGrid(month), [month]);
  const firstMonth = monthOf(today);
  const lastMonth = shiftMonth(firstMonth, monthsAhead);

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setMonth(shiftMonth(month, -1))}
          disabled={month <= firstMonth}
          aria-label="Önceki ay"
          className="round-btn border-0 bg-sk-bg disabled:opacity-35"
        >
          <ChevronLeft size={20} aria-hidden />
        </button>
        <p aria-live="polite" className="m-0 text-[17px] font-extrabold capitalize">
          {formatMonthYear(dayDate(`${month}-01`))}
        </p>
        <button
          type="button"
          onClick={() => setMonth(shiftMonth(month, 1))}
          disabled={month >= lastMonth}
          aria-label="Sonraki ay"
          className="round-btn border-0 bg-sk-bg disabled:opacity-35"
        >
          <ChevronRight size={20} aria-hidden />
        </button>
      </div>

      <div className="mt-4 grid grid-cols-7 gap-1">
        {WEEKDAYS.map((day) => (
          <span
            key={day}
            aria-hidden
            className="py-1 text-center text-[11px] font-bold uppercase text-sk-ink3"
          >
            {day}
          </span>
        ))}

        {cells.map((day, index) => {
          if (!day) return <span key={`pad-${index}`} aria-hidden />;
          const isPast = day < today;
          const isSelected = day === selected;

          return (
            <button
              key={day}
              type="button"
              disabled={isPast}
              aria-pressed={isSelected}
              aria-label={formatLongDate(dayDate(day))}
              onClick={() => onSelect(day)}
              className={`num-md grid aspect-square place-items-center rounded-full border-0 text-[15px] transition-colors ${
                isSelected
                  ? 'bg-sk-brand text-white'
                  : isPast
                    ? 'bg-transparent text-[#B9B9B3]'
                    : 'bg-transparent text-sk-ink hover:bg-sk-bg'
              } ${day === today && !isSelected ? 'ring-1 ring-inset ring-sk-ink/30' : ''}`}
            >
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
