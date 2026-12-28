/**
 * 16-bit collision membership/filter masks packed into Rapier's 32-bit
 * InteractionGroups format: (membership << 16) | filter.
 */
export const CollisionLayer = {
  NONE: 0,
  WORLD: 1 << 0,
  PLAYER: 1 << 1,
  ENEMY: 1 << 2,
  PROJECTILE: 1 << 3,
  TRIGGER: 1 << 4,
  DEBRIS: 1 << 5,
  INTERACTABLE: 1 << 6,
  ALL: 0xffff,
} as const;

export function makeCollisionGroups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}
