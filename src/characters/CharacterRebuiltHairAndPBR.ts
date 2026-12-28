import {
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Texture,
  TransformNode,
  Vector3,
  type Scene,
} from "@babylonjs/core";
import type { CharacterPBRTexturePaths } from "./CharacterAppearanceMaterial";

export const REBUILT_MALE_PBR_TEXTURES: CharacterPBRTexturePaths = {
  skinAlbedo: "/assets/characters/base/male/textures/skin_albedo.png",
  skinNormal: "/assets/characters/base/male/textures/skin_normal.png",
  skinOrm: "/assets/characters/base/male/textures/skin_orm.png",
  irisAlbedo: "/assets/characters/base/male/textures/eye_iris_albedo.png",
};

/**
 * Generates layered procedural hair cards conformed to the real cranial dome
 * of sb_humanoid_male_rebuilt_v1.glb (head center y=1.678, crown y=1.800).
 * Replaces the legacy spherical hair block with directional strands.
 */
export function buildProceduralHairCards(
  scene: Scene,
  anchor: TransformNode,
  style: string,
  hairMaterial: PBRMaterial,
  lengthScale = 1.0
): Mesh[] {
  const meshes: Mesh[] = [];
  if (style === "shaved" || style === "raspado" || style === "bald") {
    return meshes;
  }

  const strandCount = style === "long" || style === "longo" ? 28 : style === "medium" || style === "medio" ? 22 : 16;
  const baseLen = (style === "long" || style === "longo" ? 0.24 : style === "medium" || style === "medio" ? 0.14 : 0.065) * lengthScale;
  const skullRadiusX = 0.088;
  const skullRadiusZ = 0.098;

  for (let i = 0; i < strandCount; i++) {
    const t = i / strandCount;
    const angle = -Math.PI * 0.85 + t * Math.PI * 1.70; // Covers back, sides, and temples without clipping face
    const path: Vector3[] = [];
    const steps = 5;

    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const radial = 1.0 + 0.08 * Math.sin(f * Math.PI);
      const x = Math.sin(angle) * skullRadiusX * radial;
      const z = -Math.cos(angle) * skullRadiusZ * radial;
      const y = 0.115 - f * baseLen;
      path.push(new Vector3(x, y, z));
    }

    const ribbon = MeshBuilder.CreateTube(
      `sb_hair_card_${i}`,
      {
        path,
        radiusFunction: (_idx, dist) => 0.014 * (1.0 - 0.65 * (dist / Math.max(baseLen, 0.01))),
        tessellation: 4,
        sideOrientation: Mesh.DOUBLESIDE,
      },
      scene
    );
    ribbon.scaling.z = 0.38; // Flatten tube into a hair card strip
    ribbon.parent = anchor;
    ribbon.material = hairMaterial;
    ribbon.isPickable = false;
    meshes.push(ribbon);
  }
  return meshes;
}
