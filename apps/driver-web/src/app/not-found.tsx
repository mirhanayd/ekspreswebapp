import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="page page-center">
      <section className="panel">
        <h1>Sayfa bulunamadı</h1>
        <p className="muted">Bağlantı eski ya da hatalı olabilir.</p>
        <Link href="/" className="btn-main">
          Seferlerime dön
        </Link>
      </section>
    </main>
  );
}
