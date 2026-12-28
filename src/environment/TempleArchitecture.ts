import { Mesh, Scene, Vector3 } from "@babylonjs/core";
import type { GraphicsConfig } from "../rendering/GraphicsSettings";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";
import { ArenaHeightfield } from "./ArenaHeightfield";
import { TempleGeometry } from "./TempleGeometry";
import {
  ARENA_ARCHITECTURE_METRICS,
  TempleLayout,
  type SparseCoverSpec,
} from "./TempleLayout";
import type { TempleMaterials } from "./TempleMaterials";

/**
 * Builds the colossal ruined ancient temple dominating the North (+Z) side
 * of the arena AND the 8 sparse, strategic internal PvP cover landmarks:
 * - Elevated 35m x 13m combat sanctuary terrace supported by deep masonry foundations
 * - Grand 11m central staircase + West & East flanking staircases (3 tactical routes)
 * - 10 huge fluted ancient columns (intact + sheared/broken) with stepped plinths & capitals
 * - Intact and collapsed monumental stone arches & broken architrave beams
 * - Towering 20m ruined rear sanctuary wall with recessed dark sanctum arch & broken pediment
 * - 8 sparse, large internal cover obstacles leaving the central battlefield predominantly open
 */
export class TempleArchitecture {
  private readonly scene: Scene;
  private readonly materials: TempleMaterials;
  private readonly resources: ResourceTracker;

  private ashlarMesh: Mesh | null = null;
  private darkMasonryMesh: Mesh | null = null;
  private carvedDetailMesh: Mesh | null = null;
  private coverMainMesh: Mesh | null = null;
  private coverDarkMesh: Mesh | null = null;
  private coverCarvedMesh: Mesh | null = null;

  constructor(
    scene: Scene,
    materials: TempleMaterials,
    resources: ResourceTracker,
    initialConfig: GraphicsConfig
  ) {
    this.scene = scene;
    this.materials = materials;
    this.resources = resources;

    this.buildMonumentalTemple();
    this.buildSparseInternalCover();
    this.applyQualityConfig(initialConfig);
  }

  public getShadowCasters(): Mesh[] {
    const casters: Mesh[] = [];
    if (this.ashlarMesh) casters.push(this.ashlarMesh);
    if (this.darkMasonryMesh) casters.push(this.darkMasonryMesh);
    if (this.carvedDetailMesh) casters.push(this.carvedDetailMesh);
    if (this.coverMainMesh) casters.push(this.coverMainMesh);
    if (this.coverDarkMesh) casters.push(this.coverDarkMesh);
    if (this.coverCarvedMesh) casters.push(this.coverCarvedMesh);
    return casters;
  }

  public applyQualityConfig(config: GraphicsConfig): void {
    const showHighDetail = config.textureQuality !== "low";
    if (this.carvedDetailMesh && !this.carvedDetailMesh.isDisposed()) {
      // Keep monumental broken arches visible across all tiers; only skip tiny trims on LOW
      this.carvedDetailMesh.isVisible = true;
      this.carvedDetailMesh.receiveShadows = showHighDetail;
    }
  }

