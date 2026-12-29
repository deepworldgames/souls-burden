import {
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  TransformNode,
  Vector3,
  type AbstractMesh,
  type Scene,
  type Skeleton,
} from "@babylonjs/core";
import type { CharacterBodyType } from "./CharacterAssetProfile";
import type { HumanoidMorphTargetId } from "./CharacterMorphProfile";
import {
  CharacterAppearanceMaterialFactory,
  DEFAULT_APPEARANCE_PARAMS,
  type CharacterAppearanceParams,
  type CharacterPBRTexturePaths,
} from "./CharacterAppearanceMaterial";

export interface CharacterAppearanceState extends CharacterAppearanceParams {
  hairStyle: string;
  hairLengthScale: number;
  eyebrowThickness: number;
}

const APPEARANCE_STORAGE_KEY = "sb_character_appearance_v1";
const MORPH_STORAGE_KEY = "sb_character_morphs_v1";


/**
 * Shared runtime appearance controller for Character Creator & PvP Arena.
 * - Removes all legacy floating MeshBuilder face primitives (nose, lips, ears, sphere hair).
 * - Uses the sculpted continuous mesh + clean PBR textures (GitHub Pages safe via resolveAssetUrl).
 * - Shades the real skinned `sb_eyes_mesh` directly with iris/sclera/corneal ClearCoat PBR.
 * - Generates procedural hair cards conformed to the cranial dome.
 */
export class CharacterAppearanceController {
  private readonly scene: Scene;
  private readonly bodyType: CharacterBodyType;
  private readonly skinMaterial: PBRMaterial;
  private readonly eyeMaterial: PBRMaterial;
  private readonly hairMaterial: PBRMaterial;
  private readonly state: CharacterAppearanceState;

  private hairAnchor: TransformNode | null = null;
  private readonly hairMeshes: Mesh[] = [];

  constructor(
    scene: Scene,
    bodyType: CharacterBodyType,
    bodyMesh: AbstractMesh | null,
    eyeMesh: AbstractMesh | null,
    skeleton: Skeleton | null,
    initialParams?: Partial<CharacterAppearanceState>,
    texturePaths?: CharacterPBRTexturePaths
  ) {
    this.scene = scene;
    this.bodyType = bodyType;
    this.state = {
      ...DEFAULT_APPEARANCE_PARAMS,
      skinToneHex: "#ffffff", // Neutral white multiplier so skin_albedo.png renders with true tones
      hairStyle: "Raspado",
      hairLengthScale: 1.0,
      eyebrowThickness: 1.0,
      ...initialParams,
    };

    // Keep the GLB-authored skin material and its matching UV/texture set.
    // Do not force the separately supplied v4 atlas onto this mesh: its UV
    // layout is not proven to match the production GLB.
    const importedSkinMaterial = bodyMesh?.material instanceof PBRMaterial
      ? bodyMesh.material
      : undefined;
    this.skinMaterial = CharacterAppearanceMaterialFactory.createSkinMaterial(
      scene,
      bodyType,
      this.state,
      importedSkinMaterial ? undefined : texturePaths,
      importedSkinMaterial
    );
    const importedEyeMaterial = eyeMesh?.material instanceof PBRMaterial
      ? eyeMesh.material
      : undefined;
    this.eyeMaterial = importedEyeMaterial?.clone(`sb_${bodyType}_pbr_eyes`)
      ?? CharacterAppearanceMaterialFactory.createEyeMaterial(scene, bodyType, this.state, texturePaths?.irisAlbedo);
    this.hairMaterial = CharacterAppearanceMaterialFactory.createHairMaterial(scene, `sb_${bodyType}_hair_mat`, this.state.hairColorHex);

    if (bodyMesh) bodyMesh.material = this.skinMaterial;
    if (eyeMesh) {
      eyeMesh.material = this.eyeMaterial;
      eyeMesh.isVisible = true;
    }

    const headBone = skeleton?.bones.find((bone) => bone.name === "head") ?? null;
    if (headBone && bodyMesh) {
      this.hairAnchor = new TransformNode(`sb_${this.bodyType}_hair_anchor`, this.scene);
      this.hairAnchor.attachToBone(headBone, bodyMesh);
      this.setHairStyle(this.state.hairStyle);
    }
  }

  public getState(): Readonly<CharacterAppearanceState> {
    return { ...this.state };
  }

