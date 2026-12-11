'use client';

import { useEffect, useState } from 'react';

function currentTheme(): 'dark' | 'light' {
  const t = document.documentElement.dataset.theme;
  if (t === 'light' || t === 'dark') return t;
  return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/** Icon button that generates the guide infographic (a PNG) and shows it in an in-page viewer. */
export function InfographicButton({ href: base, filename: baseName }: { href: string; filename: string }) {
  const [open, setOpen] = useState(false);
  // The image follows the site's theme at the moment it is opened.
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const href = `${base}&theme=${theme}`;
  const filename = theme === 'light' ? baseName.replace(/\.png$/, '-light.png') : baseName;
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [open]);

  const btn = 'grid size-9 place-items-center rounded-md border border-line bg-panel-2 text-muted hover:border-accent hover:text-text';
  return (
    <>
      <button type="button" className={btn} title="Generate infographics" aria-label="Generate infographics"
        onClick={() => { setTheme(currentTheme()); setState('loading'); setOpen(true); }}>
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <path d="m21 15-5-5L5 21" />
        </svg>
      </button>

      {open && (
        <div role="dialog" aria-modal="true" aria-label="Guide infographic"
          className="fixed inset-0 z-50 flex flex-col bg-black/80 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <div className="flex shrink-0 items-center justify-end gap-2 p-3" onClick={(e) => e.stopPropagation()}>
            {state === 'ready' && (
              <a href={href} download={filename} className={btn} title="Download PNG" aria-label="Download PNG">
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                </svg>
              </a>
            )}
            <button type="button" className={btn} title="Close" aria-label="Close" onClick={() => setOpen(false)}>
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto px-3 pb-6">
            {state === 'loading' && <p className="mt-16 text-center text-sm text-muted">Generating…</p>}
            {state === 'error' && <p className="mt-16 text-center text-sm text-muted">Couldn&apos;t generate the infographic. Try again later.</p>}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={href} alt="Guide infographic" onClick={(e) => e.stopPropagation()}
              onLoad={() => setState('ready')} onError={() => setState('error')}
              className={`mx-auto w-full max-w-[1200px] rounded-lg ${state === 'ready' ? '' : 'hidden'}`} />
          </div>
        </div>
      )}
    </>
  );
}
