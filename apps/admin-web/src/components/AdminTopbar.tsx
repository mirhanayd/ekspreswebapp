'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useState } from 'react';
import { Bell, CornerDownLeft, type LucideIcon, Plus, Search, Ticket, X } from 'lucide-react';
import { plainText } from '@/lib/trip-board';
import { navigation } from './AdminNav';
import { useModal } from './Dialog';

const HEALTH_INTERVAL_MS = 60_000;

function SystemStatus() {
  const [state, setState] = useState<'ok' | 'down' | 'unknown'>('unknown');

  useEffect(() => {
    let cancelled = false;
    // Reuses the existing fleet read: a 200 proves session, Route Handler and database are up.
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const response = await fetch('/api/admin/fleet', { cache: 'no-store' });
        if (!cancelled) setState(response.ok ? 'ok' : 'down');
      } catch {
        if (!cancelled) setState('down');
      }
    };
    void check();
    const timer = window.setInterval(check, HEALTH_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const label =
    state === 'ok' ? 'Sistem çalışıyor' : state === 'down' ? 'Bağlantı sorunu' : 'Kontrol ediliyor';
  const dot = state === 'ok' ? 'bg-[#22C55E]' : state === 'down' ? 'bg-[#EF4444]' : 'bg-ink-300';

  return (
    <span
      role="status"
      className="hidden h-10 items-center gap-2 rounded-btn border border-adm-line bg-white px-3 text-sm text-adm-muted lg:inline-flex"
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden />
      {label}
    </span>
  );
}

type Result = { href: string; label: string; group: string; icon: LucideIcon };

const PAGES: Result[] = [
  ...navigation.flatMap((section) =>
    section.items.map((item) => ({ ...item, group: section.group })),
  ),
  { href: '/operations/trips?new=1', label: 'Yeni sefer', group: 'İşlem', icon: Plus },
];

/** Jumps to a page, or looks a passenger, ticket number or plate up among the tickets. */
function CommandPalette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const dialog = useModal();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);

  const results = useMemo(() => {
    const text = query.trim();
    if (!text) return PAGES;
    const pages = PAGES.filter((item) => plainText(item.label).includes(plainText(text)));
    const tickets: Result = {
      href: `/tickets?query=${encodeURIComponent(text)}`,
      label: `Biletlerde ara: ${text}`,
      group: 'Biletler',
      icon: Ticket,
    };
    return [...pages, tickets];
  }, [query]);

  const go = (href: string) => {
    onClose();
    router.push(href);
  };

  return (
    <dialog
      ref={dialog}
      aria-label="Hızlı arama"
      className="ops-dialog !mt-[12vh]"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex items-center gap-2 border-b border-adm-line px-3">
        <Search className="h-4 w-4 shrink-0 text-adm-muted" aria-hidden />
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setCursor(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setCursor((value) => Math.min(results.length - 1, value + 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setCursor((value) => Math.max(0, value - 1));
            } else if (event.key === 'Enter' && results[cursor]) {
              go(results[cursor].href);
            }
          }}
          placeholder="Sayfa, yolcu, bilet no veya plaka"
          role="combobox"
          aria-label="Sayfa veya bilet ara"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={`${listId}-${cursor}`}
          autoFocus
          className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-adm-muted focus-visible:ring-0 focus-visible:ring-offset-0"
        />
        <button type="button" className="ops-icon-btn border-0" onClick={onClose}>
          <X className="h-4 w-4" aria-hidden />
          <span className="sr-only">Kapat</span>
        </button>
      </div>
      <ul id={listId} className="max-h-96 overflow-y-auto p-2" role="listbox" aria-label="Sonuçlar">
        {results.map((item, index) => (
          <li
            key={item.href}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === cursor}
            onMouseEnter={() => setCursor(index)}
            onClick={() => go(item.href)}
            className={`flex h-11 w-full cursor-pointer items-center gap-3 rounded-btn px-3 text-left text-sm ${
              index === cursor ? 'bg-adm-sel-bg text-adm-sel-text' : 'text-adm-text'
            }`}
          >
            <item.icon className="h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            <span className="text-xs text-adm-muted">{item.group}</span>
            {index === cursor ? <CornerDownLeft className="h-3.5 w-3.5" aria-hidden /> : null}
          </li>
        ))}
      </ul>
    </dialog>
  );
}

export function AdminTopbar() {
  const [open, setOpen] = useState(false);
  const [mac, setMac] = useState(true);

  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        // Another window is open; two at once would hide what is being filled in.
        if (document.querySelector('dialog[open]:not([aria-label="Hızlı arama"])')) return;
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className="sticky top-0 z-30 flex h-[var(--admin-header-h)] items-center gap-2 border-b border-adm-line bg-white/95 px-4 backdrop-blur md:px-6">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-btn border border-adm-line bg-adm-bg px-3 text-left text-sm text-adm-muted transition hover:border-ink-300 md:max-w-sm"
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden />
        <span className="flex-1 truncate">Sayfa, yolcu veya bilet ara</span>
        <kbd className="hidden rounded border border-adm-line bg-white px-1.5 font-mono text-xs text-adm-muted sm:inline">
          {mac ? '⌘K' : 'Ctrl K'}
        </kbd>
      </button>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <SystemStatus />
        <Link href="/dashboard#dikkat" className="ops-icon-btn" aria-label="Dikkat gerektirenler">
          <Bell className="h-4 w-4" aria-hidden />
        </Link>
        <Link href="/operations/trips?new=1" className="ops-btn ops-btn-primary px-3 sm:px-4">
          <Plus className="h-4 w-4" aria-hidden />
          <span className="sr-only sm:not-sr-only">Yeni sefer</span>
        </Link>
      </div>
      {open ? <CommandPalette onClose={() => setOpen(false)} /> : null}
    </header>
  );
}
