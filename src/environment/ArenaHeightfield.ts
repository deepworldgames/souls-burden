import { Vector3 } from "@babylonjs/core";

export interface TerrainMaterialWeights {
  readonly stone: number;
  readonly dirt: number;
  readonly sand: number;
  readonly gravel: number;
  readonly rock: number;
}

export const ARENA_PLAYABLE_RADIUS = 28.0;
export const ARENA_BERM_OUTER_RADIUS = 50.0;
export const ARENA_TERRAIN_RADIUS = 135.0;
export const ARENA_MACRO_TEX_HALF_EXTENT = 54.0;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic multi-frequency height & biome field shared identically by
 * the circular arena mesh, embedded flagstones, scattered rocks, physics
 * colliders, and camera ground-clearance clamping.
 */
export class ArenaHeightfield {
  public static sampleMacroNoise(x: number, z: number): number {
    const n1 = Math.sin(x * 0.085 + 0.4) * Math.cos(z * 0.092 - 0.7) * 0.5 + 0.5;
    const n2 = Math.sin(x * 0.17 - z * 0.14 + 1.3) * Math.cos(x * 0.13 + z * 0.19 - 0.5) * 0.5 + 0.5;
    const n3 = Math.sin(x * 0.37 + z * 0.29 - 2.1) * Math.cos(x * 0.31 - z * 0.41 + 0.9) * 0.5 + 0.5;
    return 0.52 * n1 + 0.32 * n2 + 0.16 * n3;
  }

  public static sampleMicroUndulation(x: number, z: number): number {
    const a = Math.sin(x * 0.48 + z * 0.27 + 0.8) * Math.cos(z * 0.52 - x * 0.21);
    const b = Math.sin(x * 1.15 - z * 0.93 + 2.4) * 0.45;
    return a * 0.65 + b * 0.35;
  }

  /**
   * Computes exact ground elevation (meters) at world coordinate (x, z).
   */
  public static sampleHeight(x: number, z: number): number {
    const r = Math.hypot(x, z);
    const angle = Math.atan2(z, x);
    const macro = ArenaHeightfield.sampleMacroNoise(x, z);
    const micro = ArenaHeightfield.sampleMicroUndulation(x, z);

    // 1. Subtle central ceremonial dais (r < 6.2m) gently elevated +0.16m
    const dais = (1 - smoothstep(4.2, 7.2, r)) * 0.16;

    // 2. Subtle combat-floor bowl depressions & battle-worn ruts inside playable arena
    const innerMask = 1 - smoothstep(23.5, 30.5, r);
    const combatRut =
      -Math.exp(-((r - 14.5) * (r - 14.5)) / 18.0) * 0.11 -
      Math.exp(-((r - 22.0) * (r - 22.0)) / 12.0) * 0.08;
    const floorIrregularity = ((macro - 0.5) * 0.32 + micro * 0.065) * innerMask;

    // 3. Irregular rocky arena perimeter embankment (r = 27m..50m)
    const bermRise = smoothstep(26.5, 39.5, r) * (1.85 + macro * 1.35 + Math.cos(angle * 5 + 0.6) * 0.35);
    const bermCrestDrop = smoothstep(42.0, 62.0, r) * 0.95;

    // 4. Distant weathered wasteland hills fading into atmospheric haze (r > 52m)
    const outerMask = smoothstep(46.0, 74.0, r);
    const outerHills =
      outerMask *
      (Math.sin(x * 0.032 + 0.5) * Math.cos(z * 0.029 - 0.3) * 3.8 +
        (macro - 0.5) * 4.2 +
        Math.sin(angle * 3 - 0.8) * 1.6);

    return dais + combatRut + floorIrregularity + (bermRise - bermCrestDrop) + outerHills;
  }

  /**
   * Computes smooth surface normal at (x, z) via central finite differences.
   */
  public static sampleNormalToRef(x: number, z: number, target: Vector3): Vector3 {
    const eps = 0.35;
    const hL = ArenaHeightfield.sampleHeight(x - eps, z);
    const hR = ArenaHeightfield.sampleHeight(x + eps, z);
    const hD = ArenaHeightfield.sampleHeight(x, z - eps);
    const hU = ArenaHeightfield.sampleHeight(x, z + eps);

    target.set(hL - hR, 2 * eps, hD - hU);
    return target.normalize();
  }

  /**
   * Returns normalized material weights matching the baked 1024x1024 arena
   * composite splat distribution so 3D flagstones, gravel, and boulders match
   * the exact underlying terrain biomes.
   */
  public static sampleMaterialWeights(x: number, z: number): TerrainMaterialWeights {
    const r = Math.hypot(x, z);
    const ang = Math.atan2(z, x);
    const macro = ArenaHeightfield.sampleMacroNoise(x, z);
    const secondary = Math.sin(x * 0.23 + z * 0.19) * Math.cos(x * 0.14 - z * 0.27) * 0.5 + 0.5;
    const spokeWave = Math.cos(ang * 8.0 + macro * 1.1) * 0.5 + 0.5;

    const stone =
      (1 - smoothstep(4.6, 8.8, r + (macro - 0.5) * 3.0)) * 0.92 +
      smoothstep(22.0, 26.2, r) * (1 - smoothstep(27.0, 31.5, r)) * (0.45 + 0.45 * spokeWave) +
      smoothstep(0.62, 0.8, macro * 0.7 + secondary * 0.3) * (1 - smoothstep(24.0, 32.0, r)) * 0.55;

    const sand =
      smoothstep(5.0, 11.5, r) *
      (1 - smoothstep(23.0, 31.0, r)) *
      (0.38 + 0.75 * smoothstep(0.35, 0.72, secondary * 0.65 + (1 - macro) * 0.35));

    const dirt =
      (1 - smoothstep(26.0, 35.0, r)) *
      (0.42 + 0.58 * smoothstep(0.28, 0.72, 1 - secondary * 0.5 + macro * 0.5));

    const gravel =
      smoothstep(18.0, 26.5, r) * (1 - smoothstep(34.0, 44.0, r)) * (0.48 + 0.52 * secondary) +
      smoothstep(0.55, 0.82, secondary) * (1 - smoothstep(10.0, 28.0, r)) * 0.32;

    const rock =
      smoothstep(27.5, 36.5, r + (macro - 0.5) * 4.5) * 1.35 +
      smoothstep(0.78, 0.92, macro) * smoothstep(20.0, 28.0, r) * 0.5;

    const sum = stone + dirt + sand + gravel + rock + 1e-6;
    return {
      stone: stone / sum,
      dirt: dirt / sum,
      sand: sand / sum,
      gravel: gravel / sum,
      rock: rock / sum,
    };
  }
}
