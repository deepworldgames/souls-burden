import {
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  Vector3,
  VertexBuffer,
  VertexData,
} from "@babylonjs/core";
import type { GraphicsConfig } from "../rendering/GraphicsSettings";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";
import {
  ARENA_MACRO_TEX_HALF_EXTENT,
  ArenaHeightfield,
} from "./ArenaHeightfield";
import { TempleGeometry } from "./TempleGeometry";
import { ARENA_ARCHITECTURE_METRICS, TempleLayout } from "./TempleLayout";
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

interface PolishLodSpec {
  readonly showCracks: boolean;
  readonly showMoss: boolean;
  readonly showScrub: boolean;
  readonly rubbleRatio: number;
  readonly scrubRatio: number;
}

function getPolishLod(config: GraphicsConfig): PolishLodSpec {
  switch (config.textureQuality) {
    case "low":
      return {
        showCracks: false,
        showMoss: false,
        showScrub: false,
        rubbleRatio: 0.25,
        scrubRatio: 0.0,
      };
    case "medium":
      return {
        showCracks: true,
        showMoss: true,
        showScrub: true,
        rubbleRatio: 0.6,
        scrubRatio: 0.45,
      };
    case "high":
      return {
        showCracks: true,
        showMoss: true,
        showScrub: true,
        rubbleRatio: 0.85,
        scrubRatio: 0.8,
      };
    case "ultra":
    default:
      return {
        showCracks: true,
        showMoss: true,
        showScrub: true,
        rubbleRatio: 1.0,
        scrubRatio: 1.0,
      };
  }
}

/**
 * Module 02B.4 — Architectural Weathering, Environmental Destruction & Ground Integration:
 * 1. Ground-Integration Earthen Rubble Collars (1 merged static mesh):
 *    Conformed soil/rubble transition mounds rooting statues, pillars, sparse covers,
 *    and staircase balustrades seamlessly into the Module 02B.2 terrain.
 * 2. Architectural & Terrain Fracture / Impact Decals (1 merged decal mesh):
 *    Cracks on walls, staircases, platforms, pedestals, and localized impact fractures
 *    around fallen columns/statues/monoliths (leaving the central fighting ring intact).
 * 3. Damp Moss & Lichen Weathering Patches (1 merged decal mesh):
 *    Subtle dark-fantasy moss restricted to shaded temple corners, undercrofts, and footings.
 * 4. Small Rubble Piles & Displaced Stones (1 Thin-Instanced draw call + Distance LOD):
 *    Low-profile (< 0.35m) non-colliding stone clusters nestled at broken bases & stair toes.
 * 5. Sparse Dry Battlefield Scrub Tufts (1 Thin-Instanced alpha-tested crossed-card draw call):
 *    Limited dead grass tufts tucked exclusively into perimeter cracks & rubble seams.
 */
export class EnvironmentalPolish {
  private readonly scene: Scene;
  private readonly materials: TempleMaterials;
  private readonly resources: ResourceTracker;

  private crackDecalsMesh: Mesh | null = null;
  private mossDecalsMesh: Mesh | null = null;

  private rubbleProto: Mesh | null = null;
  private rubbleLod: Mesh | null = null;
  private scrubProto: Mesh | null = null;

  private rubbleMatrices: Float32Array = new Float32Array(0);
  private scrubMatrices: Float32Array = new Float32Array(0);

  constructor(
    scene: Scene,
    materials: TempleMaterials,
    resources: ResourceTracker,
    initialConfig: GraphicsConfig
  ) {
    this.scene = scene;
    this.materials = materials;
    this.resources = resources;

    this.buildGroundIntegrationCollars();
    this.buildWeatheringCracksAndMoss();
    this.buildInstancedPrototypes();
    this.precomputePolishInstances();
    this.applyQualityConfig(initialConfig);
  }

  public getShadowCasters(): Mesh[] {
    return [];
  }

  public getDetailShadowCasters(): Mesh[] {
    const casters: Mesh[] = [];
    if (this.rubbleProto) casters.push(this.rubbleProto);
    return casters;
  }

