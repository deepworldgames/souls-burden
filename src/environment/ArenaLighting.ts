import {
  Color3,
  DirectionalLight,
  HemisphericLight,
  Scene,
  type AbstractMesh,
  ShadowGenerator,
  Vector3,
} from "@babylonjs/core";
import { SHADOW_MAP_SIZE, type GraphicsConfig } from "../rendering/GraphicsSettings";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";
import type { ArenaMaterials } from "./ArenaMaterials";
import type { AtmosphericSky } from "./AtmosphericSky";

const SUN_DAY_COLOR = new Color3(1.0, 0.94, 0.84);
const SUN_DUSK_COLOR = new Color3(1.0, 0.66, 0.4);
const SKY_FILL_DAY = new Color3(0.56, 0.64, 0.78);
const SKY_FILL_DUSK = new Color3(0.42, 0.39, 0.48);
const GROUND_BOUNCE_DAY = new Color3(0.28, 0.24, 0.19);
const GROUND_BOUNCE_DUSK = new Color3(0.22, 0.16, 0.13);
const FOG_DAY_COLOR = new Color3(0.4, 0.43, 0.47);
const FOG_DUSK_COLOR = new Color3(0.45, 0.32, 0.24);

/**
 * Coordinates physical lighting interaction between the atmospheric sky and
 * the arena ground with zero per-call color allocations and quality-tiered
 * shadow-caster budgeting (primary monumental casters on MEDIUM; primary +
 * instanced detail casters on HIGH/ULTRA).
 */
export class ArenaLighting {
  private readonly scene: Scene;
  private readonly sky: AtmosphericSky;
  private readonly materials: ArenaMaterials;
  private readonly resources: ResourceTracker;

  private readonly sunLight: DirectionalLight;
  private readonly hemiLight: HemisphericLight;
  private readonly rimLight: DirectionalLight;

  private shadowGenerator: ShadowGenerator | null = null;
  private primaryShadowCasters: AbstractMesh[] = [];
  private detailShadowCasters: AbstractMesh[] = [];
  private activeShadowQuality: GraphicsConfig["shadowQuality"] = "medium";
  private cloudOffsetU = 0;
  private cloudOffsetV = 0;

  private readonly tmpLightDir = new Vector3();
  private readonly tmpSunColor = new Color3();
  private readonly tmpSkyFill = new Color3();
  private readonly tmpGroundBounce = new Color3();
  private readonly tmpFogColor = new Color3();

  constructor(
    scene: Scene,
    sky: AtmosphericSky,
    materials: ArenaMaterials,
    resources: ResourceTracker,
    initialConfig: GraphicsConfig
  ) {
    this.scene = scene;
    this.sky = sky;
    this.materials = materials;
    this.resources = resources;

    const hemi = this.resources.trackLight(
      new HemisphericLight("sb-arena-hemi", new Vector3(0, 1, 0), this.scene)
    );
    hemi.intensity = 0.62;
    this.hemiLight = hemi;

    const sun = this.resources.trackLight(
      new DirectionalLight("sb-arena-sun", new Vector3(-0.6, -0.5, -0.6).normalize(), this.scene)
    );
    sun.shadowMinZ = 10;
    sun.shadowMaxZ = 195;
    sun.autoCalcShadowZBounds = false;
    sun.shadowFrustumSize = 112;
    this.sunLight = sun;

    const rim = this.resources.trackLight(
      new DirectionalLight("sb-arena-sky-rim", new Vector3(0.5, -0.35, 0.5).normalize(), this.scene)
    );
    rim.intensity = 0.32;
    rim.diffuse = new Color3(0.45, 0.55, 0.72);
    rim.specular = new Color3(0.22, 0.28, 0.38);
    this.rimLight = rim;

    this.scene.fogMode = Scene.FOGMODE_EXP2;

    this.syncToSky();
    this.applyQualityConfig(initialConfig);
  }

  public setShadowCasters(primary: AbstractMesh[], detail: AbstractMesh[] = []): void {
    this.primaryShadowCasters = primary;
    this.detailShadowCasters = detail;
    this.bindCastersToGenerator();
  }

  public getActiveShadowCasterCount(): number {
    if (!this.shadowGenerator) return 0;
    const includeDetail =
      this.activeShadowQuality === "high" || this.activeShadowQuality === "ultra";
    return (
      this.primaryShadowCasters.length + (includeDetail ? this.detailShadowCasters.length : 0)
    );
  }

