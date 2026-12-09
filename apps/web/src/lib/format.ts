const CDN = 'https://cdn.cloudflare.steamstatic.com';

export const cdn = (path: string | null | undefined) => (path ? `${CDN}${path.replace(/\?.*$/, '')}` : undefined);

export const fmtDate = (d: Date) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Berlin' });

export function daysSince(d: Date) {
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86_400_000));
}
