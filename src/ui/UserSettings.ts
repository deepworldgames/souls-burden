import { GameConfig } from "../core/GameConfig";
import type { InputAction } from "../input/InputBindings";

export type VirtualControlsVisibility = "auto" | "always" | "hidden";
export type JoystickMode = "fixed" | "floating";

export type VirtualControlId =
  | "joystick"
  | "primaryAction"
  | "strafeLock"
  | "dodge"
  | "interact"
  | "jump"
  | "sprint"
  | "crouch";

export interface VirtualControlPlacement {
  xPct: number;
  yPct: number;
  scale: number;
}

export interface VirtualControlMeta {
  readonly id: VirtualControlId;
  readonly label: string;
  readonly shortLabel: string;
  readonly action: InputAction | null;
  readonly baseSizePx: number;
  readonly accent: "primary" | "secondary" | "utility";
  readonly group: "core" | "secondary";
}

export const VIRTUAL_CONTROL_META: readonly VirtualControlMeta[] = [
  {
    id: "joystick",
    label: "Analógico (Movimentação)",
    shortLabel: "MOVIMENTAÇÃO",
    action: null,
    baseSizePx: 146,
    accent: "primary",
    group: "core",
  },
  {
    id: "primaryAction",
    label: "Ataque Rápido",
    shortLabel: "ATAQUE RÁPIDO",
    action: "primaryAction",
    baseSizePx: 82,
    accent: "primary",
    group: "core",
  },
  {
    id: "strafeLock",
    label: "Defender / Aparar",
    shortLabel: "DEFENDER / APARAR",
    action: "secondaryAction",
    baseSizePx: 66,
    accent: "secondary",
    group: "core",
  },
  {
    id: "dodge",
    label: "Esquiva / Rolar",
    shortLabel: "ESQUIVA / ROLAR",
    action: "dodge",
    baseSizePx: 68,
    accent: "secondary",
    group: "core",
  },
  {
    id: "interact",
    label: "Interagir",
    shortLabel: "INTERAGIR",
    action: "interact",
    baseSizePx: 54,
    accent: "utility",
    group: "core",
  },
  {
    id: "jump",
    label: "Pular",
    shortLabel: "PULAR",
    action: "jump",
    baseSizePx: 52,
    accent: "utility",
    group: "secondary",
  },
  {
    id: "sprint",
    label: "Correr (Sprint)",
    shortLabel: "CORRER",
    action: "sprint",
    baseSizePx: 52,
    accent: "utility",
    group: "secondary",
  },
  {
    id: "crouch",
    label: "Agachar",
    shortLabel: "AGACHAR",
    action: "crouch",
    baseSizePx: 50,
    accent: "utility",
    group: "secondary",
  },
] as const;

export interface ControlsSettings {
  visibility: VirtualControlsVisibility;
  joystickMode: JoystickMode;
  deadzone: number;
  scale: number;
  joystickScale: number;
  opacity: number;
  showLabels: boolean;
  showSecondaryButtons: boolean;
  layout: Record<VirtualControlId, VirtualControlPlacement>;
}

export interface CameraSettings {
  sensitivityX: number;
  sensitivityY: number;
  invertY: boolean;
  freeMoveSpeed: number;
}

export interface HudSettings {
  showStatusBar: boolean;
  showTelemetry: boolean;
  showHints: boolean;
  hudScale: number;
}

export interface AudioSettings {
  muted: boolean;
  master: number;
  music: number;
  sfx: number;
  ambient: number;
  ui: number;
}

export interface UserSettings {
  version: 1;
  controls: ControlsSettings;
  camera: CameraSettings;
  hud: HudSettings;
  audio: AudioSettings;
}

export function createDefaultControlLayout(): Record<VirtualControlId, VirtualControlPlacement> {
  return {
    joystick: { xPct: 14.5, yPct: 75, scale: 1.0 },
    primaryAction: { xPct: 79, yPct: 60, scale: 1.0 },
    strafeLock: { xPct: 65.5, yPct: 68.5, scale: 1.0 },
    dodge: { xPct: 76, yPct: 83.5, scale: 1.0 },
    interact: { xPct: 88, yPct: 82, scale: 1.0 },
    jump: { xPct: 91, yPct: 50, scale: 1.0 },
    sprint: { xPct: 56, yPct: 84, scale: 1.0 },
    crouch: { xPct: 47, yPct: 85, scale: 1.0 },
  };
}

export function createDefaultUserSettings(): UserSettings {
  return {
    version: 1,
    controls: {
      visibility: "auto",
      joystickMode: "fixed",
      deadzone: 0.1,
      scale: 1.0,
      joystickScale: 1.0,
      opacity: 0.9,
      showLabels: true,
      showSecondaryButtons: false,
      layout: createDefaultControlLayout(),
    },
    camera: {
      sensitivityX: 1.0,
      sensitivityY: 1.0,
      invertY: false,
      freeMoveSpeed: 12,
    },
    hud: {
      showStatusBar: true,
      showTelemetry: false,
      showHints: false,
      hudScale: 1.0,
    },
    audio: {
      muted: false,
      master: 0.8,
      music: 1.0,
      sfx: 1.0,
      ambient: 1.0,
      ui: 1.0,
    },
  };
}

