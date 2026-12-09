import type { GuideWriteup, WriteupCombo } from '@dm/shared';
import { AbilityImg, ItemImg, TalentText } from '@/components/icons';

type Icon = { kind: 'item' | 'ability'; name: string; img: string | null; dname: string | null };
export interface WriteupProps {
  w: GuideWriteup;
  /** Link to this guide's infographic (PNG). */
  infographic?: string;
  /** The hero's abilities (for talent icons). */
  own: { img: string | null; dname: string | null; name: string }[];
  /** Display name → item / ability (the names the writer was given). */
  items: Map<string, Omit<Icon, 'kind'>>;
  abilities: Map<string, Omit<Icon, 'kind'>>;
}

/** Longest item or ability name contained in a combo step ("Blink Dagger in" → Blink Dagger). */
function iconFor(step: string, p: WriteupProps): Icon | null {
  const s = step.toLowerCase();
  let best: Icon | null = null;
  for (const [kind, map] of [['ability', p.abilities], ['item', p.items]] as const) {
    for (const [name, v] of map) {
      if (s.includes(name.toLowerCase()) && (!best || name.length > best.name.length)) best = { kind, ...v, name };
    }
  }
  return best;
}

const Img = ({ icon, size = 'sm' }: { icon: Icon | null; size?: 'sm' | 'md' }) =>
  !icon ? null : icon.kind === 'item' ? <ItemImg item={icon} size={size} /> : <AbilityImg ability={icon} size={size} />;

const label = 'text-xs font-semibold uppercase tracking-wide text-muted';

function ItemStep({ name, why, p }: { name: string; why: string; p: WriteupProps }) {
  const it = p.items.get(name);
  return (
    <li className="flex items-start gap-2">
      <ItemImg item={it ? { ...it, name } : undefined} size="md" />
      <div className="min-w-0">
        <div className="text-sm font-medium leading-tight">{name}</div>
        <div className="text-xs leading-snug text-muted">{why}</div>
      </div>
    </li>
  );
}

function Combo({ title, c, p }: { title: string; c: WriteupCombo; p: WriteupProps }) {
  return (
    <div className="space-y-1.5">
      <div className={label}>{title}</div>
      <ol className="flex flex-wrap items-center gap-1.5">
        {c.steps.map((step, i) => (
          <li key={i} className="flex items-center gap-1.5">
            {i > 0 && <span aria-hidden className="text-muted">→</span>}
            <span className="flex items-center gap-1.5 rounded-md bg-panel-2 py-1 pr-2 pl-1 text-sm">
              <Img icon={iconFor(step, p)} />
              {step}
            </span>
          </li>
        ))}
      </ol>
      {c.note && <p className="text-xs text-muted">{c.note}</p>}
    </div>
  );
}

/** The written guide: summary, item roadmap, skill route and combos. */
export function Writeup(p: WriteupProps) {
  const { w } = p;
  const phases = [
    { key: 'early', title: 'Early' }, { key: 'mid', title: 'Mid' }, { key: 'late', title: 'Late' },
  ] as const;
  const maxIcons = w.skills.maxOrder.map((n) => ({ n, a: p.abilities.get(n) }));
  return (
    <section className="space-y-5 rounded-lg border border-line bg-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">How to play</h2>
        {p.infographic && (
          <a href={p.infographic} target="_blank" rel="noopener"
            className="rounded-md border border-line bg-panel-2 px-3 py-1.5 text-sm text-muted hover:border-accent hover:text-text">
            Generate infographics
          </a>
        )}
      </div>

      <div className="space-y-3">
        <h3 className="font-semibold">Item roadmap</h3>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-2">
            <div className={label}>Start</div>
            <div className="flex flex-wrap gap-1">
              {w.items.start.items.map((n, i) => { const it = p.items.get(n); return <ItemImg key={i} item={it ? { ...it, name: n } : undefined} size="sm" />; })}
            </div>
            {w.items.start.note && <p className="text-xs text-muted">{w.items.start.note}</p>}
          </div>
          {phases.map(({ key, title }) => (
            <div key={key} className="space-y-2">
              <div className={label}>{title}</div>
              {w.items[key].length === 0 ? <p className="text-xs text-muted">No clear core item</p> : (
                <ol className="space-y-2">{w.items[key].map((i) => <ItemStep key={i.item} name={i.item} why={i.why} p={p} />)}</ol>
              )}
            </div>
          ))}
        </div>
        {w.items.situational.length > 0 && (
          <div className="space-y-2 border-t border-line pt-3">
            <div className={label}>Situational</div>
            <ul className="grid gap-2 sm:grid-cols-2">{w.items.situational.map((i) => <ItemStep key={i.item} name={i.item} why={i.when} p={p} />)}</ul>
          </div>
        )}
      </div>

      <div className="grid gap-5 border-t border-line pt-4 lg:grid-cols-2">
        <div className="space-y-3">
          <h3 className="font-semibold">Skill route</h3>
          {maxIcons.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className={label}>Max</span>
              {maxIcons.map(({ n, a }, i) => (
                <span key={n} className="flex items-center gap-1.5">
                  {i > 0 && <span aria-hidden className="text-muted">›</span>}
                  <AbilityImg ability={a ? { ...a, name: n } : undefined} size="sm" />
                  <span className="text-sm">{n}</span>
                </span>
              ))}
            </div>
          )}
          {w.skills.talents.length > 0 && (
            <ul className="space-y-1.5">
              {w.skills.talents.toSorted((a, b) => a.level - b.level).map((t) => (
                <li key={t.level} className="flex items-baseline gap-2 text-sm">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full border border-line bg-bg text-xs font-semibold">{t.level}</span>
                  <span className="leading-6"><span className="font-medium"><TalentText text={t.pick} abilities={p.own} /></span> {t.why && <span className="text-xs text-muted">· {t.why}</span>}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {(w.combos.basic || w.combos.advanced) && (
          <div className="space-y-3">
            <h3 className="font-semibold">Combos</h3>
            {w.combos.basic && <Combo title="Basic" c={w.combos.basic} p={p} />}
            {w.combos.advanced && <Combo title="Advanced" c={w.combos.advanced} p={p} />}
          </div>
        )}
      </div>
    </section>
  );
}