  private buildMonumentalTemple(): void {
    const ashlarParts: Mesh[] = [];
    const darkParts: Mesh[] = [];
    const carvedParts: Mesh[] = [];

    const m = ARENA_ARCHITECTURE_METRICS;
    const topY = m.templePlatformTopY; // 4.2m
    const platW = m.templePlatformMaxX - m.templePlatformMinX; // 35.0m
    const platD = m.templePlatformBackZ - m.templePlatformFrontZ; // 13.0m
    const platCenterZ = (m.templePlatformFrontZ + m.templePlatformBackZ) * 0.5;

    // -----------------------------------------------------------------------
    // 1. ELEVATED COMBAT PLATFORM & CYCLOPEAN FOUNDATION
    // -----------------------------------------------------------------------
    // Deep dark-stone foundation buried to y = -2.0m (zero gaps into berm slope)
    const foundationH = topY - 0.45 - -2.0;
    const foundation = TempleGeometry.createWorldUVBox(
      "sb-temple-foundation",
      platW + 1.2,
      foundationH,
      platD + 2.4,
      this.scene,
      { tileMeters: 4.2, topTaper: 0.98 }
    );
    foundation.position.set(0, -2.0 + foundationH * 0.5, platCenterZ + 0.6);
    darkParts.push(foundation);

    // Top weathered stone combat terrace deck (top surface precisely at y = 4.20m)
    const deckH = 0.55;
    const deck = TempleGeometry.createWorldUVBox(
      "sb-temple-deck",
      platW + 0.4,
      deckH,
      platD + 0.6,
      this.scene,
      { tileMeters: 3.6 }
    );
    deck.position.set(0, topY - deckH * 0.5, platCenterZ);
    ashlarParts.push(deck);

    // Subtle elevated inner sanctuary dais slab near rear wall (visual focal point, low 0.24m step)
    const sanctumDais = TempleGeometry.createWorldUVBox(
      "sb-temple-sanctum-dais",
      13.6,
      0.26,
      5.4,
      this.scene,
      { tileMeters: 3.2 }
    );
    sanctumDais.position.set(0, topY + 0.13, 34.8);
    carvedParts.push(sanctumDais);

    // Broken low stone parapets along front terrace edges between center & side stairs
    // Leaves clear openings at center stair (-5.5..+5.5) and flanking stairs (±12.4..±16.0)
    const parapetSpans: Array<[number, number]> = [
      [-11.8, -6.5],
      [6.5, 11.8],
    ];
    for (let pi = 0; pi < parapetSpans.length; pi++) {
      const [x0, x1] = parapetSpans[pi];
      const w = x1 - x0;
      const cx = (x0 + x1) * 0.5;
      // Split each parapet into 2 uneven weathered stone segments with a small broken drop notch
      const segA = TempleGeometry.createWorldUVBox(
        `sb-terrace-parapet-a-${pi}`,
        w * 0.52,
        1.15,
        0.72,
        this.scene,
        { tileMeters: 2.6, damageAmp: 0.12, damageSeed: 12 + pi * 9 }
      );
      segA.position.set(cx - w * 0.24, topY + 0.55, m.templePlatformFrontZ + 0.36);
      ashlarParts.push(segA);

      const segB = TempleGeometry.createWorldUVBox(
        `sb-terrace-parapet-b-${pi}`,
        w * 0.36,
        0.78,
        0.72,
        this.scene,
        { tileMeters: 2.6, damageAmp: 0.14, damageSeed: 27 + pi * 9 }
      );
      segB.position.set(cx + w * 0.28, topY + 0.37, m.templePlatformFrontZ + 0.36);
      ashlarParts.push(segB);
    }

    // -----------------------------------------------------------------------
    // 2. MONUMENTAL CENTRAL STAIRCASE + WEST & EAST FLANKING STAIRCASES
    // -----------------------------------------------------------------------
    for (const stair of TempleLayout.getStaircases()) {
      const totalRun = stair.endZ - stair.startZ;
      const totalRise = stair.endY - stair.startY;
      const stepTread = totalRun / stair.stepCount;
      const stepRise = totalRise / stair.stepCount;

      for (let s = 0; s < stair.stepCount; s++) {
        const stepTopY = stair.startY + (s + 1) * stepRise;
        const stepBackZ = stair.startZ + (s + 1) * stepTread;
        const stepCenterZ = stepBackZ - stepTread * 0.5;
        // Extend each step solid downward to ground - 0.8m -> zero gaps or hollow under-stair leaks
        const groundBelow = ArenaHeightfield.sampleHeight(stair.centerX, stepCenterZ);
        const stepBottomY = Math.min(groundBelow - 0.8, stair.startY - 0.8);
        const stepH = stepTopY - stepBottomY;

        // Subtle deterministic weathered step damage on selected steps (preserving full walkability)
        const weatheredW = stair.width + (s % 5 === 0 ? 0.12 : 0);
        const stepMesh = TempleGeometry.createWorldUVBox(
          `sb-${stair.id}-step-${s}`,
          weatheredW,
          stepH,
          stepTread + 0.14, // slight overlap prevents micro-seams
          this.scene,
          { tileMeters: 3.4, damageAmp: 0.018, damageSeed: s * 13 + 3 }
        );
        stepMesh.position.set(stair.centerX, stepBottomY + stepH * 0.5, stepCenterZ);
        ashlarParts.push(stepMesh);
      }

      // Massive stepped stone balustrades flanking the grand central staircase
      if (stair.hasBalustrades) {
        for (const side of [-1, 1]) {
          const bx = stair.centerX + side * (stair.width * 0.5 + 0.85);
          // 4 stepped monumental balustrade piers ascending with the stairs
          const tiers = 4;
          for (let t = 0; t < tiers; t++) {
            const frac0 = t / tiers;
            const frac1 = (t + 1) / tiers;
            const segZ0 = stair.startZ + frac0 * totalRun - 0.3;
            const segZ1 = stair.startZ + frac1 * totalRun + 0.25;
            const segLen = segZ1 - segZ0;
            const segMidZ = (segZ0 + segZ1) * 0.5;
            const topBalY = stair.startY + frac1 * totalRise + 1.05;
            const botBalY = -1.2;
            const balH = topBalY - botBalY;

            const bal = TempleGeometry.createWorldUVBox(
              `sb-balustrade-${side}-${t}`,
              1.65,
              balH,
              segLen,
              this.scene,
              { tileMeters: 3.2, damageAmp: t === 1 && side === 1 ? 0.22 : 0.06, damageSeed: t * 19 + side }
            );
            bal.position.set(bx, botBalY + balH * 0.5, segMidZ);
            darkParts.push(bal);
          }

          // Ruined stone entrance plinths at foot of grand staircase
          const footPylon = TempleGeometry.createWorldUVBox(
            `sb-stair-foot-pylon-${side}`,
            2.3,
            3.2,
            2.3,
            this.scene,
            { tileMeters: 3.0, topTaper: 0.9, damageAmp: 0.16, damageSeed: side > 0 ? 41 : 83 }
          );
          footPylon.position.set(bx, stair.startY + 1.1, stair.startZ - 0.7);
          carvedParts.push(footPylon);
        }
      }
    }

    // -----------------------------------------------------------------------
    // 3. HUGE ANCIENT TEMPLE COLUMNS (PLINTHS, FLUTED SHAFTS, CAPITALS)
    // -----------------------------------------------------------------------
    const columns = TempleLayout.getTempleColumns();
    for (let ci = 0; ci < columns.length; ci++) {
      const col = columns[ci];
      const plinthH = 1.15;
      const plinthW = col.radius * 2.55;

      // Stepped square plinth seated cleanly on terrace deck
      const plinth = TempleGeometry.createWorldUVBox(
        `sb-${col.id}-plinth`,
        plinthW,
        plinthH,
        plinthW,
        this.scene,
        { tileMeters: 3.0, topTaper: 0.94 }
      );
      plinth.position.set(col.x, col.baseY + plinthH * 0.5 - 0.05, col.z);
      darkParts.push(plinth);

      // Fluted monumental shaft
      const shaftH = col.height - plinthH - (col.intact ? 0.9 : 0);
      const shaft = TempleGeometry.createColumnShaft(
        `sb-${col.id}-shaft`,
        col.radius,
        shaftH,
        !col.intact,
        ci * 17 + 5,
        this.scene,
        16
      );
      shaft.position.set(col.x, col.baseY + plinthH + shaftH * 0.5 - 0.08, col.z);
      ashlarParts.push(shaft);

      // Carved capital block on intact columns
      if (col.intact) {
        const capH = 1.05;
        const cap = TempleGeometry.createWorldUVBox(
          `sb-${col.id}-capital`,
          col.radius * 2.7,
          capH,
          col.radius * 2.7,
          this.scene,
          { tileMeters: 2.8, topTaper: 1.08 }
        );
        cap.position.set(col.x, col.baseY + col.height - capH * 0.5, col.z);
        carvedParts.push(cap);
      }
    }

    // -----------------------------------------------------------------------
    // 4. BROKEN ARCHES & MASSIVE RUINED ARCHITRAVE BEAMS
    // -----------------------------------------------------------------------
    for (const arch of TempleLayout.getTempleArches()) {
      const segs = TempleGeometry.createSegmentedArchMeshes(
        `sb-${arch.id}`,
        new Vector3(arch.x1, arch.springY, arch.z1),
        new Vector3(arch.x2, arch.springY, arch.z2),
        arch.archHeight,
        1.45,
        2.1,
        arch.broken,
        arch.breakRatio,
        this.scene,
        arch.id.includes("center") ? 15 : 11
      );
      carvedParts.push(...segs);
    }

    // Massive lintel/entablature beams spanning intact West front & nave spans
    const entablatureSpans: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; seed: number }> = [
      { x: -12.8, y: topY + 12.6, z: 27.2, w: 7.4, h: 1.55, d: 2.35, seed: 11 },
      { x: -7.7, y: topY + 12.85, z: 27.2, w: 6.4, h: 1.6, d: 2.35, seed: 23 },
      { x: -9.7, y: topY + 13.0, z: 34.2, w: 8.6, h: 1.65, d: 2.25, seed: 37 },
      // Broken cantilevering beam jutting off intact East column toward the sheared gap
      { x: 9.2, y: topY + 12.65, z: 27.2, w: 4.8, h: 1.45, d: 2.2, seed: 51 },
    ];
    for (let ei = 0; ei < entablatureSpans.length; ei++) {
      const e = entablatureSpans[ei];
      const beam = TempleGeometry.createWorldUVBox(
        `sb-temple-beam-${ei}`,
        e.w,
        e.h,
        e.d,
        this.scene,
        { tileMeters: 3.4, damageAmp: 0.2, damageSeed: e.seed }
      );
      beam.position.set(e.x, e.y, e.z);
      ashlarParts.push(beam);
    }

