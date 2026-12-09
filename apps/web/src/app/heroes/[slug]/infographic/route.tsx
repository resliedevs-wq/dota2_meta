import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { HeroUpgrade, HeroUpgrades, WriteupCombo } from '@dm/shared';
import satori from 'satori';
import sharp from 'sharp';
import type { ReactNode } from 'react';
import { currentPatch, guidesForHero, guideWriteup, heroAbilityDetails, heroBySlug, itemMap, pickRoleGuide } from '@/lib/data';
import { cdn } from '@/lib/format';
import { groupLabel, parseGroup, parsePosition, pct, positionLabel } from '@/lib/labels';

export const dynamic = 'force-dynamic';

/**
 * A shareable PNG of a hero guide: the written "How to play" (item roadmap, skill route, combos), the hero's
 * abilities and its Aghanim's Scepter / Shard upgrades. Same ?grp= & ?pos= as the hero page.
 */
const C = { bg: '#0e1116', panel: '#161b22', panel2: '#1d232c', line: '#2a313c', text: '#e6e9ee', muted: '#8b95a3', accent: '#ea580c' };
const W = 1200;
/** Pixel density: the layout is 1200 px wide; the SVG is rasterized at SCALE× (2400 px wide). */
const SCALE = 2;

let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 600 | 700; style: 'normal' }[]> | undefined;
const loadFonts = () => (fonts ??= Promise.all(([400, 600, 700] as const).map(async (weight) => ({
  name: 'Inter', weight, style: 'normal' as const,
  data: await readFile(path.join(process.cwd(), 'src/assets/fonts', `inter-${weight}.woff`)),
}))));

type Icon = { img: string | null; dname: string | null };
interface AbilityInfo { desc: string; behavior: string | null; dmgType: string | null; bkbPierce: string | string[] | null; cd: string | null; mana: string | null; values: string[] }

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const sp = new URL(req.url).searchParams;
  const hero = await heroBySlug(slug);
  const patch = await currentPatch();
  if (!hero || !patch) return new Response('Not found', { status: 404 });
  const grp = parseGroup(sp.get('grp') ?? undefined);
  const { pos, guide } = pickRoleGuide(await guidesForHero(patch, grp, hero.id), parsePosition(sp.get('pos') ?? undefined));
  const [written, itemsById, own] = await Promise.all([
    guide ? guideWriteup(patch, grp, hero.id, pos) : null, itemMap(), heroAbilityDetails(hero.id),
  ]);
  if (!guide || !written) return new Response('No written guide for this hero and role yet', { status: 404 });

  const w = written.writeup;
  const g = guide.data;
  const items = new Map([...itemsById.values()].filter((i) => i.dname && !i.name.startsWith('recipe_')).map((i) => [i.dname!, i]));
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

  const role = positionLabel(pos);
  const el = (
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
        <span>{`Generated ${new Date().toISOString().slice(0, 10)}`}</span>
      </div>
    </div>
  );

  // satori lays the page out as SVG (no height: as tall as its content); sharp rasterizes it at SCALE× density.
  // satori wraps every element in a nested "overflow" mask; nothing here overflows, and rasterizing the
  // nested masks is what makes a render slow (47 s → 1.5 s at 2×), so they are dropped.
  const k = Math.min(3, Math.max(1, Number(sp.get('scale')) || SCALE));
  const t0 = performance.now();
  const svg = (await satori(el, { width: W, fonts: await loadFonts() }))
    .replace(/ mask="url\(#satori_om-[^"]*\)"/g, '')
    .replace(/<mask id="satori_om-[^"]*">.*?<\/mask>/gs, '');
  const png = await sharp(Buffer.from(svg), { density: 72 * k }).png().toBuffer();
  console.log(`[infographic] ${slug} ${k}x in ${Math.round(performance.now() - t0)}ms`);
  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'private, max-age=300',
      'Content-Disposition': `inline; filename="${slug}-${pos ? role.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '') : 'all'}-${grp}.png"`,
    },
  });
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
