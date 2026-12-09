import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { abilities, guides, guideWriteups, heroAbilities, heroes, items, type Db } from '@dm/db';
import { RANK_GROUPS, type GuideData, type GuideWriteup, type HeroUpgrade, type HeroUpgrades, type RankGroup, type WriteupCombo } from '@dm/shared';
import { and, eq } from 'drizzle-orm';
// React in scope: the worker runs this file through tsx, whose JSX transform here is the classic one.
import React, { type ReactNode } from 'react';
void React;
import satori from 'satori';
import sharp from 'sharp';

/**
 * Guide infographic: a PNG of the written "How to play" (item roadmap, skill route, combos), the hero's
 * Aghanim's Scepter / Shard upgrades and its abilities. Rendered by the worker after each guide (re)write
 * and stored in guide_infographics; the web route serves the stored image.
 */

/** Bump when the layout changes: every stored infographic is re-rendered by the next render run. */
export const INFOGRAPHIC_VERSION = 1;

/** Same tokens as the site's themes (apps/web globals.css). */
const PALETTES = {
  dark: { bg: '#0e1116', panel: '#161b22', panel2: '#1d232c', line: '#2a313c', text: '#e6e9ee', muted: '#8b95a3', accent: '#ea580c' },
  light: { bg: '#e9ecef', panel: '#f8f9fa', panel2: '#e3e6ea', line: '#d0d5db', text: '#1b1f24', muted: '#57616b', accent: '#d9530a' },
};
export type InfographicTheme = keyof typeof PALETTES;
export const INFOGRAPHIC_THEMES = Object.keys(PALETTES) as InfographicTheme[];
type Palette = (typeof PALETTES)['dark'];
const W = 1200;
/** Pixel density: the layout is 1200 px wide; the SVG is rasterized at SCALE× (2400 px wide). */
export const INFOGRAPHIC_SCALE = 2;
const CDN = 'https://cdn.cloudflare.steamstatic.com';
const cdn = (p: string | null | undefined) => (p ? `${CDN}${p.replace(/\?.*$/, '')}` : undefined);
const POSITION_NAMES = ['All roles', 'Carry', 'Mid', 'Offlane', 'Soft support', 'Hard support'];
const pct = (v: number | null | undefined) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`);
const groupLabel = (g: string) => RANK_GROUPS.find((r) => r.id === g)?.label ?? g;

const fontCache = new Map<string, Promise<{ name: string; data: Buffer; weight: 400 | 600 | 700; style: 'normal' }[]>>();
const loadFonts = (dir: string) => {
  let f = fontCache.get(dir);
  if (!f) fontCache.set(dir, f = Promise.all(([400, 600, 700] as const).map(async (weight) => ({
    name: 'Inter', weight, style: 'normal' as const, data: await readFile(path.join(dir, `inter-${weight}.woff`)),
  }))));
  return f;
};
/** The bundled fonts (callers that bundle this package, like Next, pass their traced copy instead). */
export const DEFAULT_FONT_DIR = path.join(import.meta.dirname ?? '.', '../fonts');

type Icon = { img: string | null; dname: string | null };
interface AbilityInfo { desc: string; behavior: string | null; dmgType: string | null; bkbPierce: string | string[] | null; cd: string | null; mana: string | null; values: string[] }

export interface GuideKey { patch: string; grp: RankGroup; heroId: number; position: number }

/** Everything one infographic shows; null when the guide or its text is missing. */
export async function loadInfographicData(db: Db, k: GuideKey) {
  const where = <T extends typeof guides | typeof guideWriteups>(t: T) =>
    and(eq(t.patch, k.patch), eq(t.grp, k.grp), eq(t.heroId, k.heroId), eq(t.position, k.position));
  const [[hero], [guide], [written], itemRows, own] = await Promise.all([
    db.select().from(heroes).where(eq(heroes.id, k.heroId)),
    db.select().from(guides).where(where(guides)),
    db.select().from(guideWriteups).where(where(guideWriteups)),
    db.select({ name: items.name, dname: items.dname, img: items.img }).from(items),
    db.select({ name: abilities.name, dname: abilities.dname, img: abilities.img, info: abilities.info })
      .from(heroAbilities).innerJoin(abilities, eq(abilities.id, heroAbilities.abilityId))
      .where(and(eq(heroAbilities.heroId, k.heroId), eq(heroAbilities.kind, 'ability'))).orderBy(heroAbilities.sort),
  ]);
  if (!hero || !guide || !written) return null;
  return {
    key: k, hero, g: guide.data as GuideData, w: written.writeup as GuideWriteup, writeupAt: written.createdAt,
    items: new Map(itemRows.filter((i) => i.dname && !i.name.startsWith('recipe_')).map((i) => [i.dname!, i])),
    own: own.filter((a) => a.dname && a.info && !a.name.startsWith('generic_hidden')),
  };
}
export type InfographicData = NonNullable<Awaited<ReturnType<typeof loadInfographicData>>>;

/**
 * Renders the PNG. overflow = layout px past the right edge (0 = everything fits), read from the per-element
 * boxes satori writes as overflow masks; those masks are then dropped: nothing should overflow, and
 * rasterizing them nested is what makes a render slow (47 s → 1.5 s at 2×).
 */
export async function renderInfographic(d: InfographicData, opts: { fontDir?: string; scale?: number; theme?: InfographicTheme } = {}) {
  const el = themed(PALETTES[opts.theme ?? 'dark'])(d);
  const svg = await satori(el, { width: W, fonts: await loadFonts(opts.fontDir ?? DEFAULT_FONT_DIR) });
  let right = 0;
  for (const m of svg.matchAll(/<mask id="satori_om-[^"]*"><rect x="([-\d.]+)" y="[-\d.]+" width="([\d.]+)"/g)) {
    right = Math.max(right, Number(m[1]) + Number(m[2]));
  }
  const clean = svg.replace(/ mask="url\(#satori_om-[^"]*\)"/g, '').replace(/<mask id="satori_om-[^"]*">.*?<\/mask>/gs, '');
  const img = sharp(Buffer.from(clean), { density: 72 * (opts.scale ?? INFOGRAPHIC_SCALE) });
  const { data, info } = await img.png().toBuffer({ resolveWithObject: true });
  return { png: data, width: info.width, height: info.height, overflow: Math.max(0, Math.ceil(right - W)) };
}

export const infographicFilename = (slug: string, k: GuideKey, theme: InfographicTheme = 'dark') =>
  `${slug}-${(POSITION_NAMES[k.position] ?? 'all').toLowerCase().replace(/[^a-z]+/g, '-')}-${k.grp}${theme === 'light' ? '-light' : ''}.png`;

/** The layout and its parts, drawn with palette C (one closure per theme, so concurrent renders can't mix). */
function themed(C: Palette) {

function infographicElement({ hero, g, w, items, own, key, writeupAt }: InfographicData) {
  const { patch, grp } = key;
  const pos = key.position;
  const abil = new Map(own.map((a) => [a.dname!, a]));
  const upgrades = hero.upgrades as HeroUpgrades | null;
  /** Longest ability or item name contained in a piece of text ("Blink Dagger in" → Blink Dagger). */
  const iconIn = (text: string, withItems = true): Icon | null => {
    const s = text.toLowerCase();
    let best: [string, Icon] | null = null;
    for (const map of withItems ? [abil, items] : [abil]) {
      for (const [n, v] of map) if (s.includes(n.toLowerCase()) && (!best || n.length > best[0].length)) best = [n, v];
    }
    return best?.[1] ?? null;
  };
  const role = POSITION_NAMES[pos] ?? 'All roles';
  return (
    <div style={{ width: W, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 24, padding: 40, background: C.bg, color: C.text, fontFamily: 'Inter', fontSize: 15 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
        {hero.img && <img src={cdn(hero.img)} width={176} height={99} style={{ borderRadius: 8 }} />}
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: 6 }}>
          <div style={{ fontSize: 46, fontWeight: 700, lineHeight: 1 }}>{hero.localizedName}</div>
          <div style={{ fontSize: 18, color: C.muted }}>{`${pos ? role : 'All roles'} · ${groupLabel(grp)} EU · Patch ${patch}`}</div>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <Stat label="Win rate" value={pct(g.winRate)} />
          <Stat label="Games" value={g.games.toLocaleString('en')} />
        </div>
      </div>

      <Card title="How to play">
        <H3>Item roadmap</H3>
        <div style={{ display: 'flex', gap: 24 }}>
          <Col title="Start">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {w.items.start.items.map((n, i) => <ItemIcon key={i} it={items.get(n)} />)}
            </div>
            {w.items.start.note && <Small>{w.items.start.note}</Small>}
          </Col>
          {(['early', 'mid', 'late'] as const).map((k) => (
            <Col key={k} title={k[0]!.toUpperCase() + k.slice(1)}>
              {w.items[k].length ? w.items[k].map((i) => <ItemStep key={i.item} it={items.get(i.item)} name={i.item} why={i.why} />)
                : <Small>No clear core item</Small>}
            </Col>
          ))}
        </div>
        {w.items.situational.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, borderTop: `1px solid ${C.line}`, paddingTop: 16 }}>
            <Label>Situational</Label>
            <div style={{ display: 'flex', flexWrap: 'wrap', rowGap: 12 }}>
              {w.items.situational.map((i) => (
                <div key={i.item} style={{ display: 'flex', width: '50%', boxSizing: 'border-box', paddingRight: 24 }}>
                  <ItemStep it={items.get(i.item)} name={i.item} why={i.when} />
                </div>
              ))}
            </div>
          </div>
        )}
        <div style={{ display: 'flex', gap: 32, borderTop: `1px solid ${C.line}`, paddingTop: 18 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
            <H3>Skill route</H3>
            {w.skills.maxOrder.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Label>Max</Label>
                {w.skills.maxOrder.map((n, i) => (
                  <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {i > 0 && <span style={{ color: C.muted }}>›</span>}
                    <AbilityIcon a={abil.get(n)} size={30} />
                    <span>{n}</span>
                  </div>
                ))}
              </div>
            )}
            {w.skills.talents.toSorted((a, b) => a.level - b.level).map((t) => {
              const icon = iconIn(t.pick, false);
              return (
                <div key={t.level} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ display: 'flex', boxSizing: 'border-box', width: 30, height: 30, borderRadius: 15, border: `1px solid ${C.line}`, background: C.bg, alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 600 }}>{String(t.level)}</div>
                  {icon && <AbilityIcon a={icon} size={22} />}
                  <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                    <span style={{ fontWeight: 600 }}>{t.pick}</span>
                    {t.why && <span style={{ fontSize: 13, color: C.muted }}>{t.why}</span>}
                  </div>
                </div>
              );
            })}
          </div>
          {(w.combos.basic || w.combos.advanced) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
              <H3>Combos</H3>
              {w.combos.basic && <Combo title="Basic" c={w.combos.basic} iconIn={iconIn} />}
              {w.combos.advanced && <Combo title="Advanced" c={w.combos.advanced} iconIn={iconIn} />}
            </div>
          )}
        </div>
      </Card>

      {(upgrades?.scepter || upgrades?.shard) && (
        <Card title="Aghanim's upgrades">
          <div style={{ display: 'flex', gap: 32 }}>
            <Upgrade title="Aghanim's Scepter" icon={items.get("Aghanim's Scepter")} u={upgrades.scepter} abil={abil} />
            <Upgrade title="Aghanim's Shard" icon={items.get("Aghanim's Shard")} u={upgrades.shard} abil={abil} />
          </div>
        </Card>
      )}

      {own.length > 0 && (
        <Card title="Abilities">
          <div style={{ display: 'flex', flexWrap: 'wrap', rowGap: 22 }}>
            {own.map((a) => <Ability key={a.name} a={a} info={a.info as AbilityInfo} />)}
          </div>
        </Card>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: C.muted }}>
        <span>{`${g.games.toLocaleString('en')} ${groupLabel(grp)} EU games · patch ${patch}`}</span>
        <span>{`Written ${writeupAt.toISOString().slice(0, 10)}`}</span>
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: 28, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12 }}>
      <div style={{ fontSize: 26, fontWeight: 700 }}>{title}</div>
      {children}
    </div>
  );
}
const H3 = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 18, fontWeight: 600 }}>{children}</div>;
const Label = ({ children }: { children: ReactNode }) =>
  <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: 1, textTransform: 'uppercase', color: C.muted }}>{children}</div>;
const Small = ({ children }: { children: ReactNode }) => <div style={{ fontSize: 13, lineHeight: 1.4, color: C.muted }}>{children}</div>;

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 18px', background: C.panel, border: `1px solid ${C.line}`, borderRadius: 10 }}>
      <Label>{label}</Label>
      <div style={{ fontSize: 26, fontWeight: 700 }}>{value}</div>
    </div>
  );
}

function Col({ title, children }: { title: string; children: ReactNode }) {
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1, minWidth: 0 }}><Label>{title}</Label>{children}</div>;
}

function ItemIcon({ it, w = 44 }: { it?: Icon; w?: number }) {
  const h = Math.round((w * 64) / 88);
  return it?.img ? <img src={cdn(it.img)} width={w} height={h} style={{ borderRadius: 4 }} />
    : <div style={{ display: 'flex', width: w, height: h, borderRadius: 4, background: C.panel2 }} />;
}

function AbilityIcon({ a, size }: { a?: Icon | null; size: number }) {
  return a?.img ? <img src={cdn(a.img)} width={size} height={size} style={{ borderRadius: 4 }} />
    : <div style={{ display: 'flex', width: size, height: size, borderRadius: 4, background: C.panel2 }} />;
}

function ItemStep({ it, name, why }: { it?: Icon; name: string; why: string }) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', width: '100%' }}>
      <ItemIcon it={it} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1 }}>
        <span style={{ fontWeight: 600 }}>{name}</span>
        {why && <Small>{why}</Small>}
      </div>
    </div>
  );
}

/** → is not in the Latin subset of the bundled font, so it is drawn. */
const Arrow = () => (
  <svg width={14} height={14} viewBox="0 0 14 14" fill="none" stroke={C.muted} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 7h10M8 3l4 4-4 4" />
  </svg>
);

function Combo({ title, c, iconIn }: { title: string; c: WriteupCombo; iconIn: (s: string) => Icon | null }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Label>{title}</Label>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        {c.steps.map((step, i) => {
          const icon = iconIn(step);
          return (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {i > 0 && <Arrow />}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px 4px 4px', borderRadius: 6, background: C.panel2, fontSize: 14 }}>
                {icon && <AbilityIcon a={icon} size={24} />}
                <span>{step}</span>
              </div>
            </div>
          );
        })}
      </div>
      {c.note && <Small>{c.note}</Small>}
    </div>
  );
}

function Ability({ a, info }: { a: Icon & { name: string }; info: AbilityInfo }) {
  const pierce = Array.isArray(info.bkbPierce) ? null : info.bkbPierce;
  const meta = [info.behavior, info.dmgType && `${info.dmgType} damage`, pierce && `Pierces BKB: ${pierce}`].filter(Boolean).join(' · ');
  const nums = [info.cd && `Cooldown ${info.cd}`, info.mana && info.mana !== '0' && `Mana ${info.mana}`].filter(Boolean).join(' · ');
  return (
    <div style={{ display: 'flex', width: '50%', boxSizing: 'border-box', paddingRight: 28, gap: 14, alignItems: 'flex-start' }}>
      <AbilityIcon a={a} size={56} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
        <span style={{ fontSize: 17, fontWeight: 700 }}>{a.dname}</span>
        {meta && <span style={{ fontSize: 12, color: C.muted }}>{meta}</span>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14, lineHeight: 1.45 }}>
          {info.desc.split(/\n+/).filter(Boolean).map((p, i) => <span key={i}>{p}</span>)}
        </div>
        {info.values.length > 0 && <Small>{info.values.join(' · ')}</Small>}
        {nums && <span style={{ fontSize: 13, color: C.accent, fontWeight: 600 }}>{nums}</span>}
      </div>
    </div>
  );
}

function Upgrade({ title, icon, u, abil }: { title: string; icon?: Icon; u: HeroUpgrade | null; abil: Map<string, Icon> }) {
  return (
    <div style={{ display: 'flex', flex: 1, gap: 14, alignItems: 'flex-start' }}>
      <ItemIcon it={icon} w={56} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
        <span style={{ fontSize: 17, fontWeight: 700 }}>{title}</span>
        {u ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: C.muted }}>
              {abil.get(u.ability) && <AbilityIcon a={abil.get(u.ability)} size={22} />}
              <span>{`${u.newAbility ? 'New ability' : 'Upgrades'}: ${u.ability}`}</span>
            </div>
            <span style={{ fontSize: 14, lineHeight: 1.45 }}>{u.desc}</span>
          </div>
        ) : <Small>No upgrade for this hero.</Small>}
      </div>
    </div>
  );
}

  return infographicElement;
}
