'use client';

import { useEffect, useRef } from 'react';
import Link, { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  BusFront,
  ChartNoAxesCombined,
  History,
  LayoutDashboard,
  LoaderCircle,
  type LucideIcon,
  Ticket,
  UserCog,
} from 'lucide-react';

export type NavItem = { href: string; label: string; icon: LucideIcon };

export const navigation: Array<{ group: string; items: NavItem[] }> = [
  {
    group: 'Genel',
    items: [{ href: '/dashboard', label: 'Genel bakış', icon: LayoutDashboard }],
  },
  {
    group: 'Operasyon',
    items: [
      { href: '/operations/trips', label: 'Seferler', icon: BusFront },
      { href: '/operations/fleet', label: 'Canlı filo', icon: Activity },
      { href: '/operations/drivers', label: 'Şoförler', icon: UserCog },
    ],
  },
  {
    group: 'Satış',
    items: [
      { href: '/tickets', label: 'Biletler', icon: Ticket },
      { href: '/reports', label: 'Raporlar', icon: ChartNoAxesCombined },
    ],
  },
  {
    group: 'Sistem',
    items: [{ href: '/audit', label: 'İşlem geçmişi', icon: History }],
  },
];

/** A row of the menu; it answers a click at once, while the server is still reading the page. */
function NavRow({ icon: Icon, label, active }: Omit<NavItem, 'href'> & { active: boolean }) {
  const { pending } = useLinkStatus();
  return (
    <span
      className={`flex h-10 items-center gap-2.5 whitespace-nowrap rounded-btn px-3 text-sm font-medium transition ${
        active
          ? 'bg-adm-sel-bg text-adm-sel-text'
          : pending
            ? 'bg-adm-bg text-adm-text'
            : 'text-adm-muted hover:bg-adm-bg hover:text-adm-text'
      }`}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      {label}
      {pending ? (
        <LoaderCircle className="late-spinner ml-auto hidden h-3.5 w-3.5 md:block" aria-hidden />
      ) : null}
    </span>
  );
}

export function AdminNav() {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);

  // On phones the menu is one row that scrolls sideways; the open page must be in sight.
  useEffect(() => {
    const row = nav.current;
    const link = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && link) {
      row.scrollLeft = link.offsetLeft - (row.clientWidth - link.offsetWidth) / 2;
    }
  }, [pathname]);

  return (
    <nav
      ref={nav}
      aria-label="Operasyon menüsü"
      className="no-scrollbar relative flex gap-1 overflow-x-auto px-3 pb-3 md:block md:space-y-5 md:overflow-visible md:px-3 md:py-4"
    >
      {navigation.map((section) => (
        <div key={section.group} className="flex shrink-0 gap-1 md:block">
          <p className="hidden px-3 pb-1.5 text-xs font-medium text-adm-muted md:block">
            {section.group}
          </p>
          <ul className="flex gap-1 md:block md:space-y-0.5">
            {section.items.map(({ href, label, icon }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <li key={href} className="shrink-0">
                  <Link
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className="block rounded-btn"
                  >
                    <NavRow icon={icon} label={label} active={active} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
