import { config } from '../config.ts';

/** Logs a message and, when DISCORD_WEBHOOK_URL is set, posts it to Discord. Never throws. */
export async function notify(source: string, text: string) {
  console.log(`[${source}] ${text}`);
  if (!config.discordWebhookUrl) return;
  try {
    const res = await fetch(config.discordWebhookUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.warn(`[${source}] discord notify failed: HTTP ${res.status}`);
  } catch (err) {
    console.warn(`[${source}] discord notify failed:`, (err as Error).message);
  }
}
