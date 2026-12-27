import type { Passenger } from '@/components/DriverProvider';

/**
 * Boarding marks the server has not confirmed yet, by ticket. They are kept on the phone, so a
 * mark made without signal is sent later instead of being lost; only the last one per passenger
 * matters. No name or phone number is stored.
 */
export type PendingMarks = Record<string, Passenger['boardingStatus']>;

const KEY = 'ske-driver-marks:';
const STATUSES = ['pending', 'boarded', 'alighted', 'no_show'];

export function readMarks(tripId: string): PendingMarks {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(KEY + tripId) ?? '{}');
    return Object.fromEntries(
      Object.entries(saved as object).filter(([, status]) => STATUSES.includes(status)),
    );
  } catch {
    return {};
  }
}

export function writeMarks(tripId: string, marks: PendingMarks) {
  try {
    if (Object.keys(marks).length) window.localStorage.setItem(KEY + tripId, JSON.stringify(marks));
    else window.localStorage.removeItem(KEY + tripId);
  } catch {
    // Without storage the marks still live in memory until the page is closed.
  }
}

/** The passenger list as the driver should see it: the server's, with the unsent marks on top. */
export function withMarks(manifest: Passenger[], marks: PendingMarks) {
  return Object.keys(marks).length
    ? manifest.map((passenger) =>
        marks[passenger.ticketId]
          ? { ...passenger, boardingStatus: marks[passenger.ticketId] }
          : passenger,
      )
    : manifest;
}
