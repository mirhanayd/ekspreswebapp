'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { PasswordField } from './PasswordField';

/** Mirrors the server's rule for driver accounts, which decides. */
const MIN_LENGTH = 12;

/** Choosing one's own password: obligatory after an administrator set one, optional otherwise. */
export function PasswordForm({ required, email }: { required: boolean; email: string }) {
  const router = useRouter();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.status === 401) {
        window.location.replace('/api/auth/logout');
        return;
      }
      if (!response.ok) {
        setError(body.message || 'Şifre değiştirilemedi.');
      } else if (required) {
        router.replace('/');
        router.refresh();
        return;
      } else {
        setDone(true);
      }
    } catch {
      setError('Bağlantı yok. İnterneti kontrol edip tekrar dene.');
    }
    setPending(false);
  }

  if (done) {
    return (
      <main className="page page-center">
        <section className="panel" role="status">
          <h1>Şifren değişti</h1>
          <p className="muted">Diğer cihazlardaki oturumların kapatıldı.</p>
          <Link href="/profile" className="btn-main">
            Profile dön
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="page page-center">
      <section className="panel">
        <div>
          <h1>{required ? 'Kendi şifreni belirle' : 'Şifreyi değiştir'}</h1>
          <p className="muted" style={{ marginTop: 6 }}>
            {required
              ? 'Şu anki şifren geçici ve yöneticin de biliyor. Devam etmek için yalnız senin bildiğin bir şifre belirle.'
              : 'Diğer cihazlardaki oturumların kapanır, bu cihazda açık kalırsın.'}
          </p>
        </div>
        <form onSubmit={submit} className="form">
          {/* Lets the phone's password manager file the new password under the right account. */}
          <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
          <PasswordField
            label={required ? 'Geçici şifre' : 'Şu anki şifre'}
            value={current}
            onChange={setCurrent}
            autoComplete="current-password"
          />
          <PasswordField
            label="Yeni şifre"
            value={next}
            onChange={setNext}
            autoComplete="new-password"
            minLength={MIN_LENGTH}
            hint={`En az ${MIN_LENGTH} karakter`}
          />
          {error ? (
            <p className="alert" role="alert">
              {error}
            </p>
          ) : null}
          <button className="btn-main" disabled={pending} type="submit">
            {pending ? 'Kaydediliyor…' : 'Şifreyi kaydet'}
          </button>
          {required ? (
            <a href="/api/auth/logout" className="btn-quiet">
              Çıkış yap
            </a>
          ) : (
            <Link href="/profile" className="btn-quiet">
              Vazgeç
            </Link>
          )}
        </form>
      </section>
    </main>
  );
}
