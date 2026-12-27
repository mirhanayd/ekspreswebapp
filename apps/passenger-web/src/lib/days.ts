/**
 * Calendar days as `YYYY-MM-DD`, always the day in Türkiye: the timetable follows Turkish clocks,
 * while the server runs on UTC and a phone can be set to any zone.
 */
export const TIME_ZONE = 'Europe/Istanbul';

const DAY_MS = 86_400_000;
const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE });
const midnightUtc = (day: string) => new Date(`${day}T00:00:00Z`);

export const dayOf = (value: Date | string) => isoDay.format(new Date(value));
export const today = () => dayOf(new Date());

export function addDays(day: string, count: number) {
  return new Date(midnightUtc(day).getTime() + count * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string) {
  return Math.round((midnightUtc(to).getTime() - midnightUtc(from).getTime()) / DAY_MS);
}

/** True for a day that exists; "2026-02-30" does not. */
export function isDay(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return !Number.isNaN(midnightUtc(value).getTime()) && addDays(value, 0) === value;
}

/** Noon of a day in Türkiye, for the formatters that take an instant. */
export const dayDate = (day: string) => new Date(`${day}T09:00:00Z`);

export const monthOf = (day: string) => day.slice(0, 7);

/** Moves a `YYYY-MM` month by whole months. */
export function shiftMonth(month: string, count: number) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
}

/** The days of a month in Monday-first weeks; `null` pads the first and the last week. */
export function monthGrid(month: string): Array<string | null> {
  const first = `${month}-01`;
  const lead = (midnightUtc(first).getUTCDay() + 6) % 7;
  const cells: Array<string | null> = Array.from({ length: lead }, () => null);
  for (let day = first; monthOf(day) === month; day = addDays(day, 1)) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}
