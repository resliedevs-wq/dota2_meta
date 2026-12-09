/* eslint-disable @next/next/no-img-element */
import { cdn } from '@/lib/format';

type Size = 'sm' | 'md' | 'lg';
const heroSize: Record<Size, string> = { sm: 'h-6 w-[42px]', md: 'h-9 w-16', lg: 'h-20 w-36' };
const squareSize: Record<Size, string> = { sm: 'size-7', md: 'size-10', lg: 'size-14' };
/** Item art is 88×64. */
const itemSize: Record<Size, string> = { sm: 'h-6 w-[33px]', md: 'h-8 w-11', lg: 'h-12 w-[66px]' };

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
