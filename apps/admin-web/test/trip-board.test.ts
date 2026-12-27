import { describe, expect, it } from 'vitest';
import type { AdminTrip, AuditEntry, DriverRecord, FleetTrip } from '../src/lib/admin-types';
import { auditDetails, auditTitle } from '../src/lib/audit-text';
import { signalAge } from '../src/lib/fleet-map';
import { createTemporaryPassword } from '../src/lib/temporary-password';
import {
  attentionList,
  busConflict,
  groupByDay,
  isLateToStart,
  matchesFilter,
  matchesSearch,
  tripPeriod,
} from '../src/lib/trip-board';
import {
  dayKey,
  formatClock,
  formatDuration,
  formatMoney,
  operationsInstant,
  shiftDay,
} from '../src/lib/trip-status';

const now = new Date('2026-12-27T21:20:00Z'); // 00:20 on the 28th in Turkey

let serial = 0;
function trip(change: Partial<AdminTrip> = {}): AdminTrip {
  serial += 1;
  const departureTime = change.departureTime ?? '2026-12-28T06:00:00.000Z';
  return {
    id: `00000000-0000-4000-8000-${String(serial).padStart(12, '0')}`,
    routeId: 'route',
    routeName: 'Siirt - Diyarbakır Ekspres',
    originName: 'Siirt',
    destinationName: 'Diyarbakır',
    busId: 'bus-1',
    plateNumber: '56 SKE 01',
    departureTime,
    arrivalTime: new Date(Date.parse(departureTime) + 3 * 3600_000).toISOString(),
    status: 'scheduled',
    basePrice: 350,
    totalSeats: 41,
    soldSeats: 0,
    driverId: 'driver-1',
    ...change,
  };
}

const drivers = [
  { id: 'driver-1', isActive: true },
  { id: 'driver-2', isActive: false },
] as DriverRecord[];

