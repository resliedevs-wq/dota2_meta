'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const nav = [
  { href: '/', label: 'Meta' },
  { href: '/heroes', label: 'Heroes' },
  { href: '/tier-list', label: 'Tiers' },
  { href: '/matchups', label: 'Matchups' },
  { href: '/pros', label: 'Pros' },
  { href: '/patches', label: 'Patches' },
  { href: '/status', label: 'Status' },
];

/** Top navigation; the current section is highlighted (hero pages count as Heroes, patch pages as Patches). */
export function Nav() {
  const path = usePathname();
  const isActive = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));
  return (
    <nav className="-mx-1 flex gap-1 overflow-x-auto whitespace-nowrap px-1 text-sm">
      {nav.map((n) => {
        const active = isActive(n.href);
        return (
          <Link key={n.href} href={n.href} aria-current={active ? 'page' : undefined}
            className={`rounded-md px-2.5 py-1.5 transition-colors ${active ? 'bg-accent/15 font-semibold text-text ring-1 ring-accent/50' : 'text-muted hover:bg-panel-2 hover:text-text'}`}>
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
