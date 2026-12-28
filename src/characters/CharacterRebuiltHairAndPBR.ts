import {
  Mesh,
  MeshBuilder,
  PBRMaterial,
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

function normalizeHairStyle(style: string): "short" | "medium" | "long" | "shaved" {
  const normalized = style
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

  if (normalized.includes("raspado") || normalized.includes("shaved") || normalized.includes("bald")) {
    return "shaved";
  }
  if (normalized.includes("longo") || normalized.includes("long")) return "long";
  if (normalized.includes("medio") || normalized.includes("medium") || normalized.includes("guerreiro")) {
    return "medium";
  }
  return "short";
}

/**
 * Builds a scalp cap plus directional ribbon strands, attached to the existing
 * head-bone anchor. Geometry is generated in head-local meters and stays out
 * of the central facial plane (+Z).
 */
export function buildProceduralHairCards(
  scene: Scene,
  anchor: TransformNode,
  style: string,
  hairMaterial: PBRMaterial
): Mesh[] {
  const kind = normalizeHairStyle(style);
  const meshes: Mesh[] = [];
  if (kind === "shaved") return meshes;

  const strandCount = kind === "long" ? 30 : kind === "medium" ? 24 : 18;
  const baseLength = kind === "long" ? 0.225 : kind === "medium" ? 0.135 : 0.065;

  // The low crown shell follows the skull instead of using a sliced sphere.
  const scalp = MeshBuilder.CreateSphere(
    "sb_rebuilt_hair_scalp",
    { diameterX: 0.178, diameterY: 0.064, diameterZ: 0.184, segments: 32 },
    scene
  );
  scalp.position.set(0, 0.137, -0.012);
  scalp.material = hairMaterial;
  scalp.parent = anchor;
  scalp.isPickable = false;
  meshes.push(scalp);

  // Arc spans the back and temples; the central forehead is deliberately left open.
  const minAngle = -Math.PI * 0.585;
  const angleSpan = Math.PI * 1.17;

  for (let i = 0; i < strandCount; i++) {
    const angle = minAngle + ((i + 0.5) / strandCount) * angleSpan;
    const pathLeft: Vector3[] = [];
    const pathRight: Vector3[] = [];
    const steps = 6;

    for (let step = 0; step <= steps; step++) {
      const t = step / steps;
      const radial = 0.38 + t * 0.68;
      const x = Math.sin(angle) * 0.088 * radial;
      const z = -Math.cos(angle) * 0.098 * radial;
      const y = 0.153 - t * baseLength;
      const width = 0.010 * (1 - t * 0.78);
      const tangentX = Math.cos(angle) * width;
      const tangentZ = Math.sin(angle) * width;
      const center = new Vector3(x, y, z);
      pathLeft.push(new Vector3(center.x + tangentX, center.y, center.z + tangentZ));
      pathRight.push(new Vector3(center.x - tangentX, center.y, center.z - tangentZ));
    }

    const ribbon = MeshBuilder.CreateRibbon(
      `sb_hair_ribbon_${i}`,
      {
        pathArray: [pathLeft, pathRight],
        closePath: false,
        closeArray: false,
        sideOrientation: Mesh.DOUBLESIDE,
        updatable: false,
      },
      scene
    );
    ribbon.parent = anchor;
    ribbon.material = hairMaterial;
    ribbon.isPickable = false;
    meshes.push(ribbon);
  }

  return meshes;
}
