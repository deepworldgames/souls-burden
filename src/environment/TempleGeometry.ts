import {
  Material,
  Mesh,
  MeshBuilder,
  Scene,
  Vector3,
  VertexBuffer,
  VertexData,
} from "@babylonjs/core";
import { ARENA_MACRO_TEX_HALF_EXTENT } from "./ArenaHeightfield";

/**
 * Procedural dark-fantasy architectural geometry toolkit.
 * All meshes use verified Babylon.js left-handed outward front-face winding
 * and world-scale UVs (meters per texture tile) so stone blocks of any size
 * display crisp, non-stretched masonry with deterministic geometric damage.
 */
export class TempleGeometry {
  /**
   * Builds a box centered at origin with world-space scaled UVs (zero stretching)
   * and optional deterministic vertex weathering along the top edges.
   */
  public static createWorldUVBox(
    name: string,
    width: number,
    height: number,
    depth: number,
    scene: Scene,
    options?: {
      tileMeters?: number;
      topTaper?: number;
      damageAmp?: number;
      damageSeed?: number;
    }
  ): Mesh {
    const hx = width * 0.5;
    const hy = height * 0.5;
    const hz = depth * 0.5;
    const taper = options?.topTaper ?? 1.0;
    const thx = hx * taper;
    const thz = hz * taper;
    const tile = options?.tileMeters ?? 3.6;

    const uW = width / tile;
    const uH = height / tile;
    const uD = depth / tile;

    // Verified Babylon LH outward winding: tri1=(0,1,2), tri2=(0,2,3)
    const faceDefs: Array<{
      verts: Array<[number, number, number]>;
      uvs: Array<[number, number]>;
    }> = [
      // +Y top
      {
        verts: [
          [-thx, hy, -thz],
          [thx, hy, -thz],
          [thx, hy, thz],
          [-thx, hy, thz],
        ],
        uvs: [
          [0, 0],
          [uW, 0],
          [uW, uD],
          [0, uD],
        ],
      },
      // -Y bottom
      {
        verts: [
          [-hx, -hy, hz],
          [hx, -hy, hz],
          [hx, -hy, -hz],
          [-hx, -hy, -hz],
        ],
        uvs: [
          [0, 0],
          [uW, 0],
          [uW, uD],
          [0, uD],
        ],
      },
      // +Z north
      {
        verts: [
          [hx, -hy, hz],
          [-hx, -hy, hz],
          [-thx, hy, thz],
          [thx, hy, thz],
        ],
        uvs: [
          [0, 0],
          [uW, 0],
          [uW, uH],
          [0, uH],
        ],
      },
      // -Z south
      {
        verts: [
          [-hx, -hy, -hz],
          [hx, -hy, -hz],
          [thx, hy, -thz],
          [-thx, hy, -thz],
        ],
        uvs: [
          [0, 0],
          [uW, 0],
          [uW, uH],
          [0, uH],
        ],
      },
      // +X east
      {
        verts: [
          [hx, -hy, -hz],
          [hx, -hy, hz],
          [thx, hy, thz],
          [thx, hy, -thz],
        ],
        uvs: [
          [0, 0],
          [uD, 0],
          [uD, uH],
          [0, uH],
        ],
      },
      // -X west
      {
        verts: [
          [-hx, -hy, hz],
          [-hx, -hy, -hz],
          [-thx, hy, -thz],
          [-thx, hy, thz],
        ],
        uvs: [
          [0, 0],
          [uD, 0],
          [uD, uH],
          [0, uH],
        ],
      },
    ];

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const damageAmp = options?.damageAmp ?? 0;
    const seed = options?.damageSeed ?? 1;

    let baseIdx = 0;
    for (const face of faceDefs) {
      for (let i = 0; i < 4; i++) {
        let [vx, vy, vz] = face.verts[i];
        if (damageAmp > 0 && vy > 0) {
          const n = Math.sin(vx * 1.9 + vz * 2.3 + seed) * Math.cos(vz * 1.7 - vx * 1.3 + seed * 0.7);
          vy += n * damageAmp;
          vx += Math.sin(vz * 2.1 + seed) * damageAmp * 0.18;
        }
        positions.push(vx, vy, vz);
        uvs.push(face.uvs[i][0], face.uvs[i][1]);
      }
      indices.push(baseIdx, baseIdx + 1, baseIdx + 2);
      indices.push(baseIdx, baseIdx + 2, baseIdx + 3);
      baseIdx += 4;
    }

    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);

