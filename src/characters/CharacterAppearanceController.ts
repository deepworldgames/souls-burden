import {
  Color3,
  MeshBuilder,
  PBRMaterial,
  TransformNode,
  Vector3,
  type AbstractMesh,
  Mesh,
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

interface EyeGeometrySet {
  side: -1 | 1;
  iris: Mesh;
  pupil: Mesh;
  highlight: Mesh;
}

const APPEARANCE_STORAGE_KEY = "sb_character_appearance_v1";
const MORPH_STORAGE_KEY = "sb_character_morphs_v1";

function clamp01(value: number | undefined, fallback = 0.5): number {
  const safe = Number.isFinite(value) ? (value as number) : fallback;
  return Math.max(0, Math.min(1, safe));
}

/**
 * Builds the shared runtime face for both Character Creator and PvP.
 * Facial parts are separate 3D meshes attached to the shared head bone.
 * The imported eye shell is hidden because its current presentation reads as
 * dark orbital patches; the replacement eyes are independently shaded and
 * driven by the creator's eye morph controls.
 */
export class CharacterAppearanceController {
  private readonly scene: Scene;
  private readonly bodyType: CharacterBodyType;
  private readonly skinMaterial: PBRMaterial;
  private readonly hairMaterial: PBRMaterial;
  private readonly eyebrowMaterial: PBRMaterial;
  private readonly scleraMaterial: PBRMaterial;
  private readonly irisMaterial: PBRMaterial;
  private readonly pupilMaterial: PBRMaterial;
  private readonly eyeHighlightMaterial: PBRMaterial;
  private readonly lipMaterial: PBRMaterial;
  private readonly mouthMaterial: PBRMaterial;
  private readonly earInnerMaterial: PBRMaterial;
  private readonly state: CharacterAppearanceState;

  private hairAnchor: TransformNode | null = null;
  private readonly hairMeshes: Mesh[] = [];
  private readonly faceMeshes: Mesh[] = [];
  private readonly eyeSets: EyeGeometrySet[] = [];
  private readonly eyelidMeshes: Mesh[] = [];

  private browMeshL: Mesh | null = null;
  private browMeshR: Mesh | null = null;
  private noseBridge: Mesh | null = null;
  private noseTip: Mesh | null = null;
  private readonly nostrilMeshes: Mesh[] = [];
  private mouthLine: Mesh | null = null;
  private upperLip: Mesh | null = null;
  private lowerLip: Mesh | null = null;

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
    this.hairMaterial = CharacterAppearanceMaterialFactory.createHairMaterial(scene, `sb_${bodyType}_hair_mat`, this.state.hairColorHex);
    this.eyebrowMaterial = CharacterAppearanceMaterialFactory.createHairMaterial(scene, `sb_${bodyType}_brow_mat`, this.state.eyebrowColorHex);

    this.scleraMaterial = this.createSolidMaterial(`sb_${bodyType}_sclera_mat`, "#eeeae4", 0.2);
    this.irisMaterial = this.createSolidMaterial(`sb_${bodyType}_iris_mat`, this.state.irisColorHex, 0.28);
    this.pupilMaterial = this.createSolidMaterial(`sb_${bodyType}_pupil_mat`, "#08090b", 0.12);
    this.eyeHighlightMaterial = this.createSolidMaterial(`sb_${bodyType}_eye_highlight_mat`, "#ffffff", 0.08);
    this.lipMaterial = this.createSolidMaterial(`sb_${bodyType}_lip_mat`, "#9a5d55", 0.58);
    this.mouthMaterial = this.createSolidMaterial(`sb_${bodyType}_mouth_mat`, "#351d1b", 0.82);
    this.earInnerMaterial = this.createSolidMaterial(`sb_${bodyType}_ear_inner_mat`, "#bd8778", 0.72);

    if (bodyMesh) bodyMesh.material = this.skinMaterial;
    if (eyeMesh) {
      // Reuse the two correctly modeled and skinned eyeballs in the GLB.
      // Their original neutral material is dark blue-grey; use a real sclera
      // finish and add only iris/pupil details in head-bone local coordinates.
      eyeMesh.material = this.scleraMaterial;
      eyeMesh.isVisible = true;
    }

    this.attachHeadAccessories(bodyMesh, skeleton);
  }

  private createSolidMaterial(name: string, hex: string, roughness: number): PBRMaterial {
    const material = new PBRMaterial(name, this.scene);
    material.albedoColor = Color3.FromHexString(hex);
    material.metallic = 0;
    material.roughness = roughness;
    return material;
  }

  private createEllipsoid(
    name: string,
    size: { x: number; y: number; z: number },
    position: { x: number; y: number; z: number },
    material: PBRMaterial
  ): Mesh {
    const mesh = MeshBuilder.CreateSphere(
      name,
      {
        diameterX: size.x,
        diameterY: size.y,
        diameterZ: size.z,
        segments: 24,
      },
      this.scene
    );
    mesh.position.set(position.x, position.y, position.z);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.parent = this.hairAnchor;
    this.faceMeshes.push(mesh);
    return mesh;
  }

  private attachHeadAccessories(bodyMesh: AbstractMesh | null, skeleton: Skeleton | null): void {
    const headBone = skeleton?.bones.find((bone) => bone.name === "head") ?? null;
    if (!headBone || !bodyMesh) return;

    this.hairAnchor = new TransformNode(`sb_${this.bodyType}_head_accessories`, this.scene);
    this.hairAnchor.attachToBone(headBone, bodyMesh);
    this.createFacialGeometry();
    this.setEyebrowThickness(this.state.eyebrowThickness);
    this.setHairStyle(this.state.hairStyle);
    this.setHairLengthScale(this.state.hairLengthScale);
  }

  private createFacialGeometry(): void {
    // The base GLB's sb_eyes_mesh is already modeled and skinned.
    // Its measured head-local centers are x=+/-0.031, y=0.08268, z=0.08588.
    // Add only the iris, pupil and small catchlight; do not duplicate eyeballs.
    const eyeCenterY = 0.08268;
    for (const side of [-1, 1] as const) {
      const eyeX = side * 0.031;
      const iris = this.createEllipsoid(
        `sb_${this.bodyType}_eye_iris_${side}`,
        { x: 0.0105, y: 0.0105, z: 0.0020 },
        { x: eyeX, y: eyeCenterY, z: 0.0988 },
        this.irisMaterial
      );
      const pupil = this.createEllipsoid(
        `sb_${this.bodyType}_eye_pupil_${side}`,
        { x: 0.0052, y: 0.0066, z: 0.0012 },
        { x: eyeX, y: eyeCenterY, z: 0.1004 },
        this.pupilMaterial
      );
      const highlight = this.createEllipsoid(
        `sb_${this.bodyType}_eye_glint_${side}`,
        { x: 0.0021, y: 0.0021, z: 0.0008 },
        { x: eyeX - side * 0.0022, y: eyeCenterY + 0.0025, z: 0.1014 },
        this.eyeHighlightMaterial
      );
      this.eyeSets.push({ side, iris, pupil, highlight });

      const upperPath = [
        new Vector3(eyeX - 0.012, eyeCenterY, 0.095),
        new Vector3(eyeX - 0.006, eyeCenterY + 0.0055, 0.096),
        new Vector3(eyeX, eyeCenterY + 0.007, 0.097),
        new Vector3(eyeX + 0.006, eyeCenterY + 0.0055, 0.096),
        new Vector3(eyeX + 0.012, eyeCenterY, 0.095),
      ];
      const lowerPath = [
        new Vector3(eyeX - 0.012, eyeCenterY, 0.095),
        new Vector3(eyeX - 0.006, eyeCenterY - 0.0045, 0.096),
        new Vector3(eyeX, eyeCenterY - 0.0055, 0.097),
        new Vector3(eyeX + 0.006, eyeCenterY - 0.0045, 0.096),
        new Vector3(eyeX + 0.012, eyeCenterY, 0.095),
      ];
      for (const [label, path] of [["upper", upperPath], ["lower", lowerPath]] as const) {
        const lid = MeshBuilder.CreateTube(
          `sb_${this.bodyType}_eyelid_${label}_${side}`,
          { path, radius: 0.0016, tessellation: 8, cap: Mesh.CAP_ALL },
          this.scene
        );
        lid.material = this.skinMaterial;
        lid.parent = this.hairAnchor;
        lid.isPickable = false;
        this.eyelidMeshes.push(lid);
      }
    }

    // Brows are aligned to the real orbital ridge, not the old low eye position.
    this.browMeshL = this.createEllipsoid(
      `sb_${this.bodyType}_brow_l`,
      { x: 0.033, y: 0.004, z: 0.004 },
      { x: -0.034, y: 0.116, z: 0.095 },
      this.eyebrowMaterial
    );
    this.browMeshR = this.createEllipsoid(
      `sb_${this.bodyType}_brow_r`,
      { x: 0.033, y: 0.004, z: 0.004 },
      { x: 0.034, y: 0.116, z: 0.095 },
      this.eyebrowMaterial
    );

    // Nose follows the center of the model's front surface (around z=0.105).
    // A tapered bridge and overlapping tip read as one connected feature.
    this.noseBridge = MeshBuilder.CreateCylinder(
      `sb_${this.bodyType}_nose_bridge`,
      { height: 0.050, diameterTop: 0.010, diameterBottom: 0.018, tessellation: 20 },
      this.scene
    );
    this.noseBridge.position.set(0, 0.018, 0.108);
    this.noseBridge.material = this.skinMaterial;
    this.noseBridge.parent = this.hairAnchor;
    this.noseBridge.isPickable = false;
    this.faceMeshes.push(this.noseBridge);

    this.noseTip = this.createEllipsoid(
      `sb_${this.bodyType}_nose_tip`,
      { x: 0.022, y: 0.015, z: 0.016 },
      { x: 0, y: -0.006, z: 0.121 },
      this.skinMaterial
    );
    for (const side of [-1, 1] as const) {
      const nostril = this.createEllipsoid(
        `sb_${this.bodyType}_nostril_${side}`,
        { x: 0.0032, y: 0.0018, z: 0.0012 },
        { x: side * 0.007, y: -0.015, z: 0.132 },
        this.mouthMaterial
      );
      this.nostrilMeshes.push(nostril);
    }

    // Mouth is placed on the measured lower-face region (head-local y ~= -0.055).
    this.mouthLine = this.createEllipsoid(
      `sb_${this.bodyType}_mouth_opening`,
      { x: 0.034, y: 0.0020, z: 0.0016 },
      { x: 0, y: -0.054, z: 0.107 },
      this.mouthMaterial
    );
    this.upperLip = this.createEllipsoid(
      `sb_${this.bodyType}_upper_lip`,
      { x: 0.036, y: 0.0040, z: 0.0030 },
      { x: 0, y: -0.051, z: 0.110 },
      this.lipMaterial
    );
    this.lowerLip = this.createEllipsoid(
      `sb_${this.bodyType}_lower_lip`,
      { x: 0.033, y: 0.0040, z: 0.0030 },
      { x: 0, y: -0.058, z: 0.109 },
      this.lipMaterial
    );

    // Ears overlap the skull sides (the base head width is ~0.18 m here).
    for (const side of [-1, 1] as const) {
      this.createEllipsoid(
        `sb_${this.bodyType}_ear_outer_${side}`,
        { x: 0.022, y: 0.042, z: 0.014 },
        { x: side * 0.096, y: 0.022, z: -0.006 },
        this.skinMaterial
      );
      this.createEllipsoid(
        `sb_${this.bodyType}_ear_inner_${side}`,
        { x: 0.006, y: 0.021, z: 0.0025 },
        { x: side * 0.098, y: 0.022, z: 0.004 },
        this.earInnerMaterial
      );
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
    if (partial.eyebrowColorHex) this.setEyebrowColor(partial.eyebrowColorHex);
    if (partial.eyebrowThickness !== undefined) this.setEyebrowThickness(partial.eyebrowThickness);
    if (partial.hairStyle) this.setHairStyle(partial.hairStyle);
    if (partial.hairLengthScale !== undefined) this.setHairLengthScale(partial.hairLengthScale);
  }

  public applyMorphValues(values: Partial<Record<HumanoidMorphTargetId, number>>): void {
    if (!this.hairAnchor) return;

    const eyeSize = 0.82 + clamp01(values.face_eye_size) * 0.36;
    const eyeSpacing = 0.84 + clamp01(values.face_eye_spacing) * 0.32;
    const eyeHeight = 0.08268 + (clamp01(values.face_eye_height) - 0.5) * 0.018;
    const eyeTilt = (clamp01(values.face_eye_tilt) - 0.5) * 0.3;

    for (const eye of this.eyeSets) {
      const x = eye.side * 0.031 * eyeSpacing;
      eye.iris.position.x = x;
      eye.pupil.position.x = x;
      eye.highlight.position.x = x - eye.side * 0.0022;
      eye.iris.position.y = eyeHeight;
      eye.pupil.position.y = eyeHeight;
      eye.highlight.position.y = eyeHeight + 0.0025;
      eye.iris.scaling.set(eyeSize, eyeSize, 1);
      eye.pupil.scaling.set(eyeSize, eyeSize, 1);
      eye.highlight.scaling.set(eyeSize, eyeSize, 1);
      eye.iris.rotation.z = eye.side * eyeTilt;
      eye.pupil.rotation.z = eye.side * eyeTilt;
      eye.highlight.rotation.z = eye.side * eyeTilt;
    }

    const noseWidth = 0.82 + clamp01(values.face_nose_width) * 0.36;
    const noseLength = 0.82 + clamp01(values.face_nose_length) * 0.36;
    const noseProjection = 0.85 + clamp01(values.face_nose_bridge) * 0.3;
    this.noseBridge?.scaling.set(noseWidth, noseLength, noseProjection);
    this.noseTip?.scaling.set(
      0.82 + clamp01(values.face_nose_tip) * 0.36,
      0.9 + clamp01(values.face_nose_tip) * 0.2,
      noseProjection
    );
    for (const nostril of this.nostrilMeshes) {
      nostril.scaling.x = noseWidth;
    }

    const mouthWidth = 0.82 + clamp01(values.face_mouth_width) * 0.36;
    const lipFullness = 0.78 + clamp01(values.face_lip_fullness) * 0.44;
    if (this.mouthLine) this.mouthLine.scaling.x = mouthWidth;
    if (this.upperLip) {
      this.upperLip.scaling.x = mouthWidth;
      this.upperLip.scaling.y = lipFullness;
    }
    if (this.lowerLip) {
      this.lowerLip.scaling.x = mouthWidth;
      this.lowerLip.scaling.y = lipFullness;
    }

    const browY = 0.116 + (clamp01(values.face_brow_height) - 0.5) * 0.012;
    if (this.browMeshL) this.browMeshL.position.y = browY;
    if (this.browMeshR) this.browMeshR.position.y = browY;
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
    this.irisMaterial.albedoColor = Color3.FromHexString(hex);
    this.irisMaterial.albedoColor = Color3.FromHexString(hex);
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
    for (const mesh of this.hairMeshes) {
      mesh.scaling.y = scale;
    }
  }

  public setHairStyle(styleName: string): void {
    this.state.hairStyle = styleName;
    for (const mesh of this.hairMeshes) mesh.dispose();
    this.hairMeshes.length = 0;
    if (!this.hairAnchor || styleName === "Raspado") return;

    // Fit the cap to the GLB's measured cranium (top ~= head-local y 0.145).
    // The complete sphere has no sliced side flaps and sits behind the brow line.
    const capHeight =
      styleName === "Longo Solto" ? 0.15 :
      styleName === "Médio Guerreiro" ? 0.14 : 0.13;
    const cap = MeshBuilder.CreateSphere(
      `sb_${this.bodyType}_hair_cap`,
      { diameterX: 0.205, diameterY: capHeight, diameterZ: 0.18, segments: 32 },
      this.scene
    );
    cap.position = new Vector3(0, 0.17, -0.005);
    cap.material = this.hairMaterial;
    cap.parent = this.hairAnchor;
    cap.isPickable = false;
    this.hairMeshes.push(cap);

    // Medium/long rear locks remain behind the ears and outside the face plane.
    if (styleName === "Médio Guerreiro" || styleName === "Longo Solto") {
      const lockHeight = styleName === "Longo Solto" ? 0.22 : 0.14;
      for (const side of [-1, 1] as const) {
        const lock = MeshBuilder.CreateSphere(
          `sb_${this.bodyType}_hair_back_lock_${side}`,
          { diameterX: 0.045, diameterY: lockHeight, diameterZ: 0.052, segments: 20 },
          this.scene
        );
        lock.position = new Vector3(side * 0.062, 0.015, -0.105);
        lock.material = this.hairMaterial;
        lock.parent = this.hairAnchor;
        lock.isPickable = false;
        this.hairMeshes.push(lock);
      }
    }

    this.setHairLengthScale(this.state.hairLengthScale);
  }

  public dispose(): void {
    for (const mesh of this.hairMeshes) mesh.dispose();
    for (const mesh of this.faceMeshes) mesh.dispose();
    for (const mesh of this.eyelidMeshes) mesh.dispose();
    this.hairMeshes.length = 0;
    this.faceMeshes.length = 0;
    this.eyelidMeshes.length = 0;
    this.eyeSets.length = 0;
    this.hairAnchor?.dispose();
    this.skinMaterial.dispose();
    this.hairMaterial.dispose();
    this.eyebrowMaterial.dispose();
    this.scleraMaterial.dispose();
    this.irisMaterial.dispose();
    this.pupilMaterial.dispose();
    this.eyeHighlightMaterial.dispose();
    this.lipMaterial.dispose();
    this.mouthMaterial.dispose();
    this.earInnerMaterial.dispose();
  }
}
