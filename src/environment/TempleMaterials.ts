import { Color3, PBRMaterial, Scene, Texture } from "@babylonjs/core";
import type { GraphicsConfig } from "../rendering/GraphicsSettings";
import { resolveAssetUrl } from "../utils/AssetPath";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";
import type { ArenaMaterials } from "./ArenaMaterials";

/**
 * Architectural & environmental polish PBR material library:
 * - Preserves the 4 Module 02B.1–02B.3 stone materials with subtle albedo/roughness
 *   detail modulation and synchronized world-planar UV2 cloud shadows.
 * - Adds 4 shared Module 02B.4 polish materials:
 *   1. rubbleEarthMaterial     : ground-integration soil/rubble transition collars
 *   2. weatheringCrackMaterial : architectural & terrain fracture/impact decals (zOffset protected)
 *   3. mossPatchMaterial       : dark-fantasy damp moss/lichen weathering patches
 *   4. scrubFoliageMaterial    : alpha-tested dry battlefield scrub grass tufts
 */
export class TempleMaterials {
  private readonly scene: Scene;
  private readonly resources: ResourceTracker;

  public readonly templeAshlar: PBRMaterial;
  public readonly templeDarkStone: PBRMaterial;
  public readonly templeCarvedStone: PBRMaterial;
  public readonly perimeterStone: PBRMaterial;

  // Module 02B.4 shared environmental polish materials
  public readonly rubbleEarthMaterial: PBRMaterial;
  public readonly weatheringCrackMaterial: PBRMaterial;
  public readonly mossPatchMaterial: PBRMaterial;
  public readonly scrubFoliageMaterial: PBRMaterial;

  private readonly managedTextures: Texture[] = [];
  private readonly textureCache = new Map<string, Texture>();
  private readonly detailTexture: Texture;

