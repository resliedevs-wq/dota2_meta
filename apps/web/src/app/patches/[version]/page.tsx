import { abilities, heroes, items, patchChanges, patches } from '@dm/db';
import { asc, eq, inArray } from 'drizzle-orm';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { cdn, fmtDate } from '@/lib/format';

export const dynamic = 'force-dynamic';

type Change = typeof patchChanges.$inferSelect;

export async function generateMetadata({ params }: { params: Promise<{ version: string }> }) {
  return { title: `Patch ${(await params).version}` };
}

export default async function PatchPage({ params }: { params: Promise<{ version: string }> }) {
  const { version } = await params;
  const [patch] = await db.select().from(patches).where(eq(patches.version, decodeURIComponent(version)));
  if (!patch) notFound();

  const changes = await db.select().from(patchChanges).where(eq(patchChanges.patchId, patch.id)).orderBy(asc(patchChanges.sort));
  const heroIds = [...new Set(changes.map((c) => c.heroId).filter((x): x is number => x != null))];
  const abilityIds = [...new Set(changes.filter((c) => c.entityType === 'ability').map((c) => c.entityId!))];
  const itemIds = [...new Set(changes.filter((c) => c.entityType.endsWith('item') && c.entityId != null).map((c) => c.entityId!))];

  const [heroRows, abilityRows, itemRows] = await Promise.all([
    heroIds.length ? db.select().from(heroes).where(inArray(heroes.id, heroIds)) : [],
    abilityIds.length ? db.select({ id: abilities.id, dname: abilities.dname, name: abilities.name }).from(abilities).where(inArray(abilities.id, abilityIds)) : [],
    itemIds.length ? db.select({ id: items.id, dname: items.dname, img: items.img }).from(items).where(inArray(items.id, itemIds)) : [],
  ]);
  const heroById = new Map(heroRows.map((h) => [h.id, h]));
  const abilityName = new Map(abilityRows.map((a) => [a.id, a.dname ?? a.name]));
  const itemById = new Map(itemRows.map((i) => [i.id, i]));

  const general = groupBy(changes.filter((c) => c.entityType === 'general'), (c) => c.section ?? 'General');
  const itemGroups = groupBy(changes.filter((c) => c.entityType === 'item'), (c) => String(c.entityId));
  const neutralGroups = groupBy(changes.filter((c) => c.entityType === 'neutral_item'), (c) => String(c.entityId));
  const heroGroups = groupBy(changes.filter((c) => c.heroId != null), (c) => String(c.heroId));
  const sortedHeroes = [...heroGroups.entries()].sort(([a], [b]) =>
    (heroById.get(Number(a))?.localizedName ?? '').localeCompare(heroById.get(Number(b))?.localizedName ?? ''));

  return (
    <div className="space-y-8">
      <div>
        <Link href="/patches" className="text-sm text-muted hover:text-text">← All patches</Link>
        <h1 className="mt-1 text-3xl font-bold">Patch {patch.version}</h1>
        <p className="text-muted">
          Released {fmtDate(patch.releasedAt)} ·{' '}
          <a className="underline hover:text-text" href={`https://www.dota2.com/patches/${patch.version}`} target="_blank" rel="noreferrer">official notes</a>
        </p>
      </div>

      {general.size > 0 && (
        <Section title="General">
          {[...general].map(([section, lines]) => (
            <Card key={section} title={section}><Lines lines={lines} /></Card>
          ))}
        </Section>
      )}

      {sortedHeroes.length > 0 && (
        <Section title={`Heroes (${sortedHeroes.length})`}>
          <div className="grid gap-3 md:grid-cols-2">
            {sortedHeroes.map(([id, lines]) => {
              const hero = heroById.get(Number(id));
              const byAbility = groupBy(lines, (c) => (c.entityType === 'ability' ? `a${c.entityId}` : c.section ? `s:${c.section}` : c.entityType));
              return (
                <Card key={id} title={hero?.localizedName ?? `Hero ${id}`} icon={cdn(hero?.icon)} summary={summary(lines)}>
                  {[...byAbility].map(([key, ls]) => (
                    <div key={key} className="mt-2 first:mt-0">
                      <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                        {key === 'hero' ? 'Hero' : key === 'talent' ? 'Talents' : key.startsWith('s:') ? key.slice(2) : abilityName.get(Number(key.slice(1))) ?? 'Ability'}
                      </div>
                      <Lines lines={ls} />
                    </div>
                  ))}
                </Card>
              );
            })}
          </div>
        </Section>
      )}

      {[['Items', itemGroups], ['Neutral items', neutralGroups]].map(([title, groups]) =>
        (groups as Map<string, Change[]>).size > 0 ? (
          <Section key={title as string} title={title as string}>
            <div className="grid gap-3 md:grid-cols-2">
              {[...(groups as Map<string, Change[]>)].map(([id, lines]) => {
                const item = itemById.get(Number(id));
                return (
                  <Card key={id} title={item?.dname ?? `Item ${id}`} icon={cdn(item?.img)} summary={summary(lines)}>
                    <Lines lines={lines} />
                  </Card>
                );
              })}
            </div>
          </Section>
        ) : null,
      )}
    </div>
  );
}

function groupBy<T>(rows: T[], key: (r: T) => string) {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
  return m;
}

function summary(lines: Change[]) {
  const buffs = lines.filter((l) => l.direction === 'buff').length;
  const nerfs = lines.filter((l) => l.direction === 'nerf').length;
  return { buffs, nerfs };
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Card({ title, icon, summary, children }: { title: string; icon?: string; summary?: { buffs: number; nerfs: number }; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-4">
      <div className="mb-2 flex items-center gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {icon && <img src={icon} alt="" className="h-6 w-auto rounded-sm" />}
        <h3 className="font-semibold">{title}</h3>
        {summary && (summary.buffs > 0 || summary.nerfs > 0) && (
          <span className="ml-auto text-xs tabular-nums">
            <span className="text-buff">▲{summary.buffs}</span> <span className="text-nerf">▼{summary.nerfs}</span>
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

const DOT: Record<string, string> = { buff: 'bg-buff', nerf: 'bg-nerf', unknown: 'bg-unknown/50', neutral: 'bg-transparent' };

function Lines({ lines }: { lines: Change[] }) {
  return (
    <ul className="space-y-1 text-sm">
      {lines.map((l) => (
        <li key={l.id} className={`flex gap-2 ${l.direction === 'neutral' ? 'font-semibold text-muted' : ''}`} style={{ paddingLeft: `${(l.indent - 1) * 16}px` }}>
          <span className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT[l.direction]}`} title={l.direction} />
          <span>{l.note}</span>
        </li>
      ))}
    </ul>
  );
}
