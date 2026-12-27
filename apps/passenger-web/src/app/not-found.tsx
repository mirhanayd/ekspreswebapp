import Link from 'next/link';
import { SearchX } from 'lucide-react';
import { BackButton } from '@/components/nav/BackButton';
import { Notice } from '@/components/Notice';

export const metadata = { title: 'Sayfa bulunamadı' };

export default function NotFound() {
  return (
    <div className="flex min-h-[100dvh] flex-col gap-4 px-4 pt-3.5">
      <BackButton />
      <Notice
        level="h1"
        icon={SearchX}
        title="Sayfa bulunamadı"
        text="Bağlantı eski ya da hatalı olabilir."
      >
        <Link href="/" data-nav="replace" className="btn btn-brand h-12 text-base no-underline">
          Ana sayfaya dön
        </Link>
      </Notice>
    </div>
  );
}