  public syncToSky(): void {
    const sunDir = this.sky.getSunDirection();
    const state = this.sky.getState();
    const sunElev = Math.max(0.05, sunDir.y);
    const duskT = 1 - Math.max(0, Math.min(1, (sunElev - 0.08) / 0.44));
    const cloudAtten = 1 - state.cloudDensity * 0.32;

    this.tmpLightDir.copyFrom(sunDir).scaleInPlace(-1).normalize();
    this.sunLight.direction.copyFrom(this.tmpLightDir);
    this.sunLight.position.copyFrom(sunDir).scaleInPlace(98);

    this.rimLight.direction.set(-this.tmpLightDir.x, -0.35, -this.tmpLightDir.z).normalize();

    Color3.LerpToRef(SUN_DAY_COLOR, SUN_DUSK_COLOR, duskT, this.tmpSunColor);
    this.sunLight.diffuse.copyFrom(this.tmpSunColor);
    this.sunLight.specular.copyFrom(this.tmpSunColor);
    this.sunLight.intensity = (2.15 + 0.95 * Math.min(1, sunElev * 1.9)) * cloudAtten;

    Color3.LerpToRef(SKY_FILL_DAY, SKY_FILL_DUSK, duskT, this.tmpSkyFill);
    Color3.LerpToRef(GROUND_BOUNCE_DAY, GROUND_BOUNCE_DUSK, duskT, this.tmpGroundBounce);
    this.hemiLight.diffuse.copyFrom(this.tmpSkyFill);
    this.hemiLight.groundColor.copyFrom(this.tmpGroundBounce);
    this.hemiLight.intensity = 0.56 + 0.18 * (1 - duskT) + state.cloudDensity * 0.14;

    Color3.LerpToRef(FOG_DAY_COLOR, FOG_DUSK_COLOR, duskT, this.tmpFogColor);
    this.scene.fogColor.copyFrom(this.tmpFogColor);
    this.scene.fogDensity = 0.0042 + state.hazeStrength * 0.0028 + state.cloudDensity * 0.0014;
    this.scene.clearColor.set(this.tmpFogColor.r, this.tmpFogColor.g, this.tmpFogColor.b, 1.0);

    this.scene.imageProcessingConfiguration.exposure =
      1.02 + duskT * 0.12 + state.cloudDensity * 0.06;

    this.materials.updateCloudShadowScroll(this.cloudOffsetU, this.cloudOffsetV, state.cloudDensity);
  }

  public update(deltaSec: number): void {
    this.cloudOffsetU = (this.cloudOffsetU + deltaSec * 0.011) % 1.0;
    this.cloudOffsetV = (this.cloudOffsetV + deltaSec * 0.0045) % 1.0;
    this.materials.updateCloudShadowScroll(
      this.cloudOffsetU,
      this.cloudOffsetV,
      this.sky.getState().cloudDensity
    );
  }

  public applyQualityConfig(config: GraphicsConfig): void {
    this.activeShadowQuality = config.shadowQuality;

    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }

    if (config.shadowQuality === "off") {
      return;
    }

    const mapSize = SHADOW_MAP_SIZE[config.shadowQuality];
    if (mapSize <= 0) return;

    try {
      const sg = new ShadowGenerator(mapSize, this.sunLight);
      sg.bias = 0.00055;
      sg.normalBias = 0.025;
      sg.darkness = 0.22;

      if (config.shadowQuality === "ultra" || config.shadowQuality === "high") {
        sg.usePercentageCloserFiltering = true;
        sg.filteringQuality =
          config.shadowQuality === "ultra"
            ? ShadowGenerator.QUALITY_HIGH
            : ShadowGenerator.QUALITY_MEDIUM;
      } else {
        sg.useBlurExponentialShadowMap = true;
        sg.blurKernel = 12;
      }

      this.shadowGenerator = sg;
      this.bindCastersToGenerator();
      Logger.info(
        "ArenaLighting",
        `Built arena ShadowGenerator (${mapSize}px, ${config.shadowQuality}, casters=${this.getActiveShadowCasterCount()}).`
      );
    } catch (err) {
      Logger.warn(
        "ArenaLighting",
        "Failed to build arena ShadowGenerator; continuing with cloud shadows only.",
        err
      );
    }
  }

  private bindCastersToGenerator(): void {
    if (!this.shadowGenerator) return;

    for (const caster of this.primaryShadowCasters) {
      if (!caster.isDisposed()) {
        this.shadowGenerator.addShadowCaster(caster, false);
      }
    }

    const includeDetail =
      this.activeShadowQuality === "high" || this.activeShadowQuality === "ultra";
    if (includeDetail) {
      for (const caster of this.detailShadowCasters) {
        if (!caster.isDisposed()) {
          this.shadowGenerator.addShadowCaster(caster, false);
        }
      }
    }
  }

  public dispose(): void {
    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }
    this.primaryShadowCasters = [];
    this.detailShadowCasters = [];
  }
}
