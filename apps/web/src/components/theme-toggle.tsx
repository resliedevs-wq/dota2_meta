'use client';

import { useEffect, useState } from 'react';

type Choice = 'system' | 'light' | 'dark';
const NEXT: Record<Choice, Choice> = { system: 'light', light: 'dark', dark: 'system' };
const LABEL: Record<Choice, string> = { system: 'Theme: system', light: 'Theme: light', dark: 'Theme: dark' };

/** Runs before first paint (in <head>) so a chosen theme never flashes the other one. */
export const THEME_INIT = `try{var t=localStorage.getItem('theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;

/** Cycles system → light → dark; the choice is kept in this browser. */
export function ThemeToggle() {
  const [choice, setChoice] = useState<Choice>('system');
  useEffect(() => {
    const t = document.documentElement.dataset.theme;
    if (t === 'light' || t === 'dark') setChoice(t);
  }, []);
  const pick = (c: Choice) => {
    setChoice(c);
    if (c === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = c;
    try { if (c === 'system') localStorage.removeItem('theme'); else localStorage.setItem('theme', c); } catch { /* private mode */ }
  };
  return (
    <button type="button" onClick={() => pick(NEXT[choice])} title={`${LABEL[choice]} (click to change)`} aria-label={LABEL[choice]}
      className="grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-panel-2 hover:text-text">
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {choice === 'light' ? (
          <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
        ) : choice === 'dark' ? (
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        ) : (
          <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>
        )}
      </svg>
    </button>
  );
}
