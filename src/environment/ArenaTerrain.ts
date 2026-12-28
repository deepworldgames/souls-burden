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
import type { PhysicsManager } from "../physics/PhysicsManager";
import type { GraphicsConfig } from "../rendering/GraphicsSettings";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";
import {
  ARENA_BERM_OUTER_RADIUS,
  ARENA_MACRO_TEX_HALF_EXTENT,
  ARENA_PLAYABLE_RADIUS,
  ARENA_TERRAIN_RADIUS,
  ArenaHeightfield,
} from "./ArenaHeightfield";
import type { ArenaMaterials } from "./ArenaMaterials";

interface TerrainLodSpec {
  readonly angularSegments: number;
  readonly innerRings: number;
  readonly outerRings: number;
  readonly showOuterFlagstones: boolean;
  readonly rockRatio: number;
  readonly pebbleRatio: number;
}

function getLodSpec(config: GraphicsConfig): TerrainLodSpec {
  switch (config.textureQuality) {
    case "low":
      return {
        angularSegments: 48,
        innerRings: 22,
        outerRings: 8,
        showOuterFlagstones: false,
        rockRatio: 0.45,
        pebbleRatio: 0.3,
      };
    case "medium":
      return {
        angularSegments: 72,
        innerRings: 32,
        outerRings: 12,
        showOuterFlagstones: true,
        rockRatio: 0.7,
        pebbleRatio: 0.6,
      };
    case "high":
      return {
        angularSegments: 96,
        innerRings: 42,
        outerRings: 14,
        showOuterFlagstones: true,
        rockRatio: 0.9,
        pebbleRatio: 0.85,
      };
    case "ultra":
    default:
      return {
        angularSegments: 128,
        innerRings: 52,
        outerRings: 18,
        showOuterFlagstones: true,
        rockRatio: 1.0,
        pebbleRatio: 1.0,
      };
  }
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Constructs the layered circular PvP coliseum arena terrain:
 * 1. Custom concentric radial inner terrain mesh (0..54m) with planar UV0 + world-planar UV2 cloud shadows
 * 2. Distant outer wasteland skirt (53.2..135m) with harmonized weathered rock PBR + UV2 cloud shadows
 * 3. Terrain-conforming merged embedded flagstones (vertex-conformed to ArenaHeightfield with
 *    world-planar UV0 & UV2 -> zero abrupt texture seams, zero floating corners, zero z-fighting)
 * 4. GPU-instanced weathered rock outcrops (with distance mesh LOD), cobbles & gravel stones
 */
export class ArenaTerrain {
  private readonly scene: Scene;
  private readonly materials: ArenaMaterials;
  private readonly resources: ResourceTracker;
  private readonly physics: PhysicsManager;

  private innerTerrainMesh: Mesh | null = null;
  private outerSkirtMesh: Mesh | null = null;
  private outerFlagstonesMesh: Mesh | null = null;
  private boulderProto: Mesh | null = null;
  private boulderLodLow: Mesh | null = null;
  private cobbleProto: Mesh | null = null;
  private gravelStoneProto: Mesh | null = null;

  private boulderMatrices: Float32Array = new Float32Array(0);
  private cobbleMatrices: Float32Array = new Float32Array(0);
  private gravelMatrices: Float32Array = new Float32Array(0);

  private currentQualityKey = "";

  constructor(
    scene: Scene,
    materials: ArenaMaterials,
    resources: ResourceTracker,
    physics: PhysicsManager,
    initialConfig: GraphicsConfig
  ) {
    this.scene = scene;
    this.materials = materials;
    this.resources = resources;
    this.physics = physics;

    this.buildTerrainConformingFlagstones();
    this.buildInstancedPrototypes();
    this.precomputePlacementMatrices();
    this.setupPhysicsColliders();
    this.applyQualityConfig(initialConfig);
  }

  public getShadowCasters(): Mesh[] {
    // Flush 2.4cm embedded flagstones are excluded from shadow casting to avoid
    // grazing shadow acne and save 2 shadow-map draw calls per frame.
    const casters: Mesh[] = [];
    if (this.boulderProto) casters.push(this.boulderProto);
    return casters;
  }

  public getDetailShadowCasters(): Mesh[] {
    const casters: Mesh[] = [];
    if (this.cobbleProto) casters.push(this.cobbleProto);
    return casters;
  }

  public applyQualityConfig(config: GraphicsConfig): void {
    const key = `${config.textureQuality}`;
    if (key === this.currentQualityKey && this.innerTerrainMesh) {
      return;
    }
    this.currentQualityKey = key;

    const lod = getLodSpec(config);
    this.rebuildTerrainGeometry(lod);
    if (this.outerFlagstonesMesh && !this.outerFlagstonesMesh.isDisposed()) {
      this.outerFlagstonesMesh.isVisible = lod.showOuterFlagstones;
    }
    this.applyInstancedDensities(lod);

    Logger.info(
      "ArenaTerrain",
      `Applied terrain LOD (${config.textureQuality}): rings=${lod.innerRings}+${lod.outerRings}, segs=${lod.angularSegments}`
    );
  }

  private rebuildTerrainGeometry(lod: TerrainLodSpec): void {
    if (this.innerTerrainMesh) {
      this.resources.untrackAndDisposeMesh(this.innerTerrainMesh, false);
      this.innerTerrainMesh = null;
    }
    if (this.outerSkirtMesh) {
      this.resources.untrackAndDisposeMesh(this.outerSkirtMesh, false);
      this.outerSkirtMesh = null;
    }

    const inner = this.buildConcentricDiscMesh(
      "sb-arena-ground-inner",
      0,
      ARENA_MACRO_TEX_HALF_EXTENT,
      lod.innerRings,
      lod.angularSegments,
      true
    );
    inner.material = this.materials.terrainMaterial;
    inner.receiveShadows = true;
    inner.isPickable = false;
    this.innerTerrainMesh = this.resources.trackMesh(inner);

    const outer = this.buildConcentricDiscMesh(
      "sb-arena-ground-outer",
      ARENA_MACRO_TEX_HALF_EXTENT - 0.8,
      ARENA_TERRAIN_RADIUS,
      lod.outerRings,
      Math.max(32, Math.floor(lod.angularSegments * 0.65)),
      false
    );
    outer.material = this.materials.outerSkirtMaterial;
    outer.receiveShadows = false;
    outer.isPickable = false;
    this.outerSkirtMesh = this.resources.trackMesh(outer);
  }

  private buildConcentricDiscMesh(
    name: string,
    innerRadius: number,
    outerRadius: number,
    rings: number,
    segments: number,
    useMacroPlanarUV: boolean
  ): Mesh {
    const positions: number[] = [];
    const uvs: number[] = [];
    const uvs2: number[] = [];
    const indices: number[] = [];

    const hasCenterVertex = innerRadius <= 0.001;
    let ringStartIndex = 0;

    if (hasCenterVertex) {
      const cy = ArenaHeightfield.sampleHeight(0, 0);
      positions.push(0, cy, 0);
      uvs.push(0.5, 0.5);
      uvs2.push(0.5, 0.5);
      ringStartIndex = 1;
    }

    const totalRings = hasCenterVertex ? rings : rings + 1;
    const invExtent = 1 / (2 * ARENA_MACRO_TEX_HALF_EXTENT);

    for (let rIdx = 0; rIdx < totalRings; rIdx++) {
      const t = hasCenterVertex ? (rIdx + 1) / rings : rIdx / rings;
      const shapedT = hasCenterVertex ? Math.pow(t, 1.12) : t * t * 0.35 + t * 0.65;
      const radius = innerRadius + (outerRadius - innerRadius) * shapedT;

      for (let s = 0; s <= segments; s++) {
        const theta = (s / segments) * Math.PI * 2;
        const x = Math.cos(theta) * radius;
        const z = Math.sin(theta) * radius;
        const y = ArenaHeightfield.sampleHeight(x, z);

        positions.push(x, y, z);

        const worldU = x * invExtent + 0.5;
        const worldV = z * invExtent + 0.5;
        uvs2.push(worldU, worldV);

        if (useMacroPlanarUV) {
          uvs.push(worldU, worldV);
        } else {
          uvs.push(x * 0.025, z * 0.025);
        }
      }
    }

    const stride = segments + 1;

    if (hasCenterVertex) {
      for (let s = 0; s < segments; s++) {
        indices.push(0, ringStartIndex + s, ringStartIndex + s + 1);
      }
    }

    for (let rIdx = 0; rIdx < totalRings - 1; rIdx++) {
      const rowA = ringStartIndex + rIdx * stride;
      const rowB = ringStartIndex + (rIdx + 1) * stride;
      for (let s = 0; s < segments; s++) {
        const a = rowA + s;
        const b = rowA + s + 1;
        const c = rowB + s;
        const d = rowB + s + 1;
        indices.push(a, d, b);
        indices.push(a, c, d);
      }
    }

    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);

    const mesh = new Mesh(name, this.scene);
    const vdata = new VertexData();
    vdata.positions = positions;
    vdata.indices = indices;
    vdata.normals = normals;
    vdata.uvs = uvs;
    vdata.uvs2 = uvs2;
    vdata.applyToMesh(mesh, false);
    mesh.freezeWorldMatrix();
    return mesh;
  }

  /**
   * Builds terrain-conforming beveled flagstone slabs directly in world space.
   * Every vertex hugs `ArenaHeightfield.sampleHeight(wx, wz)` with a chamfered
   * top (`+0.032m`) and buried skirt (`-0.14m`) + world-planar UV0 & UV2,
   * eliminating grazing intersection seams and lighting mismatches at the center.
   */
  private buildTerrainConformingFlagstones(): void {
    const rng = createSeededRng(20260201);
    const coreSpecs: Array<{ x: number; z: number; rx: number; rz: number; yaw: number; proud: number; seed: number }> = [];
    const outerSpecs: Array<{ x: number; z: number; rx: number; rz: number; yaw: number; proud: number; seed: number }> = [];

    // 1. Subtle weathered broken stone slabs scattered organically around the central combat ring
    //    (spaced naturally so arena sand/earth weaves between them — no artificial solid disc edge!)
    const innerRingCount = 12;
    for (let i = 0; i < innerRingCount; i++) {
      if (rng() < 0.22) continue;
      const a = (i / innerRingCount) * Math.PI * 2 + (rng() - 0.5) * 0.22;
      const rad = 4.2 + (rng() - 0.5) * 1.6;
      coreSpecs.push({
        x: Math.cos(a) * rad,
        z: Math.sin(a) * rad,
        rx: 0.72 + rng() * 0.36,
        rz: 0.58 + rng() * 0.32,
        yaw: -a + (rng() - 0.5) * 0.4,
        proud: 0.024 + rng() * 0.018,
        seed: i * 17 + 3,
      });
    }

    // Center weathered sunken slabs (non-overlapping, distinct stone blocks)
    coreSpecs.push(
      { x: 0.15, z: -0.1, rx: 1.15, rz: 0.95, yaw: 0.42, proud: 0.032, seed: 71 },
      { x: 1.85, z: 1.05, rx: 0.82, rz: 0.68, yaw: 1.25, proud: 0.026, seed: 83 },
      { x: -1.75, z: -1.15, rx: 0.86, rz: 0.72, yaw: 2.48, proud: 0.028, seed: 97 },
      { x: -1.25, z: 1.72, rx: 0.74, rz: 0.62, yaw: 0.85, proud: 0.024, seed: 109 }
    );

    // 2. Outer combat perimeter & scattered half-buried weathered slabs
    const outerSlabCount = 30;
    for (let i = 0; i < outerSlabCount; i++) {
      if (rng() < 0.28) continue;
      const a = (i / outerSlabCount) * Math.PI * 2 + (rng() - 0.5) * 0.12;
      const rad = 21.8 + rng() * 3.0;
      outerSpecs.push({
        x: Math.cos(a) * rad,
        z: Math.sin(a) * rad,
        rx: 0.78 + rng() * 0.45,
        rz: 0.62 + rng() * 0.38,
        yaw: -a + (rng() - 0.5) * 0.35,
        proud: 0.024 + rng() * 0.02,
        seed: 200 + i * 19,
      });
    }

    for (let i = 0; i < 38; i++) {
      const a = rng() * Math.PI * 2;
      const rad = 7.8 + rng() * 14.5;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      const weights = ArenaHeightfield.sampleMaterialWeights(x, z);
      if (weights.stone < 0.22 && rng() > 0.3) continue;
      outerSpecs.push({
        x,
        z,
        rx: 0.55 + rng() * 0.52,
        rz: 0.48 + rng() * 0.44,
        yaw: rng() * Math.PI * 2,
        proud: 0.02 + rng() * 0.02,
        seed: 400 + i * 23,
      });
    }

    const coreMesh = this.createMergedFlagstoneMesh("sb-arena-flagstones-core", coreSpecs);
    if (coreMesh) {
      this.resources.trackMesh(coreMesh);
    }

    const outerMesh = this.createMergedFlagstoneMesh("sb-arena-flagstones-outer", outerSpecs);
    if (outerMesh) {
      this.outerFlagstonesMesh = this.resources.trackMesh(outerMesh);
    }
  }

  private createMergedFlagstoneMesh(
    name: string,
    specs: ReadonlyArray<{ x: number; z: number; rx: number; rz: number; yaw: number; proud: number; seed: number }>
  ): Mesh | null {
    if (specs.length === 0) return null;

    const positions: number[] = [];
    const uvs: number[] = [];
    const uvs2: number[] = [];
    const indices: number[] = [];

    const invExtent = 1 / (2 * ARENA_MACRO_TEX_HALF_EXTENT);
    const tileMeters = 3.6;
    const sides = 7;

    let baseVert = 0;

    for (const s of specs) {
      const cosY = Math.cos(s.yaw);
      const sinY = Math.sin(s.yaw);

      // Center top vertex conforms to heightfield + proud crown
      const cy = ArenaHeightfield.sampleHeight(s.x, s.z) + s.proud + 0.008;
      positions.push(s.x, cy, s.z);
      uvs.push(s.x / tileMeters, s.z / tileMeters);
      uvs2.push(s.x * invExtent + 0.5, s.z * invExtent + 0.5);

      const topRingStart = baseVert + 1;
      const skirtRingStart = topRingStart + sides;

      for (let i = 0; i < sides; i++) {
        const ang = (i / sides) * Math.PI * 2;
        const jitter = 0.86 + 0.28 * (Math.sin(ang * 3 + s.seed) * 0.5 + 0.5);
        const lx = Math.cos(ang) * s.rx * jitter;
        const lz = Math.sin(ang) * s.rz * jitter;

        // Top chamfered rim vertex
        const tx = s.x + lx * cosY - lz * sinY;
        const tz = s.z + lx * sinY + lz * cosY;
        const ty = ArenaHeightfield.sampleHeight(tx, tz) + s.proud * 0.72;
        positions.push(tx, ty, tz);
        uvs.push(tx / tileMeters, tz / tileMeters);
        uvs2.push(tx * invExtent + 0.5, tz * invExtent + 0.5);
      }

      for (let i = 0; i < sides; i++) {
        const ang = (i / sides) * Math.PI * 2;
        const jitter = 0.86 + 0.28 * (Math.sin(ang * 3 + s.seed) * 0.5 + 0.5);
        // Slightly flared buried skirt anchors -0.14m below terrain surface
        const lx = Math.cos(ang) * s.rx * jitter * 1.14;
        const lz = Math.sin(ang) * s.rz * jitter * 1.14;

        const bx = s.x + lx * cosY - lz * sinY;
        const bz = s.z + lx * sinY + lz * cosY;
        const by = ArenaHeightfield.sampleHeight(bx, bz) - 0.14;
        positions.push(bx, by, bz);
        uvs.push(bx / tileMeters, bz / tileMeters);
        uvs2.push(bx * invExtent + 0.5, bz * invExtent + 0.5);
      }

      // Babylon LH outward (+Y / radial) winding
      for (let i = 0; i < sides; i++) {
        const next = (i + 1) % sides;
        const t0 = topRingStart + i;
        const t1 = topRingStart + next;
        const b0 = skirtRingStart + i;
        const b1 = skirtRingStart + next;

        // Top face fan
        indices.push(baseVert, t0, t1);
        // Beveled outer skirt quad
        indices.push(t0, b1, t1);
        indices.push(t0, b0, b1);
      }

      baseVert += 1 + sides * 2;
    }

    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);

    const mesh = new Mesh(name, this.scene);
    const vdata = new VertexData();
    vdata.positions = positions;
    vdata.indices = indices;
    vdata.normals = normals;
    vdata.uvs = uvs;
    vdata.uvs2 = uvs2;
    vdata.applyToMesh(mesh, false);

    mesh.material = this.materials.embeddedFlagstoneMaterial;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    return mesh;
  }

  private buildInstancedPrototypes(): void {
    // 1. Weathered perimeter boulder outcrop (with distance LOD mesh for mobile/desktop perf)
    const boulder = MeshBuilder.CreateIcoSphere(
      "sb-proto-boulder",
      { radius: 1.0, subdivisions: 2, flat: false, updatable: true },
      this.scene
    );
    this.sculptRockVertices(boulder, 0.28, 31);
    boulder.material = this.materials.getSurface("weathered_rock");
    boulder.receiveShadows = true;
    boulder.isPickable = false;

    const boulderLow = MeshBuilder.CreateIcoSphere(
      "sb-proto-boulder-lod1",
      { radius: 1.0, subdivisions: 1, flat: true, updatable: true },
      this.scene
    );
    this.sculptRockVertices(boulderLow, 0.25, 31);
    boulderLow.material = this.materials.getSurface("weathered_rock");
    boulderLow.isVisible = false;
    boulderLow.isPickable = false;
    boulder.addLODLevel(78, boulderLow);

    this.boulderProto = this.resources.trackMesh(boulder);
    this.boulderLodLow = this.resources.trackMesh(boulderLow);

    // 2. Scattered medium weathered field stones / cobbles
    const cobble = MeshBuilder.CreateIcoSphere(
      "sb-proto-cobble",
      { radius: 0.34, subdivisions: 1, flat: false, updatable: true },
      this.scene
    );
    this.sculptRockVertices(cobble, 0.24, 53);
    cobble.material = this.materials.getSurface("weathered_rock");
    cobble.receiveShadows = true;
    cobble.isPickable = false;
    this.cobbleProto = this.resources.trackMesh(cobble);

    // 3. Small angular gravel stones scattered along depressions & seams
    const gravel = MeshBuilder.CreateIcoSphere(
      "sb-proto-gravel",
      { radius: 0.14, subdivisions: 1, flat: true, updatable: true },
      this.scene
    );
    this.sculptRockVertices(gravel, 0.26, 79);
    gravel.material = this.materials.getSurface("gravel");
    gravel.receiveShadows = true;
    gravel.isPickable = false;
    this.gravelStoneProto = this.resources.trackMesh(gravel);
  }

  private sculptRockVertices(mesh: Mesh, roughnessAmp: number, seed: number): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    const indices = mesh.getIndices();
    if (!positions || !indices) return;

    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i];
      const y = positions[i + 1];
      const z = positions[i + 2];
      const n1 = Math.sin(x * 2.3 + y * 1.9 + seed) * Math.cos(z * 2.7 - x * 1.3);
      const n2 = Math.sin(x * 4.9 - z * 4.1 + y * 3.2 + seed * 0.7) * 0.45;
      const scale = 1.0 + (n1 + n2) * roughnessAmp;
      const yScale = y < 0 ? 0.62 : 0.84;
      positions[i] = x * scale * 1.15;
      positions[i + 1] = y * scale * yScale;
      positions[i + 2] = z * scale * 0.94;
    }

    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
    mesh.updateVerticesData(VertexBuffer.NormalKind, normals);
  }

  private precomputePlacementMatrices(): void {
    const rng = createSeededRng(20260299);
    const up = Vector3.Up();
    const normal = new Vector3();
    const tiltAxis = new Vector3();
    const tiltQuat = new Quaternion();
    const yawQuat = new Quaternion();
    const finalQuat = new Quaternion();
    const scaleVec = new Vector3();
    const posVec = new Vector3();
    const mat = new Matrix();

    const buildAlignedMatrix = (
      x: number,
      z: number,
      embedDepth: number,
      sx: number,
      sy: number,
      sz: number,
      yaw: number,
      slopeInfluence: number
    ): Matrix => {
      const y = ArenaHeightfield.sampleHeight(x, z) - embedDepth;
      ArenaHeightfield.sampleNormalToRef(x, z, normal);

      const dot = Math.max(-1, Math.min(1, Vector3.Dot(up, normal)));
      const angle = Math.acos(dot) * slopeInfluence;
      Vector3.CrossToRef(up, normal, tiltAxis);

      if (tiltAxis.lengthSquared() > 1e-5 && angle > 1e-4) {
        tiltAxis.normalize();
        Quaternion.RotationAxisToRef(tiltAxis, angle, tiltQuat);
      } else {
        tiltQuat.set(0, 0, 0, 1);
      }

      Quaternion.RotationAxisToRef(up, yaw, yawQuat);
      tiltQuat.multiplyToRef(yawQuat, finalQuat);
      scaleVec.set(sx, sy, sz);
      posVec.set(x, y, z);
      Matrix.ComposeToRef(scaleVec, finalQuat, posVec, mat);
      return mat;
    };

    // 1. Weathered irregular rock formations along perimeter berm (r = 31.2..49m, outside inner wall)
    const rockMats: number[] = [];
    const targetBoulders = 96;
    for (let i = 0; i < targetBoulders; i++) {
      const a = (i / targetBoulders) * Math.PI * 2 + (rng() - 0.5) * 0.14;
      const rad =
        ARENA_PLAYABLE_RADIUS +
        3.2 +
        Math.pow(rng(), 0.78) * (ARENA_BERM_OUTER_RADIUS - ARENA_PLAYABLE_RADIUS - 3.5);
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      const sx = 1.15 + rng() * 2.15;
      const sy = 0.7 + rng() * 1.45;
      const sz = 1.0 + rng() * 1.95;
      const m = buildAlignedMatrix(x, z, 0.38 * sy, sx, sy, sz, rng() * Math.PI * 2, 0.55);
      for (let k = 0; k < 16; k++) rockMats.push(m.m[k]);
    }
    this.boulderMatrices = new Float32Array(rockMats);

    // 2. Medium scattered stones & cobbles across perimeter & stone seams
    const cobbleMats: number[] = [];
    for (let i = 0; i < 150; i++) {
      const a = rng() * Math.PI * 2;
      const rad = 6.5 + Math.pow(rng(), 0.65) * 32.0;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      const weights = ArenaHeightfield.sampleMaterialWeights(x, z);
      if (rad < 16 && weights.gravel + weights.stone < 0.38 && rng() > 0.22) continue;

      const s = 0.42 + rng() * 1.05;
      const sy = s * (0.55 + rng() * 0.38);
      const m = buildAlignedMatrix(
        x,
        z,
        0.12 * sy,
        s * (0.85 + rng() * 0.45),
        sy,
        s * (0.8 + rng() * 0.4),
        rng() * Math.PI * 2,
        0.85
      );
      for (let k = 0; k < 16; k++) cobbleMats.push(m.m[k]);
    }
    this.cobbleMatrices = new Float32Array(cobbleMats);

    // 3. Small scattered gravel stones
    const gravelMats: number[] = [];
    for (let i = 0; i < 320; i++) {
      const a = rng() * Math.PI * 2;
      const rad = 4.0 + Math.pow(rng(), 0.72) * 30.0;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      const s = 0.5 + rng() * 1.1;
      const sy = s * (0.55 + rng() * 0.35);
      const m = buildAlignedMatrix(
        x,
        z,
        0.045 * sy,
        s * (0.8 + rng() * 0.4),
        sy,
        s * (0.8 + rng() * 0.4),
        rng() * Math.PI * 2,
        0.9
      );
      for (let k = 0; k < 16; k++) gravelMats.push(m.m[k]);
    }
    this.gravelMatrices = new Float32Array(gravelMats);
  }

  private applyInstancedDensities(lod: TerrainLodSpec): void {
    this.uploadThinInstances(this.boulderProto, this.boulderMatrices, lod.rockRatio);
    this.uploadThinInstances(this.boulderLodLow, this.boulderMatrices, lod.rockRatio);
    this.uploadThinInstances(this.cobbleProto, this.cobbleMatrices, lod.pebbleRatio);
    this.uploadThinInstances(this.gravelStoneProto, this.gravelMatrices, lod.pebbleRatio);
  }

  private uploadThinInstances(mesh: Mesh | null, fullBuffer: Float32Array, ratio: number): void {
    if (!mesh || mesh.isDisposed()) return;
    const totalCount = Math.floor(fullBuffer.length / 16);
    const activeCount = Math.max(1, Math.min(totalCount, Math.round(totalCount * ratio)));
    const slice = fullBuffer.subarray(0, activeCount * 16);
    mesh.thinInstanceSetBuffer("matrix", slice, 16, true);
    mesh.thinInstanceRefreshBoundingInfo(true);
  }

  private setupPhysicsColliders(): void {
    // Simplified 24x24 static Rapier trimesh collider conforming directly to
    // ArenaHeightfield.sampleHeight(x, z) across [-31m..+31m] (eliminates +/-28cm
    // physical-vs-visual elevation mismatch with only 1 static body).
    const grid = 24;
    const halfSpan = ARENA_PLAYABLE_RADIUS + 3.0;
    const stride = grid + 1;
    const vertices = new Float32Array(stride * stride * 3);
    const indices = new Uint32Array(grid * grid * 6);

    let vOff = 0;
    for (let gz = 0; gz <= grid; gz++) {
      const z = -halfSpan + (gz / grid) * (halfSpan * 2);
      for (let gx = 0; gx <= grid; gx++) {
        const x = -halfSpan + (gx / grid) * (halfSpan * 2);
        vertices[vOff++] = x;
        vertices[vOff++] = ArenaHeightfield.sampleHeight(x, z);
        vertices[vOff++] = z;
      }
    }

    let iOff = 0;
    for (let gz = 0; gz < grid; gz++) {
      for (let gx = 0; gx < grid; gx++) {
        const p00 = gz * stride + gx;
        const p10 = p00 + 1;
        const p01 = p00 + stride;
        const p11 = p01 + 1;
        indices[iOff++] = p00;
        indices[iOff++] = p10;
        indices[iOff++] = p11;
        indices[iOff++] = p00;
        indices[iOff++] = p11;
        indices[iOff++] = p01;
      }
    }

    this.physics.addStaticTrimesh(vertices, indices);
  }

  public dispose(): void {
    this.innerTerrainMesh = null;
    this.outerSkirtMesh = null;
    this.outerFlagstonesMesh = null;
    this.boulderProto = null;
    this.boulderLodLow = null;
    this.cobbleProto = null;
    this.gravelStoneProto = null;
    this.boulderMatrices = new Float32Array(0);
    this.cobbleMatrices = new Float32Array(0);
    this.gravelMatrices = new Float32Array(0);
  }
}
