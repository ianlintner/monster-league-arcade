/**
 * Single source of truth for tackle/contact damage on live downs.
 *
 * The carnage balance bug had three separate ways to end a down: a named
 * tackler at the whistle (difficulty-scaled), a completed pass (unscaled RNG in
 * GameSession), and a synthetic held-stick tackle with no tackler (also
 * unscaled). A contact sack that scored a safety skipped damage entirely. This
 * module makes the policy explicit and shared by the live scene, the pure sim,
 * and the headless seeded batch:
 *
 *   - contact endings (tackle or contact sack) scale with difficulty;
 *   - no-contact endings (bounds, scores without a hit, drops) take no tackle
 *     damage at all;
 *   - every contact source, including a safety, applies the same QB blitz
 *     multiplier through GameSession's existing `force` path.
 */
export type DifficultyLike = 'easy' | 'normal' | 'nasty';

/** Difficulty-scaled base hit for a contact tackle. */
export function baseTackleDamage(difficulty: DifficultyLike): number {
  return difficulty === 'easy' ? 5 : difficulty === 'normal' ? 6 : 10;
}

/** True when the live down ended in contact (a tackler or a contact sack). */
export function hasContact(tackler: string | null, sacked: boolean): boolean {
  return Boolean(tackler) || sacked;
}
