import {
  Matrix,
  Mesh,
  Quaternion,
  Scene,
  Vector3,
  VertexBuffer,
} from "@babylonjs/core";
import type { GraphicsConfig } from "../rendering/GraphicsSettings";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";
import { ArenaHeightfield } from "./ArenaHeightfield";
import { TempleGeometry } from "./TempleGeometry";
import { TempleLayout } from "./TempleLayout";
import type { TempleMaterials } from "./TempleMaterials";

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface RuinsLodSpec {
  readonly showSmallDetailMesh: boolean;
  readonly masonryRatio: number;
  readonly drumRatio: number;
  readonly fragmentRatio: number;
}

function getRuinsLod(config: GraphicsConfig): RuinsLodSpec {
  switch (config.textureQuality) {
    case "low":
      return {
        showSmallDetailMesh: false,
        masonryRatio: 0.3,
        drumRatio: 0.4,
        fragmentRatio: 0.25,
      };
    case "medium":
      return {
        showSmallDetailMesh: true,
        masonryRatio: 0.65,
        drumRatio: 0.7,
        fragmentRatio: 0.6,
      };
    case "high":
      return {
        showSmallDetailMesh: true,
        masonryRatio: 0.88,
        drumRatio: 0.9,
        fragmentRatio: 0.85,
      };
    case "ultra":
    default:
      return {
        showSmallDetailMesh: true,
        masonryRatio: 1.0,
        drumRatio: 1.0,
        fragmentRatio: 1.0,
      };
  }
}

/**
 * Module 02B.3 — Destroyed Pillars, Small Architectural Ruins & GPU Thin-Instanced Debris:
 * 1. Six destroyed stone pillars & leaning/half-broken fluted columns on cracked bases
 * 2. Small ruins: low perimeter wall fragments, twin ruined decorative side arches tucked
 *    safely against wall recesses, and sculptural/architectural story fragments
 * 3. GPU Thin-Instanced weathered masonry blocks, shattered column drums & carved stone
 *    fragments with distance Mesh LOD, organically anchoring every major structure into
 *    the Module 02B.2 terrain while keeping the central dueling bowl and PvP routes clear.
 */
export class BattlefieldRuins {
  private readonly scene: Scene;
  private readonly materials: TempleMaterials;
  private readonly resources: ResourceTracker;

  private pillarsAshlarMesh: Mesh | null = null;
  private ruinsDarkBaseMesh: Mesh | null = null;
  private smallRuinsCarvedMesh: Mesh | null = null;

  private masonryProto: Mesh | null = null;
  private masonryLod: Mesh | null = null;
  private drumProto: Mesh | null = null;
  private drumLod: Mesh | null = null;
  private carvedFragProto: Mesh | null = null;

  private masonryMatrices: Float32Array = new Float32Array(0);
  private drumMatrices: Float32Array = new Float32Array(0);
  private carvedFragMatrices: Float32Array = new Float32Array(0);

  constructor(
    scene: Scene,
    materials: TempleMaterials,
    resources: ResourceTracker,
    initialConfig: GraphicsConfig
  ) {
    this.scene = scene;
    this.materials = materials;
    this.resources = resources;

    this.buildRuinedPillarsAndSmallRuins();
    this.buildInstancedPrototypes();
    this.precomputeScatteredMatrices();
    this.applyQualityConfig(initialConfig);
  }

  public getShadowCasters(): Mesh[] {
    const casters: Mesh[] = [];
    if (this.pillarsAshlarMesh) casters.push(this.pillarsAshlarMesh);
    if (this.ruinsDarkBaseMesh) casters.push(this.ruinsDarkBaseMesh);
    if (this.smallRuinsCarvedMesh) casters.push(this.smallRuinsCarvedMesh);
    return casters;
  }

  public getDetailShadowCasters(): Mesh[] {
    const casters: Mesh[] = [];
    if (this.masonryProto) casters.push(this.masonryProto);
    if (this.drumProto) casters.push(this.drumProto);
    return casters;
  }

