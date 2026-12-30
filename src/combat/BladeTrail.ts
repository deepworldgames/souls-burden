import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Node } from "@babylonjs/core/node";
import type { Scene } from "@babylonjs/core/scene";
import { TrailBuffer } from "./TrailBuffer";

/** Rastro visual da lâmina. Não participa da detecção de dano. */
export class BladeTrail {
  private readonly buffer = new TrailBuffer();
  private readonly mesh: Mesh;
  private previousTip: Vector3 | null = null;
  private life = 0.14;

  constructor(scene: Scene) {
    this.mesh = new Mesh("blade_trail", scene);
    const data = new VertexData();
    data.positions = Array.from(this.buffer.positions);
    data.colors = Array.from(this.buffer.colors);
    const indices: number[] = [];
    for (let i = 0; i < this.buffer.size - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    data.indices = indices;
    data.applyToMesh(this.mesh, true);

    const material = new StandardMaterial("blade_trail_mat", scene);
    material.disableLighting = true;
    material.emissiveColor = Color3.White();
    material.backFaceCulling = false;
    this.mesh.useVertexColors = true;
    this.mesh.useVertexAlpha = true;
    this.mesh.material = material;
    this.mesh.hasVertexAlpha = true;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.setEnabled(false);
  }

  public update(dt: number, sword: TransformNode | null, style: "light" | "heavy" | null): void {
    if (sword && style) {
      const chain: Node[] = [];
      for (let node: Node | null = sword; node; node = node.parent) chain.unshift(node);
      for (const node of chain) node.computeWorldMatrix(true);
      const world = sword.getWorldMatrix();
      const heavy = style === "heavy";
      const base = Vector3.TransformCoordinates(new Vector3(0, heavy ? 0.4 : 0.58, 0), world);
      const tip = Vector3.TransformCoordinates(new Vector3(0, 0.96, 0), world);
      const speed = this.previousTip && dt > 0 ? Vector3.Distance(tip, this.previousTip) / dt : 0;
      this.previousTip = tip;
      this.life = heavy ? 0.2 : 0.13;
      const alpha = Math.max(0, Math.min(1, (speed - 2) / 8)) * (heavy ? 0.7 : 0.45);
      this.buffer.push(base.asArray(), tip.asArray(), alpha);
    } else {
      this.previousTip = null;
    }

    this.buffer.step(dt, this.life);
    this.mesh.setEnabled(this.buffer.count > 1);
    if (this.buffer.count < 2) return;
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.buffer.positions);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.buffer.colors);
  }

  public dispose(): void {
    this.mesh.dispose(false, true);
  }
}
