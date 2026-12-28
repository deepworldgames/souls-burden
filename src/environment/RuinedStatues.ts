import { Mesh, Scene } from "@babylonjs/core";
import type { GraphicsConfig } from "../rendering/GraphicsSettings";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";
import { ArenaHeightfield } from "./ArenaHeightfield";
import { TempleGeometry } from "./TempleGeometry";
import {
  ARENA_ARCHITECTURE_METRICS,
  TempleLayout,
  type MonumentalStatueSpec,
} from "./TempleLayout";
import type { TempleMaterials } from "./TempleMaterials";

/**
 * Module 02B.3 — Monumental Ruined Dark-Fantasy Statues:
 * Constructs original, weathered stone sculptures of ancient Temple Guardians
 * and Coliseum Warriors with cracked stepped pedestals, armored cuirasses,
 * pauldrons, flowing stone mantles, broken greatswords, shattered shields,
 * severed arms, and headless necks.
 *
 * All static geometry merges into 3 frozen-world-matrix draw calls with
 * world-planar UV2 cloud shadows and quality-profile detail toggling.
 */
export class RuinedStatues {
  private readonly scene: Scene;
  private readonly materials: TempleMaterials;
  private readonly resources: ResourceTracker;

  private pedestalsDarkMesh: Mesh | null = null;
  private statuesCarvedMesh: Mesh | null = null;
  private statueFragmentsMesh: Mesh | null = null;

  constructor(
    scene: Scene,
    materials: TempleMaterials,
    resources: ResourceTracker,
    initialConfig: GraphicsConfig
  ) {
    this.scene = scene;
    this.materials = materials;
    this.resources = resources;

    this.buildAllStatues();
    this.applyQualityConfig(initialConfig);
  }

  public getShadowCasters(): Mesh[] {
    const casters: Mesh[] = [];
    if (this.pedestalsDarkMesh) casters.push(this.pedestalsDarkMesh);
    if (this.statuesCarvedMesh) casters.push(this.statuesCarvedMesh);
    return casters;
  }

  public applyQualityConfig(config: GraphicsConfig): void {
    if (this.statueFragmentsMesh && !this.statueFragmentsMesh.isDisposed()) {
      this.statueFragmentsMesh.isVisible = config.textureQuality !== "low";
    }
  }

  private buildAllStatues(): void {
    const darkParts: Mesh[] = [];
    const carvedParts: Mesh[] = [];
    const fragmentParts: Mesh[] = [];

    const specs = TempleLayout.getMonumentalStatues();
    for (let idx = 0; idx < specs.length; idx++) {
      this.buildStatueAssembly(specs[idx], idx, darkParts, carvedParts, fragmentParts);
    }

    const mergedDark = TempleGeometry.mergeStaticGroup(
      "sb-statues-pedestals-dark",
      darkParts,
      this.materials.templeDarkStone,
      true
    );
    if (mergedDark) this.pedestalsDarkMesh = this.resources.trackMesh(mergedDark);

    const mergedCarved = TempleGeometry.mergeStaticGroup(
      "sb-statues-figures-carved",
      carvedParts,
      this.materials.templeCarvedStone,
      true
    );
    if (mergedCarved) this.statuesCarvedMesh = this.resources.trackMesh(mergedCarved);

    const mergedFrags = TempleGeometry.mergeStaticGroup(
      "sb-statues-fragments-detail",
      fragmentParts,
      this.materials.templeAshlar,
      true
    );
    if (mergedFrags) this.statueFragmentsMesh = this.resources.trackMesh(mergedFrags);

    Logger.info(
      "RuinedStatues",
      `Built ${specs.length} monumental damaged dark-fantasy statues (3 merged draw calls).`
    );
  }

