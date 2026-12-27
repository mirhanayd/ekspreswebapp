import { DriverApp } from '@/components/DriverApp';
import { requireOwnPassword } from '@/lib/session';

export default async function DriverHomePage() {
  await requireOwnPassword();
  return <DriverApp />;
}
