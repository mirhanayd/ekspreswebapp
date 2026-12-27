'use client';

import Image from 'next/image';
import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PasswordField } from '@/components/PasswordField';

export default function DriverLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(body.message || 'Giriş yapılamadı.');
        setPending(false);
        return;
      }
      router.replace('/');
      router.refresh();
    } catch {
      setError('Bağlantı yok. İnterneti kontrol edip tekrar dene.');
      setPending(false);
    }
  }

  return (
    <main className="page page-center">
      <section className="panel">
        <Image
          src="/brand/logo.png"
          alt="Siirt Kurtalan Ekspres"
          width={126}
          height={34}
          className="logo"
          priority
        />
        <div>
          <p className="eyebrow">Şoför girişi</p>
          <h1>Günün seferi burada.</h1>
          <p className="muted" style={{ marginTop: 6 }}>
            Durakları, yolcuları ve canlı konumu tek ekrandan yönet.
          </p>
        </div>
        <form onSubmit={submit} className="form">
          <label className="field">
            E-posta
            <input
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              type="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
          </label>
          <PasswordField
            label="Şifre"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
          />
          {error ? (
            <p className="alert" role="alert">
              {error}
            </p>
          ) : null}
          <button className="btn-main" disabled={pending} type="submit">
            {pending ? 'Giriş yapılıyor…' : 'Şoför paneline gir'}
          </button>
          <p className="field-hint">Şifreni unuttuysan yöneticinden yeni bir geçici şifre iste.</p>
        </form>
      </section>
    </main>
  );
}