  public applyQualityConfig(config: GraphicsConfig): void {
    const lod = getPolishLod(config);

    if (this.crackDecalsMesh && !this.crackDecalsMesh.isDisposed()) {
      this.crackDecalsMesh.isVisible = lod.showCracks;
    }
    if (this.mossDecalsMesh && !this.mossDecalsMesh.isDisposed()) {
      this.mossDecalsMesh.isVisible = lod.showMoss;
    }
    if (this.scrubProto && !this.scrubProto.isDisposed()) {
      this.scrubProto.isVisible = lod.showScrub;
    }

    this.uploadThinInstances(this.rubbleProto, this.rubbleMatrices, lod.rubbleRatio);
    this.uploadThinInstances(this.rubbleLod, this.rubbleMatrices, lod.rubbleRatio);
    if (lod.showScrub && lod.scrubRatio > 0) {
      this.uploadThinInstances(this.scrubProto, this.scrubMatrices, lod.scrubRatio);
    }

    Logger.info(
      "EnvironmentalPolish",
      `Applied Module 02B.4 polish LOD (${config.textureQuality}): cracks=${lod.showCracks}, moss=${lod.showMoss}, scrub=${Math.round(lod.scrubRatio * 100)}%, rubble=${Math.round(lod.rubbleRatio * 100)}%`
    );
  }

  // -------------------------------------------------------------------------
  // 1. GROUND-INTEGRATION EARTHEN RUBBLE COLLARS
  // -------------------------------------------------------------------------
  private buildGroundIntegrationCollars(): void {
    const moundSpecs: Array<{
      x: number;
      z: number;
      rx: number;
      rz: number;
      peakH: number;
      yaw: number;
      seed: number;
    }> = [];

    // Grounded soil/rubble transition mounds around all 4 arena-floor Monumental Statues
    for (let i = 0; i < TempleLayout.getMonumentalStatues().length; i++) {
      const st = TempleLayout.getMonumentalStatues()[i];
      if (st.onTerrace) continue;
      moundSpecs.push({
        x: st.x,
        z: st.z,
        rx: st.pedestalHalfWidth * 1.95,
        rz: st.pedestalHalfWidth * 1.95,
        peakH: 0.26,
        yaw: st.yaw,
        seed: 110 + i * 29,
      });
    }

    // Grounded earthen collars around all 6 Ruined Pillars & their fallen drums
    for (let i = 0; i < TempleLayout.getRuinedPillars().length; i++) {
      const p = TempleLayout.getRuinedPillars()[i];
      moundSpecs.push({
        x: p.x,
        z: p.z,
        rx: p.radius * 2.65,
        rz: p.radius * 2.55,
        peakH: 0.24,
        yaw: p.yaw,
        seed: 210 + i * 31,
      });
      if (p.hasFallenDrum) {
        const dist = p.radius * 2.55;
        moundSpecs.push({
          x: p.x + Math.cos(p.fallenOffsetAngle) * dist,
          z: p.z + Math.sin(p.fallenOffsetAngle) * dist,
          rx: 2.0,
          rz: 1.45,
          peakH: 0.16,
          yaw: p.fallenOffsetAngle + 0.4,
          seed: 250 + i * 19,
        });
      }
    }

    // Grounded soil collars under all 8 Sparse Tactical Covers (preserves footprints & routes)
    for (let i = 0; i < TempleLayout.getSparseInternalCover().length; i++) {
      const c = TempleLayout.getSparseInternalCover()[i];
      if (c.kind === "ruinedArchway") {
        // Only mound around the twin piers — keep the 4.4m central walk-through flat!
        const cosY = Math.cos(c.yaw);
        const sinY = Math.sin(c.yaw);
        for (const side of [-1, 1]) {
          moundSpecs.push({
            x: c.x + side * 2.4 * c.scale * cosY,
            z: c.z - side * 2.4 * c.scale * sinY,
            rx: 1.65,
            rz: 1.65,
            peakH: 0.2,
            yaw: c.yaw,
            seed: 310 + i * 17 + side * 5,
          });
        }
      } else if (c.kind === "breachedBarrier") {
        // Mound around left/right barrier wings — keep central 4.4m gap clear!
        for (const side of [-1, 1]) {
          moundSpecs.push({
            x: c.x + side * 4.2 * c.scale,
            z: c.z,
            rx: 2.8,
            rz: 1.55,
            peakH: 0.2,
            yaw: 0,
            seed: 340 + side * 11,
          });
        }
      } else {
        moundSpecs.push({
          x: c.x,
          z: c.z,
          rx: c.kind === "fallenColumn" || c.kind === "ruinedWall" ? 3.6 : 2.9,
          rz: 2.25,
          peakH: 0.22,
          yaw: c.yaw,
          seed: 370 + i * 23,
        });
      }
    }

    // Subtle earthen buildup beside the Grand Central Staircase foot pylons
    for (const side of [-1, 1]) {
      moundSpecs.push({
        x: side * 6.45,
        z: 14.0,
        rx: 2.2,
        rz: 2.1,
        peakH: 0.22,
        yaw: side * 0.25,
        seed: side > 0 ? 411 : 421,
      });
    }

    // Build all conformed mounds directly into one frozen world-space mesh (1 draw call!)
    const positions: number[] = [];
    const uvs: number[] = [];
    const uvs2: number[] = [];
    const indices: number[] = [];

    const sides = 9;
    const tileMeters = 3.2;
    const invExtent = 1 / (2 * ARENA_MACRO_TEX_HALF_EXTENT);
    let baseVert = 0;

    for (const m of moundSpecs) {
      const cosY = Math.cos(m.yaw);
      const sinY = Math.sin(m.yaw);

      const cy = ArenaHeightfield.sampleHeight(m.x, m.z) + m.peakH;
      positions.push(m.x, cy, m.z);
      uvs.push(m.x / tileMeters, m.z / tileMeters);
      uvs2.push(m.x * invExtent + 0.5, m.z * invExtent + 0.5);

      const midStart = baseVert + 1;
      const edgeStart = midStart + sides;

      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const j = 0.85 + 0.3 * (Math.sin(a * 3 + m.seed) * 0.5 + 0.5);
        const lx = Math.cos(a) * m.rx * 0.55 * j;
        const lz = Math.sin(a) * m.rz * 0.55 * j;
        const wx = m.x + lx * cosY - lz * sinY;
        const wz = m.z + lx * sinY + lz * cosY;
        const wy = ArenaHeightfield.sampleHeight(wx, wz) + m.peakH * 0.45;
        positions.push(wx, wy, wz);
        uvs.push(wx / tileMeters, wz / tileMeters);
        uvs2.push(wx * invExtent + 0.5, wz * invExtent + 0.5);
      }

      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const j = 0.84 + 0.32 * (Math.sin(a * 3 + m.seed + 0.6) * 0.5 + 0.5);
        const lx = Math.cos(a) * m.rx * j;
        const lz = Math.sin(a) * m.rz * j;
        const wx = m.x + lx * cosY - lz * sinY;
        const wz = m.z + lx * sinY + lz * cosY;
        // Outer edge tapers gently -0.09m below terrain -> zero seam or floating lip
        const wy = ArenaHeightfield.sampleHeight(wx, wz) - 0.09;
        positions.push(wx, wy, wz);
        uvs.push(wx / tileMeters, wz / tileMeters);
        uvs2.push(wx * invExtent + 0.5, wz * invExtent + 0.5);
      }