describe('operations time', () => {
  it('is Turkish, whatever zone the machine is set to', () => {
    expect(dayKey(now)).toBe('2026-12-28');
    expect(formatClock(now)).toBe('00:20');
    expect(operationsInstant('2026-12-28', '09:00')?.toISOString()).toBe(
      '2026-12-28T06:00:00.000Z',
    );
    expect(operationsInstant('', '09:00')).toBeNull();
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('writes money and durations as people read them', () => {
    expect([35000, 35050, 125000000, 0].map(formatMoney)).toEqual([
      '350\u00a0₺',
      '350,50\u00a0₺',
      '1.250.000\u00a0₺',
      '0\u00a0₺',
    ]);
    expect([45, 180, 195].map(formatDuration)).toEqual(['45 dk', '3 sa', '3 sa 15 dk']);
    expect([12, 200, 9000].map(signalAge)).toEqual(['12 sn', '3 dk', '2 sa']);
  });
});

describe('trip board', () => {
  it('lists the coming days first to last, and a running trip among them', () => {
    const today = trip();
    const lateToday = trip({ departureTime: '2026-12-28T20:30:00.000Z' });
    const tomorrow = trip({ departureTime: '2026-12-28T21:30:00.000Z' });
    const running = trip({ departureTime: '2026-12-27T19:00:00.000Z', status: 'in_transit' });
    const yesterday = trip({ departureTime: '2026-12-27T19:00:00.000Z', status: 'completed' });

    const all = [tomorrow, lateToday, yesterday, today, running];
    const upcoming = all.filter((item) => tripPeriod(item, now) === 'upcoming');
    expect(
      groupByDay(upcoming, 'upcoming', now).map((day) => [
        day.title,
        day.trips.map((item) => item.id),
      ]),
    ).toEqual([
      ['Dün · 27 Aralık Pazar', [running.id]],
      ['Bugün · 28 Aralık Pazartesi', [today.id, lateToday.id]],
      ['Yarın · 29 Aralık Salı', [tomorrow.id]],
    ]);
    const past = trip({ departureTime: '2026-12-25T06:00:00.000Z' });
    expect(groupByDay([past, yesterday], 'past', now).map((day) => day.key)).toEqual([
      '2026-12-27',
      '2026-12-25',
    ]);
  });

  it('finds trips by what an operator would type', () => {
    const item = trip({ plateNumber: '56 SKE 07' });
    for (const query of ['ske 07', '56ske07', 'SIIRT', 'diyarbakir', 'ayşe', 'AYSE yılmaz', '']) {
      expect(matchesSearch(item, query, 'Ayşe Yılmaz'), query).toBe(true);
    }
    expect(matchesSearch(item, 'batman', 'Ayşe Yılmaz')).toBe(false);
  });

  it('counts a trip as without driver only while one is still needed', () => {
    expect(matchesFilter(trip({ driverId: null }), 'unassigned')).toBe(true);
    expect(matchesFilter(trip({ driverId: null, status: 'cancelled' }), 'unassigned')).toBe(false);
    expect(matchesFilter(trip(), 'unassigned')).toBe(false);
    expect(matchesFilter(trip({ status: 'boarding' }), 'boarding')).toBe(true);
  });

  it('warns when the bus is already on the road at that time', () => {
    const planned = trip();
    const plan = (day: string, time: string) => {
      const departureTime = operationsInstant(day, time)!;
      return {
        busId: 'bus-1',
        departureTime,
        arrivalTime: new Date(departureTime.getTime() + 3 * 3600_000),
      };
    };
    expect(busConflict([planned], plan('2026-12-28', '11:59'))).toBe(planned);
    expect(busConflict([planned], plan('2026-12-28', '12:00'))).toBeUndefined();
    expect(busConflict([planned], plan('2026-12-28', '10:00'), planned.id)).toBeUndefined();
    const cancelled = trip({ status: 'cancelled' });
    expect(busConflict([cancelled], plan('2026-12-28', '10:00'))).toBeUndefined();
  });
});

describe('what needs attention', () => {
  const vehicle = (change: Partial<FleetTrip>) =>
    ({
      ...trip({ status: 'in_transit' }),
      tripId: 'moving',
      status: 'in_transit',
      ageSeconds: 5,
      ...change,
    }) as unknown as FleetTrip;

  it('names each problem once, the most urgent first', () => {
    const late = trip({ departureTime: '2026-12-27T20:50:00.000Z' });
    const forgotten = trip({ departureTime: '2026-12-26T10:00:00.000Z' });
    const unfinished = trip({ departureTime: '2026-12-27T14:00:00.000Z', status: 'in_transit' });
    const alone = trip({ driverId: null });
    const blocked = trip({ driverId: 'driver-2' });
    const fine = trip();

    const list = attentionList(
      [alone, fine, blocked, forgotten, unfinished, late],
      [
        vehicle({ tripId: 'quiet', ageSeconds: 600 }),
        vehicle({ tripId: 'never', ageSeconds: null }),
        vehicle({ tripId: 'talking', ageSeconds: 12 }),
        vehicle({ tripId: 'at-platform', status: 'boarding', ageSeconds: null }),
        vehicle({ tripId: unfinished.id, ageSeconds: 9000 }),
      ],
      drivers,
      now,
    );
    expect(list.map((item) => [item.kind, item.tripId, item.minutes])).toEqual([
      ['late', late.id, 30],
      ['silent', 'quiet', 10],
      ['silent', 'never', null],
      ['unfinished', unfinished.id, 260],
      ['inactive', blocked.id, null],
      ['unassigned', alone.id, null],
    ]);
  });

  it('gives a driver a quarter of an hour before calling a trip late', () => {
    const at = (minutes: number) =>
      trip({ departureTime: new Date(now.getTime() - minutes * 60_000).toISOString() });
    expect(isLateToStart(at(14), now)).toBe(false);
    expect(isLateToStart(at(15), now)).toBe(true);
    expect(isLateToStart({ ...at(15), status: 'in_transit' }, now)).toBe(false);
  });
});

describe('audit entries', () => {
  const entry = (change: Partial<AuditEntry>): AuditEntry => ({
    id: '1',
    action: 'update',
    entity: 'trip',
    entityId: 'trip',
    subject: 'Siirt - Diyarbakır Ekspres',
    departureTime: null,
    before: null,
    after: null,
    reason: null,
    createdAt: now.toISOString(),
    actor: 'Demo Yönetici',
    ...change,
  });

  it('read as sentences, not as fields', () => {
    const update = entry({
      before: { price: '350', departureTime: '2026-12-28T06:00:00.000Z' },
      after: { price: '400.5', departureTime: '2026-12-28T07:30:00.000Z' },
    });
    expect(auditTitle(update)).toBe('Sefer değiştirildi');
    expect(auditDetails(update)).toEqual([
      'Kalkış: 28 Ara 09:00 → 28 Ara 10:30',
      'Fiyat: 350\u00a0₺ → 400,50\u00a0₺',
    ]);

    const cancel = entry({
      action: 'cancel',
      before: { status: 'scheduled' },
      after: { status: 'cancelled', tickets: '3', refundMinor: '105000' },
      reason: 'Araç arızası',
    });
    expect(auditDetails(cancel)).toEqual([
      '3 bilet iptal edildi, iade tutarı 1.050\u00a0₺',
      'Gerekçe: Araç arızası',
    ]);

    const replaced = entry({
      entity: 'trip_driver',
      action: 'replace',
      before: { driver: 'Ali Veli' },
      after: { driver: 'Ayşe Yılmaz' },
    });
    expect(auditTitle(replaced)).toBe('Şoför değiştirildi');
    expect(auditDetails(replaced)).toEqual(['Şoför: Ali Veli → Ayşe Yılmaz']);

    const account = entry({ entity: 'driver', action: 'create', after: { isActive: 'true' } });
    expect(auditTitle(account)).toBe('Şoför hesabı açıldı');
    expect(auditDetails(account)).toEqual([]);
  });
});

describe('temporary passwords', () => {
  it('are long, random and easy to read out', () => {
    const made = Array.from({ length: 200 }, createTemporaryPassword);
    expect(new Set(made).size).toBe(200);
    for (const password of made) {
      expect(password).toMatch(/^([a-km-np-z2-9]{4}-){3}[a-km-np-z2-9]{4}$/);
    }
  });
});
