'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Bell, CreditCard, LoaderCircle, TriangleAlert } from 'lucide-react';
import { BottomSheet, SheetHeader } from '@/components/BottomSheet';
import { useNotifications } from '@/components/notifications/NotificationProvider';
import { alertDistances } from '@/lib/alerts';
import { initials } from '@/lib/session-format';

export type Passenger = { firstName: string; lastName: string; phone: string; email: string };

type Phase = 'form' | 'paying' | 'done';

const FIELDS = [
  { key: 'firstName', label: 'Ad', autoComplete: 'given-name', type: 'text' },
  { key: 'lastName', label: 'Soyad', autoComplete: 'family-name', type: 'text' },
  { key: 'phone', label: 'Telefon (isteğe bağlı)', autoComplete: 'tel', type: 'tel' },
] as const;

/** What is missing or wrong in the passenger's details, or null when a ticket can be written. */
function problemWith(passenger: Passenger) {
  if (!passenger.firstName.trim() || !passenger.lastName.trim()) return 'Ad ve soyad zorunludur.';
  const digits = passenger.phone.replace(/\D/g, '');
  if (passenger.phone.trim() && (digits.length < 10 || digits.length > 15)) {
    return 'Telefon numarası eksik ya da hatalı görünüyor.';
  }
  return null;
}

/**
 * Slides up from the bottom: trip summary, passenger, the "İniş bildirimleri" switch and the pay
 * button, which stays in reach however long the form gets. On success the tick draws itself and
 * the app moves on to the ticket.
 */