      for (let i = 0; i < sides; i++) {
        const next = (i + 1) % sides;
        const m0 = midStart + i;
        const m1 = midStart + next;
        const e0 = edgeStart + i;
        const e1 = edgeStart + next;

        // Verified Babylon LH upward +Y normals
        indices.push(baseVert, m0, m1);
        indices.push(m0, e1, m1);
        indices.push(m0, e0, e1);
      }

      baseVert += 1 + sides * 2;
    }

    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);

    const mesh = new Mesh("sb-polish-ground-collars", this.scene);
    const vdata = new VertexData();
    vdata.positions = positions;
    vdata.indices = indices;
    vdata.normals = normals;
    vdata.uvs = uvs;
    vdata.uvs2 = uvs2;
    vdata.applyToMesh(mesh, false);
    mesh.material = this.materials.rubbleEarthMaterial;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();

    this.resources.trackMesh(mesh);
  }

  // -------------------------------------------------------------------------
  // 2. ARCHITECTURAL & TERRAIN CRACKS / IMPACT SCARS + DAMP MOSS PATCHES
  // -------------------------------------------------------------------------
  private buildWeatheringCracksAndMoss(): void {
    const crackParts: Mesh[] = [];
    const mossParts: Mesh[] = [];

    const m = ARENA_ARCHITECTURE_METRICS;
    const topY = m.templePlatformTopY;

    // A) Localized ground fracture decals beneath heavy impact zones (strictly outside center r < 9.5m)
    const groundImpactCracks: Array<{ x: number; z: number; size: number; yaw: number }> = [
      { x: -12.6, z: 7.4, size: 5.2, yaw: 0.6 }, // Fallen NW column impact
      { x: 17.4, z: -4.2, size: 4.8, yaw: -0.7 }, // Fallen East monoliths impact
      { x: 13.4, z: -13.1, size: 5.4, yaw: -0.9 }, // Fallen SE colossus impact
      { x: -18.4, z: -2.0, size: 4.2, yaw: 0.3 }, // West broken pillar impact
      { x: -18.2, z: 10.6, size: 4.0, yaw: 0.5 }, // Leaning NW pillar crack
      { x: 18.6, z: 9.4, size: 4.2, yaw: -0.4 }, // Broken NE column drum impact
      { x: -18.8, z: -9.4, size: 4.4, yaw: 1.1 }, // Fallen WSW split column
      { x: -8.6, z: -7.2, size: 3.8, yaw: 1.2 }, // Mid-West entablature impact
      { x: 10.4, z: -5.8, size: 3.6, yaw: 0.8 }, // Mid-East stump fracture
      { x: -2.2, z: 14.0, size: 3.8, yaw: 0.15 }, // Grand staircase foot wear
      { x: 2.6, z: 14.1, size: 3.5, yaw: -0.2 }, // Grand staircase foot wear
      { x: 0.0, z: -18.8, size: 4.5, yaw: 0.05 }, // South breached barrier fracture
    ];

    for (let i = 0; i < groundImpactCracks.length; i++) {
      const g = groundImpactCracks[i];
      crackParts.push(this.createConformedGroundDecal(`sb-crack-ground-${i}`, g.x, g.z, g.size, g.yaw));
    }

    // B) Flat architectural fracture decals on North Temple combat terrace & sanctum dais
    const terraceCracks: Array<{ x: number; z: number; size: number; yaw: number; y: number }> = [
      { x: -6.8, z: 26.8, size: 4.4, yaw: 0.35, y: topY + 0.025 },
      { x: 5.4, z: 27.6, size: 4.8, yaw: -0.55, y: topY + 0.025 }, // Beneath sheared East column
      { x: 14.2, z: 27.4, size: 4.2, yaw: 0.8, y: topY + 0.025 }, // Beneath sheared far-East column
      { x: -1.6, z: 31.4, size: 4.0, yaw: 1.1, y: topY + 0.025 },
      { x: 11.8, z: 33.8, size: 4.2, yaw: -0.9, y: topY + 0.025 },
      { x: 0.4, z: 34.8, size: 3.8, yaw: 0.25, y: topY + 0.285 }, // Sanctum dais crack
    ];

    for (let i = 0; i < terraceCracks.length; i++) {
      const tc = terraceCracks[i];
      crackParts.push(this.createFlatDecalQuad(`sb-crack-terrace-${i}`, tc.x, tc.y, tc.z, tc.size, tc.yaw));
    }

    // C) Eroded step-wear crack decals on Grand Central Staircase & West/East Flanking Staircases
    for (const st of TempleLayout.getStaircases()) {
      const run = st.endZ - st.startZ;
      const rise = st.endY - st.startY;
      const pitch = -Math.atan2(rise, run);
      const sampleFracs = st.id === "stair-grand-center" ? [0.25, 0.58, 0.82] : [0.42, 0.78];

      for (let si = 0; si < sampleFracs.length; si++) {
        const f = sampleFracs[si];
        const sx = st.centerX + (si % 2 === 0 ? -st.width * 0.18 : st.width * 0.2);
        const sz = st.startZ + run * f;
        const sy = st.startY + rise * f + 0.09;
        const q = this.createFlatDecalQuad(
          `sb-crack-${st.id}-${si}`,
          sx,
          sy,
          sz,
          st.id === "stair-grand-center" ? 3.2 : 2.3,
          si * 0.9
        );
        q.rotation.x = pitch;
        crackParts.push(q);
      }
    }

    // D) Vertical wall cracks & impact scars on North Temple rear sanctuary wall & perimeter walls
    const rearWallCracks: Array<{ x: number; y: number; w: number; h: number; roll: number }> = [
      { x: -11.4, y: 10.6, w: 4.2, h: 5.2, roll: 0.15 },
      { x: -3.2, y: 14.8, w: 4.8, h: 5.8, roll: -0.2 },
      { x: 4.6, y: 11.4, w: 4.4, h: 5.0, roll: 0.35 },
      { x: 12.4, y: 9.8, w: 3.8, h: 4.6, roll: -0.18 },
    ];
    for (let i = 0; i < rearWallCracks.length; i++) {
      const rw = rearWallCracks[i];
      const dec = this.createVerticalDecalQuad(`sb-crack-rear-${i}`, rw.w, rw.h);
      dec.position.set(rw.x, rw.y, m.templeRearWallZ - 1.84);
      dec.rotation.z = rw.roll;
      crackParts.push(dec);
    }

    // Perimeter inner wall weathering scars (every 3rd segment for organic variety)
    const perimSegs = TempleLayout.getPerimeterSegments();
    for (let i = 0; i < perimSegs.length; i += 3) {
      const seg = perimSegs[i];
      const radOutX = Math.sin(seg.yaw);
      const radOutZ = Math.cos(seg.yaw);
      const innerDist = seg.thickness * 0.5 + 0.05;
      const dec = this.createVerticalDecalQuad(`sb-crack-perim-${i}`, 3.8, 4.4);
      dec.position.set(
        seg.centerX - radOutX * innerDist,
        3.6 + (i % 2) * 1.4,
        seg.centerZ - radOutZ * innerDist
      );
      dec.rotation.set(0, seg.yaw, (i % 3 - 1) * 0.25);
      crackParts.push(dec);
    }

    // Cracks on West/East Promenades & South Overlook Dais decks
    for (const prom of TempleLayout.getElevatedPromenades()) {
      const midR = (prom.innerRadius + prom.outerRadius) * 0.5 - 0.3;
      const count = prom.id === "dais-south-overlook" ? 2 : 3;
      for (let i = 0; i < count; i++) {
        const frac = (i + 0.5) / count;
        const deg = prom.startDeg + (prom.endDeg - prom.startDeg) * frac;
        const rad = (deg * Math.PI) / 180;
        crackParts.push(
          this.createFlatDecalQuad(
            `sb-crack-${prom.id}-${i}`,
            Math.cos(rad) * midR,
            prom.topY + 0.025,
            Math.sin(rad) * midR,
            3.1,
            rad
          )
        );
      }
    }

    // E) Subtle Damp Medieval Moss & Lichen Weathering (strictly shaded corners, footings & undercrofts)
    //    1. North Temple shaded terrace edges & column footings
    const terraceMoss: Array<{ x: number; z: number; size: number; yaw: number }> = [
      { x: -16.0, z: 36.2, size: 4.2, yaw: 0.4 },
      { x: 16.0, z: 36.0, size: 4.0, yaw: -0.6 },
      { x: -15.4, z: 27.6, size: 3.4, yaw: 0.9 },
      { x: 15.2, z: 27.4, size: 3.2, yaw: -0.8 },
      { x: -6.4, z: 34.6, size: 3.5, yaw: 1.2 },
      { x: 6.4, z: 34.6, size: 3.5, yaw: -1.1 },
    ];
    for (let i = 0; i < terraceMoss.length; i++) {
      const tm = terraceMoss[i];
      mossParts.push(
        this.createFlatDecalQuad(`sb-moss-terrace-${i}`, tm.x, topY + 0.028, tm.z, tm.size, tm.yaw)
      );
    }

    //    2. Shaded ground moss tucked tightly against statue pedestals, promenade bases & perimeter wall toes
    for (let i = 0; i < TempleLayout.getMonumentalStatues().length; i++) {
      const st = TempleLayout.getMonumentalStatues()[i];
      if (st.onTerrace) continue;
      mossParts.push(
        this.createConformedGroundDecal(
          `sb-moss-statue-${i}`,
          st.x + Math.cos(st.yaw) * 1.4,
          st.z + Math.sin(st.yaw) * 1.4,
          3.4,
          st.yaw + 0.5
        )
      );
    }

    for (let i = 1; i < perimSegs.length; i += 2) {
      const seg = perimSegs[i];
      const radOutX = Math.sin(seg.yaw);
      const radOutZ = Math.cos(seg.yaw);
      const mx = seg.centerX - radOutX * (seg.thickness * 0.5 + 1.45);
      const mz = seg.centerZ - radOutZ * (seg.thickness * 0.5 + 1.45);
      mossParts.push(
        this.createConformedGroundDecal(`sb-moss-perim-floor-${i}`, mx, mz, 3.8, seg.yaw)
      );

      // Damp vertical moss creeping up lower perimeter footing
      const wallMoss = this.createVerticalDecalQuad(`sb-moss-perim-wall-${i}`, 3.6, 2.4);
      wallMoss.position.set(
        seg.centerX - radOutX * (seg.thickness * 0.5 + 0.06),
        1.15,
        seg.centerZ - radOutZ * (seg.thickness * 0.5 + 0.06)
      );
      wallMoss.rotation.y = seg.yaw;
      mossParts.push(wallMoss);
    }

    const mergedCracks = TempleGeometry.mergeStaticGroup(
      "sb-polish-weathering-cracks-merged",
      crackParts,
      this.materials.weatheringCrackMaterial,
      true
    );
    if (mergedCracks) this.crackDecalsMesh = this.resources.trackMesh(mergedCracks);

    const mergedMoss = TempleGeometry.mergeStaticGroup(
      "sb-polish-moss-patches-merged",
      mossParts,
      this.materials.mossPatchMaterial,
      true
    );
    if (mergedMoss) this.mossDecalsMesh = this.resources.trackMesh(mergedMoss);
  }

  private createConformedGroundDecal(
    name: string,
    cx: number,
    cz: number,
    size: number,
    yaw: number
  ): Mesh {
    const subs = 3;
    const half = size * 0.5;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let rz = 0; rz <= subs; rz++) {
      const vz = rz / subs;
      const lz = (vz - 0.5) * size;
      for (let rx = 0; rx <= subs; rx++) {
        const vx = rx / subs;
        const lx = (vx - 0.5) * size;

        const wx = cx + lx * cosY - lz * sinY;
        const wz = cz + lx * sinY + lz * cosY;
        const wy = ArenaHeightfield.sampleHeight(wx, wz) + 0.03;

        positions.push(wx, wy, wz);
        uvs.push(vx, vz);
      }
    }

    const stride = subs + 1;
    for (let rz = 0; rz < subs; rz++) {
      for (let rx = 0; rx < subs; rx++) {
        const p00 = rz * stride + rx;
        const p10 = p00 + 1;
        const p01 = p00 + stride;
        const p11 = p01 + 1;
        // Verified LH +Y normal
        indices.push(p00, p10, p11);
        indices.push(p00, p11, p01);
      }
    }

    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const mesh = new Mesh(name, this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    vd.uvs = uvs;
    vd.applyToMesh(mesh, false);
    void half;
    return mesh;
  }

  private createFlatDecalQuad(
    name: string,
    cx: number,
    cy: number,
    cz: number,
    size: number,
    yaw: number
  ): Mesh {
    const h = size * 0.5;
    const positions = [
      -h, 0, -h,
      h, 0, -h,
      h, 0, h,
      -h, 0, h,
    ];
    const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
    const indices = [0, 1, 2, 0, 2, 3];
    const normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];

    const mesh = new Mesh(name, this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    vd.uvs = uvs;
    vd.applyToMesh(mesh, false);
    mesh.position.set(cx, cy, cz);
    mesh.rotation.y = yaw;
    return mesh;
  }

  private createVerticalDecalQuad(name: string, width: number, height: number): Mesh {
    const hw = width * 0.5;
    const hh = height * 0.5;
    // Verified LH -Z outward normal (faces South / inward toward arena when yaw matches wall segment)
    const positions = [
      -hw, -hh, 0,
      hw, -hh, 0,
      hw, hh, 0,
      -hw, hh, 0,
    ];
    const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
    const indices = [0, 1, 2, 0, 2, 3];
    const normals = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];

    const mesh = new Mesh(name, this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    vd.uvs = uvs;
    vd.applyToMesh(mesh, false);
    return mesh;
  }

  // -------------------------------------------------------------------------
  // 3. THIN-INSTANCED RUBBLE CLUSTERS (WITH LOD) & DRY SCRUB VEGETATION
  // -------------------------------------------------------------------------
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
    // A) Low-profile angular stone rubble pile prototype + distance LOD
    const rubble = MeshBuilder.CreateIcoSphere(
      "sb-proto-polish-rubble",
      { radius: 0.38, subdivisions: 1, flat: true, updatable: true },
      this.scene
    );
    this.sculptRubbleShard(rubble, 913);
    rubble.material = this.materials.templeDarkStone;
    rubble.receiveShadows = true;
    rubble.isPickable = false;
    this.ensureNeutralUV2(rubble);

    const rubbleLow = TempleGeometry.createWorldUVBox(
      "sb-proto-polish-rubble-lod1",
      0.66,
      0.34,
      0.52,
      this.scene,
      { tileMeters: 2.2 }
    );
    rubbleLow.material = this.materials.templeDarkStone;
    rubbleLow.isVisible = false;
    rubbleLow.isPickable = false;
    this.ensureNeutralUV2(rubbleLow);
    rubble.addLODLevel(54, rubbleLow);

    this.rubbleProto = this.resources.trackMesh(rubble);
    this.rubbleLod = this.resources.trackMesh(rubbleLow);

    // B) Crossed alpha-tested dry battlefield scrub grass tuft (2 crossed quads = 4 triangles)
    const scrub = this.createCrossedScrubTuftMesh("sb-proto-polish-scrub");
    scrub.material = this.materials.scrubFoliageMaterial;
    scrub.receiveShadows = true;
    scrub.isPickable = false;
    this.ensureNeutralUV2(scrub);
    this.scrubProto = this.resources.trackMesh(scrub);
  }

  private sculptRubbleShard(mesh: Mesh, seed: number): void {
    const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
    const idx = mesh.getIndices();
    if (!pos || !idx) return;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i];
      const y = pos[i + 1];
      const z = pos[i + 2];
      const n = Math.sin(x * 4.3 + y * 3.1 + seed) * Math.cos(z * 4.7 - x * 2.1);
      const s = 1.0 + n * 0.28;
      pos[i] = x * s * 1.25;
      pos[i + 1] = y * s * (y < 0 ? 0.5 : 0.68);
      pos[i + 2] = z * s * 0.92;
    }
    const norms: number[] = [];
    VertexData.ComputeNormals(pos, idx, norms);
    mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
    mesh.updateVerticesData(VertexBuffer.NormalKind, norms);
  }

  private createCrossedScrubTuftMesh(name: string): Mesh {
    const hw = 0.42;
    const h = 0.62;
    const d = hw * 0.7071;

    // Two crossed vertical quads rooted at y = -0.04m (slightly buried so never floating!)
    const positions = [
      // Card A (diagonal 1)
      -d, -0.04, -d,
      d, -0.04, d,
      d, h, d,
      -d, h, -d,
      // Card B (diagonal 2)
      -d, -0.04, d,
      d, -0.04, -d,
      d, h, -d,
      -d, h, d,
    ];
    const uvs = [
      0, 0, 1, 0, 1, 1, 0, 1,
      0, 0, 1, 0, 1, 1, 0, 1,
    ];
    const indices = [
      0, 1, 2, 0, 2, 3,
      4, 5, 6, 4, 6, 7,
    ];
    // Upward-biased foliage normals receive soft sky/sun light uniformly from all angles
    const normals = [
      0, 0.92, 0.38, 0, 0.92, 0.38, 0, 0.92, 0.38, 0, 0.92, 0.38,
      0.38, 0.92, 0, 0.38, 0.92, 0, 0.38, 0.92, 0, 0.38, 0.92, 0,
    ];

    const mesh = new Mesh(name, this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    vd.uvs = uvs;
    vd.applyToMesh(mesh, false);
    return mesh;
  }

  private precomputePolishInstances(): void {
    const rng = createSeededRng(20260240);
    const up = Vector3.Up();
    const normal = new Vector3();
    const tiltAxis = new Vector3();
    const tiltQuat = new Quaternion();
    const rotQuat = new Quaternion();
    const finalQuat = new Quaternion();
    const scaleVec = new Vector3();
    const posVec = new Vector3();
    const mat = new Matrix();

    const pushMatrix = (
      target: number[],
      x: number,
      z: number,
      embed: number,
      sx: number,
      sy: number,
      sz: number,
      yaw: number,
      slopeInfluence: number,
      customY?: number
    ) => {
      const y = (customY ?? ArenaHeightfield.sampleHeight(x, z)) - embed;
      if (customY === undefined && slopeInfluence > 0) {
        ArenaHeightfield.sampleNormalToRef(x, z, normal);
        const dot = Math.max(-1, Math.min(1, Vector3.Dot(up, normal)));
        const ang = Math.acos(dot) * slopeInfluence;
        Vector3.CrossToRef(up, normal, tiltAxis);
        if (tiltAxis.lengthSquared() > 1e-5 && ang > 1e-4) {
          tiltAxis.normalize();
          Quaternion.RotationAxisToRef(tiltAxis, ang, tiltQuat);
        } else {
          tiltQuat.set(0, 0, 0, 1);
        }
      } else {
        tiltQuat.set(0, 0, 0, 1);
      }
      Quaternion.RotationAxisToRef(up, yaw, rotQuat);
      tiltQuat.multiplyToRef(rotQuat, finalQuat);
      scaleVec.set(sx, sy, sz);
      posVec.set(x, y, z);
      Matrix.ComposeToRef(scaleVec, finalQuat, posVec, mat);
      for (let k = 0; k < 16; k++) target.push(mat.m[k]);
    };

    const rubbleMats: number[] = [];
    const scrubMats: number[] = [];

    // 1. Small rubble clusters & scarce dry grass tufts nestled tightly against the 8 sparse covers
    for (const cov of TempleLayout.getSparseInternalCover()) {
      for (let i = 0; i < 6; i++) {
        const a = rng() * Math.PI * 2;
        const dist = 1.6 + rng() * 1.9;
        const rx = cov.x + Math.cos(a) * dist;
        const rz = cov.z + Math.sin(a) * dist;
        if (Math.hypot(rx, rz) < 9.5) continue;
        const sc = 0.55 + rng() * 0.72;
        pushMatrix(rubbleMats, rx, rz, 0.1 * sc, sc * (0.9 + rng() * 0.4), sc * (0.65 + rng() * 0.35), sc, rng() * Math.PI * 2, 0.85);
      }

      // 2 sparse dry scrub tufts tucked right into the cover base seams
      for (let t = 0; t < 2; t++) {
        const a = rng() * Math.PI * 2;
        const dist = 1.55 + rng() * 1.1;
        const sx = cov.x + Math.cos(a) * dist;
        const sz = cov.z + Math.sin(a) * dist;
        if (Math.hypot(sx, sz) < 10.2) continue;
        const sc = 0.72 + rng() * 0.48;
        pushMatrix(scrubMats, sx, sz, 0.02, sc, sc * (0.8 + rng() * 0.45), sc, rng() * Math.PI * 2, 0.3);
      }
    }

    // 2. Small rubble piles & scarce dry grass tufts around the 6 ruined pillars & 6 statues
    for (const p of TempleLayout.getRuinedPillars()) {
      for (let i = 0; i < 5; i++) {
        const a = rng() * Math.PI * 2;
        const dist = p.radius * 1.25 + rng() * 1.65;
        const rx = p.x + Math.cos(a) * dist;
        const rz = p.z + Math.sin(a) * dist;
        if (Math.hypot(rx, rz) < 9.5) continue;
        const sc = 0.5 + rng() * 0.7;
        pushMatrix(rubbleMats, rx, rz, 0.1 * sc, sc * 1.15, sc * 0.7, sc, rng() * Math.PI * 2, 0.85);
      }

      for (let t = 0; t < 2; t++) {
        const a = rng() * Math.PI * 2;
        const dist = p.radius * 1.35 + rng() * 0.85;
        const sc = 0.68 + rng() * 0.45;
        pushMatrix(scrubMats, p.x + Math.cos(a) * dist, p.z + Math.sin(a) * dist, 0.02, sc, sc, sc, rng() * Math.PI * 2, 0.3);
      }
    }

    for (const st of TempleLayout.getMonumentalStatues()) {
      const count = st.onTerrace ? 3 : 5;
      for (let i = 0; i < count; i++) {
        const a = rng() * Math.PI * 2;
        const dist = st.pedestalHalfWidth + 0.35 + rng() * 1.1;
        const sc = 0.48 + rng() * 0.58;
        pushMatrix(
          rubbleMats,
          st.x + Math.cos(a) * dist,
          st.z + Math.sin(a) * dist,
          st.onTerrace ? -0.08 : 0.09 * sc,
          sc,
          sc * 0.65,
          sc,
          rng() * Math.PI * 2,
          st.onTerrace ? 0 : 0.8,
          st.onTerrace ? 4.2 : undefined
        );
      }

      if (!st.onTerrace) {
        for (let t = 0; t < 2; t++) {
          const a = rng() * Math.PI * 2;
          const dist = st.pedestalHalfWidth + 0.45 + rng() * 0.75;
          const sc = 0.75 + rng() * 0.42;
          pushMatrix(scrubMats, st.x + Math.cos(a) * dist, st.z + Math.sin(a) * dist, 0.02, sc, sc, sc, rng() * Math.PI * 2, 0.3);
        }
      }
    }

    // 3. Displaced stone rubble & very limited scrub along perimeter wall toes & stair flanks
    for (let i = 0; i < 44; i++) {
      const deg = 142 + rng() * 256; // West, South, East perimeter
      const rad = (deg * Math.PI) / 180;
      // Tuck tightly against promenade/wall edge (r = 22.1..23.3m)
      const dist = 22.0 + rng() * 1.25;
      const rx = Math.cos(rad) * dist;
      const rz = Math.sin(rad) * dist;
      const sc = 0.55 + rng() * 0.78;
      pushMatrix(rubbleMats, rx, rz, 0.1 * sc, sc * 1.15, sc * 0.72, sc, rng() * Math.PI * 2, 0.85);

      if (i % 2 === 0) {
        const gsc = 0.72 + rng() * 0.5;
        pushMatrix(
          scrubMats,
          rx + (rng() - 0.5) * 0.7,
          rz + (rng() - 0.5) * 0.7,
          0.02,
          gsc,
          gsc * (0.85 + rng() * 0.4),
          gsc,
          rng() * Math.PI * 2,
          0.25
        );
      }
    }

    // 4. Subtle rubble & dry scrub beside North Temple grand staircase balustrades
    for (const side of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const bx = side * (6.65 + rng() * 1.1);
        const bz = 14.2 + k * 2.2 + (rng() - 0.5) * 0.6;
        const sc = 0.52 + rng() * 0.58;
        pushMatrix(rubbleMats, bx, bz, 0.09 * sc, sc, sc * 0.65, sc, rng() * Math.PI * 2, 0.8);
        if (k % 2 === 0) {
          const gsc = 0.72 + rng() * 0.42;
          pushMatrix(scrubMats, bx + side * 0.45, bz, 0.02, gsc, gsc, gsc, rng() * Math.PI * 2, 0.25);
        }
      }
    }

    this.rubbleMatrices = new Float32Array(rubbleMats);
    this.scrubMatrices = new Float32Array(scrubMats);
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
    this.crackDecalsMesh = null;
    this.mossDecalsMesh = null;
    this.rubbleProto = null;
    this.rubbleLod = null;
    this.scrubProto = null;
    this.rubbleMatrices = new Float32Array(0);
    this.scrubMatrices = new Float32Array(0);
  }
}