    // Longitudinal side colonnade beams tying front & inner West columns
    const sideTieW = TempleGeometry.createWorldUVBox(
      "sb-temple-tie-west",
      2.1,
      1.5,
      8.8,
      this.scene,
      { tileMeters: 3.4, damageAmp: 0.18, damageSeed: 61 }
    );
    sideTieW.position.set(-14.2, topY + 12.3, 30.7);
    sideTieW.rotation.y = 0.28;
    ashlarParts.push(sideTieW);

    // -----------------------------------------------------------------------
    // 5. TOWERING RUINED REAR SANCTUARY WALL & BROKEN PEDIMENT (z = 38.8m)
    // -----------------------------------------------------------------------
    const rearZ = m.templeRearWallZ;
    const wallBottomY = -1.8;

    // 5 monumental stepped vertical masonry sections creating a dramatic dark-fantasy cathedral/temple ruin skyline
    const rearSections: Array<{ x: number; w: number; topY: number; seed: number }> = [
      { x: -15.6, w: 8.2, topY: 16.4, seed: 101 },
      { x: -8.6, w: 7.4, topY: 19.6, seed: 107 },
      { x: 0.0, w: 11.4, topY: 22.2, seed: 113 }, // Towering central ruined gable
      { x: 8.6, w: 7.4, topY: 18.2, seed: 127 },
      { x: 15.6, w: 8.2, topY: 14.8, seed: 131 },
    ];

