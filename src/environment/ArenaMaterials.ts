import { Color3, PBRMaterial, Scene, Texture } from "@babylonjs/core";
import type { GraphicsConfig } from "../rendering/GraphicsSettings";
import { resolveAssetUrl } from "../utils/AssetPath";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";

export type ArenaSurfaceId =
  | "ancient_stone"
  | "compacted_earth"
  | "fine_sand"
  | "gravel"
  | "weathered_rock";

interface SurfaceMaterialSpec {
  readonly id: ArenaSurfaceId;
  readonly uScale: number;
  readonly vScale: number;
  readonly bumpLevel: number;
  readonly ambientStrength: number;
  readonly albedoTint: Color3;
}

const SURFACE_SPECS: readonly SurfaceMaterialSpec[] = [
  {
    id: "ancient_stone",
    uScale: 1.6,
    vScale: 1.6,
    bumpLevel: 1.05,
    ambientStrength: 0.88,
    albedoTint: new Color3(0.92, 0.88, 0.82),
  },
  {
    id: "compacted_earth",
    uScale: 2.2,
    vScale: 2.2,
    bumpLevel: 0.95,
    ambientStrength: 0.85,
    albedoTint: new Color3(0.95, 0.92, 0.88),
  },
  {
    id: "fine_sand",
    uScale: 2.5,
    vScale: 2.5,
    bumpLevel: 0.78,
    ambientStrength: 0.82,
    albedoTint: new Color3(0.98, 0.95, 0.88),
  },
  {
    id: "gravel",
    uScale: 2.0,
    vScale: 2.0,
    bumpLevel: 1.2,
    ambientStrength: 0.92,
    albedoTint: new Color3(0.94, 0.92, 0.89),
  },
  {
    id: "weathered_rock",
    uScale: 1.4,
    vScale: 1.4,
    bumpLevel: 1.32,
    ambientStrength: 0.94,
    albedoTint: new Color3(0.92, 0.91, 0.9),
  },
];

/**
 * Owns all physically based material definitions for the PvP Coliseum Arena:
 * - Multi-layer non-repetitive macro PBR arena terrain material + micro detailMap
 * - World-planar UV2 (coordinatesIndex = 1) cloud-shadow modulation map shared
 *   seamlessly across terrain, ground-embedded flagstones, and coliseum masonry
 * - Dedicated ground-blended embeddedFlagstoneMaterial (harmonized hue, roughness,
 *   detailMap, and cloud shadows -> eliminates abrupt central terrain seams)
 * - Five distinct PBR surface definitions reusing all 20 arena PBR textures
 */
export class ArenaMaterials {
  private readonly scene: Scene;
  private readonly resources: ResourceTracker;

  public readonly terrainMaterial: PBRMaterial;
  public readonly outerSkirtMaterial: PBRMaterial;
  public readonly embeddedFlagstoneMaterial: PBRMaterial;
  public readonly cloudShadowTexture: Texture;
  public readonly surfaces = new Map<ArenaSurfaceId, PBRMaterial>();

  private readonly managedTextures: Texture[] = [];
  private readonly detailTexture: Texture;
  private readonly flagstoneDetailTexture: Texture;
  private cloudShadowStrength = 0.72;

