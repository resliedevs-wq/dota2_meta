/* eslint-disable @next/next/no-img-element */
import { cdn } from '@/lib/format';

type Size = 'xs' | 'sm' | 'md' | 'lg';
const heroSize: Record<Size, string> = { xs: 'h-5 w-9', sm: 'h-6 w-[42px]', md: 'h-9 w-16', lg: 'h-20 w-36' };
const squareSize: Record<Size, string> = { xs: 'size-5', sm: 'size-7', md: 'size-10', lg: 'size-14' };
/** Item art is 88×64. */
const itemSize: Record<Size, string> = { xs: 'h-5 w-7', sm: 'h-6 w-[33px]', md: 'h-8 w-11', lg: 'h-12 w-[66px]' };

export function HeroImg({ hero, size = 'md' }: { hero?: { img: string | null; localizedName: string } | null; size?: Size }) {
  if (!hero) return <span className={`${heroSize[size]} inline-block rounded bg-panel-2`} />;
  return <img src={cdn(hero.img)} alt={hero.localizedName} title={hero.localizedName} loading="lazy" className={`${heroSize[size]} shrink-0 rounded object-cover`} />;
}

export function ItemImg({ item, size = 'md' }: { item?: { img: string | null; dname: string | null; name: string } | null; size?: Size }) {
  const label = item?.dname ?? item?.name ?? 'Unknown item';
  if (!item?.img) return <span title={label} className={`${itemSize[size]} inline-grid place-items-center rounded bg-panel-2 text-[9px] text-muted`}>?</span>;
  return <img src={cdn(item.img)} alt={label} title={label} loading="lazy" className={`${itemSize[size]} shrink-0 rounded object-cover`} />;
}

export function AbilityImg({ ability, size = 'md' }: { ability?: { img: string | null; dname: string | null; name: string } | null; size?: Size }) {
  const label = ability?.dname ?? ability?.name ?? 'Ability';
  if (!ability?.img) return <span title={label} className={`${squareSize[size]} inline-grid place-items-center rounded bg-panel-2 text-[10px] text-muted`}>T</span>;
  return <img src={cdn(ability.img)} alt={label} title={label} loading="lazy" className={`${squareSize[size]} shrink-0 rounded object-cover`} />;
}

type AbilityIcon = { img: string | null; dname: string | null; name: string };

/**
 * Talent text with each ability name it mentions replaced by that ability's mini icon
 * ("+125 Stinger Damage" → "+125 [icon] Damage"); the name stays in the icon's tooltip.
 */
export function TalentText({ text, abilities }: { text: string; abilities: AbilityIcon[] }) {
  const named = abilities.filter((a) => a.dname && a.img).toSorted((a, b) => b.dname!.length - a.dname!.length);
  const parts: React.ReactNode[] = [];
  let rest = text;
  for (let guard = 0; rest && guard < 8; guard++) {
    let hit: { at: number; a: AbilityIcon } | null = null;
    for (const a of named) {
      const at = rest.indexOf(a.dname!);
      if (at >= 0 && (!hit || at < hit.at)) hit = { at, a };
    }
    if (!hit) break;
    if (hit.at > 0) parts.push(rest.slice(0, hit.at));
    parts.push(
      <img key={parts.length} src={cdn(hit.a.img)} alt={hit.a.dname!} title={hit.a.dname!}
        className="mx-0.5 inline-block size-5 rounded-sm align-[-5px]" />,
    );
    rest = rest.slice(hit.at + hit.a.dname!.length);
  }
  if (rest) parts.push(rest);
  return <>{parts}</>;
}
