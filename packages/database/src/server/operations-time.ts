/**
 * The timetable, the day filters and the reports run on Turkish time, whatever zone the server or
 * the browser is in. The timestamps themselves are stored as UTC without a zone.
 */
export const OPERATIONS_TIME_ZONE = 'Europe/Istanbul';

const DAY_MS = 24 * 60 * 60 * 1000;

const wallClock = new Intl.DateTimeFormat('en-US', {
  timeZone: OPERATIONS_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** What a clock in Türkiye shows at `instant`, written as if that reading were UTC. */
function wallClockAsUtc(instant: number) {
  const parts = wallClock.formatToParts(new Date(instant));
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  return Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
}

/** Calendar day in Türkiye as YYYY-MM-DD. */
export function operationsDay(value: Date | string | number = new Date()) {
  return new Date(wallClockAsUtc(new Date(value).getTime())).toISOString().slice(0, 10);
}

/** Moves a YYYY-MM-DD day by whole days. */
export function shiftOperationsDay(day: string, days: number) {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The instant at which a clock in Türkiye shows `time` on `day`; null when either is not real. */
export function operationsInstant(day: string, time = '00:00'): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const reading = Date.parse(`${day}T${time}:00.000Z`);
  if (Number.isNaN(reading) || new Date(reading).toISOString().slice(0, 10) !== day) return null;
  // The offset belongs to the instant being looked for, so the first guess is corrected once.
  const guess = reading - (wallClockAsUtc(reading) - reading);
  return new Date(reading - (wallClockAsUtc(guess) - guess));
}

/** First instant of the Turkish calendar day and of the day after it; null for an unreal day. */
export function operationsDayRange(day: string): { start: Date; end: Date } | null {
  const start = operationsInstant(day);
  const end = start && operationsInstant(shiftOperationsDay(day, 1));
  return start && end ? { start, end } : null;
}

/** Raw SQL returns timestamp columns as text without a zone; that text is UTC, not local time. */
export function utcDate(value: Date | string): Date {
  if (value instanceof Date) return value;
  const text = value.trim().replace(' ', 'T');
  const zone = /(z|[+-]\d{2}(?::?\d{2})?)$/i.exec(text.slice(10))?.[1];
  const date = new Date(!zone ? `${text}Z` : /^[+-]\d{2}$/.test(zone) ? `${text}:00` : text);
  if (Number.isNaN(date.getTime())) throw new Error('Invalid database timestamp.');
  return date;
}