  constructor(scene: Scene, resources: ResourceTracker, config: GraphicsConfig) {
    this.scene = scene;
    this.resources = resources;

    const aniso = Math.max(1, config.anisotropicFiltering);

    // 1. Seamless cloud shadow transmittance map bound to UV2 (world-planar 108m extent)
    this.cloudShadowTexture = this.loadArenaTexture("cloud_shadows.webp", aniso, false);
    this.cloudShadowTexture.uScale = 1.45;
    this.cloudShadowTexture.vScale = 1.45;
    this.cloudShadowTexture.coordinatesIndex = 1;

    // 2. Micro-detail texture for crisp close-up mineral grit & normal breakup
    this.detailTexture = this.loadArenaTexture("arena_detail.webp", aniso, false);
    this.detailTexture.uScale = 30;
    this.detailTexture.vScale = 30;

    // World-meter scaled detail texture for merged terrain-conforming flagstones
    this.flagstoneDetailTexture = this.loadArenaTexture("arena_detail.webp", aniso, false);
    this.flagstoneDetailTexture.uScale = 2.8;
    this.flagstoneDetailTexture.vScale = 2.8;

    // 3. Primary circular arena terrain PBRMaterial (1024x1024 seamless macro maps + 30x detailMap)
    const macroAlbedo = this.loadArenaTexture("arena_macro_albedo.webp", aniso, true);
    const macroNormal = this.loadArenaTexture("arena_macro_normal.webp", aniso, false);
    const macroOrm = this.loadArenaTexture("arena_macro_orm.webp", aniso, false);

    macroAlbedo.wrapU = Texture.CLAMP_ADDRESSMODE;
    macroAlbedo.wrapV = Texture.CLAMP_ADDRESSMODE;
    macroNormal.wrapU = Texture.CLAMP_ADDRESSMODE;
    macroNormal.wrapV = Texture.CLAMP_ADDRESSMODE;
    macroOrm.wrapU = Texture.CLAMP_ADDRESSMODE;
    macroOrm.wrapV = Texture.CLAMP_ADDRESSMODE;

    const terrainMat = this.resources.trackMaterial(new PBRMaterial("sb-arena-terrain-pbr", this.scene));
    terrainMat.albedoTexture = macroAlbedo;
    terrainMat.albedoColor = new Color3(0.98, 0.96, 0.93);
    terrainMat.bumpTexture = macroNormal;
    terrainMat.bumpTexture.level = 1.15;
    terrainMat.metallicTexture = macroOrm;
    terrainMat.useAmbientOcclusionFromMetallicTextureRed = true;
    terrainMat.useRoughnessFromMetallicTextureGreen = true;
    terrainMat.metallic = 1.0;
    terrainMat.roughness = 1.0;
    terrainMat.ambientTextureStrength = 0.88;
    terrainMat.environmentIntensity = 0.7;

    terrainMat.detailMap.isEnabled = true;
    terrainMat.detailMap.texture = this.detailTexture;
    terrainMat.detailMap.diffuseBlendLevel = 0.28;
    terrainMat.detailMap.bumpLevel = 0.58;
    terrainMat.detailMap.roughnessBlendLevel = 0.25;

    terrainMat.lightmapTexture = this.cloudShadowTexture;
    terrainMat.useLightmapAsShadowmap = true;
    this.terrainMaterial = terrainMat;

    // 4. Five individual PBR surface material definitions
    for (const spec of SURFACE_SPECS) {
      const mat = this.buildSurfaceMaterial(spec, aniso);
      this.surfaces.set(spec.id, mat);
    }

    // 5. Ground-embedded flagstone material harmonized to the central arena dust/stone palette
    //    Uses world-planar UV0 (1 tile = 3.6m) + world-planar UV2 cloud shadows + matching detailMap
    const flagAlb = this.loadArenaTexture("ancient_stone_albedo.webp", aniso, true);
    const flagNrm = this.loadArenaTexture("ancient_stone_normal.webp", aniso, false);
    const flagOrm = this.loadArenaTexture("ancient_stone_orm.webp", aniso, false);
    const flagMat = this.resources.trackMaterial(
      new PBRMaterial("sb-arena-embedded-flagstone-pbr", this.scene)
    );
    flagMat.albedoTexture = flagAlb;
    flagMat.albedoColor = new Color3(0.90, 0.83, 0.73); // Warm dusty stone harmonized with arena_macro center
    flagMat.bumpTexture = flagNrm;
    flagMat.bumpTexture.level = 0.95;
    flagMat.metallicTexture = flagOrm;
    flagMat.useAmbientOcclusionFromMetallicTextureRed = true;
    flagMat.useRoughnessFromMetallicTextureGreen = true;
    flagMat.metallic = 1.0;
    flagMat.roughness = 1.0;
    flagMat.ambientTextureStrength = 0.82;
    flagMat.environmentIntensity = 0.68;

    flagMat.detailMap.isEnabled = true;
    flagMat.detailMap.texture = this.flagstoneDetailTexture;
    flagMat.detailMap.diffuseBlendLevel = 0.26;
    flagMat.detailMap.bumpLevel = 0.50;
    flagMat.detailMap.roughnessBlendLevel = 0.24;

    flagMat.lightmapTexture = this.cloudShadowTexture;
    flagMat.useLightmapAsShadowmap = true;
    this.embeddedFlagstoneMaterial = flagMat;

    // 6. Distant outer wasteland skirt material harmonized to outer macro edge RGB (0.377, 0.352, 0.317)
    const skirtMat = this.resources.trackMaterial(new PBRMaterial("sb-arena-skirt-pbr", this.scene));
    const skirtAlbedo = this.loadArenaTexture("weathered_rock_albedo.webp", aniso, true);
    const skirtNormal = this.loadArenaTexture("weathered_rock_normal.webp", aniso, false);
    const skirtOrm = this.loadArenaTexture("weathered_rock_orm.webp", aniso, false);
    for (const tex of [skirtAlbedo, skirtNormal, skirtOrm]) {
      tex.uScale = 14;
      tex.vScale = 14;
    }
    skirtMat.albedoTexture = skirtAlbedo;
    skirtMat.albedoColor = new Color3(0.98, 0.96, 0.93);
    skirtMat.bumpTexture = skirtNormal;
    skirtMat.bumpTexture.level = 0.95;
    skirtMat.metallicTexture = skirtOrm;
    skirtMat.useAmbientOcclusionFromMetallicTextureRed = true;
    skirtMat.useRoughnessFromMetallicTextureGreen = true;
    skirtMat.metallic = 1.0;
    skirtMat.roughness = 1.0;
    skirtMat.ambientTextureStrength = 0.88;
    skirtMat.environmentIntensity = 0.7;
    skirtMat.lightmapTexture = this.cloudShadowTexture;
    skirtMat.useLightmapAsShadowmap = true;
    this.outerSkirtMaterial = skirtMat;

    this.applyQualityConfig(config);
    Logger.info(
      "ArenaMaterials",
      `Loaded 5 PBR surfaces + macro arena + harmonized flagstone material (${this.managedTextures.length} textures).`
    );
  }