  public applyState(partial: Partial<CharacterAppearanceState>): void {
    if (partial.skinToneHex) this.setSkinTone(partial.skinToneHex);
    if (partial.skinRoughness !== undefined) this.setSkinRoughness(partial.skinRoughness);
    if (partial.subsurfaceIntensity !== undefined) this.setSubsurfaceIntensity(partial.subsurfaceIntensity);
    if (partial.irisColorHex) this.setIrisColor(partial.irisColorHex);
    if (partial.hairColorHex) this.setHairColor(partial.hairColorHex);
    if (partial.eyebrowColorHex) this.state.eyebrowColorHex = partial.eyebrowColorHex;
    if (partial.eyebrowThickness !== undefined) this.state.eyebrowThickness = partial.eyebrowThickness;
    if (partial.hairStyle) this.setHairStyle(partial.hairStyle);
    if (partial.hairLengthScale !== undefined) this.setHairLengthScale(partial.hairLengthScale);
  }

  public applyMorphValues(_values: Partial<Record<HumanoidMorphTargetId, number>>): void {
    // All facial & eye deformations are driven natively by the 38 body + 8 eye glTF morph targets.
  }

  public saveToStorage(): void {
    try {
      window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage errors
    }
  }

  public static loadFromStorage(): Partial<CharacterAppearanceState> | null {
    try {
      const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Partial<CharacterAppearanceState>) : null;
    } catch {
      return null;
    }
  }

  public static loadMorphsFromStorage(): Partial<Record<HumanoidMorphTargetId, number>> | null {
    try {
      const raw = window.localStorage.getItem(MORPH_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Partial<Record<HumanoidMorphTargetId, number>>) : null;
    } catch {
      return null;
    }
  }

  public setSkinTone(hex: string): void {
    this.state.skinToneHex = hex;
    this.skinMaterial.albedoColor = Color3.FromHexString(hex);
  }

  public setSkinRoughness(value: number): void {
    this.state.skinRoughness = value;
    this.skinMaterial.roughness = value;
  }

  public setSubsurfaceIntensity(value: number): void {
    this.state.subsurfaceIntensity = value;
    this.skinMaterial.subSurface.translucencyIntensity = value;
  }

  public setIrisColor(hex: string): void {
    this.state.irisColorHex = hex;
    CharacterAppearanceMaterialFactory.updateEyeIrisColor(this.scene, this.eyeMaterial, this.bodyType, hex);
  }

  public setHairColor(hex: string): void {
    this.state.hairColorHex = hex;
    this.hairMaterial.albedoColor = Color3.FromHexString(hex);
  }

  public setEyebrowColor(hex: string): void {
    this.state.eyebrowColorHex = hex;
  }

  public setEyebrowThickness(scale: number): void {
    this.state.eyebrowThickness = scale;
  }

  public setHairLengthScale(scale: number): void {
    this.state.hairLengthScale = scale;
    for (const mesh of this.hairMeshes) {
      mesh.scaling.y = scale;
    }
  }

  public setHairStyle(styleName: string): void {
    this.state.hairStyle = styleName;
    for (const mesh of this.hairMeshes) mesh.dispose();
    this.hairMeshes.length = 0;
    if (!this.hairAnchor || styleName === "Raspado") return;

    const isLong = styleName === "Longo Solto";
    const isMed = styleName === "Médio Guerreiro";
    const strandCount = isLong ? 26 : isMed ? 20 : 14;
    const baseLen = (isLong ? 0.22 : isMed ? 0.13 : 0.06) * this.state.hairLengthScale;
    const rx = 0.090;
    const rz = 0.098;

    for (let i = 0; i < strandCount; i++) {
      const t = i / strandCount;
      const angle = -Math.PI * 0.80 + t * Math.PI * 1.60;
      const path: Vector3[] = [];
      for (let s = 0; s <= 4; s++) {
        const f = s / 4;
        const rad = 1.0 + 0.06 * Math.sin(f * Math.PI);
        path.push(new Vector3(Math.sin(angle) * rx * rad, 0.135 - f * baseLen, -Math.cos(angle) * rz * rad));
      }
      const strand = MeshBuilder.CreateTube(
        `sb_${this.bodyType}_hair_card_${i}`,
        { path, radiusFunction: (_idx, dist) => 0.013 * (1 - 0.6 * (dist / Math.max(baseLen, 0.01))), tessellation: 4, sideOrientation: Mesh.DOUBLESIDE },
        this.scene
      );
      strand.scaling.z = 0.4;
      strand.parent = this.hairAnchor;
      strand.material = this.hairMaterial;
      strand.isPickable = false;
      this.hairMeshes.push(strand);
    }
  }

  public dispose(): void {
    for (const mesh of this.hairMeshes) mesh.dispose();
    this.hairMeshes.length = 0;
    this.hairAnchor?.dispose();
    this.skinMaterial.dispose();
    this.eyeMaterial.dispose();
    this.hairMaterial.dispose();
  }
}
