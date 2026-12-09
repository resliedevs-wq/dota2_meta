import type { Metadata } from 'next';
import Link from 'next/link';
import { Nav } from '@/components/nav';
import { THEME_INIT, ThemeToggle } from '@/components/theme-toggle';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Dota 2 EU Meta', template: '%s · Dota 2 EU Meta' },
  description: 'EU high-rank Dota 2 meta: hero guides, items, skill builds and patch tracking.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme is set before paint by THEME_INIT, so the server's <html> may differ from the client's.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <header className="border-b border-line bg-panel">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:gap-6">
            <Link href="/" className="flex shrink-0 items-center gap-2.5 font-semibold">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/dota2-logo.png" alt="" width={26} height={26} className="size-[26px]" />
              <span className="hidden sm:inline">Dota 2 EU Meta</span>
            </Link>
            <Nav />
            <ThemeToggle />
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
