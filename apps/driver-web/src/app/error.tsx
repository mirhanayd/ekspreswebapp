'use client';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="page page-center">
      <section className="panel" role="alert">
        <h1>Bir şeyler ters gitti</h1>
        <p className="muted">
          Seferin ve yolcu işaretlemelerin kayıtlı. Ekranı yeniden açman yeterli.
        </p>
        <button type="button" className="btn-main" onClick={reset}>
          Tekrar dene
        </button>
      </section>
    </main>
  );
}
