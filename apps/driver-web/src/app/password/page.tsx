import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PasswordForm } from '@/components/PasswordForm';
import { currentDriver } from '@/lib/session';

export const metadata: Metadata = { title: 'Şifre belirle | SKE Şoför' };

export default async function DriverPasswordPage() {
  const driver = await currentDriver();
  if (!driver) redirect('/api/auth/logout');
  return <PasswordForm required={driver.mustChangePassword} email={driver.email} />;
}
