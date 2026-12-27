/** Read by `public/offline.html`, which shows these when the phone has no connection. */
const KEY = 'ske-saved-tickets';

export type SavedTicket = {
  id: string;
  ticketNo: string;
  passenger: string;
  route: string;
  /** "28 Aralık Pazartesi" */
  date: string;
  departure: string;
  departsAt: string;
  seatNo: string;
  plate: string;
};

type Stored = { savedAt: number; tickets: SavedTicket[] };

function readStored(): SavedTicket[] {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null)?.tickets ?? [];
  } catch {
    return [];
  }
}

/**
 * Keeps the facts of the coming tickets on this phone; codes and prices stay on the server.
 * `add` joins one ticket to the stored ones instead of replacing them all.
 */
export function saveTickets(tickets: SavedTicket[], { add = false } = {}) {
  const others = add
    ? readStored().filter((stored) => !tickets.some((ticket) => ticket.id === stored.id))
    : [];
  try {
    const value: Stored = { savedAt: Date.now(), tickets: [...others, ...tickets] };
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Storage can be full or switched off; the app itself does not need it.
  }
}

export function forgetTickets() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored then.
  }
}
