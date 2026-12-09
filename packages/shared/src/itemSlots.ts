/** The four guide time slots. Boundaries are purchase times in seconds from the horn (0:00). */
export type ItemSlot = 'opening' | 'early' | 'mid' | 'late';

export const ITEM_SLOTS: { id: ItemSlot; label: string; fromS: number | null; toS: number | null }[] = [
  { id: 'opening', label: 'Starting items', fromS: null, toS: 0 },
  { id: 'early', label: 'Early game (0–15 min)', fromS: 0, toS: 15 * 60 },
  { id: 'mid', label: 'Mid game (15–30 min)', fromS: 15 * 60, toS: 30 * 60 },
  { id: 'late', label: 'Late game (30+ min)', fromS: 30 * 60, toS: null },
];

/** Purchases at or before the horn are starting items; slot ranges are (from, to]. */
export function itemSlotFor(purchaseTimeS: number): ItemSlot {
  if (purchaseTimeS <= 0) return 'opening';
  if (purchaseTimeS <= 15 * 60) return 'early';
  if (purchaseTimeS <= 30 * 60) return 'mid';
  return 'late';
}
