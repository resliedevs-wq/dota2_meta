import type { Metadata } from 'next';
import Link from 'next/link';
import { Nav } from '@/components/nav';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Dota 2 EU Meta', template: '%s · Dota 2 EU Meta' },
  description: 'EU high-rank Dota 2 meta: hero guides, items, skill builds and patch tracking.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">
        <header className="border-b border-line bg-panel">
          <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5 sm:gap-5">
            <Link href="/" className="flex items-center gap-2 font-semibold">
              <span className="grid size-7 place-items-center rounded-md bg-accent text-xs font-bold text-white">DM</span>
              <span className="hidden sm:inline">Dota 2 EU Meta</span>
            </Link>
            <Nav />
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
