import {
  Color4,
  ParticleSystem,
  Scene,
  Texture,
  Vector3,
} from "@babylonjs/core";
import type { GraphicsConfig } from "../rendering/GraphicsSettings";
import { resolveAssetUrl } from "../utils/AssetPath";
import { Logger } from "../utils/Logger";
import type { ResourceTracker } from "../utils/ResourceTracker";
import type { AtmosphericSky } from "./AtmosphericSky";

/**
 * Module 02B.4 — Scalable Cinematic Atmospheric Details:
 * - Discreet airborne sunlit dust motes gently drifting across the coliseum bowl
 * - Ultra-subtle low ground-skimming wind-sand wisps on HIGH and ULTRA
 * - Strictly low-opacity and non-obstructive for crisp PvP combat visibility
 * - Fully disabled on LOW profile (0 particles) for maximum mobile battery/FPS
 */
export class AtmosphericDetails {
  private readonly scene: Scene;
  private readonly sky: AtmosphericSky;
  private readonly particleTexture: Texture;

  private dustMotes: ParticleSystem | null = null;
  private groundWisps: ParticleSystem | null = null;

  constructor(
    scene: Scene,
    sky: AtmosphericSky,
    resources: ResourceTracker,
    initialConfig: GraphicsConfig
  ) {
    this.scene = scene;
    this.sky = sky;

    const url = resolveAssetUrl("assets/textures/arena/ground_dust_mote.webp");
    const tex = new Texture(url, this.scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
    tex.hasAlpha = true;
    this.particleTexture = resources.trackTexture(tex);

    this.applyQualityConfig(initialConfig);
    this.syncToSky();
  }

  public applyQualityConfig(config: GraphicsConfig): void {
    this.disposeSystemsOnly();

    // LOW profile disables ambient particles completely for mobile performance
    if (config.textureQuality === "low" || config.particleDensity <= 0.3) {
      Logger.info("AtmosphericDetails", "Ambient particles disabled on LOW quality profile.");
      return;
    }

    const isMedium = config.textureQuality === "medium";
    const isHigh = config.textureQuality === "high";

    // 1. Discreet sunlit airborne dust motes across the coliseum bowl
    const moteCap = isMedium ? 45 : isHigh ? 90 : 140;
    const moteRate = isMedium ? 9 : isHigh ? 18 : 28;

    const motes = new ParticleSystem("sb-arena-dust-motes", moteCap, this.scene);
    motes.particleTexture = this.particleTexture;
    motes.emitter = new Vector3(0, 4.8, 2.0);
    motes.minEmitBox = new Vector3(-24, -4.0, -22);
    motes.maxEmitBox = new Vector3(24, 7.5, 24);
    motes.minSize = 0.08;
    motes.maxSize = 0.22;
    motes.minLifeTime = 4.2;
    motes.maxLifeTime = 7.6;
    motes.emitRate = moteRate;
    motes.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    motes.direction1 = new Vector3(0.55, 0.08, 0.22);
    motes.direction2 = new Vector3(1.15, 0.28, 0.48);
    motes.minEmitPower = 0.45;
    motes.maxEmitPower = 1.05;
    motes.gravity = new Vector3(0, -0.02, 0);
    motes.updateSpeed = 0.012;
    motes.preWarmCycles = 40;
    motes.preWarmStepOffset = 4;
    this.dustMotes = motes;

    // 2. Very subtle wind-blown ground sand wisps (HIGH & ULTRA only — never opaque smoke)
    if (!isMedium) {
      const wispCap = isHigh ? 24 : 38;
      const wispRate = isHigh ? 5 : 9;

      const wisps = new ParticleSystem("sb-arena-ground-wisps", wispCap, this.scene);
      wisps.particleTexture = this.particleTexture;
      wisps.emitter = new Vector3(-4, 0.85, 0);
      wisps.minEmitBox = new Vector3(-21, -0.35, -20);
      wisps.maxEmitBox = new Vector3(21, 0.75, 20);
      wisps.minSize = 1.35;
      wisps.maxSize = 2.65;
      wisps.minLifeTime = 3.8;
      wisps.maxLifeTime = 6.4;
      wisps.emitRate = wispRate;
      wisps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      wisps.direction1 = new Vector3(1.2, 0.02, 0.45);
      wisps.direction2 = new Vector3(2.1, 0.12, 0.85);
      wisps.minEmitPower = 0.8;
      wisps.maxEmitPower = 1.5;
      wisps.gravity = new Vector3(0, -0.01, 0);
      wisps.updateSpeed = 0.012;
      wisps.preWarmCycles = 30;
      wisps.preWarmStepOffset = 4;
      this.groundWisps = wisps;
    }

    this.syncToSky();
    this.dustMotes.start();
    this.groundWisps?.start();

    Logger.info(
      "AtmosphericDetails",
      `Initialized ambient dust (${config.textureQuality}): motes=${moteCap}, wisps=${this.groundWisps ? (isHigh ? 24 : 38) : 0}`
    );
  }

  public syncToSky(): void {
    const sunDir = this.sky.getSunDirection();
    const state = this.sky.getState();
    const sunElev = Math.max(0.05, sunDir.y);
    const duskT = 1 - Math.max(0, Math.min(1, (sunElev - 0.08) / 0.44));

    const r = 0.92 + duskT * 0.06;
    const g = 0.85 - duskT * 0.16;
    const b = 0.72 - duskT * 0.24;
    const visScale = 1 - state.cloudDensity * 0.18;

    if (this.dustMotes) {
      this.dustMotes.color1 = new Color4(r, g, b, 0.16 * visScale);
      this.dustMotes.color2 = new Color4(r * 0.9, g * 0.88, b * 0.86, 0.09 * visScale);
      this.dustMotes.colorDead = new Color4(r, g, b, 0.0);
    }

    if (this.groundWisps) {
      this.groundWisps.color1 = new Color4(r * 0.82, g * 0.76, b * 0.64, 0.075 * visScale);
      this.groundWisps.color2 = new Color4(r * 0.76, g * 0.70, b * 0.60, 0.045 * visScale);
      this.groundWisps.colorDead = new Color4(r * 0.75, g * 0.7, b * 0.6, 0.0);
    }
  }

  private disposeSystemsOnly(): void {
    if (this.dustMotes) {
      this.dustMotes.stop();
      this.dustMotes.dispose(false);
      this.dustMotes = null;
    }
    if (this.groundWisps) {
      this.groundWisps.stop();
      this.groundWisps.dispose(false);
      this.groundWisps = null;
    }
  }

  public dispose(): void {
    this.disposeSystemsOnly();
  }
}
