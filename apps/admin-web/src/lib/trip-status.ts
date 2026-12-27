export type TripStatus = 'scheduled' | 'boarding' | 'in_transit' | 'completed' | 'cancelled';

export const tripStatusMeta: Record<TripStatus, { label: string; bg: string; fg: string }> = {
  scheduled: { label: 'Planlandı', bg: '#EEF0F3', fg: '#344054' },
  boarding: { label: 'Yolcu alımı', bg: '#FEF3C7', fg: '#92400E' },
  in_transit: { label: 'Yolda', bg: '#DBEAFE', fg: '#1E40AF' },
  completed: { label: 'Tamamlandı', bg: '#DCFCE7', fg: '#166534' },
  cancelled: { label: 'İptal', bg: '#FEE2E2', fg: '#991B1B' },
};

/** Solid tones for distribution bars; each status keeps its chip hue family. */
export const tripStatusBar: Record<TripStatus, string> = {
  scheduled: '#8A96A8',
  boarding: '#F59E0B',
  in_transit: '#3B82F6',
  completed: '#22C55E',
  cancelled: '#EF4444',
};

export const tripStatusOrder: TripStatus[] = [
  'scheduled',
  'boarding',
  'in_transit',
  'completed',
  'cancelled',
];

export function statusMeta(status: string) {
  return tripStatusMeta[status as TripStatus] ?? { label: status, bg: '#EEF0F3', fg: '#344054' };
}

export const isClosedTrip = (status: string) => status === 'completed' || status === 'cancelled';
/** Seats are on sale and the trip can still be changed or cancelled. */
export const isOpenTrip = (status: string) => status === 'scheduled' || status === 'boarding';
export const isRunningTrip = (status: string) => status === 'boarding' || status === 'in_transit';

export type TicketStatus = 'active' | 'used' | 'cancelled';

export const ticketStatusMeta: Record<
  TicketStatus,
  { label: string; tone: 'live' | 'neutral' | 'danger' }
> = {
  active: { label: 'Aktif', tone: 'live' },
  used: { label: 'Kullanıldı', tone: 'neutral' },
  cancelled: { label: 'İptal', tone: 'danger' },
};

export function ticketMeta(status: string) {
  return ticketStatusMeta[status as TicketStatus] ?? { label: status, tone: 'neutral' as const };
}

/** Operations run on Turkey time; server components render on UTC hosts. */
export const OPERATIONS_TIME_ZONE = 'Europe/Istanbul';
/** Turkey has kept this offset all year since 2016. */
const OPERATIONS_OFFSET = '+03:00';

const DAY_MS = 24 * 60 * 60 * 1000;

const zoned = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('tr-TR', { timeZone: OPERATIONS_TIME_ZONE, ...options });

const clock = zoned({ hour: '2-digit', minute: '2-digit' });
const shortDay = zoned({ day: '2-digit', month: 'short' });
const longDay = zoned({ day: 'numeric', month: 'long', weekday: 'long' });
const dateTime = zoned({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fullDateTime = zoned({
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: OPERATIONS_TIME_ZONE });

export const formatClock = (value: string | Date) => clock.format(new Date(value));
export const formatDay = (value: string | Date) => shortDay.format(new Date(value));
/** "28 Aralık Pazartesi" */
export const formatLongDay = (value: string | Date) => longDay.format(new Date(value));
/** "28 Ara 09:00" */
export const formatDayTime = (value: string | Date) => dateTime.format(new Date(value));
/** "28 Aralık 2026 09:00" */
export const formatDateTime = (value: string | Date) => fullDateTime.format(new Date(value));

/** YYYY-MM-DD in operations time, comparable with report day keys. */
export const dayKey = (value: string | Date) => isoDay.format(new Date(value));

export function shiftDay(key: string, days: number) {
  return new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The instant of a day and time an operator typed, or null while either is incomplete. */
export function operationsInstant(day: string, time: string) {
  const value = new Date(`${day}T${time}:00${OPERATIONS_OFFSET}`);
  return Number.isNaN(value.getTime()) ? null : value;
}

export function isSameOperationsDay(value: string | Date, reference: string | Date = new Date()) {
  return dayKey(value) === dayKey(reference);
}

/** Short operator-facing code derived from the trip id (no separate trip number exists). */
export function tripCode(id: string) {
  return `SF-${id.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
}

export function initials(firstName: string, lastName: string) {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toLocaleUpperCase('tr-TR');
}

/** "350 ₺"; kuruş are shown only when there are any. */
export function formatMoney(minor: number) {
  return `${(minor / 100).toLocaleString('tr-TR', {
    minimumFractionDigits: minor % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })}\u00a0₺`;
}

export function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} dk`;
  return rest ? `${hours} sa ${rest} dk` : `${hours} sa`;
}

/** Two trips overlap when their [departure, arrival] windows intersect. */
export function tripsOverlap(
  a: { departureTime: string | Date; arrivalTime: string | Date },
  b: { departureTime: string | Date; arrivalTime: string | Date },
) {
  return (
    new Date(a.departureTime).getTime() < new Date(b.arrivalTime).getTime() &&
    new Date(b.departureTime).getTime() < new Date(a.arrivalTime).getTime()
  );
}
