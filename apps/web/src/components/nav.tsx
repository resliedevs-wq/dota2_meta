'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

const nav = [
  { href: '/', label: 'Meta' },
  { href: '/heroes', label: 'Heroes' },
  { href: '/tier-list', label: 'Tiers' },
  { href: '/matchups', label: 'Matchups' },
  { href: '/pros', label: 'Pros' },
  { href: '/patches', label: 'Patches' },
  { href: '/status', label: 'Status' },
];

/**
 * Top navigation. The current section (hero pages count as Heroes, patch pages as Patches) is marked by
 * text colour and an accent bar on the header's bottom edge; every tab keeps the same weight and padding,
 * so nothing shifts when the selection changes.
 */
export function Nav() {
  const path = usePathname();
  const isActive = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));
  const ref = useRef<HTMLElement>(null);
  // On narrow screens the tabs scroll sideways: keep the current one in view.
  useEffect(() => {
    const nav = ref.current;
    const el = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && el && (el.offsetLeft < nav.scrollLeft || el.offsetLeft + el.offsetWidth > nav.scrollLeft + nav.clientWidth)) {
      nav.scrollTo({ left: el.offsetLeft - (nav.clientWidth - el.offsetWidth) / 2 });
    }
  }, [path]);
  return (
    <nav ref={ref} className="relative -mb-px flex min-w-0 flex-1 self-stretch overflow-x-auto whitespace-nowrap text-sm font-medium [scrollbar-width:none]">
      {nav.map((n) => {
        const active = isActive(n.href);
        return (
          <Link key={n.href} href={n.href} aria-current={active ? 'page' : undefined}
            className={`flex items-center border-b-2 px-3 transition-colors ${active ? 'border-accent text-text' : 'border-transparent text-muted hover:border-line hover:text-text'}`}>
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
