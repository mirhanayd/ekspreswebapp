'use client';

import { useEffect, useTransition } from 'react';
import { useRouter } from 'next/navigation';

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const [retrying, startRetry] = useTransition();
  useEffect(() => {
    console.error('Admin page failed', error.digest);
  }, [error]);

  return (
    <section className="surface mx-auto max-w-lg space-y-3 p-6 text-center" role="alert">
      <h1 className="text-xl font-semibold">Sayfa şu anda yüklenemedi</h1>
      <p className="text-sm text-adm-muted">
        Veritabanı bağlantısı geçici olarak yanıt vermiyor olabilir. Tekrar deneyin; sorun sürerse
        oturumu kapatıp yeniden giriş yapın.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          className="ops-btn ops-btn-primary"
          disabled={retrying}
          // reset() alone would show the failed answer again; the page has to be read anew.
          onClick={() =>
            startRetry(() => {
              router.refresh();
              reset();
            })
          }
        >
          {retrying ? 'Deneniyor…' : 'Tekrar dene'}
        </button>
        <a className="ops-btn ops-btn-secondary" href="/api/auth/logout">
          Yeniden giriş yap
        </a>
      </div>
    </section>
  );
}
