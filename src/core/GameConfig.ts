import { LogLevel } from "../utils/Logger";

const isProd = import.meta.env.PROD;

export const GameConfig = {
  project: {
    studio: "Deepworld Games",
    title: "Soul's Burden",
    module: "02D.10.1 — Axillary Deformation, Natural Arm Animation & Male Eye Alignment",
    version: "0.2.18",
  },
  loop: {
    fixedTimestepSec: 1 / 60,
    maxDeltaTimeSec: 0.1,
    maxFixedSubsteps: 5,
  },
  viewport: {
    targetAspectRatio: 16 / 9,
  },
  graphics: {
    preferWebGPU: true,
    webGPUInitTimeoutMs: 8000,
    maxRecoveryAttempts: 2,
    webglRestoreTimeoutMs: 5000,
    desktopMaxDpr: 2.0,
    mobileMaxDpr: 2.0,
  },
  scene: {
    transitionTimeoutMs: 15000,
  },
  physics: {
    killFloorY: -40,
  },
  stability: {
    shaderTimeWrapSec: Math.PI * 200,
    maxConcurrentChimes: 8,
  },
  storage: {
    qualityKey: "sb_graphics_quality_v1",
    userSettingsKey: "sb_user_settings_v1",
  },
  debug: {
    exposeWindowHandle: !isProd,
  },
  logging: {
    defaultLevel: isProd ? LogLevel.WARN : LogLevel.DEBUG,
  },
} as const;
