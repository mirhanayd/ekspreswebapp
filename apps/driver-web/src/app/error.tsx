'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  const [retrying, startRetry] = useTransition();
  return (
    <main className="page page-center">
      <section className="panel" role="alert">
        <h1>Bir şeyler ters gitti</h1>
        <p className="muted">
          Seferin ve yolcu işaretlemelerin kayıtlı. Ekranı yeniden açman yeterli.
        </p>
        <button
          type="button"
          className="btn-main"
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
      </section>
    </main>
  );
}
