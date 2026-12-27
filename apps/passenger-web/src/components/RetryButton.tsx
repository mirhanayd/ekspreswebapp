'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';

/** Asks the server for the current page again; `onRetry` also clears a caught error. */
export function RetryButton({ onRetry }: { onRetry?: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(() => {
          router.refresh();
          onRetry?.();
        })
      }
      className="btn btn-brand h-12 text-base disabled:opacity-70"
    >
      {pending ? 'Deneniyor…' : 'Tekrar dene'}
    </button>
  );
}