    for (let ri = 0; ri < rearSections.length; ri++) {
      const sec = rearSections[ri];
      const h = sec.topY - wallBottomY;
      const wall = TempleGeometry.createWorldUVBox(
        `sb-temple-rear-${ri}`,
        sec.w + 0.4,
        h,
        3.6,
        this.scene,
        { tileMeters: 4.2, damageAmp: 0.42, damageSeed: sec.seed }
      );
      wall.position.set(sec.x, wallBottomY + h * 0.5, rearZ);
      ashlarParts.push(wall);
    }

    // Recessed monumental dark sanctum backdrop alcove (controlled opening that stays 100% sealed!)
    const alcoveFrameW = 8.4;
    const alcoveArch = TempleGeometry.createSegmentedArchMeshes(
      "sb-sanctum-alcove-arch",
      new Vector3(-alcoveFrameW * 0.5, topY + 7.2, rearZ - 1.9),
      new Vector3(alcoveFrameW * 0.5, topY + 7.2, rearZ - 1.9),
      4.2,
      1.25,
      1.35,
      false,
      1.0,
      this.scene,
      13
    );
    carvedParts.push(...alcoveArch);

    // Massive dark buttress pilasters framing the sanctuary wall
    for (const bx of [-12.2, -5.0, 5.0, 12.2]) {
      const pilasterH = Math.abs(bx) < 6 ? 18.8 : 15.6;
      const pilaster = TempleGeometry.createWorldUVBox(
        `sb-rear-pilaster-${bx}`,
        2.1,
        pilasterH,
        2.2,
        this.scene,
        { tileMeters: 3.6, topTaper: 0.88, damageAmp: 0.22, damageSeed: Math.abs(bx) * 7 }
      );
      pilaster.position.set(bx, topY + pilasterH * 0.5 - 0.5, rearZ - 1.7);
      darkParts.push(pilaster);
    }

    // Broken triangular pediment shoulders crowning the central sanctuary wall
    for (const side of [-1, 1]) {
      const gable = TempleGeometry.createWorldUVBox(
        `sb-pediment-shoulder-${side}`,
        7.8,
        2.2,
        2.6,
        this.scene,
        { tileMeters: 3.4, damageAmp: 0.28, damageSeed: side > 0 ? 151 : 173 }
      );
      gable.position.set(side * 4.4, 21.8, rearZ - 0.4);
      gable.rotation.z = -side * 0.34;
      carvedParts.push(gable);
    }

    // Merge temple architecture into 3 static batched meshes
    const mergedAshlar = TempleGeometry.mergeStaticGroup(
      "sb-temple-ashlar-merged",
      ashlarParts,
      this.materials.templeAshlar,
      true
    );
    if (mergedAshlar) this.ashlarMesh = this.resources.trackMesh(mergedAshlar);

