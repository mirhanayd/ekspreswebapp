'use client';

import { useId, useRef } from 'react';
import { Phone } from 'lucide-react';
import type { Person } from '@/lib/trip-model';
import { useDialog } from '@/lib/use-dialog';

/** Bottom sheet that asks before a step the driver cannot take back. */
export function ConfirmSheet({
  open,
  title,
  text,
  cancelLabel,
  confirmLabel,
  onCancel,
  onConfirm,
  children,
}: {
  open: boolean;
  title: string;
  text: string;
  cancelLabel: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  children?: React.ReactNode;
}) {
  const sheet = useRef<HTMLElement>(null);
  const titleId = useId();
  useDialog(open, sheet, onCancel);
  return (
    <>
      <button
        type="button"
        className="scrim"
        tabIndex={-1}
        aria-label="Kapat"
        data-on={open}
        data-mounted={open}
        onClick={onCancel}
      />
      <section
        ref={sheet}
        className="sheet leave-sheet"
        data-on={open}
        role="dialog"
        aria-modal="true"
        aria-hidden={!open}
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <span aria-hidden className="grip" />
        <div className="leave-text">
          <h2 id={titleId}>{title}</h2>
          <p>{text}</p>
        </div>
        {children}
        <div className="leave-actions">
          <button type="button" className="action" data-tone="ghost" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className="action" data-tone="primary" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </section>
    </>
  );
}

/** "X yolcu henüz binmedi": shown when leaving a stop with passengers still waiting to board. */
export function LeaveSheet({
  open,
  people,
  onWait,
  onGo,
}: {
  open: boolean;
  people: Person[];
  onWait: () => void;
  onGo: () => void;
}) {
  return (
    <ConfirmSheet
      open={open}
      title={`${people.length} yolcu henüz binmedi`}
      text="Ayrılırsan “Gelmedi” olarak işaretlenirler. Sonradan yetişen olursa haritadan bu durağa dönüp düzeltebilirsin."
      cancelLabel="Beklemeye devam"
      confirmLabel="Gelmedi say, ayrıl"
      onCancel={onWait}
      onConfirm={onGo}
    >
      <div className="leave-list">
        {people.slice(0, 4).map((person) => (
          <div key={person.id} className="leave-row">
            <span className="row-seat" data-tone="up">
              {person.seat}
            </span>
            <span className="row-text">
              <strong>{person.name}</strong>
              <small>{person.phone ?? 'Telefon kayıtlı değil'}</small>
            </span>
            {person.phone ? (
              <a
                className="call"
                href={`tel:${person.phone.replace(/\s/g, '')}`}
                aria-label={`${person.name} adlı yolcuyu ara`}
              >
                <Phone size={18} fill="currentColor" aria-hidden />
              </a>
            ) : null}
          </div>
        ))}
        {people.length > 4 ? <p className="leave-more">ve {people.length - 4} yolcu daha</p> : null}
      </div>
    </ConfirmSheet>
  );
}
