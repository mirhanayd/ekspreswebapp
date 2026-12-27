import { dayOf, daysBetween, TIME_ZONE, today } from './days';

const TR = 'tr-TR';
type Moment = string | Date;

const zoned = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat(TR, { timeZone: TIME_ZONE, ...options });
  return (value: Moment) => formatter.format(new Date(value));
};

/** Every clock time in the app is the time in Türkiye, wherever the server or the phone is. */
export const formatTime = zoned({ hour: '2-digit', minute: '2-digit' });
/** "28 Aralık" */
export const formatDayMonth = zoned({ day: 'numeric', month: 'long' });
/** "28 Ara" */
export const formatDayShort = zoned({ day: 'numeric', month: 'short' });
/** "28 Aralık Pazartesi" */
export const formatLongDate = zoned({ weekday: 'long', day: 'numeric', month: 'long' });
/** "Pzt" */
export const formatWeekday = zoned({ weekday: 'short' });
/** "Ara" */
export const formatMonth = zoned({ month: 'short' });
/** "Aralık 2026" */
export const formatMonthYear = zoned({ month: 'long', year: 'numeric' });

const NEAR_DAYS: Record<number, string> = { [-1]: 'Dün', 0: 'Bugün', 1: 'Yarın' };

/** "Bugün", "Yarın" or "Dün"; other days are named by their date: "28 Aralık", short "28 Ara". */
export function formatNearDay(value: Moment, { now = today(), short = false } = {}): string {
  return (
    NEAR_DAYS[daysBetween(now, dayOf(value))] ??
    (short ? formatDayShort(value) : formatDayMonth(value))
  );
}

/** 450 → "450 ₺", 275.5 → "275,50 ₺"; the sign never wraps to a line of its own. */
export function formatPrice(value: number): string {
  const digits = Number.isInteger(value) ? 0 : 2;
  return `${value.toLocaleString(TR, { minimumFractionDigits: digits, maximumFractionDigits: 2 })}\u00a0₺`;
}

export function formatMinorPrice(minor: number): string {
  return formatPrice(minor / 100);
}

/** Minutes → "3 sa 20 dk" (drops the hour part below 60 minutes). */
export function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const rest = safe % 60;
  if (!hours) return `${rest} dk`;
  return rest ? `${hours} sa ${rest} dk` : `${hours} sa`;
}

export function minutesBetween(from: Moment, to: Moment): number {
  return Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000);
}

/**
 * Terminal names are long ("Diyarbakır Şehirlerarası Terminali"), so tight places use the
 * settlement name alone.
 */
export function placeShortName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

/** 7.2 → "7,2" (one decimal, Turkish comma). */
/** Tenths matter close to the stop; further away they would only flicker. */
export function formatKm(km: number): string {
  const tenths = Math.round(km * 10) / 10;
  return tenths < 10 ? tenths.toFixed(1).replace('.', ',') : String(Math.round(km));
}
