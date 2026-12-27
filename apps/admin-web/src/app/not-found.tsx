import Link from 'next/link';

export const metadata = { title: 'Sayfa bulunamadı' };

export default function NotFound() {
  return (
    <section className="surface mx-auto max-w-lg space-y-3 p-6 text-center">
      <h1 className="text-xl font-semibold">Aradığınız sayfa bulunamadı</h1>
      <p className="text-sm text-adm-muted">
        Adres yanlış yazılmış ya da kayıt artık yok olabilir.
      </p>
      <Link href="/dashboard" className="ops-btn ops-btn-primary">
        Genel bakışa dön
      </Link>
    </section>
  );
}
