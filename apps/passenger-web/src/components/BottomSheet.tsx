'use client';

import { useEffect, useRef, type PointerEvent } from 'react';
import { X } from 'lucide-react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled])';
/** Pulling the grip down this far closes the sheet; less and it springs back. */
const CLOSE_PULL_PX = 80;

/**
 * Bottom sheet that rises with the nav easing. It stays mounted so the close motion can play;
 * `visibility` takes it out of the tab order while closed. While open it keeps the keyboard focus,
 * and content taller than the screen scrolls inside it.
 */
export function BottomSheet({
  open,
  onClose,
  label,
  children,
  footer,
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: React.ReactNode;
  /** Stays in view below the scrolling content. */
  footer?: React.ReactNode;
  dismissible?: boolean;
}) {
  const panel = useRef<HTMLElement>(null);
  const pullStart = useRef<number | null>(null);
  // Callers pass a new function on every render; the effect below must not restart for that,
  // because its cleanup moves the focus away from whatever the passenger is typing in.
  const latest = useRef({ onClose, dismissible });
  latest.current = { onClose, dismissible };

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => panel.current?.focus({ preventScroll: true }));
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && latest.current.dismissible) latest.current.onClose();
      if (event.key !== 'Tab' || !panel.current) return;
      const controls = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = controls[0];
      const last = controls[controls.length - 1];
      const active = document.activeElement;
      const inside = panel.current.contains(active) && active !== panel.current;
      if (event.shiftKey ? inside && active !== first : inside && active !== last) return;
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey);
      opener?.focus?.({ preventScroll: true });
    };
  }, [open]);

  const pulled = (event: PointerEvent) =>
    pullStart.current === null ? 0 : Math.max(0, event.clientY - pullStart.current);

  function endPull(event: PointerEvent) {
    const distance = pulled(event);
    pullStart.current = null;
    panel.current?.style.removeProperty('transform');
    panel.current?.style.removeProperty('transition');
    if (distance > CLOSE_PULL_PX) onClose();
  }

  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        data-open={open}
        onClick={dismissible ? onClose : undefined}
        className="scrim"
      />
      <section
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-hidden={!open}
        tabIndex={-1}
        data-open={open}
        className="sheet fixed-col"
      >
        <div
          aria-hidden
          className="absolute inset-x-0 top-0 z-[1] h-[26px] touch-none"
          onPointerDown={(event) => {
            if (!dismissible) return;
            pullStart.current = event.clientY;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (pullStart.current === null || !panel.current) return;
            panel.current.style.transition = 'none';
            panel.current.style.transform = `translateY(${pulled(event)}px)`;
          }}
          onPointerUp={endPull}
          onPointerCancel={endPull}
        >
          <span className="sheet-grip" />
        </div>
        <div
          className={`min-h-0 overflow-y-auto overscroll-contain ${footer ? '' : 'pb-[var(--safe-bottom)]'}`}
        >
          {children}
        </div>
        {footer ? (
          <div className="flex-none px-5 pb-[calc(20px+var(--safe-bottom))] pt-2">{footer}</div>
        ) : null}
      </section>
    </>
  );
}

/** Title row of a sheet with its close button. */
export function SheetHeader({
  title,
  note,
  onClose,
  disabled = false,
}: {
  title: string;
  note?: React.ReactNode;
  onClose: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1 self-center">
        <h2 className="m-0 text-[22px] font-extrabold leading-tight">{title}</h2>
        {note ? <span className="text-sm text-sk-ink2">{note}</span> : null}
      </div>
      <button
        type="button"
        aria-label="Kapat"
        onClick={onClose}
        disabled={disabled}
        className="round-btn border-0 bg-sk-bg disabled:opacity-40"
      >
        <X size={18} strokeWidth={2.6} aria-hidden />
      </button>
    </div>
  );
}
