import type { Metadata } from 'next';
import { ProfileScreen } from '@/components/ProfileScreen';
import { requireOwnPassword } from '@/lib/session';

export const metadata: Metadata = { title: 'Profil | SKE Şoför' };

export default async function DriverProfilePage() {
  await requireOwnPassword();
  return <ProfileScreen />;
}
