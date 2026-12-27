import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/AuthForm';
import { AuthShell } from '@/components/AuthShell';
import { safeReturnTo } from '@/lib/auth';
import { getSessionUser } from '@/lib/session';

export const metadata = { title: 'Hesap oluştur' };

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const returnTo = safeReturnTo((await searchParams).returnTo);
  if (await getSessionUser()) redirect(returnTo);
  return (
    <AuthShell
      eyebrow="Yeni yolcu"
      title="Hesabını oluştur"
      description="Biletlerin, canlı takip ve iniş bildirimleri tek hesapta."
      highlights={[
        'Koltuğunu plandan kendin seç',
        'Biletin satın alınca telefonunda',
        'Otobüsünü haritada canlı izle',
      ]}
    >
      <AuthForm mode="register" returnTo={returnTo} />
    </AuthShell>
  );
}
