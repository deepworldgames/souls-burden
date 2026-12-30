import { HUMANOID_ATTACHMENT_ANCHORS } from "../characters/CharacterAssetProfile";

export type EquipmentSlot = "mainHand" | "offHand";
type Vec3 = readonly [number, number, number];

export interface EquipmentDefinition {
  readonly id: string;
  readonly slot: EquipmentSlot;
  readonly url: string;
  readonly bone: string;
  /** Ajustes no espaço local do osso (metros / graus), sem editar o GLB. */
  readonly position: Vec3;
  readonly rotationDeg: Vec3;
  readonly scale: number;
}

export const DEFAULT_EQUIPMENT: readonly EquipmentDefinition[] = [
  {
    id: "longsword",
    slot: "mainHand",
    url: "assets/items/weapons/longsword/longsword.glb",
    bone: HUMANOID_ATTACHMENT_ANCHORS.weaponGripRight,
    position: [-0.037, -0.063, 0.034],
    rotationDeg: [80, 0, 0], // lâmina para a frente, levemente erguida
    scale: 1,
  },
  {
    id: "medium_shield",
    slot: "offHand",
    url: "assets/items/shields/medium_shield/medium_shield.glb",
    bone: HUMANOID_ATTACHMENT_ANCHORS.shieldMountLeft,
    position: [0.037, -0.063, 0.034],
    rotationDeg: [0, 90, 0], // face voltada para fora do braço esquerdo
    scale: 1,
  },
];
