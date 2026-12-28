import {
  Color3,
  MeshBuilder,
  TransformNode,
  Vector3,
  type AbstractMesh,
  type Mesh,
  type PBRMaterial,
  type Scene,
  type Skeleton,
} from "@babylonjs/core";
import type { CharacterBodyType } from "./CharacterAssetProfile";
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

/**
 * Manages real-time PBR skin, realistic 3D eyes, eyebrows, and modular hair attachments
 * bound to the shared `sb_humanoid_shared_v1` head bone without disrupting locomotion or IK.
 * Structured to support future body types via `bodyType` without rewriting the creator.
 */
export class CharacterAppearanceController {
  private readonly scene: Scene;
  private readonly bodyType: CharacterBodyType;
  private readonly skinMaterial: PBRMaterial;
  private readonly eyeMaterial: PBRMaterial;
  private readonly hairMaterial: PBRMaterial;
  private readonly eyebrowMaterial: PBRMaterial;
  private readonly state: CharacterAppearanceState;

  private hairAnchor: TransformNode | null = null;
  private hairMesh: Mesh | null = null;
  private browMeshL: Mesh | null = null;
  private browMeshR: Mesh | null = null;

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
      hairStyle: "Curto Clássico",
      hairLengthScale: 1.0,
      eyebrowThickness: 1.0,
      ...initialParams,
    };

    this.skinMaterial = CharacterAppearanceMaterialFactory.createSkinMaterial(scene, bodyType, this.state, texturePaths);
    this.eyeMaterial = CharacterAppearanceMaterialFactory.createEyeMaterial(scene, bodyType, this.state, texturePaths?.irisAlbedo);
    this.hairMaterial = CharacterAppearanceMaterialFactory.createHairMaterial(scene, `sb_${bodyType}_hair_mat`, this.state.hairColorHex);
    this.eyebrowMaterial = CharacterAppearanceMaterialFactory.createHairMaterial(scene, `sb_${bodyType}_brow_mat`, this.state.eyebrowColorHex);

    if (bodyMesh) {
      bodyMesh.material = this.skinMaterial;
    }
    if (eyeMesh) {
      eyeMesh.material = this.eyeMaterial;
    }

    this.attachHeadAccessories(bodyMesh, skeleton);
  }

  private attachHeadAccessories(bodyMesh: AbstractMesh | null, skeleton: Skeleton | null): void {
    const headBone = skeleton?.bones.find((b) => b.name === "head") ?? null;
    if (!headBone || !bodyMesh) return;

    this.hairAnchor = new TransformNode(`sb_${this.bodyType}_head_accessories`, this.scene);
    this.hairAnchor.attachToBone(headBone, bodyMesh);

    const browY = 0.085;
    const browZ = 0.098;
    this.browMeshL = MeshBuilder.CreateBox(`sb_${this.bodyType}_brow_l`, { width: 0.032, height: 0.006, depth: 0.008 }, this.scene);
    this.browMeshL.position = new Vector3(-0.032, browY, browZ);
    this.browMeshL.material = this.eyebrowMaterial;
    this.browMeshL.parent = this.hairAnchor;

    this.browMeshR = MeshBuilder.CreateBox(`sb_${this.bodyType}_brow_r`, { width: 0.032, height: 0.006, depth: 0.008 }, this.scene);
    this.browMeshR.position = new Vector3(0.032, browY, browZ);
    this.browMeshR.material = this.eyebrowMaterial;
    this.browMeshR.parent = this.hairAnchor;

    this.setEyebrowThickness(this.state.eyebrowThickness);
    this.setHairStyle(this.state.hairStyle);
    this.setHairLengthScale(this.state.hairLengthScale);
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
    if (partial.eyebrowColorHex) this.setEyebrowColor(partial.eyebrowColorHex);
    if (partial.eyebrowThickness !== undefined) this.setEyebrowThickness(partial.eyebrowThickness);
    if (partial.hairStyle) this.setHairStyle(partial.hairStyle);
    if (partial.hairLengthScale !== undefined) this.setHairLengthScale(partial.hairLengthScale);
  }

  public saveToStorage(): void {
    try {
      window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage errors in private browsing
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
    this.eyebrowMaterial.albedoColor = Color3.FromHexString(hex);
  }

  public setEyebrowThickness(scale: number): void {
    this.state.eyebrowThickness = scale;
    if (this.browMeshL) this.browMeshL.scaling.y = scale;
    if (this.browMeshR) this.browMeshR.scaling.y = scale;
  }

  public setHairLengthScale(scale: number): void {
    this.state.hairLengthScale = scale;
    if (this.hairMesh) {
      this.hairMesh.scaling.y = scale;
    }
  }

  public setHairStyle(styleName: string): void {
    this.state.hairStyle = styleName;
    if (this.hairMesh) {
      this.hairMesh.dispose();
      this.hairMesh = null;
    }
    if (!this.hairAnchor || styleName === "Raspado") return;

    const radius = 0.108;
    const heightScale = styleName === "Longo Solto" ? 1.45 : styleName === "Médio Guerreiro" ? 1.15 : 0.92;

    this.hairMesh = MeshBuilder.CreateSphere(
      `sb_${this.bodyType}_hair_cap`,
      { diameterX: radius * 2.05, diameterY: radius * 1.85 * heightScale, diameterZ: radius * 2.15, slice: 0.62 },
      this.scene
    );
    this.hairMesh.position = new Vector3(0, 0.065, -0.012);
    this.hairMesh.scaling.y = this.state.hairLengthScale;
    this.hairMesh.material = this.hairMaterial;
    this.hairMesh.parent = this.hairAnchor;
  }

  public dispose(): void {
    this.hairMesh?.dispose();
    this.browMeshL?.dispose();
    this.browMeshR?.dispose();
    this.hairAnchor?.dispose();
    this.skinMaterial.dispose();
    this.eyeMaterial.dispose();
    this.hairMaterial.dispose();
    this.eyebrowMaterial.dispose();
  }
}