  constructor(
    scene: Scene,
    arenaMaterials: ArenaMaterials,
    resources: ResourceTracker,
    config: GraphicsConfig
  ) {
    this.scene = scene;
    this.resources = resources;

    const aniso = Math.max(1, config.anisotropicFiltering);

    // Shared micro-detail map for close-up stone grain & chiselled roughness breakup
    this.detailTexture = this.loadTex("arena_detail.webp", aniso, 3.0, 3.0);

    // 1. Primary Monumental Temple Ashlar (ancient_stone maps with 1:1 world-meter UV scale)
    this.templeAshlar = this.buildArchMaterial(
      "sb-arch-temple-ashlar",
      "ancient_stone",
      new Color3(0.92, 0.89, 0.84),
      1.18,
      0.92,
      aniso,
      arenaMaterials.cloudShadowTexture
    );

    // 2. Dark Soot-Stained Basalt/Foundation Masonry (anchors bases & sanctum backdrop)
    this.templeDarkStone = this.buildArchMaterial(
      "sb-arch-temple-dark",
      "weathered_rock",
      new Color3(0.68, 0.66, 0.64),
      1.32,
      0.95,
      aniso,
      arenaMaterials.cloudShadowTexture
    );

    // 3. Weathered Carved Ornamental Stone (capitals, arch voussoirs, cornices, statues)
    this.templeCarvedStone = this.buildArchMaterial(
      "sb-arch-temple-carved",
      "ancient_stone",
      new Color3(1.01, 0.96, 0.87),
      1.08,
      0.88,
      aniso,
      arenaMaterials.cloudShadowTexture
    );

    // 4. Cyclopean Coliseum Perimeter Wall Masonry (weathered limestone + dark crevices)
    this.perimeterStone = this.buildArchMaterial(
      "sb-arch-perimeter-stone",
      "ancient_stone",
      new Color3(0.82, 0.79, 0.75),
      1.26,
      0.94,
      aniso,
      arenaMaterials.cloudShadowTexture
    );

    // 5. Ground-Integration Earthen Rubble Collar Material (blends structure bases into terrain)
    this.rubbleEarthMaterial = this.buildArchMaterial(
      "sb-polish-rubble-earth",
      "compacted_earth",
      new Color3(0.98, 0.96, 0.92),
      0.96,
      0.9,
      aniso,
      arenaMaterials.cloudShadowTexture
    );

    // 6. Architectural & Terrain Fracture / Impact Scar Decal Material (zero z-fighting via zOffset)
    const crackTex = this.loadTex("weathering_cracks_decal.webp", aniso, 1.0, 1.0);
    crackTex.hasAlpha = true;
    crackTex.wrapU = Texture.CLAMP_ADDRESSMODE;
    crackTex.wrapV = Texture.CLAMP_ADDRESSMODE;

    const crackMat = this.resources.trackMaterial(
      new PBRMaterial("sb-polish-weathering-cracks", this.scene)
    );
    crackMat.albedoTexture = crackTex;
    crackMat.useAlphaFromAlbedoTexture = true;
    crackMat.transparencyMode = PBRMaterial.MATERIAL_ALPHABLEND;
    crackMat.albedoColor = new Color3(0.95, 0.92, 0.88);
    crackMat.metallic = 0.02;
    crackMat.roughness = 0.94;
    crackMat.disableDepthWrite = true;
    crackMat.zOffset = -2.0;
    crackMat.zOffsetUnits = -2.0;
    crackMat.environmentIntensity = 0.5;
    crackMat.lightmapTexture = arenaMaterials.cloudShadowTexture;
    crackMat.useLightmapAsShadowmap = true;
    this.weatheringCrackMaterial = crackMat;

    // 7. Dark-Fantasy Damp Moss & Lichen Weathering Material (subtle desaturated olive-slate)
    const mossTex = this.loadTex("moss_lichen_patch.webp", aniso, 1.0, 1.0);
    mossTex.hasAlpha = true;
    mossTex.wrapU = Texture.CLAMP_ADDRESSMODE;
    mossTex.wrapV = Texture.CLAMP_ADDRESSMODE;

    const mossMat = this.resources.trackMaterial(
      new PBRMaterial("sb-polish-moss-patch", this.scene)
    );
    mossMat.albedoTexture = mossTex;
    mossMat.useAlphaFromAlbedoTexture = true;
    mossMat.transparencyMode = PBRMaterial.MATERIAL_ALPHABLEND;
    mossMat.albedoColor = new Color3(0.92, 0.95, 0.88);
    mossMat.metallic = 0.01;
    mossMat.roughness = 0.93;
    mossMat.disableDepthWrite = true;
    mossMat.zOffset = -1.5;
    mossMat.zOffsetUnits = -1.5;
    mossMat.environmentIntensity = 0.55;
    mossMat.lightmapTexture = arenaMaterials.cloudShadowTexture;
    mossMat.useLightmapAsShadowmap = true;
    this.mossPatchMaterial = mossMat;

    // 8. Limited Dry Battlefield Scrub Vegetation Material (alpha-tested crossed cards)
    const scrubTex = this.loadTex("foliage_tuft_alpha.webp", aniso, 1.0, 1.0);
    scrubTex.hasAlpha = true;
    scrubTex.wrapU = Texture.CLAMP_ADDRESSMODE;
    scrubTex.wrapV = Texture.CLAMP_ADDRESSMODE;

    const scrubMat = this.resources.trackMaterial(
      new PBRMaterial("sb-polish-scrub-foliage", this.scene)
    );
    scrubMat.albedoTexture = scrubTex;
    scrubMat.useAlphaFromAlbedoTexture = true;
    scrubMat.transparencyMode = PBRMaterial.MATERIAL_ALPHATEST;
    scrubMat.alphaCutOff = 0.42;
    scrubMat.backFaceCulling = false;
    scrubMat.albedoColor = new Color3(0.94, 0.9, 0.82);
    scrubMat.metallic = 0.0;
    scrubMat.roughness = 0.89;
    scrubMat.environmentIntensity = 0.6;
    scrubMat.lightmapTexture = arenaMaterials.cloudShadowTexture;
    scrubMat.useLightmapAsShadowmap = true;
    this.scrubFoliageMaterial = scrubMat;

    this.applyQualityConfig(config);
    Logger.info(
      "TempleMaterials",
      `Initialized 4 architectural + 4 environmental polish PBR materials (${this.managedTextures.length} texture bindings).`
    );
  }

