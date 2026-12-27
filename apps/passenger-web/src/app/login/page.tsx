import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/AuthForm';
import { AuthShell } from '@/components/AuthShell';
import { safeReturnTo } from '@/lib/auth';
import { getSessionUser } from '@/lib/session';

export const metadata = { title: 'Giriş yap' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const returnTo = safeReturnTo((await searchParams).returnTo);
  if (await getSessionUser()) redirect(returnTo);
  return (
    <AuthShell
      eyebrow="Yolcu hesabı"
      title="Tekrar hoş geldin"
      description="Biletlerine ve yolculuğuna kaldığın yerden devam et."
      highlights={[
        'Biletlerin tek yerde, biniş kodun hazır',
        'Otobüsünü haritada canlı izle',
        'Durağına yaklaşınca haber verelim',
      ]}
    >
      <AuthForm mode="login" returnTo={returnTo} />
    </AuthShell>
  );
}
