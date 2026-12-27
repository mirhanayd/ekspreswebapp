import type { AuditEntry } from './admin-types';
import { formatDayTime, formatMoney, statusMeta } from './trip-status';

const TITLES: Record<string, string> = {
  'trip create': 'Sefer açıldı',
  'trip update': 'Sefer değiştirildi',
  'trip cancel': 'Sefer iptal edildi',
  'trip override_status': 'Sefer durumu düzeltildi',
  'trip_driver assign': 'Şoför atandı',
  'trip_driver replace': 'Şoför değiştirildi',
  'trip_driver unassign': 'Şoför ataması kaldırıldı',
  'driver create': 'Şoför hesabı açıldı',
  'driver activate': 'Şoför hesabı etkinleştirildi',
  'driver deactivate': 'Şoför hesabı pasifleştirildi',
  'driver reset_password': 'Şoföre geçici şifre verildi',
};

const lira = (value: string) => formatMoney(Math.round(Number(value) * 100));

/** How each recorded field reads; a field that is not here says nothing an operator needs. */
// eslint-disable-next-line no-unused-vars
const FIELDS: Record<string, { label: string; text: (value: string) => string }> = {
  driver: { label: 'Şoför', text: (value) => value },
  bus: { label: 'Otobüs', text: (value) => value },
  departureTime: { label: 'Kalkış', text: formatDayTime },
  price: { label: 'Fiyat', text: lira },
  status: { label: 'Durum', text: (value) => statusMeta(value).label },
};

export const auditTitle = (entry: AuditEntry) =>
  TITLES[`${entry.entity} ${entry.action}`] ?? `${entry.entity} · ${entry.action}`;

/** "Fiyat: 350 ₺ → 400 ₺", one line per field, then what a cancellation meant for passengers. */
export function auditDetails(entry: AuditEntry) {
  const lines: string[] = [];
  if (entry.entity === 'trip' || entry.entity === 'trip_driver') {
    for (const [key, { label, text }] of Object.entries(FIELDS)) {
      const before = entry.before?.[key];
      const after = entry.after?.[key];
      if (entry.action === 'cancel' && key === 'status') continue;
      if (before && after) lines.push(`${label}: ${text(before)} → ${text(after)}`);
      else if (after) lines.push(`${label}: ${text(after)}`);
      else if (before) lines.push(`${label}: ${text(before)}`);
    }
  }
  const tickets = Number(entry.after?.tickets ?? 0);
  if (entry.action === 'cancel') {
    lines.push(
      tickets
        ? `${tickets} bilet iptal edildi, iade tutarı ${formatMoney(Number(entry.after?.refundMinor ?? 0))}`
        : 'Satılmış bilet yoktu',
    );
  }
  if (entry.reason) lines.push(`Gerekçe: ${entry.reason}`);
  return lines;
}
