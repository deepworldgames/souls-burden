import { GameConfig } from "../core/GameConfig";
import type { EventBus } from "../core/EventBus";
import { Logger } from "../utils/Logger";
import {
  clampGraphicsConfig,
  cloneGraphicsConfig,
  QUALITY_PRESETS,
  type ClampedGraphicsResult,
  type GraphicsConfig,
  type QualityProfile,
} from "./GraphicsSettings";
import type { RenderCapabilities } from "./RenderCapabilities";
import type { Renderer } from "./Renderer";

interface PersistedQualityState {
  profile: QualityProfile;
  customConfig: GraphicsConfig;
}

export class QualityManager {
  private readonly renderer: Renderer;
  private readonly eventBus: EventBus;
  private capabilities: RenderCapabilities;

  private activeProfile: QualityProfile;
  private customConfig: GraphicsConfig;
  private currentResult: ClampedGraphicsResult;

  constructor(renderer: Renderer, eventBus: EventBus) {
    this.renderer = renderer;
    this.eventBus = eventBus;
    this.capabilities = renderer.getCapabilities();

    const recommended = this.getRecommendedProfile(this.capabilities);
    this.activeProfile = recommended;
    this.customConfig = cloneGraphicsConfig(QUALITY_PRESETS[recommended]);

    const restored = this.loadPersistedState();
    if (restored) {
      this.activeProfile = restored.profile;
      this.customConfig = restored.customConfig;
    }

    const baseConfig =
      this.activeProfile === "CUSTOM"
        ? this.customConfig
        : QUALITY_PRESETS[this.activeProfile];

    this.currentResult = clampGraphicsConfig(baseConfig, this.capabilities);
    this.applyToRenderer();

    Logger.info(
      "QualityManager",
      `Initialized quality profile: ${this.activeProfile}`,
      this.currentResult
    );
  }

  public rebindCapabilities(nextCapabilities: RenderCapabilities): ClampedGraphicsResult {
    this.capabilities = nextCapabilities;
    return this.setProfile(this.activeProfile);
  }

  public getRecommendedProfile(caps: RenderCapabilities): Exclude<QualityProfile, "CUSTOM"> {
    switch (caps.estimatedTier) {
      case "ultra":
        return "ULTRA";
      case "high":
        return "HIGH";
      case "medium":
        return "MEDIUM";
      case "low":
      default:
        return "LOW";
    }
  }

  public getProfile(): QualityProfile {
    return this.activeProfile;
  }

  public getEffectiveConfig(): GraphicsConfig {
    return cloneGraphicsConfig(this.currentResult.effective);
  }

  public getClampedResult(): ClampedGraphicsResult {
    return this.currentResult;
  }

  public setProfile(profile: QualityProfile): ClampedGraphicsResult {
    this.activeProfile = profile;
    const requested =
      profile === "CUSTOM" ? this.customConfig : QUALITY_PRESETS[profile];

    this.currentResult = clampGraphicsConfig(requested, this.capabilities);
    this.applyToRenderer();
    this.persistState();

    Logger.info("QualityManager", `Switched quality profile to ${profile}`, {
      effective: this.currentResult.effective,
      clampedReasons: this.currentResult.clampedReasons,
    });

    this.eventBus.emit("graphics:qualityChanged", {
      profile: this.activeProfile,
      config: this.getEffectiveConfig(),
      clampedReasons: [...this.currentResult.clampedReasons],
    });

    return this.currentResult;
  }

  public setCustomParameter<K extends keyof GraphicsConfig>(
    key: K,
    value: GraphicsConfig[K]
  ): ClampedGraphicsResult {
    if (this.activeProfile !== "CUSTOM") {
      this.customConfig = cloneGraphicsConfig(this.currentResult.effective);
    }
    this.customConfig[key] = value;
    return this.setProfile("CUSTOM");
  }

  public cycleProfile(): ClampedGraphicsResult {
    const order: QualityProfile[] = ["LOW", "MEDIUM", "HIGH", "ULTRA"];
    const idx = order.indexOf(this.activeProfile);
    const next = order[(idx + 1) % order.length];
    return this.setProfile(next);
  }

  private applyToRenderer(): void {
    this.renderer.applyRenderScale(this.currentResult.effective.renderScale);
  }

  private loadPersistedState(): PersistedQualityState | null {
    try {
      const raw = window.localStorage.getItem(GameConfig.storage.qualityKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<PersistedQualityState>;
      const validProfiles: QualityProfile[] = ["LOW", "MEDIUM", "HIGH", "ULTRA", "CUSTOM"];
      if (!parsed.profile || !validProfiles.includes(parsed.profile)) {
        return null;
      }
      const fallbackPreset = QUALITY_PRESETS.MEDIUM;
      const customConfig: GraphicsConfig = {
        ...fallbackPreset,
        ...(parsed.customConfig ?? {}),
      };
      return {
        profile: parsed.profile,
        customConfig,
      };
    } catch {
      return null;
    }
  }

  private persistState(): void {
    try {
      const state: PersistedQualityState = {
        profile: this.activeProfile,
        customConfig: this.customConfig,
      };
      window.localStorage.setItem(GameConfig.storage.qualityKey, JSON.stringify(state));
    } catch {
      // Storage may be unavailable in private browsing modes.
    }
  }
}
