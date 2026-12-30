import {
  Color3,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  type AbstractMesh,
  type Scene,
} from "@babylonjs/core";
import { ENEMY_ATTACK, type TrainingEnemy } from "./TrainingEnemy";

/** Temporary primitive training target for the Arena parry/riposte test. */
export class TrainingEnemyView {
  private readonly root: TransformNode;
  private readonly body: TransformNode;
  private readonly arm: TransformNode;
  private readonly marker: AbstractMesh;
  private readonly spark: AbstractMesh;
  private readonly skin: StandardMaterial;
  private readonly floor: number;

  constructor(scene: Scene, floor: number) {
    this.floor = floor;
    this.root = new TransformNode("training_enemy", scene);
    this.body = new TransformNode("training_body", scene);
    this.body.parent = this.root;
    this.arm = new TransformNode("training_arm", scene);
    this.arm.parent = this.body;
    this.arm.position.set(-0.4, 1.4, 0);

    const material = (name: string, color: Color3, glow = 0): StandardMaterial => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = color;
      m.emissiveColor = color.scale(glow);
      return m;
    };
    this.skin = material("training_skin", new Color3(0.35, 0.3, 0.27));
    const add = (mesh: AbstractMesh, parent: TransformNode, y: number, mat: StandardMaterial) => {
      mesh.parent = parent;
      mesh.position.y = y;
      mesh.material = mat;
      mesh.isPickable = false;
      return mesh;
    };

    add(MeshBuilder.CreateCapsule("training_torso", { height: 1.7, radius: 0.3 }, scene), this.body, 0.85, this.skin);
    add(MeshBuilder.CreateSphere("training_head", { diameter: 0.36 }, scene), this.body, 1.85, this.skin);
    add(
      MeshBuilder.CreateBox("training_blade", { width: 0.07, height: 1.2, depth: 0.03 }, scene),
      this.arm, -0.6, material("training_steel", new Color3(0.75, 0.77, 0.8), 0.2)
    );
    this.marker = add(
      MeshBuilder.CreatePolyhedron("training_riposte_marker", { type: 1, size: 0.11 }, scene),
      this.root, 2.35, material("training_marker", new Color3(1, 0.7, 0.15), 1)
    );
    this.spark = add(
      MeshBuilder.CreateSphere("training_parry_spark", { diameter: 0.3, segments: 4 }, scene),
      this.root, 1.3, material("training_spark", new Color3(1, 0.85, 0.4), 1)
    );
    this.spark.position.z = 0.7;
    this.marker.setEnabled(false);
    this.spark.setEnabled(false);
  }

  sync(enemy: TrainingEnemy): void {
    this.root.position.set(enemy.x, this.floor, enemy.z);
    this.root.rotation.y = enemy.yaw;
    const { state, time } = enemy;
    this.body.rotation.x =
      state === "ParriedStagger" ? -0.45
        : state === "CriticalVulnerable" ? 0.55
          : state === "CriticalHitReaction" ? -0.3 : 0;
    this.body.position.y = state === "CriticalVulnerable" ? -0.25 : 0;
    this.arm.rotation.x =
      state === "Attack" ? (time < ENEMY_ATTACK.hitAt ? -2.6 * Math.min(1, time / 0.6) : -0.6)
        : state === "ParriedStagger" ? -2.9 : -0.2;
    this.marker.setEnabled(enemy.showIndicator);
    this.spark.setEnabled(enemy.impact > 0);
    this.skin.emissiveColor.set(enemy.hurtFlash > 0 ? 0.6 : 0, 0, 0);
  }

  dispose(): void {
    this.root.dispose(false, true);
  }
}
