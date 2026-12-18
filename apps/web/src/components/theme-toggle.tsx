'use client';

import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';

/**
 * Runs before first paint (in <head>): the theme chosen in this browser, else the system's, is set on
 * <html> so the page never flashes the other one.
 */
export const THEME_INIT = `try{var t=localStorage.getItem('theme');if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';document.documentElement.dataset.theme=t}catch(e){}`;

/** Switches between light and dark; the choice is kept in this browser. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>('dark');
  useEffect(() => {
    if (document.documentElement.dataset.theme === 'light') setTheme('light');
  }, []);
  const next: Theme = theme === 'light' ? 'dark' : 'light';
  const pick = (t: Theme) => {
    setTheme(t);
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('theme', t); } catch { /* private mode */ }
  };
  const label = `Switch to ${next} theme`;
  return (
    <button type="button" onClick={() => pick(next)} title={label} aria-label={label}
      className="grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-panel-2 hover:text-text">
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {theme === 'light' ? (
          <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
        ) : (
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        )}
      </svg>
    </button>
  );
}