  public applyQualityConfig(config: GraphicsConfig): void {
    const lod = getRuinsLod(config);

    if (this.smallRuinsCarvedMesh && !this.smallRuinsCarvedMesh.isDisposed()) {
      this.smallRuinsCarvedMesh.isVisible = lod.showSmallDetailMesh;
    }

    this.uploadThinInstances(this.masonryProto, this.masonryMatrices, lod.masonryRatio);
    this.uploadThinInstances(this.masonryLod, this.masonryMatrices, lod.masonryRatio);
    this.uploadThinInstances(this.drumProto, this.drumMatrices, lod.drumRatio);
    this.uploadThinInstances(this.drumLod, this.drumMatrices, lod.drumRatio);
    this.uploadThinInstances(this.carvedFragProto, this.carvedFragMatrices, lod.fragmentRatio);

    Logger.info(
      "BattlefieldRuins",
      `Applied ruins LOD (${config.textureQuality}): masonry=${Math.round(lod.masonryRatio * 100)}%, drums=${Math.round(lod.drumRatio * 100)}%`
    );
  }

  private buildRuinedPillarsAndSmallRuins(): void {
    const ashlarParts: Mesh[] = [];
    const darkParts: Mesh[] = [];
    const carvedParts: Mesh[] = [];

    // -----------------------------------------------------------------------
    // 1. SIX DESTROYED PILLARS & BROKEN COLUMNS
    // -----------------------------------------------------------------------
    const pillars = TempleLayout.getRuinedPillars();
    for (let idx = 0; idx < pillars.length; idx++) {
      const p = pillars[idx];
      const gy = ArenaHeightfield.sampleHeight(p.x, p.z);
      const seed = 510 + idx * 37;
      const plinthW = p.radius * 2.65;
      const plinthH = 1.05;

      // Deeply rooted weathered stepped base plinth
      const baseFoot = TempleGeometry.createWorldUVBox(
        `sb-${p.id}-foot`,
        plinthW * 1.18,
        plinthH + 0.65,
        plinthW * 1.18,
        this.scene,
        { tileMeters: 2.8, topTaper: 0.92, damageAmp: 0.08, damageSeed: seed + 1 }
      );
      baseFoot.position.set(p.x, gy - 0.65 + (plinthH + 0.65) * 0.5, p.z);
      baseFoot.rotation.y = p.yaw;
      darkParts.push(baseFoot);

      // Molded torus-like octagonal column base collar
      const collar = TempleGeometry.createColumnShaft(
        `sb-${p.id}-collar`,
        p.radius * 1.16,
        0.38,
        false,
        seed + 4,
        this.scene,
        12
      );
      collar.position.set(p.x, gy + plinthH + 0.14, p.z);
      carvedParts.push(collar);

      // Main standing fluted column shaft (leaning OR cleanly sheared halfway)
      const shaft = TempleGeometry.createColumnShaft(
        `sb-${p.id}-shaft`,
        p.radius,
        p.standingHeight,
        true,
        seed + 9,
        this.scene,
        14
      );
      if (p.kind === "leaningPillar") {
        // Dramatic leaning pillar tilted slightly outward toward the perimeter
        shaft.position.set(p.x - 0.35, gy + plinthH + p.standingHeight * 0.46, p.z + 0.22);
        shaft.rotation.set(0.14, p.yaw, 0.24);
      } else {
        shaft.position.set(p.x, gy + plinthH + p.standingHeight * 0.5 - 0.06, p.z);
        shaft.rotation.y = p.yaw;
      }
      ashlarParts.push(shaft);

      // Fallen broken column drum & shattered capital resting beside the base
      if (p.hasFallenDrum) {
        const dist = p.radius * 2.55;
        const fx = p.x + Math.cos(p.fallenOffsetAngle) * dist;
        const fz = p.z + Math.sin(p.fallenOffsetAngle) * dist;
        const fgy = ArenaHeightfield.sampleHeight(fx, fz);
        const drumLen = p.kind === "fallenSplitColumn" ? 3.2 : 2.15;

        const fallenDrum = TempleGeometry.createColumnShaft(
          `sb-${p.id}-fallen-drum`,
          p.radius * 0.92,
          drumLen,
          true,
          seed + 19,
          this.scene,
          12
        );
        fallenDrum.position.set(fx, fgy + p.radius * 0.44, fz);
        fallenDrum.rotation.set(0.08, p.fallenOffsetAngle + 0.4, Math.PI * 0.5 - 0.06);
        ashlarParts.push(fallenDrum);

        // Chipped carved capital fragment resting nearby
        const capX = p.x + Math.cos(p.fallenOffsetAngle + 0.72) * (dist * 0.85);
        const capZ = p.z + Math.sin(p.fallenOffsetAngle + 0.72) * (dist * 0.85);
        const capY = ArenaHeightfield.sampleHeight(capX, capZ);
        const capFrag = TempleGeometry.createWorldUVBox(
          `sb-${p.id}-cap-frag`,
          p.radius * 1.65,
          0.72,
          p.radius * 1.45,
          this.scene,
          { tileMeters: 2.4, topTaper: 0.88, damageAmp: 0.12, damageSeed: seed + 27 }
        );
        capFrag.position.set(capX, capY + 0.24, capZ);
        capFrag.rotation.set(0.18, p.yaw + 0.9, -0.22);
        carvedParts.push(capFrag);
      }
    }

    // -----------------------------------------------------------------------
    // 2. SMALL ARCHITECTURAL RUINS (BROKEN LOW WALL FRAGMENTS & SMALL RUINED ARCHES)
    //    Nestled along outer perimeter toes & temple wings — zero route obstruction!
    // -----------------------------------------------------------------------
    const perimeterWallFragments: Array<{ deg: number; r: number; w: number; h: number; d: number; seed: number }> = [
      { deg: 158, r: 22.8, w: 3.1, h: 1.35, d: 0.95, seed: 601 },
      { deg: 192, r: 22.7, w: 2.8, h: 1.2, d: 0.9, seed: 613 },
      { deg: 226, r: 25.4, w: 3.4, h: 1.65, d: 1.05, seed: 619 },
      { deg: 241, r: 25.6, w: 2.6, h: 1.4, d: 0.95, seed: 631 },
      { deg: 299, r: 25.6, w: 2.8, h: 1.45, d: 0.95, seed: 641 },
      { deg: 314, r: 25.4, w: 3.3, h: 1.55, d: 1.05, seed: 647 },
      { deg: 348, r: 22.7, w: 2.9, h: 1.25, d: 0.92, seed: 653 },
      { deg: 22, r: 22.8, w: 3.0, h: 1.38, d: 0.96, seed: 661 },
    ];

    for (let wi = 0; wi < perimeterWallFragments.length; wi++) {
      const f = perimeterWallFragments[wi];
      const rad = (f.deg * Math.PI) / 180;
      const fx = Math.cos(rad) * f.r;
      const fz = Math.sin(rad) * f.r;
      const gy = ArenaHeightfield.sampleHeight(fx, fz);
      const yaw = Math.atan2(fx, fz) + (wi % 2 === 0 ? 0.14 : -0.14);

      const wallFrag = TempleGeometry.createWorldUVBox(
        `sb-small-wall-frag-${wi}`,
        f.w,
        f.h + 0.65,
        f.d,
        this.scene,
        { tileMeters: 2.8, topTaper: 0.92, damageAmp: 0.2, damageSeed: f.seed }
      );
      wallFrag.position.set(fx, gy - 0.65 + (f.h + 0.65) * 0.5, fz);
      wallFrag.rotation.y = yaw;
      darkParts.push(wallFrag);
    }

    // Two small ruined decorative half-arches embedded beside SW & SE perimeter niches
    const smallArchAngles = [228, 312];
    for (let ai = 0; ai < smallArchAngles.length; ai++) {
      const rad = (smallArchAngles[ai] * Math.PI) / 180;
      const cx = Math.cos(rad) * 26.2;
      const cz = Math.sin(rad) * 26.2;
      const gy = ArenaHeightfield.sampleHeight(cx, cz);
      const yaw = Math.atan2(cx, cz);
      const tx = Math.cos(yaw);
      const tz = -Math.sin(yaw);

      const spanHalf = 2.1;
      for (const side of [-1, 1]) {
        const pier = TempleGeometry.createWorldUVBox(
          `sb-small-arch-pier-${ai}-${side}`,
          0.95,
          3.4,
          1.05,
          this.scene,
          { tileMeters: 2.6, topTaper: 0.93, damageAmp: 0.12, damageSeed: 700 + ai * 31 + side * 7 }
        );
        pier.position.set(cx + tx * side * spanHalf, gy + 1.3, cz + tz * side * spanHalf);
        pier.rotation.y = yaw;
        ashlarParts.push(pier);
      }

      const p1 = new Vector3(cx - tx * spanHalf, gy + 2.85, cz - tz * spanHalf);
      const p2 = new Vector3(cx + tx * spanHalf, gy + 2.85, cz + tz * spanHalf);
      const archSegs = TempleGeometry.createSegmentedArchMeshes(
        `sb-small-ruin-arch-${ai}`,
        p1,
        p2,
        1.7,
        0.65,
        1.0,
        true,
        0.48,
        this.scene,
        7
      );
      carvedParts.push(...archSegs);
    }

    // Carved sculptural relief slabs & broken altar tablets nestled near temple stairs & terrace wings
    const templeRelics: Array<{ x: number; y: number; z: number; yaw: number; rx: number; rz: number }> = [
      { x: -11.4, y: ArenaHeightfield.sampleHeight(-11.4, 21.8), z: 21.8, yaw: 0.4, rx: 0.14, rz: -0.18 },
      { x: 11.4, y: ArenaHeightfield.sampleHeight(11.4, 21.8), z: 21.8, yaw: -0.5, rx: -0.12, rz: 0.22 },
      { x: -15.8, y: 4.2, z: 32.2, yaw: 0.35, rx: 0.08, rz: -0.12 },
      { x: 15.8, y: 4.2, z: 32.2, yaw: -0.45, rx: -0.06, rz: 0.14 },
    ];
    for (let ri = 0; ri < templeRelics.length; ri++) {
      const rel = templeRelics[ri];
      const tablet = TempleGeometry.createWorldUVBox(
        `sb-sculpt-tablet-${ri}`,
        1.75,
        0.58,
        1.25,
        this.scene,
        { tileMeters: 2.2, topTaper: 0.9, damageAmp: 0.1, damageSeed: 770 + ri * 17 }
      );
      tablet.position.set(rel.x, rel.y + 0.18, rel.z);
      tablet.rotation.set(rel.rx, rel.yaw, rel.rz);
      carvedParts.push(tablet);
    }

    const mergedAshlar = TempleGeometry.mergeStaticGroup(
      "sb-ruins-pillars-ashlar",
      ashlarParts,
      this.materials.templeAshlar,
      true
    );
    if (mergedAshlar) this.pillarsAshlarMesh = this.resources.trackMesh(mergedAshlar);

    const mergedDark = TempleGeometry.mergeStaticGroup(
      "sb-ruins-bases-dark",
      darkParts,
      this.materials.templeDarkStone,
      true
    );
    if (mergedDark) this.ruinsDarkBaseMesh = this.resources.trackMesh(mergedDark);

    const mergedCarved = TempleGeometry.mergeStaticGroup(
      "sb-ruins-small-carved",
      carvedParts,
      this.materials.templeCarvedStone,
      true
    );
    if (mergedCarved) this.smallRuinsCarvedMesh = this.resources.trackMesh(mergedCarved);
  }

