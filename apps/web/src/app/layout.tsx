import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Dota 2 EU Meta', template: '%s · Dota 2 EU Meta' },
  description: 'EU high-rank Dota 2 meta: hero guides, items, skill builds and patch tracking.',
  robots: { index: false, follow: false },
};

const nav = [
  { href: '/', label: 'Meta' },
  { href: '/heroes', label: 'Heroes' },
  { href: '/tier-list', label: 'Tiers' },
  { href: '/matchups', label: 'Matchups' },
  { href: '/big-names', label: 'Big names' },
  { href: '/patches', label: 'Patches' },
  { href: '/status', label: 'Status' },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">
        <header className="border-b border-line bg-panel">
          <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3 sm:gap-6">
            <Link href="/" className="flex items-center gap-2 font-semibold">
              <span className="grid size-7 place-items-center rounded-md bg-accent text-xs font-bold text-white">DM</span>
              <span className="hidden sm:inline">Dota 2 EU Meta</span>
            </Link>
            <nav className="-mx-1 flex gap-4 overflow-x-auto whitespace-nowrap px-1 text-sm text-muted">
              {nav.map((n) => (
                <Link key={n.href} href={n.href} className="hover:text-text">{n.label}</Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
