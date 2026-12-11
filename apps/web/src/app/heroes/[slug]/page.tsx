import { GUIDE_THRESHOLDS, HERO_NOTES, milestonePoints, skillPointLevel, type GuideData, type GuideItem, type GuidePair, type GuideProfile, type HeroNote } from '@dm/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Filters } from '@/components/filters';
import { AbilityImg, HeroImg, ItemImg, TalentText } from '@/components/icons';
import { ItemCompare } from '@/components/charts/item-compare';
import { cdn } from '@/lib/format';
import { TrendCharts } from '@/components/charts/trend-charts';
import { bigNameComparison, MIN_BIG_GAMES, MIN_BIG_PLAYERS } from '@/lib/bigNames';
import { abilityMap, currentPatch, guidesForHero, guideWriteup, heroAbilityList, heroBySlug, heroMap, heroPatchChanges, heroTrend, itemMap, pickRoleGuide, recentPatchMarks } from '@/lib/data';
import { Writeup } from '@/components/writeup';
import { groupLabel, mmss, parseGroup, parsePosition, pct, positionLabel, signedPct, wrClass } from '@/lib/labels';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props) {
  const hero = await heroBySlug((await params).slug);
  return { title: hero?.localizedName ?? 'Hero' };
}

export default async function HeroPage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const hero = await heroBySlug(slug);
  if (!hero) notFound();
  const grp = parseGroup(sp.grp);
  const requestedPos = parsePosition(sp.pos);
  const patch = await currentPatch();
  if (!patch) return <p className="text-muted">No data yet.</p>;

  const all = await guidesForHero(patch, grp, hero.id);
  const { pos, guide, positions } = pickRoleGuide(all, requestedPos);
  const g = guide?.data;

  const abilityIds = g ? [
    ...(g.skills.path?.build ?? g.skills.top?.build ?? []), ...g.skills.alternatives.flatMap((b) => b.build),
    ...g.skills.maxOrder.map((m) => m.abilityId), ...g.skills.talents.flatMap((t) => t.options.map((o) => o.abilityId)),
  ] : [];
  const [changes, trend, patchMarks, comparison, written, ownAbilities] = await Promise.all([
    heroPatchChanges(hero.id, patch), heroTrend(hero.id, grp, pos), recentPatchMarks(), bigNameComparison(patch, pos),
    guide ? guideWriteup(patch, grp, hero.id, pos) : null, heroAbilityList(hero.id),
  ]);
  const big = comparison.find((c) => c.heroId === hero.id);
  const bigEnough = !!big && big.big.games >= MIN_BIG_GAMES && big.big.players >= MIN_BIG_PLAYERS;
  const hasTrend = trend.some((d) => d.games > 0);
  const changedAbilityIds = changes.filter((c) => c.entityType === 'ability' && c.entityId != null).map((c) => c.entityId!);
  const [heroes, itemsById, abilities] = await Promise.all([heroMap(), itemMap(), abilityMap([...new Set([...abilityIds, ...changedAbilityIds])])]);
  const changeLabel = (c: (typeof changes)[number]) =>
    c.entityType === 'ability' ? abilities.get(c.entityId ?? -1)?.dname ?? 'Ability'
      : c.entityType === 'talent' ? 'Talents' : c.section ?? 'Hero';

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center gap-4">
        <HeroImg hero={hero} size="lg" />
        <div className="min-w-0 flex-1">
          <Link href={`/heroes?grp=${grp}`} className="text-sm text-muted hover:text-text">← Heroes</Link>
          <h1 className="text-3xl font-bold">{hero.localizedName}</h1>
          <p className="text-sm text-muted">{hero.roles.join(' · ')} · Patch {patch} · {groupLabel(grp)}</p>
        </div>
        <Filters base={`/heroes/${slug}`} grp={grp} position={pos} positions={positions} />
      </header>

      {!g ? (
        <div className="rounded-lg border border-line bg-panel p-6 text-muted">
          Not enough {groupLabel(grp)} games for a {positionLabel(pos).toLowerCase()} guide yet
          (needs {GUIDE_THRESHOLDS[grp].minGames}). Data collection runs continuously; check back later.
        </div>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Tile label="Win rate" value={pct(g.winRate)} cls={wrClass(g.winRate)} />
            <Tile label={g.position === 0 ? 'Pick rate' : `Played as ${positionLabel(g.position).toLowerCase()}`} value={pct(g.pickRate)} />
            <Tile label="Ban rate" value={pct(g.banRate)} />
            <Tile label="Lane win rate" value={pct(g.lane?.laneScore)} cls={g.lane ? wrClass(g.lane.laneScore) : ''} />
            <Tile label="Games" value={g.games.toLocaleString('en')} hint={guide!.lowSample ? 'Small sample' : undefined} />
          </section>

          {SHOW_PROFILE && g.profile && <ProfileSection p={g.profile} abilities={abilities} />}

          {written ? (
            <Writeup w={written.writeup} infographic={{ href: `/heroes/${slug}/infographic?grp=${grp}&pos=${pos}`, filename: `${slug}-${positionLabel(pos).toLowerCase().replace(/[^a-z]+/g, '-')}-${grp}.png` }}
              items={byName([...itemsById.values()].filter((i) => !i.name.startsWith('recipe_')))} abilities={byName(ownAbilities)} own={ownAbilities} />
          ) : (
            <section className="rounded-lg border border-dashed border-line bg-panel p-4">
              <div className="text-xs uppercase tracking-wide text-muted">How to play</div>
              <p className="mt-1 italic text-muted">The written guide for this hero and position is queued and will appear here soon.</p>
            </section>
          )}

          <ItemsSection g={g} items={itemsById} />
          <SkillsSection g={g} abilities={abilities} own={ownAbilities} note={HERO_NOTES[hero.name] ?? null} />
          <PairsSection g={g} heroes={heroes} />
          {g.lane && <LaneSection lane={g.lane} heroes={heroes} />}
        </>
      )}

      {big && big.big.games > 0 && (
        <Section title="Pros" note={`${big.big.games} game${big.big.games === 1 ? '' : 's'} by ${big.big.players} pro / top-100 player${big.big.players === 1 ? '' : 's'} · vs ${big.base.games.toLocaleString('en')} other Divine+ games`}>
          <div id="pros" className="scroll-mt-4 rounded-lg border border-line bg-panel p-4">
            {bigEnough && big.items.length ? (
              <ItemCompare bigGames={big.big.games} baseGames={big.base.games} rows={big.items.slice(0, 14).map((i) => {
                const it = itemsById.get(i.itemId);
                return { ...i, name: it?.dname ?? it?.name ?? `Item ${i.itemId}`, img: cdn(it?.img) };
              })} />
            ) : (
              <p className="text-sm text-muted">
                Not enough yet to compare: needs {MIN_BIG_GAMES} games from {MIN_BIG_PLAYERS}+ different pros.{' '}
                <Link href="/pros" className="underline hover:text-text">All pro differences →</Link>
              </p>
            )}
          </div>
        </Section>
      )}

      {hasTrend && (
        <Section title="Trend" note={`Last 60 days · ${groupLabel(grp)} · ${positionLabel(pos)} · lines mark patch releases`}>
          <TrendCharts days={trend} patches={patchMarks} pickLabel={pos === 0 ? 'Pick rate' : `Picked as ${positionLabel(pos).toLowerCase()}`} />
        </Section>
      )}

      {changes.length > 0 && (
        <Section title={`Changes in ${patch}`}>
          <ul className="space-y-1 rounded-lg border border-line bg-panel p-4 text-sm">
            {changes.map((c, i) => (
              <li key={i} className="flex gap-2">
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${c.direction === 'buff' ? 'bg-buff' : c.direction === 'nerf' ? 'bg-nerf' : 'bg-unknown/50'}`} />
                <span><span className="text-muted">{c.version} · {changeLabel(c)}:</span> {c.note}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

/** Display name → row, for matching names in the written guide to icons. */
function byName<T extends { name: string; dname: string | null; img: string | null }>(rows: T[]) {
  return new Map(rows.filter((r) => r.dname).map((r) => [r.dname!, { name: r.name, dname: r.dname, img: r.img }]));
}

type ItemsById = Awaited<ReturnType<typeof itemMap>>;
type OwnAbilities = Awaited<ReturnType<typeof heroAbilityList>>;
type AbilitiesById = Awaited<ReturnType<typeof abilityMap>>;
type HeroesById = Awaited<ReturnType<typeof heroMap>>;

function Section({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-xl font-semibold">{title}</h2>
        {note && <span className="text-xs text-muted">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Tile({ label, value, cls = '', hint }: { label: string; value: string; cls?: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-3">
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className={`mt-0.5 text-xl font-semibold tabular-nums ${cls}`}>{value}</div>
      {hint && <div className="text-xs text-accent">{hint}</div>}
    </div>
  );
}

const SLOT_TITLES = { early: 'Early game · 0–15 min', mid: 'Mid game · 15–30 min', late: 'Late game · 30+ min' } as const;

function ItemsSection({ g, items }: { g: GuideData; items: ItemsById }) {
  return (
    <Section title="Items" note="Share = games where it was bought in that phase · ± = win rate vs. games of the same length">
      <div className="grid gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-line bg-panel p-4">
          <h3 className="mb-3 font-semibold">Starting items</h3>
          {g.startingItems.length === 0 && <p className="text-sm text-muted">No data yet</p>}
          <div className="space-y-3">
            {g.startingItems.map((s, i) => (
              <div key={i}>
                <div className="flex flex-wrap gap-1">{s.items.map((id, j) => <ItemImg key={j} item={items.get(id)} size="sm" />)}</div>
                <div className="mt-1 text-xs text-muted">{pct(s.share, 0)} of games · <span className={wrClass(s.winRate)}>{pct(s.winRate)} win</span></div>
              </div>
            ))}
          </div>
        </div>
        {(['early', 'mid', 'late'] as const).map((slot) => (
          <div key={slot} className="rounded-lg border border-line bg-panel p-4">
            <h3 className="mb-3 font-semibold">{SLOT_TITLES[slot]}</h3>
            {g.items[slot].length === 0 && <p className="text-sm text-muted">No common items yet</p>}
            <ul className="space-y-2">{g.items[slot].map((it) => <ItemRow key={it.itemId} it={it} items={items} />)}</ul>
          </div>
        ))}
      </div>
    </Section>
  );
}

function ItemRow({ it, items }: { it: GuideItem; items: ItemsById }) {
  const item = items.get(it.itemId);
  return (
    <li className="flex items-center gap-2">
      <ItemImg item={item} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">{item?.dname ?? it.itemId}</div>
        <div className="text-xs text-muted">{pct(it.share, 0)} · ~{mmss(it.medianTimeS)}</div>
        <div className="mt-0.5 h-1 overflow-hidden rounded bg-panel-2"><div className="h-full bg-accent/70" style={{ width: `${Math.min(100, it.share * 100)}%` }} /></div>
      </div>
      <span className={`text-xs tabular-nums ${it.winRateDelta >= 0.01 ? 'text-buff' : it.winRateDelta <= -0.01 ? 'text-nerf' : 'text-muted'}`} title={`Win rate ${pct(it.winRate)}`}>
        {signedPct(it.winRateDelta)}
      </span>
    </li>
  );
}

/** Role profile scores stay hidden until they've been reviewed (scoring v2). */
const SHOW_PROFILE = false;

function ProfileSection({ p, abilities }: { p: GuideProfile; abilities: AbilitiesById }) {
  const n = (x: number) => Math.round(x).toLocaleString('en');
  const s1 = (x: number) => x.toFixed(1);
  const x = (v: number) => `${v.toFixed(2)}×`;
  const top = p.stats.topDisables.map((d) => `${abilities.get(d.abilityId)?.name ?? d.abilityId} ${pct(d.share, 0)}`).join(' · ');
  const rows = [
    { label: 'Nuker', score: p.nuker, detail: `damage to heroes vs the median player: best minute ${x(p.stats.peakMinuteIdx)} · per minute ${x(p.stats.perMinuteIdx)}` },
    { label: 'Disabler', score: p.disabler, detail: p.disabler == null ? 'not enough games with cast data yet' : `${s1(p.stats.hardDisableSPer10)}s of disables on heroes per 10 min${top ? ` · ${top}` : ''}` },
    { label: 'Carry', score: p.carry, detail: `KDA ${s1(p.stats.kda)} · per 10 min: ${n(p.stats.heroDamagePer10)} hero damage · ${n(p.stats.towerDamagePer10)} building damage` },
  ];
  return (
    <Section title="Role profile" note={`Score 0–100 = rank among ${p.compared} heroes (all roles) · from ${n(p.games)} games`}>
      <div className="grid gap-3 sm:grid-cols-3">
        {rows.map((r) => (
          <div key={r.label} className="rounded-lg border border-line bg-panel p-4">
            <div className="flex items-baseline justify-between">
              <span className="font-semibold">{r.label}</span>
              <span className="text-2xl font-bold tabular-nums">{r.score ?? '–'}</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded bg-panel-2"><div className="h-full rounded bg-accent" style={{ width: `${r.score ?? 0}%` }} /></div>
            <div className="mt-2 text-xs text-muted">{r.detail}</div>
          </div>
        ))}
      </div>
    </Section>
  );
}

function SkillsSection({ g, abilities, own, note }: { g: GuideData; abilities: AbilitiesById; own: OwnAbilities; note: HeroNote | null }) {
  const top = g.skills.top;
  const path = g.skills.path ?? null;
  const order = path?.build ?? top?.build ?? [];
  const rowIds = [...new Set([...g.skills.maxOrder.map((m) => m.abilityId), ...order.filter((id) => !abilities.get(id)?.isTalent)])];
  const points = order.map((_, i) => i + 1);
  // Hero level of each point, or the point number for heroes whose points don't follow the standard levels.
  const label = (n: number) => skillPointLevel(n, note) ?? n;
  const unit = skillPointLevel(1, note) ? 'levels' : 'skill points';
  const marks = milestonePoints(order, note, (id) => abilities.get(id)?.name);
  const markAt = new Map(marks.map((m) => [m.point, m.label]));
  const cell = (n: number, on: boolean) =>
    `size-7 rounded text-center text-xs tabular-nums ${on ? 'bg-accent font-semibold text-white' : 'bg-panel-2 text-transparent'} ${markAt.has(n) ? 'ring-2 ring-buff ring-offset-1 ring-offset-panel' : ''}`;
  return (
    <Section title="Skills">
      <div className="grid gap-3 lg:grid-cols-[2fr_1fr]">
        <div className="min-w-0 space-y-3 rounded-lg border border-line bg-panel p-4">
          {note?.skills && <p className="rounded border-l-2 border-accent bg-panel-2 px-3 py-2 text-sm">{note.skills}</p>}
          {top ? (
            <>
              <div className="text-xs text-muted">
                Most common order, {unit} 1–{label(order.length)} · {unit} 1–{label(10)} in {pct(top.share, 0)} of games · <span className={wrClass(top.winRate)}>{pct(top.winRate)} win</span>
                {path && <> · after {unit === 'levels' ? 'level' : 'point'} {label(10)}, the most common next pick at each step ({pct(path.share, 0)} of games that got that far followed all of it)</>}
              </div>
              <div className="overflow-x-auto">
                <table className="border-separate border-spacing-1">
                  <tbody>
                    {rowIds.map((id) => (
                      <tr key={id}>
                        <td className="pr-2"><AbilityImg ability={abilities.get(id)} size="sm" /></td>
                        {points.map((n) => <td key={n} title={markAt.get(n)} className={cell(n, order[n - 1] === id)}>{label(n)}</td>)}
                      </tr>
                    ))}
                    {order.some((id) => abilities.get(id)?.isTalent) && (
                      <tr>
                        <td className="pr-2 text-xs text-muted">Talent</td>
                        {points.map((n) => {
                          const t = abilities.get(order[n - 1] ?? -1);
                          return <td key={n} title={t?.isTalent ? t.dname ?? '' : ''} className={cell(n, !!t?.isTalent)}>{label(n)}</td>;
                        })}
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {marks.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                  {marks.map((m) => (
                    <span key={m.label} className="flex items-center gap-1.5">
                      <span className="inline-block size-3 rounded-sm ring-2 ring-buff" />{m.label} at {unit === 'levels' ? 'level' : 'skill point'} {label(m.point)}
                    </span>
                  ))}
                </div>
              )}
            </>
          ) : <p className="text-sm text-muted">No skill data yet</p>}
          {g.skills.maxOrder.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">Max order:</span>
              {g.skills.maxOrder.map((m, i) => (
                <span key={m.abilityId} className="flex items-center gap-1">
                  {i > 0 && <span className="text-muted">›</span>}
                  <AbilityImg ability={abilities.get(m.abilityId)} size="sm" />
                  <span className="text-xs text-muted">{abilities.get(m.abilityId)?.dname}</span>
                </span>
              ))}
            </div>
          )}
          {g.skills.alternatives.length > 0 && (
            <div className="space-y-1">
              <div className="text-xs text-muted">Other common orders</div>
              {g.skills.alternatives.map((b, i) => (
                <div key={i} className="flex flex-wrap items-center gap-1">
                  {b.build.map((id, j) => <AbilityImg key={j} ability={abilities.get(id)} size="sm" />)}
                  <span className="ml-2 text-xs text-muted">{pct(b.share, 0)} · <span className={wrClass(b.winRate)}>{pct(b.winRate)}</span></span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
        {note?.upgrades?.length ? (
          <div className="rounded-lg border border-line bg-panel p-4 text-sm">
            <h3 className="mb-2 font-semibold">Aghanim&apos;s Scepter &amp; Shard</h3>
            <ul className="list-disc space-y-1 pl-4">{note.upgrades.map((u) => <li key={u}>{u}</li>)}</ul>
            {note.upgradeChoiceTracked === false && <p className="mt-2 text-xs text-muted">Which upgrade players pick isn&apos;t in the match data.</p>}
          </div>
        ) : null}
        <div className="rounded-lg border border-line bg-panel p-4">
          <h3 className="mb-3 font-semibold">Talents</h3>
          <div className="space-y-2">
            {g.skills.talents.toReversed().map((t) => (
              <div key={t.tier} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs">
                {[t.options[0], t.options[1]].map((o, side) => o ? (
                  <div key={o.abilityId} className={`rounded p-2 ${side === 0 ? 'order-1 text-right' : 'order-3'} ${o.pickRate >= 0.5 ? 'bg-accent/20 ring-1 ring-accent/50' : 'bg-panel-2'}`}>
                    <div className="leading-6"><TalentText text={abilities.get(o.abilityId)?.dname ?? String(o.abilityId)} abilities={own} /></div>
                    <div className="mt-0.5 text-muted">{pct(o.pickRate, 0)} picked{o.games >= 10 ? <> · <span className={wrClass(o.winRate)}>{pct(o.winRate)}</span></> : null}</div>
                  </div>
                ) : <div key={side} className={side === 0 ? 'order-1' : 'order-3'} />)}
                <div className="order-2 grid size-8 place-items-center rounded-full border border-line bg-bg font-semibold">{[10, 15, 20, 25][t.tier - 1]}</div>
              </div>
            ))}
          </div>
        </div>
        </div>
      </div>
    </Section>
  );
}

function PairList({ title, pairs, heroes, empty }: { title: string; pairs: GuidePair[]; heroes: HeroesById; empty: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-4">
      <h3 className="mb-3 font-semibold">{title}</h3>
      {pairs.length === 0 && <p className="text-sm text-muted">{empty}</p>}
      <ul className="space-y-2">
        {pairs.map((p) => {
          const h = heroes.get(p.heroId);
          return (
            <li key={p.heroId} className="flex items-center gap-2 text-sm">
              <HeroImg hero={h} size="sm" />
              <Link href={`/heroes/${h?.slug}`} className="min-w-0 flex-1 truncate hover:text-accent">{h?.localizedName}</Link>
              <span className={`tabular-nums ${wrClass(p.winRate)}`}>{pct(p.winRate)}</span>
              <span className={`w-14 text-right text-xs tabular-nums ${p.score >= 0 ? 'text-buff' : 'text-nerf'}`} title={`Expected ${pct(p.expected)} from both heroes' win rates · ${p.games} games`}>{signedPct(p.score)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PairsSection({ g, heroes }: { g: GuideData; heroes: HeroesById }) {
  const empty = 'Not enough games together yet';
  return (
    <Section title="Teammates and opponents" note="± = win rate vs. what both heroes' own win rates predict">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <PairList title="Best teammates" pairs={g.allies.best} heroes={heroes} empty={empty} />
        <PairList title="Worst teammates" pairs={g.allies.worst} heroes={heroes} empty={empty} />
        <PairList title="Strong against" pairs={g.enemies.best} heroes={heroes} empty={empty} />
        <PairList title="Weak against" pairs={g.enemies.worst} heroes={heroes} empty={empty} />
      </div>
    </Section>
  );
}

function LaneSection({ lane, heroes }: { lane: NonNullable<GuideData['lane']>; heroes: HeroesById }) {
  const list = (title: string, opps: typeof lane.easiest) => (
    <div className="rounded-lg border border-line bg-panel p-4">
      <h3 className="mb-3 font-semibold">{title}</h3>
      {opps.length === 0 && <p className="text-sm text-muted">Not enough lane data yet</p>}
      <ul className="space-y-2">
        {opps.map((o) => {
          const h = heroes.get(o.heroId);
          return (
            <li key={o.heroId} className="flex items-center gap-2 text-sm">
              <HeroImg hero={h} size="sm" />
              <span className="flex-1 truncate">{h?.localizedName}</span>
              <span className={`tabular-nums ${wrClass(o.laneScore)}`}>{pct(o.laneScore)}</span>
              <span className="w-16 text-right text-xs text-muted">{o.games} lanes</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
  return (
    <Section title="Laning" note={`Lane win rate ${pct(lane.laneScore)} · ${pct(lane.drawRate, 0)} draws · ${lane.games} lanes`}>
      <div className="grid gap-3 md:grid-cols-2">
        {list('Easiest lane opponents', lane.easiest)}
        {list('Hardest lane opponents', lane.hardest)}
      </div>
    </Section>
  );
}
