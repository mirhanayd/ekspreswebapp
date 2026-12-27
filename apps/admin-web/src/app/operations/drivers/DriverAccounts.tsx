'use client';

import { type FormEvent, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, Copy, KeyRound, UserPlus } from 'lucide-react';
import { Dialog, DialogActions } from '@/components/Dialog';
import { Avatar, Badge } from '@/components/ui';
import { messageOf, request } from '@/lib/admin-client';
import type { DriverRecord } from '@/lib/admin-types';
import { createTemporaryPassword } from '@/lib/temporary-password';
import { formatDayTime, initials } from '@/lib/trip-status';

export type DriverWork = {
  trips: number;
  next: { id: string; departureTime: string; route: string };
};

type Handover = { name: string; email: string; password: string };

const nameOf = (driver: Pick<DriverRecord, 'firstName' | 'lastName'>) =>
  `${driver.firstName} ${driver.lastName}`;

export function DriverAccounts({
  drivers,
  work,
}: {
  drivers: DriverRecord[];
  work: Record<string, DriverWork>;
}) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [handover, setHandover] = useState<Handover | null>(null);
  const [confirm, setConfirm] = useState<{
    driver: DriverRecord;
    kind: 'password' | 'deactivate';
  } | null>(null);

  /** Runs one change; `key` names the control that shows it is busy. */
  async function change(key: string, run: () => Promise<string>) {
    setBusy(key);
    setError('');
    setStatus('');
    try {
      setStatus(await run());
      startRefresh(() => router.refresh());
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    } finally {
      setBusy('');
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    await change('create', async () => {
      const created = await request<DriverRecord & { temporaryPassword: string }>(
        'drivers',
        'POST',
        {
          firstName: data.get('firstName'),
          lastName: data.get('lastName'),
          email: data.get('email'),
        },
      );
      form.reset();
      setHandover({
        name: nameOf(created),
        email: created.email,
        password: created.temporaryPassword,
      });
      return `${nameOf(created)} için hesap açıldı.`;
    });
  }

  const setActive = (driver: DriverRecord, isActive: boolean) =>
    change(driver.id, async () => {
      await request(`drivers/${driver.id}`, 'PATCH', { isActive });
      return `${nameOf(driver)} ${isActive ? 'etkinleştirildi' : 'pasifleştirildi'}.`;
    });

  const renewPassword = (driver: DriverRecord) =>
    change(driver.id, async () => {
      const password = createTemporaryPassword();
      await request(`drivers/${driver.id}/reset-password`, 'POST', { password });
      setHandover({ name: nameOf(driver), email: driver.email, password });
      return `${nameOf(driver)} için geçici şifre verildi.`;
    });

  return (
    <div className="space-y-3">
      <div aria-live="polite" className="space-y-3 empty:hidden">
        {error ? (
          <p role="alert" className="rounded-btn bg-[#FEE2E2] px-3 py-2 text-sm text-[#991B1B]">
            {error}
          </p>
        ) : null}
        {status ? (
          <p role="status" className="rounded-btn bg-[#DCFCE7] px-3 py-2 text-sm text-[#166534]">
            {status}
          </p>
        ) : null}
        {handover ? <PasswordHandover value={handover} onHide={() => setHandover(null)} /> : null}
      </div>

      <section className="surface" aria-label="Yeni şoför hesabı">
        <form
          onSubmit={create}
          className="grid items-end gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.4fr_auto]"
        >
          <label>
            <span className="ops-label">Ad</span>
            <input
              className="ops-field"
              name="firstName"
              minLength={2}
              maxLength={100}
              required
              autoComplete="off"
            />
          </label>
          <label>
            <span className="ops-label">Soyad</span>
            <input
              className="ops-field"
              name="lastName"
              minLength={2}
              maxLength={100}
              required
              autoComplete="off"
            />
          </label>
          <label>
            <span className="ops-label">E-posta</span>
            <input className="ops-field" name="email" type="email" required autoComplete="off" />
          </label>
          <button type="submit" disabled={Boolean(busy)} className="ops-btn ops-btn-primary">
            <UserPlus className="h-4 w-4" aria-hidden />
            {busy === 'create' ? 'Açılıyor…' : 'Hesap aç'}
          </button>
        </form>
      </section>

      <section className="surface" aria-label="Şoför hesapları">
        {drivers.length ? (
          <ul className="divide-y divide-adm-line">
            {drivers.map((driver) => {
              const planned = work[driver.id];
              return (
                <li
                  key={driver.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3"
                >
                  <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
                    <Avatar name={initials(driver.firstName, driver.lastName)} />
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        <span className="truncate">{nameOf(driver)}</span>
                        {!driver.isActive ? <Badge>Pasif</Badge> : null}
                        {driver.isActive && driver.mustChangePassword ? (
                          <Badge tone="warn">Geçici şifrede</Badge>
                        ) : null}
                      </p>
                      <p className="truncate text-sm text-adm-muted">{driver.email}</p>
                    </div>
                  </div>
                  <p className="min-w-0 flex-1 basis-56 text-sm text-adm-muted">
                    {planned ? (
                      <>
                        Sıradaki:{' '}
                        <Link
                          href={`/operations/trips?trip=${planned.next.id}`}
                          className="ops-link"
                        >
                          {formatDayTime(planned.next.departureTime)} {planned.next.route}
                        </Link>
                        {planned.trips > 1 ? ` · toplam ${planned.trips} sefer` : ''}
                      </>
                    ) : (
                      'Atanmış sefer yok'
                    )}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="ops-btn ops-btn-secondary px-3"
                      disabled={Boolean(busy)}
                      onClick={() => setConfirm({ driver, kind: 'password' })}
                    >
                      <KeyRound className="h-4 w-4" aria-hidden />
                      Geçici şifre ver
                    </button>
                    <button
                      type="button"
                      className="ops-btn ops-btn-secondary px-3"
                      disabled={Boolean(busy)}
                      onClick={() =>
                        driver.isActive
                          ? setConfirm({ driver, kind: 'deactivate' })
                          : void setActive(driver, true)
                      }
                    >
                      {busy === driver.id
                        ? 'Kaydediliyor…'
                        : driver.isActive
                          ? 'Pasifleştir'
                          : 'Etkinleştir'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-4 py-10 text-center text-sm text-adm-muted">
            Henüz şoför hesabı yok. İlkini yukarıdan açın.
          </p>
        )}
      </section>

      {confirm ? (
        <Dialog
          title={
            confirm.kind === 'password' ? 'Geçici şifre verilsin mi?' : 'Hesap pasifleştirilsin mi?'
          }
          description={`${nameOf(confirm.driver)} · ${confirm.driver.email}`}
          onClose={() => setConfirm(null)}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const { driver, kind } = confirm;
              setConfirm(null);
              void (kind === 'password' ? renewPassword(driver) : setActive(driver, false));
            }}
          >
            <p className="px-5 py-4 text-sm text-adm-muted">
              {confirm.kind === 'password'
                ? 'Eski şifresi hemen geçersiz olur ve açık oturumu kapanır. Geçici şifreyle girince kendi şifresini belirler.'
                : `Açık oturumu hemen kapanır ve yeniden giremez.${
                    work[confirm.driver.id]
                      ? ` Atandığı ${work[confirm.driver.id]!.trips} sefere başka şoför atamanız gerekir.`
                      : ''
                  }`}
            </p>
            <DialogActions
              error=""
              busy={false}
              label={confirm.kind === 'password' ? 'Geçici şifre ver' : 'Pasifleştir'}
              danger={confirm.kind === 'deactivate'}
              onClose={() => setConfirm(null)}
            />
          </form>
        </Dialog>
      ) : null}
    </div>
  );
}

/** Shown once: the server stores only a hash, so nobody can look the password up later. */
function PasswordHandover({ value, onHide }: { value: Handover; onHide: () => void }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value.password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <section
      aria-label="Geçici şifre"
      className="surface flex flex-wrap items-center gap-3 border-adm-brand p-4"
    >
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm">
          <strong className="font-semibold">{value.name}</strong>{' '}
          <span className="text-adm-muted">· {value.email}</span>
        </p>
        <p className="mt-1 break-all font-mono text-lg font-semibold">{value.password}</p>
        <p className="mt-1 text-xs text-adm-muted">
          Yalnız şimdi gösterilir. Şoföre güvenli bir yoldan iletin; ilk girişte kendi şifresini
          belirler.
        </p>
      </div>
      <div className="flex gap-2">
        <button type="button" className="ops-btn ops-btn-secondary" onClick={() => void copy()}>
          {copied ? (
            <Check className="h-4 w-4" aria-hidden />
          ) : (
            <Copy className="h-4 w-4" aria-hidden />
          )}
          {copied ? 'Kopyalandı' : 'Kopyala'}
        </button>
        <button type="button" className="ops-btn ops-btn-secondary" onClick={onHide}>
          Gizle
        </button>
      </div>
    </section>
  );
}