    const mesh = new Mesh(name, scene);
    const vdata = new VertexData();
    vdata.positions = positions;
    vdata.indices = indices;
    vdata.normals = normals;
    vdata.uvs = uvs;
    vdata.applyToMesh(mesh, false);
    return mesh;
  }

  /**
   * Creates a monumental fluted/weathered stone column shaft centered vertically
   * at origin (`-height/2 .. +height/2`). Broken columns receive an angled sheared
   * fracture crown instead of a flat cylinder cap.
   */
  public static createColumnShaft(
    name: string,
    radius: number,
    height: number,
    broken: boolean,
    seed: number,
    scene: Scene,
    tessellation = 16
  ): Mesh {
    const mesh = MeshBuilder.CreateCylinder(
      name,
      {
        diameterTop: radius * 1.92,
        diameterBottom: radius * 2.12,
        height,
        tessellation,
        subdivisions: 6,
        updatable: true,
      },
      scene
    );

    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
    const indices = mesh.getIndices();

    if (positions && indices) {
      const halfH = height * 0.5;
      const tiltAngle = seed * 1.3;
      const tiltCos = Math.cos(tiltAngle);
      const tiltSin = Math.sin(tiltAngle);

      for (let i = 0; i < positions.length; i += 3) {
        let x = positions[i];
        let y = positions[i + 1];
        let z = positions[i + 2];

        const radial = Math.hypot(x, z);
        if (radial > 0.01) {
          const theta = Math.atan2(z, x);
          // Subtle classical dark-fantasy fluting + weathered chip noise
          const flute = Math.cos(theta * 12) * 0.032 * radius;
          const chip =
            Math.sin(y * 1.8 + theta * 3.0 + seed) * Math.cos(y * 0.9 - theta * 2.0) * 0.028 * radius;
          const factor = (radial + flute + chip) / radial;
          x *= factor;
          z *= factor;
        }

        // Angled fractured top on ruined/broken columns
        if (broken && y > halfH * 0.62) {
          const topBlend = Math.max(0, Math.min(1, (y - halfH * 0.62) / (halfH * 0.38)));
          const slope = (x * tiltCos + z * tiltSin) / Math.max(radius, 0.1);
          const jagged = Math.sin(x * 3.2 - z * 2.7 + seed) * 0.24;
          y += (slope * 0.62 + jagged - 0.18) * topBlend;
        }

        positions[i] = x;
        positions[i + 1] = y;
        positions[i + 2] = z;
      }

      if (uvs) {
        const circumference = 2 * Math.PI * radius;
        const uMul = circumference / 3.4;
        const vMul = height / 3.4;
        for (let i = 0; i < uvs.length; i += 2) {
          uvs[i] *= uMul;
          uvs[i + 1] *= vMul;
        }
        mesh.updateVerticesData(VertexBuffer.UVKind, uvs);
      }

      const normals: number[] = [];
      VertexData.ComputeNormals(positions, indices, normals);
      mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
      mesh.updateVerticesData(VertexBuffer.NormalKind, normals);
    }

    return mesh;
  }

  /**
   * Generates a segmented stone arch (intact or dramatically collapsed mid-span)
   * composed of individual rotated stone voussoir blocks for crisp geometric silhouette.
   */
  public static createSegmentedArchMeshes(
    idPrefix: string,
    start: Vector3,
    end: Vector3,
    archRise: number,
    thickness: number,
    depth: number,
    broken: boolean,
    breakRatio: number,
    scene: Scene,
    segmentCount = 11
  ): Mesh[] {
    const meshes: Mesh[] = [];
    const spanVec = end.subtract(start);
    const spanLen = spanVec.length();
    if (spanLen < 0.5) return meshes;

    const dirX = spanVec.x / spanLen;
    const dirZ = spanVec.z / spanLen;
    const yaw = Math.atan2(dirZ, dirX);
    const midX = (start.x + end.x) * 0.5;
    const midZ = (start.z + end.z) * 0.5;
    const springY = (start.y + end.y) * 0.5;

    const rx = spanLen * 0.5;
    const ry = archRise;

    for (let i = 0; i < segmentCount; i++) {
      const t0 = i / segmentCount;
      const t1 = (i + 1) / segmentCount;
      const tMid = (t0 + t1) * 0.5;

      // For broken arches, omit the collapsed center crown while retaining rugged left/right stubs
      if (broken && tMid > breakRatio && tMid < 1.0 - breakRatio * 0.85) {
        continue;
      }

      const a0 = Math.PI * (1 - t0);
      const a1 = Math.PI * (1 - t1);
      const aMid = (a0 + a1) * 0.5;

      const lx0 = Math.cos(a0) * rx;
      const ly0 = Math.sin(a0) * ry;
      const lx1 = Math.cos(a1) * rx;
      const ly1 = Math.sin(a1) * ry;

      const segLen = Math.hypot(lx1 - lx0, ly1 - ly0) + 0.16;
      const localPitch = Math.atan2(ly1 - ly0, lx1 - lx0);

      const isKeystone = !broken && i === Math.floor(segmentCount / 2);
      const blockH = isKeystone ? thickness * 1.24 : thickness;
      const blockD = isKeystone ? depth * 1.12 : depth;

      const block = TempleGeometry.createWorldUVBox(
        `${idPrefix}-voussoir-${i}`,
        segLen,
        blockH,
        blockD,
        scene,
        { tileMeters: 3.0, damageAmp: broken ? 0.08 : 0.03, damageSeed: i * 17 + 3 }
      );

      const lxMid = Math.cos(aMid) * rx;
      const lyMid = Math.sin(aMid) * ry;
      block.position.set(
        midX + dirX * lxMid,
        springY + lyMid,
        midZ + dirZ * lxMid
      );
      block.rotation.set(0, -yaw, localPitch);
      meshes.push(block);
    }

    return meshes;
  }

  /**
   * Builds a curved annular stone deck/step segment between [startRad, endRad]
   * and [innerRadius, outerRadius] with world-scale UVs and verified LH outward normals.
   */
  public static createCurvedDeckSegment(
    name: string,
    innerRadius: number,
    outerRadius: number,
    startRad: number,
    endRad: number,
    bottomY: number,
    topY: number,
    arcSubdivisions: number,
    scene: Scene,
    tileMeters = 3.6
  ): Mesh {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vBase = 0;

    const pushQuad = (
      p0: [number, number, number],
      p1: [number, number, number],
      p2: [number, number, number],
      p3: [number, number, number],
      u0: [number, number],
      u1: [number, number],
      u2: [number, number],
      u3: [number, number]
    ) => {
      positions.push(...p0, ...p1, ...p2, ...p3);
      uvs.push(...u0, ...u1, ...u2, ...u3);
      indices.push(vBase, vBase + 1, vBase + 2);
      indices.push(vBase, vBase + 2, vBase + 3);
      vBase += 4;
    };

    const aStart = Math.min(startRad, endRad);
    const aEnd = Math.max(startRad, endRad);
    const segs = Math.max(1, arcSubdivisions);
    const height = Math.max(0.05, topY - bottomY);
    const vH = height / tileMeters;
    const meanR = (innerRadius + outerRadius) * 0.5;

    for (let i = 0; i < segs; i++) {
      const a0 = aStart + ((aEnd - aStart) * i) / segs;
      const a1 = aStart + ((aEnd - aStart) * (i + 1)) / segs;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);

      const in0x = c0 * innerRadius;
      const in0z = s0 * innerRadius;
      const out0x = c0 * outerRadius;
      const out0z = s0 * outerRadius;
      const in1x = c1 * innerRadius;
      const in1z = s1 * innerRadius;
      const out1x = c1 * outerRadius;
      const out1z = s1 * outerRadius;

      const arcU0 = (a0 * meanR) / tileMeters;
      const arcU1 = (a1 * meanR) / tileMeters;
      const radW = (outerRadius - innerRadius) / tileMeters;

      // +Y Top deck (Babylon LH upward normal: cross(p0-p1, p2-p1) = +Y)
      pushQuad(
        [in0x, topY, in0z],
        [out0x, topY, out0z],
        [out1x, topY, out1z],
        [in1x, topY, in1z],
        [in0x / tileMeters, in0z / tileMeters],
        [out0x / tileMeters, out0z / tileMeters],
        [out1x / tileMeters, out1z / tileMeters],
        [in1x / tileMeters, in1z / tileMeters]
      );

      // Inner arena-facing vertical riser face (verified +1.0 inward normal)
      pushQuad(
        [in1x, bottomY, in1z],
        [in0x, bottomY, in0z],
        [in0x, topY, in0z],
        [in1x, topY, in1z],
        [arcU1, 0],
        [arcU0, 0],
        [arcU0, vH],
        [arcU1, vH]
      );

      // Outer wall-facing vertical face (verified +1.0 outward normal)
      pushQuad(
        [out0x, bottomY, out0z],
        [out1x, bottomY, out1z],
        [out1x, topY, out1z],
        [out0x, topY, out0z],
        [arcU0, 0],
        [arcU1, 0],
        [arcU1, vH],
        [arcU0, vH]
      );

      // Start endcap (verified +1.0 -tan0 outward normal)
      if (i === 0) {
        pushQuad(
          [in0x, bottomY, in0z],
          [out0x, bottomY, out0z],
          [out0x, topY, out0z],
          [in0x, topY, in0z],
          [0, 0],
          [radW, 0],
          [radW, vH],
          [0, vH]
        );
      }

      // End endcap (verified +1.0 +tan1 outward normal)
      if (i === segs - 1) {
        pushQuad(
          [out1x, bottomY, out1z],
          [in1x, bottomY, in1z],
          [in1x, topY, in1z],
          [out1x, topY, out1z],
          [0, 0],
          [radW, 0],
          [radW, vH],
          [0, vH]
        );
      }
    }

    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);

    const mesh = new Mesh(name, scene);
    const vdata = new VertexData();
    vdata.positions = positions;
    vdata.indices = indices;
    vdata.normals = normals;
    vdata.uvs = uvs;
    vdata.applyToMesh(mesh, false);
    return mesh;
  }

  /**
   * Merges an array of static meshes sharing one material into a single draw call,
   * baking transforms and disposing temporary source meshes cleanly.
   */
  public static mergeStaticGroup(
    name: string,
    meshes: Mesh[],
    material: Material,
    receiveShadows = true
  ): Mesh | null {
    if (meshes.length === 0) return null;

    for (const m of meshes) {
      m.computeWorldMatrix(true);
    }

    const merged = Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
    if (!merged) {
      for (const m of meshes) {
        if (!m.isDisposed()) m.dispose(false, false);
      }
      return null;
    }

    // Stamp exact world-planar UV2 (108m arena extent) so cloudShadowTexture
    // (coordinatesIndex = 1) projects uniformly across terrain & architecture with zero tiling seams.
    const pos = merged.getVerticesData(VertexBuffer.PositionKind);
    if (pos) {
      const invExtent = 1 / (2 * ARENA_MACRO_TEX_HALF_EXTENT);
      const uv2 = new Float32Array((pos.length / 3) * 2);
      for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
        uv2[j] = pos[i] * invExtent + 0.5;
        uv2[j + 1] = pos[i + 2] * invExtent + 0.5;
      }
      merged.setVerticesData(VertexBuffer.UV2Kind, uv2, false);
    }

    merged.name = name;
    merged.material = material;
    merged.receiveShadows = receiveShadows;
    merged.isPickable = false;
    merged.freezeWorldMatrix();
    return merged;
  }
}
