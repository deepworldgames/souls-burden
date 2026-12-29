import {
  Color3,
  DynamicTexture,
  PBRMaterial,
  Texture,
  type Scene,
} from "@babylonjs/core";
import type { CharacterBodyType } from "./CharacterAssetProfile";
import { resolveAssetUrl } from "../utils/AssetPath";

export interface CharacterAppearanceParams {
  skinToneHex: string;
  skinRoughness: number;
  subsurfaceIntensity: number;
  irisColorHex: string;
  hairColorHex: string;
  eyebrowColorHex: string;
  isMobile: boolean;
}

export const DEFAULT_APPEARANCE_PARAMS: CharacterAppearanceParams = {
  skinToneHex: "#ebd0be", // Pele clara natural padrão
  skinRoughness: 0.52,
  subsurfaceIntensity: 0.28,
  irisColorHex: "#4b6e56",
  hairColorHex: "#2a201a",
  eyebrowColorHex: "#2a201a",
  isMobile: false,
};

export interface CharacterPBRTexturePaths {
  skinAlbedo?: string;
  skinNormal?: string;
  skinOrm?: string;
  irisAlbedo?: string;
}

/**
 * Generates a seamless procedural skin micro-detail albedo texture (pores + subtle tonal variation)
 * so neither male nor female characters ever render with a flat uniform color.
 */
function createProceduralSkinAlbedo(scene: Scene, name: string, baseHex: string): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  const base = Color3.FromHexString(baseHex);
  const r0 = Math.round(base.r * 255);
  const g0 = Math.round(base.g * 255);
  const b0 = Math.round(base.b * 255);

  ctx.fillStyle = `rgb(${r0},${g0},${b0})`;
  ctx.fillRect(0, 0, size, size);

  // Subtle organic skin mottling & micro-pores (tileable deterministic pattern)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 1 + rand() * 3.5;
    const delta = (rand() - 0.5) * 14;
    const r = Math.max(0, Math.min(255, Math.round(r0 + delta * 1.1)));
    const g = Math.max(0, Math.min(255, Math.round(g0 + delta * 0.85)));
    const b = Math.max(0, Math.min(255, Math.round(b0 + delta * 0.75)));
    ctx.fillStyle = `rgba(${r},${g},${b},0.18)`;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  tex.update(true);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  return tex;
}

/**
 * Generates a realistic 3D eye texture (sclera, limbal ring, radial iris fibers, dark pupil).
 */
function createProceduralEyeTexture(scene: Scene, name: string, irisHex: string): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Sclera (off-white with subtle warm edge)
  const scleraGrad = ctx.createRadialGradient(cx, cy, size * 0.16, cx, cy, size * 0.5);
  scleraGrad.addColorStop(0, "#f4f1ec");
  scleraGrad.addColorStop(0.75, "#ebe4dc");
  scleraGrad.addColorStop(1, "#d8c4bc");
  ctx.fillStyle = scleraGrad;
  ctx.fillRect(0, 0, size, size);

  // Limbal ring
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.19, 0, Math.PI * 2);
  ctx.fillStyle = "#1c2024";
  ctx.fill();

  // Iris base
  const iris = Color3.FromHexString(irisHex);
  const ir = Math.round(iris.r * 255);
  const ig = Math.round(iris.g * 255);
  const ib = Math.round(iris.b * 255);
  const irisGrad = ctx.createRadialGradient(cx, cy, size * 0.06, cx, cy, size * 0.18);
  irisGrad.addColorStop(0, `rgb(${Math.min(255, ir + 35)},${Math.min(255, ig + 30)},${Math.min(255, ib + 15)})`);
  irisGrad.addColorStop(0.65, `rgb(${ir},${ig},${ib})`);
  irisGrad.addColorStop(1, `rgb(${Math.max(0, ir - 45)},${Math.max(0, ig - 45)},${Math.max(0, ib - 45)})`);
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.175, 0, Math.PI * 2);
  ctx.fillStyle = irisGrad;
  ctx.fill();

  // Radial iris fibers
  ctx.strokeStyle = `rgba(${Math.min(255, ir + 55)},${Math.min(255, ig + 45)},${Math.min(255, ib + 35)},0.28)`;
  ctx.lineWidth = 1.2;
  for (let a = 0; a < 96; a++) {
    const angle = (a / 96) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * size * 0.075, cy + Math.sin(angle) * size * 0.075);
    ctx.lineTo(cx + Math.cos(angle) * size * 0.17, cy + Math.sin(angle) * size * 0.17);
    ctx.stroke();
  }

  // Pupil
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.072, 0, Math.PI * 2);
  ctx.fillStyle = "#090a0c";
  ctx.fill();

  tex.update(true);
  return tex;
}

