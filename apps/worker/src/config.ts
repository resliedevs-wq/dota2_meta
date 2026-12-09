import { readFileSync } from 'node:fs';

function readSecretFile(envName: string): string | undefined {
  const path = process.env[envName];
  if (!path) return undefined;
  return readFileSync(path, 'utf8').trim() || undefined;
}

export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://dota:dota@localhost:5432/dota_meta',
  discordWebhookUrl: process.env.DISCORD_WEBHOOK_URL || undefined,
  /** Secrets are loaded lazily so jobs that don't need them still run without them. */
  steamApiKey: () => readSecretFile('STEAM_API_KEY_FILE'),
  stratzToken: () => readSecretFile('STRATZ_TOKEN_FILE'),
};
