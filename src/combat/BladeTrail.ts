import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Node } from "@babylonjs/core/node";
import type { Scene } from "@babylonjs/core/scene";
import { TrailBuffer, type TrailStyle } from "./TrailBuffer";

interface SlashSpark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  r: number;
  g: number;
  b: number;
}

const MAX_SPARKS = 28;
const TRAIL_SAMPLES = 72;

function createRibbonMesh(
  name: string,
  scene: Scene,
  buffer: TrailBuffer,
  additive: boolean
): Mesh {
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = Array.from(buffer.positions);
  data.colors = Array.from(buffer.colors);
  const indices: number[] = [];
  for (let i = 0; i < buffer.size - 1; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  data.indices = indices;
  data.applyToMesh(mesh, true);

  const material = new StandardMaterial(`${name}_mat`, scene);
  material.disableLighting = true;
  material.emissiveColor = Color3.White();
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.alphaMode = additive ? Constants.ALPHA_ADD : Constants.ALPHA_COMBINE;

  mesh.useVertexColors = true;
  mesh.material = material;
  mesh.hasVertexAlpha = true;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.setEnabled(false);
  return mesh;
}

function catmullRom3(
  p0: Vector3,
  p1: Vector3,
  p2: Vector3,
  p3: Vector3,
  t: number
): Vector3 {
  const t2 = t * t;
  const t3 = t2 * t;
  const f0 = -0.5 * t3 + t2 - 0.5 * t;
  const f1 = 1.5 * t3 - 2.5 * t2 + 1;
  const f2 = -1.5 * t3 + 2 * t2 + 0.5 * t;
  const f3 = 0.5 * t3 - 0.5 * t2;
  return new Vector3(
    p0.x * f0 + p1.x * f1 + p2.x * f2 + p3.x * f3,
    p0.y * f0 + p1.y * f1 + p2.y * f2 + p3.y * f3,
    p0.z * f0 + p1.z * f1 + p2.z * f2 + p3.z * f3
  );
}

/**
 * Rastro cinematográfico da lâmina em duas camadas (esteira de ar + brilho especular do fio)
 * com suavização em arco Catmull-Rom e faíscas cinéticas sutis. Não participa da detecção de dano.
 */
export class BladeTrail {
  private readonly outerBuffer = new TrailBuffer(TRAIL_SAMPLES);
  private readonly coreBuffer = new TrailBuffer(TRAIL_SAMPLES);
  private readonly outerMesh: Mesh;
  private readonly coreMesh: Mesh;

  private readonly sparkMesh: Mesh;
  private readonly sparkPositions = new Float32Array(MAX_SPARKS * 12);
  private readonly sparkColors = new Float32Array(MAX_SPARKS * 16);
  private readonly sparks: SlashSpark[] = [];
  private sparkSeed = 19;

  private historyBase: Vector3[] = [];
  private historyCoreBase: Vector3[] = [];
  private historyTip: Vector3[] = [];
  private previousTip: Vector3 | null = null;
  private life = 0.16;

  constructor(scene: Scene) {
    this.outerMesh = createRibbonMesh("blade_trail", scene, this.outerBuffer, false);
    this.coreMesh = createRibbonMesh("blade_trail_core", scene, this.coreBuffer, true);

    this.sparkMesh = new Mesh("blade_trail_sparks", scene);
    const sparkData = new VertexData();
    sparkData.positions = Array.from(this.sparkPositions);
    sparkData.colors = Array.from(this.sparkColors);
    const sparkIndices: number[] = [];
    for (let i = 0; i < MAX_SPARKS; i++) {
      const a = i * 4;
      sparkIndices.push(a, a + 1, a + 2, a, a + 2, a + 3);
    }
    sparkData.indices = sparkIndices;
    sparkData.applyToMesh(this.sparkMesh, true);

    const sparkMat = new StandardMaterial("blade_trail_sparks_mat", scene);
    sparkMat.disableLighting = true;
    sparkMat.emissiveColor = Color3.White();
    sparkMat.backFaceCulling = false;
    sparkMat.disableDepthWrite = true;
    sparkMat.alphaMode = Constants.ALPHA_ADD;

    this.sparkMesh.useVertexColors = true;
    this.sparkMesh.material = sparkMat;
    this.sparkMesh.hasVertexAlpha = true;
    this.sparkMesh.isPickable = false;
    this.sparkMesh.alwaysSelectAsActiveMesh = true;
    this.sparkMesh.setEnabled(false);
  }

  public update(dt: number, sword: TransformNode | null, style: TrailStyle | null): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.1, dt) : 0;

    if (sword && style) {
      const chain: Node[] = [];
      for (let node: Node | null = sword; node; node = node.parent) chain.unshift(node);
      for (const node of chain) node.computeWorldMatrix(true);
      const world = sword.getWorldMatrix();

      const heavy = style === "heavy";
      const critical = style === "critical";
      const base = Vector3.TransformCoordinates(new Vector3(0, heavy ? 0.24 : critical ? 0.30 : 0.38, 0), world);
      const coreBase = Vector3.TransformCoordinates(new Vector3(0, heavy ? 0.62 : 0.72, 0), world);
      const tip = Vector3.TransformCoordinates(new Vector3(0, 0.98, 0), world);

      const dist = this.previousTip ? Vector3.Distance(tip, this.previousTip) : 0;
      const speed = this.previousTip && safeDt > 0 ? dist / safeDt : 0;
      const velocity = this.previousTip && safeDt > 0
        ? tip.subtract(this.previousTip).scale(1 / safeDt)
        : Vector3.Zero();

      this.life = heavy ? 0.24 : critical ? 0.22 : 0.16;
      const speedFactor = Math.max(0, Math.min(1, (speed - 1.4) / 7.5));
      const outerAlpha = speedFactor * (heavy ? 0.78 : critical ? 0.74 : 0.56);
      const coreAlpha = speedFactor * (heavy ? 0.95 : critical ? 0.92 : 0.72);

      // Subdivide trajetórias rápidas em arco contínuo (até 4 subamostras por quadro) para evitar facetas.
      if (this.historyTip.length >= 1 && dist > 0.035) {
        const subSteps = Math.min(4, Math.max(1, Math.ceil(dist / 0.055)));
        const n = this.historyTip.length;
        const b0 = this.historyBase[Math.max(0, n - 2)]!;
        const b1 = this.historyBase[n - 1]!;
        const c0 = this.historyCoreBase[Math.max(0, n - 2)]!;
        const c1 = this.historyCoreBase[n - 1]!;
        const t0 = this.historyTip[Math.max(0, n - 2)]!;
        const t1 = this.historyTip[n - 1]!;

        for (let s = 1; s <= subSteps; s++) {
          const u = s / subSteps;
          const interpBase = catmullRom3(b0, b1, base, base, u);
          const interpCore = catmullRom3(c0, c1, coreBase, coreBase, u);
          const interpTip = catmullRom3(t0, t1, tip, tip, u);
          this.outerBuffer.push(interpBase.asArray(), interpTip.asArray(), outerAlpha, style);
          this.coreBuffer.push(interpCore.asArray(), interpTip.asArray(), coreAlpha, style);
        }
      } else {
        this.outerBuffer.push(base.asArray(), tip.asArray(), outerAlpha, style);
        this.coreBuffer.push(coreBase.asArray(), tip.asArray(), coreAlpha, style);
      }

      this.historyBase.push(base);
      this.historyCoreBase.push(coreBase);
      this.historyTip.push(tip);
      if (this.historyTip.length > 3) {
        this.historyBase.shift();
        this.historyCoreBase.shift();
        this.historyTip.shift();
      }

      if (speedFactor > 0.25) {
        const spawnCount = heavy ? 3 : critical ? 2 : 1;
        this.emitSparks(coreBase, tip, velocity, style, spawnCount);
      }
      this.previousTip = tip;
    } else {
      this.previousTip = null;
      this.historyBase.length = 0;
      this.historyCoreBase.length = 0;
      this.historyTip.length = 0;
    }

    this.outerBuffer.step(safeDt, this.life);
    this.coreBuffer.step(safeDt, this.life * 0.72);
    this.syncRibbon(this.outerMesh, this.outerBuffer);
    this.syncRibbon(this.coreMesh, this.coreBuffer);
    this.updateSparks(safeDt);
  }

  private syncRibbon(mesh: Mesh, buffer: TrailBuffer): void {
    const active = buffer.count > 1;
    mesh.setEnabled(active);
    if (!active) return;
    mesh.updateVerticesData(VertexBuffer.PositionKind, buffer.positions);
    mesh.updateVerticesData(VertexBuffer.ColorKind, buffer.colors);
  }

  private nextRand(): number {
    this.sparkSeed = (this.sparkSeed * 16807) % 2147483647;
    return this.sparkSeed / 2147483647;
  }

  private emitSparks(
    base: Vector3,
    tip: Vector3,
    velocity: Vector3,
    style: TrailStyle,
    count: number
  ): void {
    const isHeavy = style === "heavy";
    const isCrit = style === "critical";
    for (let i = 0; i < count; i++) {
      if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
      const along = 0.25 + this.nextRand() * 0.75;
      const sx = base.x + (tip.x - base.x) * along;
      const sy = base.y + (tip.y - base.y) * along;
      const sz = base.z + (tip.z - base.z) * along;
      const spread = isHeavy ? 1.5 : 1.05;
      this.sparks.push({
        x: sx,
        y: sy,
        z: sz,
        vx: velocity.x * 0.18 + (this.nextRand() - 0.5) * spread,
        vy: velocity.y * 0.18 + 0.35 + this.nextRand() * 0.8,
        vz: velocity.z * 0.18 + (this.nextRand() - 0.5) * spread,
        age: 0,
        life: (isHeavy ? 0.26 : 0.18) + this.nextRand() * 0.14,
        size: (isHeavy ? 0.024 : 0.016) + this.nextRand() * 0.012,
        r: isHeavy ? 1.0 : isCrit ? 0.96 : 0.86,
        g: isHeavy ? 0.76 : isCrit ? 0.95 : 0.92,
        b: isHeavy ? 0.42 : isCrit ? 1.0 : 1.0,
      });
    }
  }

  private updateSparks(dt: number): void {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]!;
      s.age += dt;
      if (s.age >= s.life) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.vy -= 2.4 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
    }

    const active = this.sparks.length > 0;
    this.sparkMesh.setEnabled(active);
    if (!active) return;

    this.sparkPositions.fill(0);
    this.sparkColors.fill(0);

    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i]!;
      const fade = 1 - s.age / s.life;
      const alpha = fade * fade * 0.9;
      const half = s.size * (0.45 + 0.55 * fade);
      // Estica sutilmente a faísca na direção do movimento da lâmina.
      const vLen = Math.hypot(s.vx, s.vy, s.vz) || 1;
      const dx = (s.vx / vLen) * half * 2.4;
      const dy = (s.vy / vLen) * half * 2.4;
      const dz = (s.vz / vLen) * half * 2.4;
      const px = -dz * 0.45;
      const py = half;
      const pz = dx * 0.45;

      const pBase = i * 12;
      this.sparkPositions[pBase] = s.x - dx - px;
      this.sparkPositions[pBase + 1] = s.y - dy - py;
      this.sparkPositions[pBase + 2] = s.z - dz - pz;

      this.sparkPositions[pBase + 3] = s.x + dx - px;
      this.sparkPositions[pBase + 4] = s.y + dy - py;
      this.sparkPositions[pBase + 5] = s.z + dz - pz;

      this.sparkPositions[pBase + 6] = s.x + dx + px;
      this.sparkPositions[pBase + 7] = s.y + dy + py;
      this.sparkPositions[pBase + 8] = s.z + dz + pz;

      this.sparkPositions[pBase + 9] = s.x - dx + px;
      this.sparkPositions[pBase + 10] = s.y - dy + py;
      this.sparkPositions[pBase + 11] = s.z - dz + pz;

      const cBase = i * 16;
      for (let v = 0; v < 4; v++) {
        this.sparkColors[cBase + v * 4] = s.r;
        this.sparkColors[cBase + v * 4 + 1] = s.g;
        this.sparkColors[cBase + v * 4 + 2] = s.b;
        this.sparkColors[cBase + v * 4 + 3] = alpha;
      }
    }

    this.sparkMesh.updateVerticesData(VertexBuffer.PositionKind, this.sparkPositions);
    this.sparkMesh.updateVerticesData(VertexBuffer.ColorKind, this.sparkColors);
  }

  public dispose(): void {
    this.outerMesh.dispose(false, true);
    this.coreMesh.dispose(false, true);
    this.sparkMesh.dispose(false, true);
  }
}