  public getSurface(id: ArenaSurfaceId): PBRMaterial {
    const mat = this.surfaces.get(id);
    if (!mat) {
      throw new Error(`Arena surface material "${id}" was not initialized.`);
    }
    return mat;
  }

  public updateCloudShadowScroll(
    offsetU: number,
    offsetV: number,
    cloudDensity: number
  ): void {
    this.cloudShadowTexture.uOffset = offsetU % 1.0;
    this.cloudShadowTexture.vOffset = offsetV % 1.0;

    const clampedDensity = Math.max(0, Math.min(1, cloudDensity));
    this.cloudShadowTexture.level = this.cloudShadowStrength * (0.2 + 0.8 * clampedDensity);
  }

  public applyQualityConfig(config: GraphicsConfig): void {
    const aniso = Math.max(1, config.anisotropicFiltering);
    for (const tex of this.managedTextures) {
      tex.anisotropicFilteringLevel = aniso;
    }

    const isLow = config.textureQuality === "low";
    const isMedium = config.textureQuality === "medium";

    this.terrainMaterial.detailMap.isEnabled = !isLow;
    this.terrainMaterial.detailMap.bumpLevel = isMedium ? 0.38 : 0.62;
    if (this.terrainMaterial.bumpTexture) {
      this.terrainMaterial.bumpTexture.level = isLow ? 0.75 : isMedium ? 1.0 : 1.18;
    }

    this.embeddedFlagstoneMaterial.detailMap.isEnabled = !isLow;
    this.embeddedFlagstoneMaterial.detailMap.bumpLevel = isMedium ? 0.35 : 0.52;
    if (this.embeddedFlagstoneMaterial.bumpTexture) {
      this.embeddedFlagstoneMaterial.bumpTexture.level = isLow ? 0.7 : isMedium ? 0.9 : 1.02;
    }

    this.cloudShadowStrength = isLow ? 0.45 : isMedium ? 0.68 : 0.88;
  }

  private buildSurfaceMaterial(spec: SurfaceMaterialSpec, aniso: number): PBRMaterial {
    const albedo = this.loadArenaTexture(`${spec.id}_albedo.webp`, aniso, true);
    const normal = this.loadArenaTexture(`${spec.id}_normal.webp`, aniso, false);
    const orm = this.loadArenaTexture(`${spec.id}_orm.webp`, aniso, false);

    for (const tex of [albedo, normal, orm]) {
      tex.uScale = spec.uScale;
      tex.vScale = spec.vScale;
    }

    const mat = this.resources.trackMaterial(new PBRMaterial(`sb-pbr-${spec.id}`, this.scene));
    mat.albedoTexture = albedo;
    mat.albedoColor = spec.albedoTint.clone();
    mat.bumpTexture = normal;
    mat.bumpTexture.level = spec.bumpLevel;
    mat.metallicTexture = orm;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.metallic = 1.0;
    mat.roughness = 1.0;
    mat.ambientTextureStrength = spec.ambientStrength;
    mat.environmentIntensity = 0.68;
    return mat;
  }

  private loadArenaTexture(filename: string, aniso: number, _isSrgb: boolean): Texture {
    const url = resolveAssetUrl(`assets/textures/arena/${filename}`);
    const tex = new Texture(url, this.scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
    tex.anisotropicFilteringLevel = aniso;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    this.resources.trackTexture(tex);
    this.managedTextures.push(tex);
    return tex;
  }
}