  public applyQualityConfig(config: GraphicsConfig): void {
    const aniso = Math.max(1, config.anisotropicFiltering);
    for (const tex of this.managedTextures) {
      tex.anisotropicFilteringLevel = aniso;
    }

    const isLow = config.textureQuality === "low";
    const isMedium = config.textureQuality === "medium";
    const bumpMult = isLow ? 0.74 : isMedium ? 0.98 : 1.18;

    const stoneMats = [
      this.templeAshlar,
      this.templeDarkStone,
      this.templeCarvedStone,
      this.perimeterStone,
      this.rubbleEarthMaterial,
    ];

    for (const mat of stoneMats) {
      mat.detailMap.isEnabled = !isLow;
      mat.detailMap.diffuseBlendLevel = isMedium ? 0.22 : 0.28;
      mat.detailMap.bumpLevel = isMedium ? 0.38 : 0.58;
      mat.detailMap.roughnessBlendLevel = isMedium ? 0.24 : 0.32;
      if (mat.bumpTexture) {
        mat.bumpTexture.level = bumpMult;
      }
    }
  }

  private buildArchMaterial(
    name: string,
    texPrefix: "ancient_stone" | "weathered_rock" | "compacted_earth",
    tint: Color3,
    bumpLevel: number,
    aoStrength: number,
    aniso: number,
    cloudShadowTex: Texture | null
  ): PBRMaterial {
    const albedo = this.loadTex(`${texPrefix}_albedo.webp`, aniso, 1.0, 1.0);
    const normal = this.loadTex(`${texPrefix}_normal.webp`, aniso, 1.0, 1.0);
    const orm = this.loadTex(`${texPrefix}_orm.webp`, aniso, 1.0, 1.0);

    const mat = this.resources.trackMaterial(new PBRMaterial(name, this.scene));
    mat.albedoTexture = albedo;
    mat.albedoColor = tint;
    mat.bumpTexture = normal;
    mat.bumpTexture.level = bumpLevel;
    mat.metallicTexture = orm;
    mat.useAmbientOcclusionFromMetallicTextureRed = true;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.metallic = 1.0; // ORM blue channel encodes low dielectric value
    mat.roughness = 1.0; // ORM green channel encodes weathered stone roughness
    mat.ambientTextureStrength = aoStrength;
    mat.environmentIntensity = 0.66;

    mat.detailMap.isEnabled = true;
    mat.detailMap.texture = this.detailTexture;
    mat.detailMap.diffuseBlendLevel = 0.26;
    mat.detailMap.bumpLevel = 0.55;
    mat.detailMap.roughnessBlendLevel = 0.3;

    if (cloudShadowTex) {
      mat.lightmapTexture = cloudShadowTex;
      mat.useLightmapAsShadowmap = true;
    }

    return mat;
  }

  private loadTex(
    filename: string,
    aniso: number,
    uScale: number,
    vScale: number,
    shared = true
  ): Texture {
    const cacheKey = `${filename}:${uScale}:${vScale}`;
    if (shared) {
      const existing = this.textureCache.get(cacheKey);
      if (existing) return existing;
    }
    const url = resolveAssetUrl(`assets/textures/arena/${filename}`);
    const tex = new Texture(url, this.scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
    tex.anisotropicFilteringLevel = aniso;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.uScale = uScale;
    tex.vScale = vScale;
    this.resources.trackTexture(tex);
    this.managedTextures.push(tex);
    if (shared) {
      this.textureCache.set(cacheKey, tex);
    }
    return tex;
  }
}
