'use client';

import { type ReactNode, useId, useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';

/** Opens the browser's own <dialog> as a modal: focus stays inside and Escape cancels it. */
export function useModal() {
  const dialog = useRef<HTMLDialogElement>(null);
  // Closed before React removes the element, because only then does focus return to the opener.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return dialog;
}

/** A window over the page. Render it only while it is open. */
export function Dialog({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useModal();
  const titleId = useId();

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="ops-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="flex items-start gap-3 border-b border-adm-line px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          {description ? <p className="mt-0.5 text-sm text-adm-muted">{description}</p> : null}
        </div>
        <button type="button" className="ops-icon-btn -mr-2 -mt-1 border-0" onClick={onClose}>
          <X className="h-4 w-4" aria-hidden />
          <span className="sr-only">Kapat</span>
        </button>
      </div>
      {children}
    </dialog>
  );
}

/** What went wrong and the two ways out, at the bottom of every form in a dialog. */
export function DialogActions({
  error,
  busy,
  label,
  busyLabel = 'Kaydediliyor…',
  danger = false,
  disabled = false,
  onClose,
}: {
  error: string;
  busy: boolean;
  label: string;
  busyLabel?: string;
  danger?: boolean;
  disabled?: boolean;
  onClose: () => void;
}) {
  return (
    <div className="space-y-3 border-t border-adm-line px-5 py-4">
      {error ? (
        <p role="alert" className="rounded-btn bg-[#FEE2E2] px-3 py-2 text-sm text-[#991B1B]">
          {error}
        </p>
      ) : null}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="ops-btn ops-btn-secondary" onClick={onClose}>
          Vazgeç
        </button>
        <button
          type="submit"
          className={`ops-btn ${danger ? 'ops-btn-danger' : 'ops-btn-primary'}`}
          disabled={busy || disabled}
        >
          {busy ? busyLabel : label}
        </button>
      </div>
    </div>
  );
}
