'use client';

import { useEffect, useRef, type RefObject } from 'react';

/**
 * Keyboard and screen-reader behaviour of a bottom sheet: it takes the focus when it opens and
 * keeps it, Escape closes it, and the focus goes back to the control that opened it.
 */
export function useDialog(open: boolean, sheet: RefObject<HTMLElement | null>, close: () => void) {
  const onClose = useRef(close);
  onClose.current = close;
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    sheet.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose.current();
      if (event.key !== 'Tab') return;
      const controls = sheet.current?.querySelectorAll<HTMLElement>('a[href], button');
      if (!controls?.length) return;
      const edge = event.shiftKey ? controls[0] : controls[controls.length - 1];
      const active = document.activeElement;
      if (active !== edge && active !== sheet.current && sheet.current?.contains(active)) return;
      event.preventDefault();
      controls[event.shiftKey ? controls.length - 1 : 0].focus();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus?.({ preventScroll: true });
    };
  }, [open, sheet]);
}
