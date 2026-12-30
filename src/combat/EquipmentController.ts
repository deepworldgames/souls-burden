import type { Skeleton } from "@babylonjs/core/Bones/skeleton";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { AssetManager } from "../core/AssetManager";
import { Logger } from "../utils/Logger";
import { DEFAULT_EQUIPMENT, type EquipmentSlot } from "./EquipmentConfig";

/** Monta arma e escudo nos nós das mãos, sem alterar o esqueleto. */
export class EquipmentController {
  private readonly mounts = new Map<EquipmentSlot, TransformNode>();
  private readonly unequipped = new Set<EquipmentSlot>();
  private generation = 0;

  constructor(private readonly scene: Scene) {}

  public async attach(assets: AssetManager, skeleton: Skeleton | null): Promise<void> {
    this.detach();
    if (!skeleton) return;
    const token = this.generation;

    for (const item of DEFAULT_EQUIPMENT) {
      try {
        const container = await assets.loadGLTF(item.id, item.url, this.scene);
        if (token !== this.generation || this.scene.isDisposed) return;
        const hand = skeleton.bones.find((bone) => bone.name === item.bone)?.getTransformNode();
        if (!hand) throw new Error(`Osso ${item.bone} sem TransformNode.`);

        const mount = new TransformNode(`equip_${item.slot}`, this.scene);
        mount.parent = hand;
        mount.position.set(...item.position);
        const [rx, ry, rz] = item.rotationDeg.map((deg) => (deg * Math.PI) / 180);
        mount.rotation.set(rx!, ry!, rz!);
        mount.scaling.setAll(item.scale);

        const instance = container.instantiateModelsToScene((name) => name, false, {
          doNotInstantiate: true,
        });
        for (const root of instance.rootNodes) {
          // Descarta o __root__ do glTF: o personagem já aplica a conversão de lateralidade.
          for (const child of root.getChildren()) (child as TransformNode).parent = mount;
          root.dispose();
        }
        for (const mesh of mount.getChildMeshes()) {
          mesh.isPickable = false;
          mesh.receiveShadows = true;
        }
        mount.setEnabled(!this.unequipped.has(item.slot));
        this.mounts.set(item.slot, mount);
      } catch (error) {
        Logger.warn("EquipmentController", `Falha ao equipar ${item.id}.`, { error });
      }
    }
  }

  public getMount(slot: EquipmentSlot): TransformNode | null {
    return this.isEquipped(slot) ? this.mounts.get(slot) ?? null : null;
  }

  public isEquipped(slot: EquipmentSlot): boolean {
    return !this.unequipped.has(slot);
  }

  public setEquipped(slot: EquipmentSlot, equipped: boolean): void {
    if (equipped) this.unequipped.delete(slot);
    else this.unequipped.add(slot);
    this.mounts.get(slot)?.setEnabled(equipped);
  }

  /** Alterna o conjunto: se algo estiver equipado, guarda tudo. */
  public toggleAll(): void {
    const equip = !this.isEquipped("mainHand") && !this.isEquipped("offHand");
    this.setEquipped("mainHand", equip);
    this.setEquipped("offHand", equip);
  }

  public detach(): void {
    this.generation++;
    for (const mount of this.mounts.values()) mount.dispose(false, false);
    this.mounts.clear();
  }
}
