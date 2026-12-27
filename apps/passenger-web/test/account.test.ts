import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { safeReturnTo } from '../src/lib/auth';
import { campaignValidUntil, findCampaign, runningCampaigns } from '../src/lib/campaigns';
import { OFFLINE_MESSAGE, request, type RequestError } from '../src/lib/request';
import { forgetTickets, saveTickets, type SavedTicket } from '../src/lib/saved-tickets';
import {
  listedTicket,
  savedTicket,
  splitWallet,
  statusLabel,
  type WalletTicket,
} from '../src/lib/ticket-view';

describe('where sign-in goes on', () => {
  it('keeps addresses inside the app', () => {
    expect(safeReturnTo('/tickets/1?yeni=1')).toBe('/tickets/1?yeni=1');
    expect(safeReturnTo('/trips/1/seats#plan')).toBe('/trips/1/seats#plan');
  });

  it('refuses every way to name another site', () => {
    for (const value of [
      '//evil.example',
      '/\\evil.example',
      '/\\/evil.example',
      '/\t/evil.example',
      '/.//evil.example',
      '/tickets/..//evil.example',
      'https://evil.example',
      'javascript:alert(1)',
      'tickets',
      '',
      undefined,
    ]) {
      expect(safeReturnTo(value)).toBe('/');
    }
  });
});

describe('campaigns', () => {
  it('run until the end of their last day', () => {
    expect(campaignValidUntil).toBe('31 Aralık 2026');
    expect(runningCampaigns('2026-12-31').length).toBeGreaterThan(0);
    expect(runningCampaigns('2027-01-01')).toEqual([]);
  });

  it('cannot be opened after that', () => {
    vi.useFakeTimers({ now: new Date('2026-12-31T20:59:00Z') });
    expect(findCampaign('mobile-ilk-seyahat')?.reward).toBe('50 ₺');
    vi.setSystemTime(new Date('2026-12-31T21:00:00Z'));
    expect(findCampaign('mobile-ilk-seyahat')).toBeUndefined();
    vi.useRealTimers();
  });
});

describe('asking the server', () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (body: unknown, status = 200) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(body, { status })),
    );

  it('returns the answer', async () => {
    answer({ live: true });
    expect(await request('notifications/alighting')).toEqual({ live: true });
  });

  it('carries the reason of a refusal', async () => {
    answer(
      { message: 'Fiyat değişti.', code: 'PRICE_CHANGED', details: { totalMinor: 9000 } },
      409,
    );
    const error = await request('checkout/order', 'POST', {}).catch((cause: RequestError) => cause);
    expect(error).toMatchObject({
      message: 'Fiyat değişti.',
      status: 409,
      code: 'PRICE_CHANGED',
      details: { totalMinor: 9000 },
    });
  });

  it('has no status when no usable answer came back', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const lost = (await request('tickets').catch((cause) => cause)) as RequestError;
    expect(lost.message).toBe(OFFLINE_MESSAGE);
    expect(lost.status).toBeUndefined();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>Bad gateway</html>', { status: 502 })),
    );
    expect(((await request('tickets').catch((cause) => cause)) as RequestError).message).toBe(
      OFFLINE_MESSAGE,
    );
  });
});

const NOW = Date.parse('2026-12-27T10:00:00Z');
const ticket = (id: string, departure: string, tripStatus = 'scheduled'): WalletTicket => ({
  id,
  tripSeat: { seatNo: '7' },
  trip: {
    id: `trip-${id}`,
    status: tripStatus,
    departureTime: new Date(departure),
    bus: { plateNumber: '56 SKE 01' },
    route: {
      origin: { name: 'Siirt Terminali' },
      destination: { name: 'Diyarbakır Şehirlerarası Terminali' },
    },
  },
});

describe('the wallet', () => {
  it('keeps a cancelled trip among the coming ones until its departure', () => {
    const { coming, over } = splitWallet(
      {
        active: [ticket('late', '2026-12-30T06:00:00Z'), ticket('soon', '2026-12-28T06:00:00Z')],
        past: [ticket('old', '2026-12-01T06:00:00Z')],
        cancelled: [
          ticket('dropped', '2026-12-29T06:00:00Z', 'cancelled'),
          ticket('forgotten', '2026-12-20T06:00:00Z', 'cancelled'),
        ],
      },
      NOW,
    );
    expect(coming.map(({ id }) => id)).toEqual(['soon', 'dropped', 'late']);
    expect(over.map(({ id }) => id)).toEqual(['forgotten', 'old']);
  });

  it('says how a trip is going', () => {
    expect(statusLabel('upcoming', 'scheduled')).toBeNull();
    expect(statusLabel('live', 'boarding')).toBe('Biniş başladı');
    expect(statusLabel('live', 'in_transit')).toBe('Yolda');
    expect(statusLabel('past', 'completed')).toBe('Tamamlandı');
    expect(statusLabel('past', 'scheduled')).toBe('Tarihi geçti');
    expect(statusLabel('cancelled', 'scheduled')).toBe('İptal edildi');
  });

  it('writes times and places the way the app shows them', () => {
    vi.useFakeTimers({ now: NOW });
    expect(listedTicket(ticket('a', '2026-12-27T21:30:00Z'), 'upcoming')).toEqual({
      id: 'a',
      phase: 'upcoming',
      day: 'Yarın',
      date: '28 Ara',
      departure: '00:30',
      route: 'Siirt → Diyarbakır',
      seatNo: '7',
      plate: '56 SKE 01',
      status: null,
    });
    vi.useRealTimers();
  });
});

describe('tickets kept for a phone without a connection', () => {
  const stored = new Map<string, string>();
  const read = () =>
    (JSON.parse(stored.get('ske-saved-tickets') ?? '{"tickets":[]}') as { tickets: SavedTicket[] })
      .tickets;
  const facts = (id: string) =>
    savedTicket({
      ...ticket(id, '2026-12-28T06:00:00Z'),
      ticketNo: `TKT-${id}`,
      order: { passengerFirstName: 'Rojda', passengerLastName: 'Aslan' },
    });

  beforeEach(() => {
    stored.clear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('hold what the door needs and nothing about codes, money or contact data', () => {
    expect(facts('a')).toEqual({
      id: 'a',
      ticketNo: 'TKT-a',
      passenger: 'Rojda Aslan',
      route: 'Siirt → Diyarbakır',
      date: '28 Aralık Pazartesi',
      departure: '09:00',
      departsAt: '2026-12-28T06:00:00.000Z',
      seatNo: '7',
      plate: '56 SKE 01',
    });
  });

  it('replace the list, join one ticket and go away at sign-out', () => {
    saveTickets([facts('a'), facts('b')]);
    saveTickets([facts('c')], { add: true });
    saveTickets([facts('a')], { add: true });
    expect(read().map(({ id }) => id)).toEqual(['b', 'c', 'a']);
    saveTickets([facts('b')]);
    expect(read().map(({ id }) => id)).toEqual(['b']);
    forgetTickets();
    expect(stored.size).toBe(0);
  });

  it('survive storage that is broken or switched off', () => {
    stored.set('ske-saved-tickets', '{');
    saveTickets([facts('a')], { add: true });
    expect(read()).toHaveLength(1);
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => saveTickets([facts('a')], { add: true })).not.toThrow();
    expect(forgetTickets).not.toThrow();
  });
});
