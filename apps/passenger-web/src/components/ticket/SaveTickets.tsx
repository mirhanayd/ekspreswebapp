'use client';

import { useEffect } from 'react';
import { saveTickets, type SavedTicket } from '@/lib/saved-tickets';

/** Leaves the facts of these tickets on the phone, for the page that shows without a connection. */
export function SaveTickets({ tickets, add }: { tickets: SavedTicket[]; add?: boolean }) {
  useEffect(() => saveTickets(tickets, { add }), [add, tickets]);
  return null;
}