function clamp(v: number, min: number, max: number, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

export function cloneUserSettings(src: UserSettings): UserSettings {
  const layoutCopy = {} as Record<VirtualControlId, VirtualControlPlacement>;
  for (const meta of VIRTUAL_CONTROL_META) {
    const p = src.controls.layout[meta.id];
    layoutCopy[meta.id] = { xPct: p.xPct, yPct: p.yPct, scale: p.scale };
  }
  return {
    version: 1,
    controls: {
      ...src.controls,
      layout: layoutCopy,
    },
    camera: { ...src.camera },
    hud: { ...src.hud },
    audio: { ...src.audio },
  };
}

export function sanitizeUserSettings(raw: unknown): UserSettings {
  const def = createDefaultUserSettings();
  if (!raw || typeof raw !== "object") return def;

  const obj = raw as Partial<UserSettings>;
  const c = (obj.controls ?? {}) as Partial<ControlsSettings>;
  const cam = (obj.camera ?? {}) as Partial<CameraSettings>;
  const hud = (obj.hud ?? {}) as Partial<HudSettings>;
  const aud = (obj.audio ?? {}) as Partial<AudioSettings>;

  const validVis: VirtualControlsVisibility[] = ["auto", "always", "hidden"];
  const validJoy: JoystickMode[] = ["fixed", "floating"];

  const layout = createDefaultControlLayout();
  const rawLayout = (c.layout ?? {}) as Partial<
    Record<VirtualControlId, Partial<VirtualControlPlacement>>
  >;
  for (const meta of VIRTUAL_CONTROL_META) {
    const item = rawLayout[meta.id];
    if (item && typeof item === "object") {
      layout[meta.id] = {
        xPct: clamp(item.xPct as number, 4, 96, layout[meta.id].xPct),
        yPct: clamp(item.yPct as number, 14, 94, layout[meta.id].yPct),
        scale: clamp(item.scale as number, 0.65, 1.5, layout[meta.id].scale),
      };
    }
  }

  return {
    version: 1,
    controls: {
      visibility: validVis.includes(c.visibility as VirtualControlsVisibility)
        ? (c.visibility as VirtualControlsVisibility)
        : def.controls.visibility,
      joystickMode: validJoy.includes(c.joystickMode as JoystickMode)
        ? (c.joystickMode as JoystickMode)
        : def.controls.joystickMode,
      deadzone: clamp(c.deadzone as number, 0.04, 0.3, def.controls.deadzone),
      scale: clamp(c.scale as number, 0.65, 1.5, def.controls.scale),
      joystickScale: clamp(c.joystickScale as number, 0.75, 1.45, def.controls.joystickScale),
      opacity: clamp(c.opacity as number, 0.25, 1.0, def.controls.opacity),
      showLabels: typeof c.showLabels === "boolean" ? c.showLabels : def.controls.showLabels,
      showSecondaryButtons:
        typeof c.showSecondaryButtons === "boolean"
          ? c.showSecondaryButtons
          : def.controls.showSecondaryButtons,
      layout,
    },
    camera: {
      sensitivityX: clamp(cam.sensitivityX as number, 0.3, 2.5, def.camera.sensitivityX),
      sensitivityY: clamp(cam.sensitivityY as number, 0.3, 2.5, def.camera.sensitivityY),
      invertY: typeof cam.invertY === "boolean" ? cam.invertY : def.camera.invertY,
      freeMoveSpeed: clamp(cam.freeMoveSpeed as number, 3, 36, def.camera.freeMoveSpeed),
    },
    hud: {
      showStatusBar:
        typeof hud.showStatusBar === "boolean" ? hud.showStatusBar : def.hud.showStatusBar,
      showTelemetry:
        typeof hud.showTelemetry === "boolean" ? hud.showTelemetry : def.hud.showTelemetry,
      showHints: typeof hud.showHints === "boolean" ? hud.showHints : def.hud.showHints,
      hudScale: clamp(hud.hudScale as number, 0.8, 1.25, def.hud.hudScale),
    },
    audio: {
      muted: typeof aud.muted === "boolean" ? aud.muted : def.audio.muted,
      master: clamp(aud.master as number, 0, 1, def.audio.master),
      music: clamp(aud.music as number, 0, 1, def.audio.music),
      sfx: clamp(aud.sfx as number, 0, 1, def.audio.sfx),
      ambient: clamp(aud.ambient as number, 0, 1, def.audio.ambient),
      ui: clamp(aud.ui as number, 0, 1, def.audio.ui),
    },
  };
}

export type SettingsListener = (settings: UserSettings) => void;

export class UserSettingsManager {
  private settings: UserSettings;
  private readonly listeners = new Set<SettingsListener>();

  constructor() {
    this.settings = this.load();
  }

  public get(): UserSettings {
    return cloneUserSettings(this.settings);
  }

  public subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public update(mutator: (draft: UserSettings) => void, persist = true): UserSettings {
    const draft = cloneUserSettings(this.settings);
    mutator(draft);
    this.settings = sanitizeUserSettings(draft);
    if (persist) {
      this.save();
    }
    this.emit();
    return this.get();
  }

  public replace(next: UserSettings, persist = true): UserSettings {
    this.settings = sanitizeUserSettings(next);
    if (persist) {
      this.save();
    }
    this.emit();
    return this.get();
  }

  public resetControlsDefaults(): UserSettings {
    const def = createDefaultUserSettings();
    return this.update((draft) => {
      draft.controls = def.controls;
    });
  }

  public resetAllDefaults(): UserSettings {
    this.settings = createDefaultUserSettings();
    this.save();
    this.emit();
    return this.get();
  }

  public save(): boolean {
    try {
      window.localStorage.setItem(
        GameConfig.storage.userSettingsKey,
        JSON.stringify(this.settings)
      );
      return true;
    } catch {
      return false;
    }
  }

  private load(): UserSettings {
    try {
      const raw = window.localStorage.getItem(GameConfig.storage.userSettingsKey);
      if (!raw) return createDefaultUserSettings();
      return sanitizeUserSettings(JSON.parse(raw));
    } catch {
      return createDefaultUserSettings();
    }
  }

  private emit(): void {
    const snapshot = this.get();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