export class CharacterAppearanceMaterialFactory {
  static createSkinMaterial(
    scene: Scene,
    bodyType: CharacterBodyType,
    params: CharacterAppearanceParams = DEFAULT_APPEARANCE_PARAMS,
    texturePaths?: CharacterPBRTexturePaths,
    sourceMaterial?: PBRMaterial
  ): PBRMaterial {
    // Prefer the material authored and packed with the GLB. Its UV layout is
    // the source of truth; an external atlas can have a different unwrap and
    // produce the visible polygon/patch artifacts seen in Creator and Arena.
    if (sourceMaterial) {
      const cloned = sourceMaterial.clone(`sb_${bodyType}_pbr_skin`);
      if (cloned) {
        cloned.albedoColor = Color3.FromHexString(params.skinToneHex);
        cloned.metallic = 0.0;
        cloned.roughness = Math.max(0.58, params.skinRoughness);

        // The V4 normal/ORM maps produce broad faceted shading in Babylon on
        // the skinned runtime mesh. Keep the GLB-authored albedo/UVs, but use
        // smooth mesh normals until a tangent-space-compatible normal bake
        // has been validated in the actual Arena renderer.
        cloned.bumpTexture = null;
        cloned.metallicTexture = null;
        cloned.useRoughnessFromMetallicTextureGreen = false;
        cloned.useAmbientOcclusionFromMetallicTextureRed = false;
        cloned.subSurface.isTranslucencyEnabled = !params.isMobile;
        cloned.subSurface.translucencyIntensity = params.subsurfaceIntensity;
        cloned.subSurface.tintColor = new Color3(0.88, 0.52, 0.42);
        cloned.environmentIntensity = 0.9;
        return cloned;
      }
    }

    const mat = new PBRMaterial(`sb_${bodyType}_pbr_skin`, scene);
    mat.albedoColor = Color3.FromHexString(params.skinToneHex);
    mat.metallic = 0.0;
    mat.roughness = params.skinRoughness;

    if (texturePaths?.skinAlbedo) {
      mat.albedoTexture = new Texture(resolveAssetUrl(texturePaths.skinAlbedo), scene);
    } else {
      mat.albedoTexture = createProceduralSkinAlbedo(scene, `sb_${bodyType}_proc_skin_albedo`, "#ffffff");
    }

    if (texturePaths?.skinNormal) {
      mat.bumpTexture = new Texture(resolveAssetUrl(texturePaths.skinNormal), scene);
      mat.bumpTexture.level = 0.75;
    }

    if (texturePaths?.skinOrm) {
      const orm = new Texture(resolveAssetUrl(texturePaths.skinOrm), scene);
      mat.metallicTexture = orm;
      mat.useRoughnessFromMetallicTextureGreen = true;
      mat.useAmbientOcclusionFromMetallicTextureRed = true;
    }

    // Native Babylon.js Subsurface Translucency (safe on PC & iOS WebGL2)
    mat.subSurface.isTranslucencyEnabled = !params.isMobile;
    mat.subSurface.translucencyIntensity = params.subsurfaceIntensity;
    mat.subSurface.tintColor = new Color3(0.88, 0.52, 0.42);

    mat.environmentIntensity = 0.9;
    return mat;
  }

  static createEyeMaterial(
    scene: Scene,
    bodyType: CharacterBodyType,
    params: CharacterAppearanceParams = DEFAULT_APPEARANCE_PARAMS,
    irisTexturePath?: string
  ): PBRMaterial {
    const mat = new PBRMaterial(`sb_${bodyType}_pbr_eyes`, scene);
    mat.albedoColor = Color3.White();
    mat.metallic = 0.0;
    mat.roughness = 0.08;
    mat.albedoTexture = irisTexturePath
      ? new Texture(resolveAssetUrl(irisTexturePath), scene)
      : createProceduralEyeTexture(scene, `sb_${bodyType}_proc_eye`, params.irisColorHex);

    // Corneal wetness & specular reflection
    mat.clearCoat.isEnabled = true;
    mat.clearCoat.intensity = 1.0;
    mat.clearCoat.roughness = 0.03;
    mat.clearCoat.indexOfRefraction = 1.376;

    return mat;
  }

  static createHairMaterial(scene: Scene, name: string, colorHex: string): PBRMaterial {
    const mat = new PBRMaterial(name, scene);
    mat.albedoColor = Color3.FromHexString(colorHex);
    mat.metallic = 0.04;
    mat.roughness = 0.62;
    mat.anisotropy.isEnabled = true;
    mat.anisotropy.intensity = 0.45;
    return mat;
  }

  static updateEyeIrisColor(scene: Scene, eyeMat: PBRMaterial, bodyType: CharacterBodyType, irisHex: string): void {
    if (eyeMat.albedoTexture) {
      eyeMat.albedoTexture.dispose();
    }
    eyeMat.albedoTexture = createProceduralEyeTexture(scene, `sb_${bodyType}_proc_eye_${Date.now()}`, irisHex);
  }
}