  private buildStatueAssembly(
    spec: MonumentalStatueSpec,
    idx: number,
    darkParts: Mesh[],
    carvedParts: Mesh[],
    fragmentParts: Mesh[]
  ): void {
    const baseGroundY = spec.onTerrace
      ? ARENA_ARCHITECTURE_METRICS.templePlatformTopY
      : ArenaHeightfield.sampleHeight(spec.x, spec.z);

    const s = spec.scale;
    const cosY = Math.cos(spec.yaw);
    const sinY = Math.sin(spec.yaw);
    const seed = 310 + idx * 41;

    // Places a mesh in the statue's local frame (+Z = statue front, +Y = up, +X = statue right)
    const placeLocal = (
      mesh: Mesh,
      lx: number,
      ly: number,
      lz: number,
      rx = 0,
      ry = 0,
      rz = 0
    ) => {
      mesh.position.set(
        spec.x + lx * cosY + lz * sinY,
        baseGroundY + ly,
        spec.z - lx * sinY + lz * cosY
      );
      mesh.rotation.set(rx, spec.yaw + ry, rz);
    };

    // -----------------------------------------------------------------------
    // 1. CRACKED STEPPED STONE PEDESTAL (Deeply rooted into ground/terrace)
    // -----------------------------------------------------------------------
    const pw = spec.pedestalHalfWidth * 2;
    const ph = spec.pedestalHeight;
    const sinkDepth = spec.onTerrace ? 0.15 : 0.72;

    // Lower heavy cyclopean base footing
    const footingH = ph * 0.42 + sinkDepth;
    const footing = TempleGeometry.createWorldUVBox(
      `sb-${spec.id}-footing`,
      pw * 1.16,
      footingH,
      pw * 1.16,
      this.scene,
      { tileMeters: 2.8, topTaper: 0.93, damageAmp: 0.08, damageSeed: seed + 1 }
    );
    placeLocal(footing, 0, -sinkDepth + footingH * 0.5, 0);
    darkParts.push(footing);

    // Core cracked pedestal shaft
    const shaftH = ph * 0.52;
    const pedShaft = TempleGeometry.createWorldUVBox(
      `sb-${spec.id}-ped-shaft`,
      pw * 0.92,
      shaftH,
      pw * 0.92,
      this.scene,
      { tileMeters: 2.6, topTaper: 0.95, damageAmp: 0.06, damageSeed: seed + 5 }
    );
    placeLocal(pedShaft, 0, ph * 0.42 + shaftH * 0.5 - 0.04, 0);
    darkParts.push(pedShaft);

    // Moulded carved top cap slab
    const capH = 0.26 * s;
    const pedCap = TempleGeometry.createWorldUVBox(
      `sb-${spec.id}-ped-cap`,
      pw * 1.04,
      capH,
      pw * 1.04,
      this.scene,
      { tileMeters: 2.4, topTaper: 1.04, damageAmp: 0.05, damageSeed: seed + 9 }
    );
    placeLocal(pedCap, 0, ph - capH * 0.5, 0);
    carvedParts.push(pedCap);

    // Cracked decorative corner relief ribs on pedestal
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        // Leave one chipped missing corner rib for organic ruin feel
        if ((idx + (sx > 0 ? 1 : 0)) % 4 === 0 && sz > 0) continue;
        const rib = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-rib-${sx}-${sz}`,
          0.32 * s,
          ph * 0.62,
          0.32 * s,
          this.scene,
          { tileMeters: 2.2, damageAmp: 0.04, damageSeed: seed + sx * 7 + sz * 13 }
        );
        placeLocal(rib, sx * (pw * 0.45), ph * 0.55, sz * (pw * 0.45));
        fragmentParts.push(rib);
      }
    }

    const standY = ph;

    // -----------------------------------------------------------------------
    // 2. MONUMENTAL SCULPTED DARK-FANTASY FIGURE (BY VARIANT)
    // -----------------------------------------------------------------------
    const isKneeling = spec.kind === "warriorBrokenKneeling";
    const isHeadless =
      spec.kind === "guardianHeadless" ||
      spec.kind === "warriorHeadlessChampion" ||
      spec.kind === "sanctumSentinelHeadless";
    const missingRightArm =
      spec.kind === "guardianBrokenArm" ||
      spec.kind === "warriorBrokenKneeling" ||
      spec.kind === "sanctumSentinelShattered";
    const missingLeftArm = spec.kind === "warriorBrokenKneeling";

    // Armored lower greaves & layered battle skirt/tassets
    if (isKneeling) {
      // Heavy kneeling armored lower mantle & bent greave monolith
      const kneeBase = TempleGeometry.createWorldUVBox(
        `sb-${spec.id}-kneel-base`,
        1.42 * s,
        1.12 * s,
        1.32 * s,
        this.scene,
        { tileMeters: 2.2, topTaper: 0.82, damageAmp: 0.07, damageSeed: seed + 14 }
      );
      placeLocal(kneeBase, 0, standY + 0.52 * s, 0.05 * s, 0.06, 0, 0);
      carvedParts.push(kneeBase);
    } else {
      // Twin armored greave columns
      for (const side of [-1, 1]) {
        const leg = TempleGeometry.createColumnShaft(
          `sb-${spec.id}-greave-${side}`,
          0.27 * s,
          1.38 * s,
          false,
          seed + side * 11,
          this.scene,
          10
        );
        placeLocal(leg, side * 0.34 * s, standY + 0.66 * s, side * 0.06 * s, side * 0.04, 0, -side * 0.04);
        carvedParts.push(leg);
      }

      // Sculpted armored tassets & tabard drape between legs
      const tassets = TempleGeometry.createWorldUVBox(
        `sb-${spec.id}-tassets`,
        1.16 * s,
        0.92 * s,
        0.74 * s,
        this.scene,
        { tileMeters: 2.2, topTaper: 0.86, damageAmp: 0.05, damageSeed: seed + 17 }
      );
      placeLocal(tassets, 0, standY + 1.38 * s, 0);
      carvedParts.push(tassets);
    }

    const torsoBaseY = standY + (isKneeling ? 1.05 * s : 1.72 * s);

    // Broad dark-fantasy armored cuirass / chestplate
    const cuirass = TempleGeometry.createWorldUVBox(
      `sb-${spec.id}-cuirass`,
      1.32 * s,
      1.32 * s,
      0.86 * s,
      this.scene,
      { tileMeters: 2.2, topTaper: 1.12, damageAmp: 0.06, damageSeed: seed + 23 }
    );
    placeLocal(cuirass, 0, torsoBaseY + 0.62 * s, 0, isKneeling ? 0.12 : 0.03, 0, 0);
    carvedParts.push(cuirass);

    // Sweeping stone cloak / weathered mantle slab behind torso (adds massive gothic silhouette!)
    const cloakH = isKneeling ? 1.95 * s : 2.75 * s;
    const cloak = TempleGeometry.createWorldUVBox(
      `sb-${spec.id}-cloak`,
      1.54 * s,
      cloakH,
      0.34 * s,
      this.scene,
      { tileMeters: 2.4, topTaper: 0.78, damageAmp: 0.14, damageSeed: seed + 29 }
    );
    placeLocal(cloak, 0, standY + cloakH * 0.5 + 0.08 * s, -0.46 * s, -0.09, 0, 0);
    darkParts.push(cloak);

    // Layered gothic shoulder pauldrons (chipped/fractured on damaged sides)
    for (const side of [-1, 1]) {
      const brokenShoulder =
        (side > 0 && missingRightArm) || (side < 0 && missingLeftArm);
      const pauldron = TempleGeometry.createWorldUVBox(
        `sb-${spec.id}-pauldron-${side}`,
        0.64 * s,
        0.58 * s,
        0.84 * s,
        this.scene,
        {
          tileMeters: 2.0,
          topTaper: brokenShoulder ? 0.68 : 0.84,
          damageAmp: brokenShoulder ? 0.14 : 0.05,
          damageSeed: seed + side * 37,
        }
      );
      placeLocal(
        pauldron,
        side * 0.84 * s,
        torsoBaseY + 1.08 * s,
        0.02 * s,
        0,
        0,
        -side * (brokenShoulder ? 0.28 : 0.16)
      );
      carvedParts.push(pauldron);
    }

    // Left arm + greatsword/shield posture (when intact)
    if (!missingLeftArm) {
      const armL = TempleGeometry.createColumnShaft(
        `sb-${spec.id}-arm-l`,
        0.22 * s,
        1.15 * s,
        false,
        seed + 41,
        this.scene,
        10
      );
      placeLocal(armL, -0.84 * s, torsoBaseY + 0.48 * s, 0.24 * s, 0.34, 0, 0.14);
      carvedParts.push(armL);
    }

    // Right arm (either intact holding weapon OR sheared shoulder stump)
    if (!missingRightArm) {
      const armR = TempleGeometry.createColumnShaft(
        `sb-${spec.id}-arm-r`,
        0.22 * s,
        1.15 * s,
        false,
        seed + 47,
        this.scene,
        10
      );
      placeLocal(armR, 0.84 * s, torsoBaseY + 0.48 * s, 0.24 * s, 0.36, 0, -0.14);
      carvedParts.push(armR);
    } else {
      const stumpR = TempleGeometry.createColumnShaft(
        `sb-${spec.id}-arm-stump`,
        0.23 * s,
        0.52 * s,
        true,
        seed + 53,
        this.scene,
        10
      );
      placeLocal(stumpR, 0.86 * s, torsoBaseY + 0.78 * s, 0.06 * s, 0.12, 0, -0.26);
      carvedParts.push(stumpR);
    }

    // Head: either hooded/crested medieval greathelm OR shattered headless gorget collar + fallen head on ground
    const neckY = torsoBaseY + 1.32 * s;
    const gorget = TempleGeometry.createColumnShaft(
      `sb-${spec.id}-gorget`,
      0.34 * s,
      0.34 * s,
      isHeadless,
      seed + 59,
      this.scene,
      10
    );
    placeLocal(gorget, 0, neckY, 0.04 * s);
    carvedParts.push(gorget);

    if (!isHeadless) {
      const helm = TempleGeometry.createWorldUVBox(
        `sb-${spec.id}-helm`,
        0.58 * s,
        0.74 * s,
        0.64 * s,
        this.scene,
        { tileMeters: 1.8, topTaper: 0.76, damageAmp: 0.05, damageSeed: seed + 61 }
      );
      placeLocal(helm, 0, neckY + 0.44 * s, 0.08 * s, 0.08, 0, 0);
      carvedParts.push(helm);

      // Crown crest ridge
      const crest = TempleGeometry.createWorldUVBox(
        `sb-${spec.id}-crest`,
        0.16 * s,
        0.38 * s,
        0.74 * s,
        this.scene,
        { tileMeters: 1.8, topTaper: 0.6, damageAmp: 0.04, damageSeed: seed + 67 }
      );
      placeLocal(crest, 0, neckY + 0.82 * s, 0.02 * s, -0.08, 0, 0);
      fragmentParts.push(crest);
    } else if (!spec.onTerrace) {
      // Shattered severed stone greathelm resting half-buried beside the pedestal base!
      const fallenHead = TempleGeometry.createWorldUVBox(
        `sb-${spec.id}-fallen-head`,
        0.58 * s,
        0.68 * s,
        0.62 * s,
        this.scene,
        { tileMeters: 1.8, topTaper: 0.78, damageAmp: 0.09, damageSeed: seed + 71 }
      );
      placeLocal(fallenHead, 1.45 * s, 0.16 * s, 1.35 * s, 0.42, 0.85, 0.65);
      fragmentParts.push(fallenHead);
    }

    // -----------------------------------------------------------------------
    // 3. WEAPONS, CRACKED KITE SHIELDS & FALLEN LIMB FRAGMENTS
    // -----------------------------------------------------------------------
    if (spec.kind === "guardianBrokenArm" || spec.kind === "warriorHeadlessChampion") {
      // Monumental weathered stone greatsword planted vertically into the pedestal front
      const bladeH = spec.kind === "guardianBrokenArm" ? 1.65 * s : 2.55 * s;
      const blade = TempleGeometry.createWorldUVBox(
        `sb-${spec.id}-greatsword`,
        0.28 * s,
        bladeH,
        0.12 * s,
        this.scene,
        { tileMeters: 2.0, topTaper: 0.72, damageAmp: 0.05, damageSeed: seed + 79 }
      );
      placeLocal(blade, 0, standY + bladeH * 0.5, 0.66 * s, 0.04, 0, 0);
      fragmentParts.push(blade);

      if (spec.kind === "warriorHeadlessChampion") {
        const crossguard = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-crossguard`,
          0.95 * s,
          0.18 * s,
          0.2 * s,
          this.scene,
          { tileMeters: 1.8 }
        );
        placeLocal(crossguard, 0, standY + bladeH - 0.34 * s, 0.68 * s);
        fragmentParts.push(crossguard);
      }
    }

    if (spec.kind === "guardianHeadless" || spec.kind === "sanctumSentinelHeadless") {
      // Weathered stone kite shield leaning against the pedestal / sentinel flank
      const shield = TempleGeometry.createWorldUVBox(
        `sb-${spec.id}-shield`,
        0.92 * s,
        1.52 * s,
        0.22 * s,
        this.scene,
        { tileMeters: 2.2, topTaper: 0.82, damageAmp: 0.08, damageSeed: seed + 83 }
      );
      placeLocal(shield, -0.78 * s, standY + 0.74 * s, 0.52 * s, -0.14, 0.38, 0.08);
      fragmentParts.push(shield);
    }

    // Grounded fallen stone arm / broken weapon fragments nestled around the pedestal footing
    if (!spec.onTerrace) {
      const rubbleA = TempleGeometry.createWorldUVBox(
        `sb-${spec.id}-base-chip-a`,
        0.85 * s,
        0.42 * s,
        0.62 * s,
        this.scene,
        { tileMeters: 2.0, damageAmp: 0.09, damageSeed: seed + 89 }
      );
      placeLocal(rubbleA, -1.55 * s, 0.08 * s, 1.12 * s, 0.16, 0.55, -0.18);
      fragmentParts.push(rubbleA);

      const rubbleB = TempleGeometry.createColumnShaft(
        `sb-${spec.id}-base-limb`,
        0.22 * s,
        1.05 * s,
        true,
        seed + 97,
        this.scene,
        8
      );
      placeLocal(rubbleB, 1.62 * s, 0.06 * s, -0.82 * s, 0.14, 0.9, Math.PI * 0.46);
      fragmentParts.push(rubbleB);
    }
  }

  public dispose(): void {
    this.pedestalsDarkMesh = null;
    this.statuesCarvedMesh = null;
    this.statueFragmentsMesh = null;
  }
}