  private ensureNeutralUV2(mesh: Mesh): void {
    const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!pos) return;
    const uv2 = new Float32Array((pos.length / 3) * 2);
    for (let i = 0; i < uv2.length; i += 2) {
      uv2[i] = 0.5;
      uv2[i + 1] = 0.5;
    }
    mesh.setVerticesData(VertexBuffer.UV2Kind, uv2, false);
  }

  private buildInstancedPrototypes(): void {
    // 1. Weathered cut masonry block prototype + distance LOD
    const masonry = TempleGeometry.createWorldUVBox(
      "sb-proto-ruin-masonry",
      0.88,
      0.46,
      0.56,
      this.scene,
      { tileMeters: 2.4, topTaper: 0.94, damageAmp: 0.06, damageSeed: 811 }
    );
    masonry.material = this.materials.templeAshlar;
    masonry.receiveShadows = true;
    masonry.isPickable = false;

    const masonryLow = TempleGeometry.createWorldUVBox(
      "sb-proto-ruin-masonry-lod1",
      0.86,
      0.44,
      0.54,
      this.scene,
      { tileMeters: 2.4 }
    );
    masonryLow.material = this.materials.templeAshlar;
    masonryLow.isVisible = false;
    masonryLow.isPickable = false;
    masonry.addLODLevel(62, masonryLow);

    this.ensureNeutralUV2(masonry);
    this.ensureNeutralUV2(masonryLow);
    this.masonryProto = this.resources.trackMesh(masonry);
    this.masonryLod = this.resources.trackMesh(masonryLow);

    // 2. Shattered fluted column drum slice prototype + distance LOD
    const drum = TempleGeometry.createColumnShaft(
      "sb-proto-ruin-drum",
      0.52,
      0.78,
      true,
      827,
      this.scene,
      10
    );
    drum.material = this.materials.templeCarvedStone;
    drum.receiveShadows = true;
    drum.isPickable = false;

    const drumLow = TempleGeometry.createColumnShaft(
      "sb-proto-ruin-drum-lod1",
      0.52,
      0.78,
      false,
      827,
      this.scene,
      6
    );
    drumLow.material = this.materials.templeCarvedStone;
    drumLow.isVisible = false;
    drumLow.isPickable = false;
    drum.addLODLevel(68, drumLow);

    this.ensureNeutralUV2(drum);
    this.ensureNeutralUV2(drumLow);
    this.drumProto = this.resources.trackMesh(drum);
    this.drumLod = this.resources.trackMesh(drumLow);

    // 3. Carved cornice / broken sculpture stone fragment prototype
    const carvedFrag = TempleGeometry.createWorldUVBox(
      "sb-proto-ruin-carved-frag",
      0.66,
      0.34,
      0.48,
      this.scene,
      { tileMeters: 2.0, topTaper: 0.84, damageAmp: 0.08, damageSeed: 853 }
    );
    carvedFrag.material = this.materials.templeDarkStone;
    carvedFrag.receiveShadows = true;
    carvedFrag.isPickable = false;
    this.ensureNeutralUV2(carvedFrag);
    this.carvedFragProto = this.resources.trackMesh(carvedFrag);
  }

  private precomputeScatteredMatrices(): void {
    const rng = createSeededRng(20260230);
    const up = Vector3.Up();
    const normal = new Vector3();
    const tiltAxis = new Vector3();
    const tiltQuat = new Quaternion();
    const rotQuat = new Quaternion();
    const finalQuat = new Quaternion();
    const scaleVec = new Vector3();
    const posVec = new Vector3();
    const mat = new Matrix();

    const pushAligned = (
      target: number[],
      x: number,
      z: number,
      embed: number,
      sx: number,
      sy: number,
      sz: number,
      pitch: number,
      yaw: number,
      roll: number,
      customBaseY?: number
    ) => {
      const y = (customBaseY ?? ArenaHeightfield.sampleHeight(x, z)) - embed;
      if (customBaseY === undefined) {
        ArenaHeightfield.sampleNormalToRef(x, z, normal);
        const dot = Math.max(-1, Math.min(1, Vector3.Dot(up, normal)));
        const angle = Math.acos(dot) * 0.85;
        Vector3.CrossToRef(up, normal, tiltAxis);
        if (tiltAxis.lengthSquared() > 1e-5 && angle > 1e-4) {
          tiltAxis.normalize();
          Quaternion.RotationAxisToRef(tiltAxis, angle, tiltQuat);
        } else {
          tiltQuat.set(0, 0, 0, 1);
        }
      } else {
        tiltQuat.set(0, 0, 0, 1);
      }

      Quaternion.RotationYawPitchRollToRef(yaw, pitch, roll, rotQuat);
      tiltQuat.multiplyToRef(rotQuat, finalQuat);
      scaleVec.set(sx, sy, sz);
      posVec.set(x, y, z);
      Matrix.ComposeToRef(scaleVec, finalQuat, posVec, mat);
      for (let k = 0; k < 16; k++) target.push(mat.m[k]);
    };

    const masonryMats: number[] = [];
    const drumMats: number[] = [];
    const fragMats: number[] = [];

    // Cluster weathered masonry blocks & fragments organically around:
    // A) All 8 existing sparse tactical covers (anchoring them visually into the terrain!)
    for (const cov of TempleLayout.getSparseInternalCover()) {
      for (let i = 0; i < 6; i++) {
        const a = rng() * Math.PI * 2;
        const dist = 2.0 + rng() * 2.4;
        const bx = cov.x + Math.cos(a) * dist;
        const bz = cov.z + Math.sin(a) * dist;
        // Never intrude into the open central dueling zone (r < 9.5m)
        if (Math.hypot(bx, bz) < 9.5) continue;
        const sc = 0.65 + rng() * 0.85;
        pushAligned(
          i % 2 === 0 ? masonryMats : fragMats,
          bx,
          bz,
          0.11 * sc,
          sc * (0.85 + rng() * 0.45),
          sc * (0.75 + rng() * 0.4),
          sc * (0.85 + rng() * 0.45),
          (rng() - 0.5) * 0.25,
          rng() * Math.PI * 2,
          (rng() - 0.5) * 0.25
        );
      }
    }

    // B) All 6 destroyed pillars & broken columns (scattered masonry + broken drums)
    for (const p of TempleLayout.getRuinedPillars()) {
      for (let i = 0; i < 6; i++) {
        const a = rng() * Math.PI * 2;
        const dist = 1.6 + rng() * 2.5;
        const bx = p.x + Math.cos(a) * dist;
        const bz = p.z + Math.sin(a) * dist;
        if (Math.hypot(bx, bz) < 9.5) continue;
        const sc = 0.65 + rng() * 0.8;
        pushAligned(
          i < 3 ? masonryMats : fragMats,
          bx,
          bz,
          0.1 * sc,
          sc * (0.8 + rng() * 0.5),
          sc * (0.75 + rng() * 0.45),
          sc * (0.8 + rng() * 0.5),
          (rng() - 0.5) * 0.3,
          rng() * Math.PI * 2,
          (rng() - 0.5) * 0.3
        );
      }

      // Extra small rolled column drum near each broken pillar
      const da = p.fallenOffsetAngle + (rng() - 0.5) * 1.4;
      const dDist = 2.6 + rng() * 1.6;
      const dx = p.x + Math.cos(da) * dDist;
      const dz = p.z + Math.sin(da) * dDist;
      if (Math.hypot(dx, dz) >= 9.5) {
        const dsc = 0.72 + rng() * 0.55;
        pushAligned(
          drumMats,
          dx,
          dz,
          0.14 * dsc,
          dsc,
          dsc * (0.8 + rng() * 0.5),
          dsc,
          0.1,
          rng() * Math.PI * 2,
          Math.PI * 0.5 - 0.1
        );
      }
    }

    // C) All 6 monumental statues (cracked masonry & plinth debris at feet)
    for (const st of TempleLayout.getMonumentalStatues()) {
      const count = st.onTerrace ? 3 : 5;
      for (let i = 0; i < count; i++) {
        const a = rng() * Math.PI * 2;
        const dist = st.pedestalHalfWidth + 0.45 + rng() * 1.25;
        const bx = st.x + Math.cos(a) * dist;
        const bz = st.z + Math.sin(a) * dist;
        const sc = 0.58 + rng() * 0.65;
        pushAligned(
          i % 2 === 0 ? masonryMats : fragMats,
          bx,
          bz,
          st.onTerrace ? -0.06 : 0.09 * sc,
          sc,
          sc * 0.8,
          sc,
          (rng() - 0.5) * 0.18,
          rng() * Math.PI * 2,
          (rng() - 0.5) * 0.18,
          st.onTerrace ? 4.2 : undefined
        );
      }
    }

    // D) Scattered weathered masonry & shattered column drums along outer coliseum wall toes
    //    (r = 21.8..26.5m on open perimeter sectors, leaving all stairs & routes clear)
    for (let i = 0; i < 42; i++) {
      const deg = 148 + rng() * 244; // 148..392 deg around West, South, East
      const rad = (deg * Math.PI) / 180;
      const dist = 21.6 + rng() * 1.6; // hugs promenade / wall base cleanly
      const bx = Math.cos(rad) * dist;
      const bz = Math.sin(rad) * dist;
      const sc = 0.7 + rng() * 0.9;
      pushAligned(
        i % 3 === 0 ? fragMats : masonryMats,
        bx,
        bz,
        0.12 * sc,
        sc * (0.85 + rng() * 0.45),
        sc * (0.75 + rng() * 0.45),
        sc * (0.85 + rng() * 0.45),
        (rng() - 0.5) * 0.28,
        rng() * Math.PI * 2,
        (rng() - 0.5) * 0.28
      );
    }

    // E) Scattered small broken column drums near North Temple terrace corners & balustrades
    const templeDrumSpots: Array<[number, number, number | undefined]> = [
      [-7.2, 14.2, undefined],
      [7.4, 14.6, undefined],
      [-11.8, 22.8, undefined],
      [11.9, 22.5, undefined],
      [-15.2, 29.8, 4.2],
      [15.0, 29.5, 4.2],
      [10.2, 31.2, 4.2],
      [-10.4, 31.8, 4.2],
    ];
    for (const [dx, dz, ty] of templeDrumSpots) {
      const dsc = 0.8 + rng() * 0.45;
      pushAligned(
        drumMats,
        dx,
        dz,
        ty !== undefined ? -0.28 : 0.14 * dsc,
        dsc,
        dsc * (0.85 + rng() * 0.45),
        dsc,
        0.08,
        rng() * Math.PI * 2,
        Math.PI * 0.5 - 0.08,
        ty
      );
    }

    this.masonryMatrices = new Float32Array(masonryMats);
    this.drumMatrices = new Float32Array(drumMats);
    this.carvedFragMatrices = new Float32Array(fragMats);
  }

  private uploadThinInstances(mesh: Mesh | null, fullBuffer: Float32Array, ratio: number): void {
    if (!mesh || mesh.isDisposed()) return;
    const totalCount = Math.floor(fullBuffer.length / 16);
    if (totalCount <= 0) return;
    const activeCount = Math.max(1, Math.min(totalCount, Math.round(totalCount * ratio)));
    const slice = fullBuffer.subarray(0, activeCount * 16);
    mesh.thinInstanceSetBuffer("matrix", slice, 16, true);
    mesh.thinInstanceRefreshBoundingInfo(true);
  }

  public dispose(): void {
    this.pillarsAshlarMesh = null;
    this.ruinsDarkBaseMesh = null;
    this.smallRuinsCarvedMesh = null;
    this.masonryProto = null;
    this.masonryLod = null;
    this.drumProto = null;
    this.drumLod = null;
    this.carvedFragProto = null;
    this.masonryMatrices = new Float32Array(0);
    this.drumMatrices = new Float32Array(0);
    this.carvedFragMatrices = new Float32Array(0);
  }
}