export function PaymentSheet({
  open,
  onClose,
  summary,
  seatNo,
  countdown,
  priceLabel,
  stopName,
  initialPassenger,
  onPay,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  summary: { departure: string; route: string; meta: string };
  seatNo: string;
  /** How long the seat stays reserved, as "4:07". */
  countdown: string;
  priceLabel: string;
  stopName: string;
  initialPassenger: Passenger;
  /** Creates the order and charges it; resolves with the new ticket id. */
  onPay: (passenger: Passenger) => Promise<string>;
  onDone: (ticketId: string) => void;
}) {
  const form = useId();
  const { prefs, notifyAny, setNotify } = useNotifications();
  const [passenger, setPassenger] = useState(initialPassenger);
  const [editing, setEditing] = useState(false);
  const [phase, setPhase] = useState<Phase>('form');
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const fullName = `${passenger.firstName} ${passenger.lastName}`.trim();
  const busy = phase !== 'form';
  const done = phase === 'done';

  async function pay(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const problem = problemWith(passenger);
    setError(problem);
    if (problem) {
      setEditing(true);
      return;
    }
    setPhase('paying');
    try {
      const ticketId = await onPay(passenger);
      setPhase('done');
      timer.current = window.setTimeout(() => onDone(ticketId), 1500);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Ödeme tamamlanamadı.');
      setPhase('form');
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      label="Yolcu ve ödeme"
      dismissible={!busy}
      footer={
        done ? null : (
          <div className="flex flex-col gap-2.5">
            {error ? (
              <p
                role="alert"
                className="m-0 flex items-start gap-2 rounded-2xl bg-sk-tint px-3.5 py-2.5 text-[13px] font-semibold text-sk-brandInk"
              >
                <TriangleAlert size={16} aria-hidden className="mt-px flex-none" />
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              form={form}
              disabled={busy}
              className="btn btn-brand h-[58px] w-full disabled:opacity-90"
            >
              {busy ? <LoaderCircle size={20} aria-hidden className="spin" /> : null}
              {busy ? 'Ödeme alınıyor…' : `${priceLabel} öde`}
            </button>
          </div>
        )
      }
    >
      {done ? (
        <div
          role="status"
          className="pop-in flex min-h-[380px] flex-col items-center justify-center gap-3 px-5 pb-10 pt-6 text-center"
        >
          <span className="grid h-[92px] w-[92px] place-items-center rounded-full bg-sk-dark">
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                className="check-draw"
                d="M5 12.5l4.5 4.5L19 7"
                stroke="#FFFFFF"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <h2 className="m-0 mt-2 text-[26px] font-extrabold">Biletin hazır</h2>
          <p className="m-0 text-[15px] text-sk-ink2">
            Koltuk {seatNo} · {summary.departure} · bilet ekranına geçiliyor
          </p>
        </div>
      ) : (
        <form
          id={form}
          noValidate
          onSubmit={(event) => void pay(event)}
          className="flex flex-col gap-3 px-5 pb-3 pt-6"
        >
          <SheetHeader
            title="Ödeme"
            note={
              <>
                Koltuğun <span className="num-md text-sk-ink">{countdown}</span> daha ayrılı
              </>
            }
            onClose={onClose}
            disabled={busy}
          />

          <div className="flex items-center gap-[14px] rounded-[20px] bg-sk-dark px-4 py-[14px] text-white">
            <span className="num-md text-[30px] leading-none [font-stretch:120%]">
              {summary.departure}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[15px] font-extrabold">{summary.route}</span>
              <span className="text-[13px] text-sk-mute">{summary.meta}</span>
            </span>
          </div>

          <div className="border-b border-[#F0F0ED] px-1 pb-2">
            <div className="flex min-h-[50px] items-center gap-3">
              <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-sk-brand text-sm font-extrabold text-white">
                {initials(passenger.firstName, passenger.lastName) || '–'}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[15px] font-extrabold">
                  {fullName || 'Yolcu bilgisi'}
                </span>
                <span className="truncate text-[13px] text-sk-ink2">
                  {passenger.phone || passenger.email || 'Telefon eklenmedi'}
                </span>
              </span>
              <button
                type="button"
                aria-expanded={editing}
                disabled={busy}
                onClick={() => setEditing((current) => !current)}
                className="h-11 flex-none border-0 bg-transparent px-1.5 text-sm font-extrabold text-sk-brandInk"
              >
                {editing ? 'Bitti' : 'Düzenle'}
              </button>
            </div>
            {editing ? (
              <div className="grid grid-cols-2 gap-2 pb-1 pt-1">
                {FIELDS.map((field) => (
                  <label
                    key={field.key}
                    className={`block ${field.key === 'phone' ? 'col-span-2' : ''}`}
                  >
                    <span className="field-label">{field.label}</span>
                    <input
                      className="field !h-11"
                      type={field.type}
                      value={passenger[field.key]}
                      autoComplete={field.autoComplete}
                      maxLength={field.key === 'phone' ? 40 : 100}
                      placeholder={field.key === 'phone' ? '05XX XXX XX XX' : undefined}
                      disabled={busy}
                      onChange={(event) =>
                        setPassenger({ ...passenger, [field.key]: event.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
            ) : null}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={notifyAny}
            onClick={() => setNotify(!notifyAny)}
            className="flex min-h-[62px] items-center gap-3 border-0 border-b border-[#F0F0ED] bg-transparent px-1 text-left"
          >
            <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-sk-tint text-sk-brand">
              <Bell size={19} strokeWidth={2} aria-hidden />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[15px] font-extrabold">İniş bildirimleri</span>
              <span className="text-[13px] leading-snug text-sk-ink2">
                {notifyAny
                  ? `${stopName} durağına ${alertDistances(prefs)} kala haber ver`
                  : 'Kapalı'}
              </span>
            </span>
            <span aria-hidden className="switch" />
          </button>

          <div className="flex min-h-[58px] items-center gap-3 px-1">
            <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-sk-bg text-sk-ink">
              <CreditCard size={19} strokeWidth={2} aria-hidden />
            </span>
            <span className="flex flex-1 flex-col gap-0.5">
              <span className="text-[15px] font-extrabold">Demo ödeme</span>
              <span className="text-[13px] text-sk-ink2">
                Kart bilgisi istenmez, para hareketi olmaz
              </span>
            </span>
          </div>
        </form>
      )}
    </BottomSheet>
  );
}