    const mergedDark = TempleGeometry.mergeStaticGroup(
      "sb-temple-dark-merged",
      darkParts,
      this.materials.templeDarkStone,
      true
    );
    if (mergedDark) this.darkMasonryMesh = this.resources.trackMesh(mergedDark);

    const mergedCarved = TempleGeometry.mergeStaticGroup(
      "sb-temple-carved-merged",
      carvedParts,
      this.materials.templeCarvedStone,
      true
    );
    if (mergedCarved) this.carvedDetailMesh = this.resources.trackMesh(mergedCarved);
  }

  private buildSparseInternalCover(): void {
    const mainParts: Mesh[] = [];
    const darkParts: Mesh[] = [];
    const carvedParts: Mesh[] = [];
    const coverList = TempleLayout.getSparseInternalCover();

    for (let idx = 0; idx < coverList.length; idx++) {
      const item = coverList[idx];
      this.addCoverLandmark(item, idx, mainParts, darkParts, carvedParts);
    }

    const mergedMain = TempleGeometry.mergeStaticGroup(
      "sb-arena-sparse-cover-main",
      mainParts,
      this.materials.templeAshlar,
      true
    );
    if (mergedMain) this.coverMainMesh = this.resources.trackMesh(mergedMain);

    const mergedDark = TempleGeometry.mergeStaticGroup(
      "sb-arena-sparse-cover-dark",
      darkParts,
      this.materials.templeDarkStone,
      true
    );
    if (mergedDark) this.coverDarkMesh = this.resources.trackMesh(mergedDark);

    const mergedCarved = TempleGeometry.mergeStaticGroup(
      "sb-arena-sparse-cover-carved",
      carvedParts,
      this.materials.templeCarvedStone,
      true
    );
    if (mergedCarved) this.coverCarvedMesh = this.resources.trackMesh(mergedCarved);

    Logger.info(
      "TempleArchitecture",
      `Built monumental North ruined temple + ${coverList.length} enhanced sparse strategic internal cover landmarks.`
    );
  }

  private addCoverLandmark(
    spec: SparseCoverSpec,
    idx: number,
    mainParts: Mesh[],
    darkParts: Mesh[],
    carvedParts: Mesh[]
  ): void {
    const y = ArenaHeightfield.sampleHeight(spec.x, spec.z);
    const s = spec.scale;
    const cosY = Math.cos(spec.yaw);
    const sinY = Math.sin(spec.yaw);

    const placeLocal = (mesh: Mesh, lx: number, ly: number, lz: number) => {
      mesh.position.set(
        spec.x + lx * cosY + lz * sinY,
        y + ly,
        spec.z - lx * sinY + lz * cosY
      );
      mesh.rotation.y += spec.yaw;
    };

    switch (spec.kind) {
      case "fallenColumn": {
        // Massive fallen fluted column drum half-buried in battlefield earth
        const fallen = TempleGeometry.createColumnShaft(
          `sb-${spec.id}-drum`,
          0.92 * s,
          5.6 * s,
          true,
          idx * 19 + 3,
          this.scene,
          14
        );
        fallen.rotation.z = Math.PI * 0.5 - 0.08;
        placeLocal(fallen, 0, 0.42 * s, 0);
        mainParts.push(fallen);

        // Carved weathered capital ring collar attached to the fallen drum
        const fallenCollar = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-collar`,
          0.62 * s,
          2.05 * s,
          2.05 * s,
          this.scene,
          { tileMeters: 2.4, topTaper: 0.92, damageAmp: 0.08, damageSeed: 14 }
        );
        fallenCollar.rotation.z = -0.08;
        placeLocal(fallenCollar, 2.55 * s, 0.56 * s, 0);
        carvedParts.push(fallenCollar);

        // Stepped dark-stone plinth rooting the upright sheared stump
        const stumpPlinth = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-plinth`,
          2.5 * s,
          1.1 * s,
          2.5 * s,
          this.scene,
          { tileMeters: 2.8, topTaper: 0.92, damageAmp: 0.07, damageSeed: 22 }
        );
        placeLocal(stumpPlinth, -3.4 * s, 0.1 * s, -0.8 * s);
        darkParts.push(stumpPlinth);

        // Broken upright column stump nearby
        const stump = TempleGeometry.createColumnShaft(
          `sb-${spec.id}-stump`,
          0.95 * s,
          2.6 * s,
          true,
          idx * 31 + 7,
          this.scene,
          14
        );
        placeLocal(stump, -3.4 * s, 1.05 * s, -0.8 * s);
        mainParts.push(stump);
        break;
      }

      case "ruinedWall": {
        // Ground-anchoring dark foundation curb under the ruined wall
        const footing = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-footing`,
          6.4 * s,
          1.05 * s,
          1.85 * s,
          this.scene,
          { tileMeters: 3.0, topTaper: 0.94, damageAmp: 0.06, damageSeed: 17 }
        );
        placeLocal(footing, 0.05 * s, 0.02 * s, 0.12 * s);
        darkParts.push(footing);

        // Low weathered ruined wall breaking sightline from East terrace
        const seg1 = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-w1`,
          3.4 * s,
          2.6 * s,
          1.35 * s,
          this.scene,
          { tileMeters: 3.0, damageAmp: 0.24, damageSeed: 21 }
        );
        placeLocal(seg1, -1.2 * s, 0.92 * s, 0);
        mainParts.push(seg1);

        // End relief pilaster & weathered coping cap
        const pilaster = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-pilaster`,
          0.78 * s,
          2.85 * s,
          1.62 * s,
          this.scene,
          { tileMeters: 2.6, topTaper: 0.92, damageAmp: 0.12, damageSeed: 33 }
        );
        placeLocal(pilaster, -2.65 * s, 1.02 * s, 0);
        carvedParts.push(pilaster);

        const seg2 = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-w2`,
          2.8 * s,
          1.85 * s,
          1.3 * s,
          this.scene,
          { tileMeters: 3.0, damageAmp: 0.22, damageSeed: 39 }
        );
        placeLocal(seg2, 1.55 * s, 0.56 * s, 0.35 * s);
        seg2.rotation.y += 0.24;
        mainParts.push(seg2);
        break;
      }

      case "brokenPillarPair": {
        // Multi-tiered dark-stone footing under the tall isolated sheared column
        const baseStep = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-base-step`,
          3.1 * s,
          0.95 * s,
          3.1 * s,
          this.scene,
          { tileMeters: 3.0, topTaper: 0.92, damageAmp: 0.08, damageSeed: 45 }
        );
        placeLocal(baseStep, 0, -0.05 * s, 0);
        darkParts.push(baseStep);

        const plinth = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-plinth`,
          2.6 * s,
          1.1 * s,
          2.6 * s,
          this.scene,
          { tileMeters: 2.8, topTaper: 0.94 }
        );
        placeLocal(plinth, 0, 0.45 * s, 0);
        carvedParts.push(plinth);

        // Fluted collar molding & tall sheared shaft
        const collar = TempleGeometry.createColumnShaft(
          `sb-${spec.id}-collar`,
          1.22 * s,
          0.42 * s,
          false,
          49,
          this.scene,
          14
        );
        placeLocal(collar, 0, 1.08 * s, 0);
        carvedParts.push(collar);

        const tall = TempleGeometry.createColumnShaft(
          `sb-${spec.id}-pillar`,
          1.05 * s,
          7.2 * s,
          true,
          idx * 23 + 11,
          this.scene,
          14
        );
        placeLocal(tall, 0, 3.35 * s, 0);
        mainParts.push(tall);

        // Fallen carved capital + stepped cornice fragment beside base
        const fallenCap = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-cap`,
          2.4 * s,
          1.25 * s,
          2.2 * s,
          this.scene,
          { tileMeters: 2.6, topTaper: 1.06, damageAmp: 0.16, damageSeed: 55 }
        );
        fallenCap.rotation.z = 0.28;
        placeLocal(fallenCap, 2.5 * s, 0.45 * s, 1.1 * s);
        carvedParts.push(fallenCap);
        break;
      }

      case "fallenMonolith": {
        // Sunken bedding apron anchoring both colossal tilted blocks into terrain
        const bed = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-bed`,
          5.2 * s,
          0.9 * s,
          3.4 * s,
          this.scene,
          { tileMeters: 3.2, topTaper: 0.94, damageAmp: 0.08, damageSeed: 61 }
        );
        placeLocal(bed, 0.7 * s, -0.18 * s, 0.3 * s);
        darkParts.push(bed);

        const b1 = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-b1`,
          3.6 * s,
          2.6 * s,
          2.1 * s,
          this.scene,
          { tileMeters: 3.2, damageAmp: 0.22, damageSeed: 67 }
        );
        b1.rotation.z = -0.14;
        placeLocal(b1, 0, 0.9 * s, 0);
        mainParts.push(b1);

        // Weathered cornice molding along top edge of main monolith
        const ledge = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-ledge`,
          3.3 * s,
          0.44 * s,
          2.32 * s,
          this.scene,
          { tileMeters: 2.8, damageAmp: 0.14, damageSeed: 70 }
        );
        ledge.rotation.z = -0.14;
        placeLocal(ledge, 0.18 * s, 2.15 * s, 0);
        carvedParts.push(ledge);

        const b2 = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-b2`,
          2.3 * s,
          1.6 * s,
          1.9 * s,
          this.scene,
          { tileMeters: 3.0, damageAmp: 0.18, damageSeed: 73 }
        );
        b2.rotation.x = 0.18;
        placeLocal(b2, 2.1 * s, 0.5 * s, 0.9 * s);
        carvedParts.push(b2);
        break;
      }

      case "ruinedArchway": {
        // Standalone walk-through ruined twin-pier archway fragment (wide 4.4m clear opening preserved!)
        const halfSpan = 2.4 * s;
        const pierH = 4.6 * s;
        for (const side of [-1, 1]) {
          // Grounded dark plinth footing
          const foot = TempleGeometry.createWorldUVBox(
            `sb-${spec.id}-foot-${side}`,
            2.0 * s,
            1.15 * s,
            2.1 * s,
            this.scene,
            { tileMeters: 2.8, topTaper: 0.92, damageAmp: 0.06, damageSeed: side > 0 ? 79 : 89 }
          );
          placeLocal(foot, side * halfSpan, 0.05 * s, 0);
          darkParts.push(foot);

          const pier = TempleGeometry.createWorldUVBox(
            `sb-${spec.id}-pier-${side}`,
            1.45 * s,
            pierH,
            1.55 * s,
            this.scene,
            { tileMeters: 3.0, topTaper: 0.94, damageAmp: 0.14, damageSeed: side > 0 ? 81 : 93 }
          );
          placeLocal(pier, side * halfSpan, pierH * 0.5 - 0.4, 0);
          mainParts.push(pier);

          // Impost capital molding under arch springing
          const impost = TempleGeometry.createWorldUVBox(
            `sb-${spec.id}-impost-${side}`,
            1.82 * s,
            0.48 * s,
            1.88 * s,
            this.scene,
            { tileMeters: 2.6, topTaper: 1.06 }
          );
          placeLocal(impost, side * halfSpan, pierH - 0.65 * s, 0);
          carvedParts.push(impost);
        }

        const p1 = new Vector3(
          spec.x - halfSpan * cosY,
          y + pierH - 0.55,
          spec.z + halfSpan * sinY
        );
        const p2 = new Vector3(
          spec.x + halfSpan * cosY,
          y + pierH - 0.55,
          spec.z - halfSpan * sinY
        );
        const archSegs = TempleGeometry.createSegmentedArchMeshes(
          `sb-${spec.id}-arch`,
          p1,
          p2,
          2.2 * s,
          0.95 * s,
          1.45 * s,
          true,
          0.44,
          this.scene,
          9
        );
        carvedParts.push(...archSegs);
        break;
      }

      case "fallenStatue": {
        // Upgraded dark-fantasy Fallen Ancient Colossus Warrior & shattered tiered pedestal
        const pedBase = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-ped-base`,
          3.1 * s,
          1.1 * s,
          2.9 * s,
          this.scene,
          { tileMeters: 2.8, topTaper: 0.92, damageAmp: 0.1, damageSeed: 103 }
        );
        placeLocal(pedBase, -2.2 * s, 0.05 * s, -0.6 * s);
        darkParts.push(pedBase);

        const pedestal = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-ped`,
          2.6 * s,
          1.7 * s,
          2.4 * s,
          this.scene,
          { tileMeters: 2.8, topTaper: 0.92, damageAmp: 0.15, damageSeed: 109 }
        );
        placeLocal(pedestal, -2.2 * s, 0.6 * s, -0.6 * s);
        mainParts.push(pedestal);

        // Fallen colossal armored cuirass torso
        const torso = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-torso`,
          3.2 * s,
          1.72 * s,
          2.05 * s,
          this.scene,
          { tileMeters: 2.6, topTaper: 0.82, damageAmp: 0.16, damageSeed: 117 }
        );
        torso.rotation.z = 0.22;
        torso.rotation.x = 0.15;
        placeLocal(torso, 0.9 * s, 0.65 * s, 0.2 * s);
        carvedParts.push(torso);

        // Sculpted heavy shoulder pauldrons & chestplate ridge
        for (const side of [-1, 1]) {
          const pauldron = TempleGeometry.createWorldUVBox(
            `sb-${spec.id}-pauldron-${side}`,
            1.15 * s,
            0.95 * s,
            1.05 * s,
            this.scene,
            { tileMeters: 2.2, topTaper: 0.8, damageAmp: 0.12, damageSeed: 121 + side * 7 }
          );
          pauldron.rotation.z = 0.22;
          placeLocal(pauldron, 1.55 * s, 0.88 * s, (0.2 + side * 0.95) * s);
          carvedParts.push(pauldron);
        }

        // Shattered stone greatsword blade half-buried beside the fallen colossus
        const swordFrag = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-sword`,
          2.2 * s,
          0.18 * s,
          0.42 * s,
          this.scene,
          { tileMeters: 2.0, topTaper: 0.78, damageAmp: 0.06, damageSeed: 125 }
        );
        swordFrag.rotation.z = -0.14;
        placeLocal(swordFrag, 0.4 * s, 0.22 * s, -1.35 * s);
        darkParts.push(swordFrag);

        // Shattered stone greathelm & crest resting beside torso
        const helm = TempleGeometry.createColumnShaft(
          `sb-${spec.id}-helm`,
          0.74 * s,
          1.45 * s,
          true,
          129,
          this.scene,
          10
        );
        helm.rotation.z = Math.PI * 0.42;
        placeLocal(helm, 3.0 * s, 0.48 * s, 0.5 * s);
        carvedParts.push(helm);
        break;
      }

      case "breachedBarrier": {
        // Symmetrical South breached low ceremonial wall (two wings + 4.4m central lane preserved!)
        for (const side of [-1, 1]) {
          const foot = TempleGeometry.createWorldUVBox(
            `sb-${spec.id}-foot-${side}`,
            4.55 * s,
            0.95 * s,
            1.85 * s,
            this.scene,
            { tileMeters: 3.0, topTaper: 0.94, damageAmp: 0.06, damageSeed: side > 0 ? 137 : 149 }
          );
          placeLocal(foot, side * 4.2 * s, -0.05 * s, 0);
          darkParts.push(foot);

          const wing = TempleGeometry.createWorldUVBox(
            `sb-${spec.id}-wing-${side}`,
            4.2 * s,
            2.2 * s,
            1.35 * s,
            this.scene,
            { tileMeters: 3.0, damageAmp: 0.24, damageSeed: side > 0 ? 141 : 157 }
          );
          placeLocal(wing, side * 4.2 * s, 0.75 * s, 0);
          mainParts.push(wing);

          // Flanking carved gate jamb pilaster facing the central breach
          const jamb = TempleGeometry.createWorldUVBox(
            `sb-${spec.id}-jamb-${side}`,
            0.95 * s,
            2.75 * s,
            1.68 * s,
            this.scene,
            { tileMeters: 2.6, topTaper: 0.9, damageAmp: 0.14, damageSeed: side > 0 ? 159 : 161 }
          );
          placeLocal(jamb, side * 2.35 * s, 1.05 * s, 0);
          carvedParts.push(jamb);
        }
        break;
      }

      case "tiltedEntablature": {
        // Sunken dark stone bedding wedges grounding the tilted carved frieze
        const wedge = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-wedge`,
          3.9 * s,
          0.85 * s,
          2.2 * s,
          this.scene,
          { tileMeters: 3.0, topTaper: 0.92, damageAmp: 0.08, damageSeed: 162 }
        );
        placeLocal(wedge, 0, -0.15 * s, 0);
        darkParts.push(wedge);

        // Layered carved entablature frieze + overhanging cornice molding
        const slab = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-slab`,
          3.5 * s,
          1.55 * s,
          1.85 * s,
          this.scene,
          { tileMeters: 2.8, damageAmp: 0.16, damageSeed: 163 }
        );
        slab.rotation.x = 0.2;
        slab.rotation.z = -0.1;
        placeLocal(slab, 0, 0.48 * s, 0);
        carvedParts.push(slab);

        const cornice = TempleGeometry.createWorldUVBox(
          `sb-${spec.id}-cornice`,
          3.72 * s,
          0.38 * s,
          2.12 * s,
          this.scene,
          { tileMeters: 2.6, damageAmp: 0.12, damageSeed: 169 }
        );
        cornice.rotation.x = 0.2;
        cornice.rotation.z = -0.1;
        placeLocal(cornice, 0.05 * s, 1.24 * s, 0.12 * s);
        mainParts.push(cornice);
        break;
      }
    }
  }

  public dispose(): void {
    this.ashlarMesh = null;
    this.darkMasonryMesh = null;
    this.carvedDetailMesh = null;
    this.coverMainMesh = null;
    this.coverDarkMesh = null;
    this.coverCarvedMesh = null;
  }
}
