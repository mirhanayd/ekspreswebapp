'use client';

import { useEffect } from 'react';
import { CloudOff } from 'lucide-react';
import { BackButton } from '@/components/nav/BackButton';
import { Notice } from '@/components/Notice';
import { RetryButton } from '@/components/RetryButton';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Passenger page failed', error.digest ?? error.message);
  }, [error]);

  return (
    <div className="flex min-h-[100dvh] flex-col gap-4 px-4 pt-3.5">
      <BackButton />
      <Notice
        level="h1"
        alert
        icon={CloudOff}
        title="Bu sayfa açılamadı"
        text="Biletlerin hesabında duruyor. Biraz sonra tekrar dene."
      >
        <RetryButton onRetry={reset} />
      </Notice>
    </div>
  );
}
