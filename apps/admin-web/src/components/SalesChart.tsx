import type { AdminReports } from '@/lib/admin-types';
import { formatMoney } from '@/lib/trip-status';

const day = (key: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString('tr-TR', { timeZone: 'UTC', ...options });

export const reportDay = (key: string) =>
  day(key, { day: 'numeric', month: 'long', weekday: 'short' });

/**
 * Daily revenue, oldest day on the left; the newest one, today, carries the accent. Screen readers
 * get the same numbers as a table, unless the page already shows one (`tableElsewhere`).
 */
export function SalesChart({
  sales,
  tableElsewhere = false,
}: {
  sales: AdminReports['dailySales'];
  tableElsewhere?: boolean;
}) {
  const days = [...sales].reverse();
  const peak = Math.max(1, ...days.map((item) => item.revenueMinor));
  const total = days.reduce((sum, item) => sum + item.revenueMinor, 0);

  return (
    <figure>
      <div className="relative">
        <span className="absolute -top-1 right-0 text-xs text-adm-muted" aria-hidden>
          {total ? `En yüksek ${formatMoney(peak)}` : 'Bu dönemde satış yok'}
        </span>
        <ul className="flex h-48 items-end gap-0.5 pt-5 sm:gap-1.5" aria-hidden>
          {days.map((item, index) => {
            const today = index === days.length - 1;
            return (
              <li key={item.date} className="group relative flex h-full min-w-0 flex-1 flex-col">
                <span className="relative flex-1 border-b border-adm-line">
                  <span
                    className={`absolute inset-x-0 bottom-0 mx-auto max-w-8 rounded-t ${
                      today ? 'bg-adm-brand' : 'bg-adm-bar group-hover:bg-ink-400'
                    }`}
                    style={{ height: `${(item.revenueMinor / peak) * 100}%` }}
                  />
                  <span
                    className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-btn bg-adm-text px-2 py-1 text-xs text-white group-hover:block ${
                      index < 3
                        ? 'left-0'
                        : index > days.length - 4
                          ? 'right-0'
                          : 'left-1/2 -translate-x-1/2'
                    }`}
                  >
                    {reportDay(item.date)} · {formatMoney(item.revenueMinor)} · {item.tickets} bilet
                  </span>
                </span>
                <span
                  className={`mt-1.5 text-center text-xs ${today ? 'font-semibold text-adm-sel-text' : 'text-adm-muted'}`}
                >
                  {Number(item.date.slice(8))}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      {tableElsewhere ? null : (
        <table className="sr-only">
          <caption>Son {days.length} gün günlük satış</caption>
          <thead>
            <tr>
              <th scope="col">Gün</th>
              <th scope="col">Gelir</th>
              <th scope="col">Bilet</th>
            </tr>
          </thead>
          <tbody>
            {days.map((item) => (
              <tr key={item.date}>
                <td>{reportDay(item.date)}</td>
                <td>{formatMoney(item.revenueMinor)}</td>
                <td>{item.tickets}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </figure>
  );
}
