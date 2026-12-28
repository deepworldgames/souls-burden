import type { GraphicsConfig, QualityProfile } from "../rendering/GraphicsSettings";
import type { GraphicsBackend, RenderCapabilities } from "../rendering/RenderCapabilities";
import type { ShaderValidationStatus } from "../rendering/ShaderLibrary";
import type { InputMode } from "../input/InputManager";
import { Logger } from "../utils/Logger";

export type SceneId = "boot" | "loading" | "arena" | "test" | "rig-test" | "morph-test" | "locomotion-test";

export interface GameEventMap {
  "graphics:qualityChanged": {
    profile: QualityProfile;
    config: GraphicsConfig;
    clampedReasons: string[];
  };
  "graphics:contextLost": {
    backend: GraphicsBackend;
    reason: string;
    recoverable: boolean;
  };
  "graphics:contextRestored": {
    backend: GraphicsBackend;
    capabilities: RenderCapabilities;
    rebuiltEngine: boolean;
  };
  "graphics:canvasReplaced": {
    canvas: HTMLCanvasElement;
  };
  "shader:statusChanged": {
    shaderName: string;
    status: ShaderValidationStatus;
    details?: string;
  };
  "scene:transitionStart": {
    from: SceneId | null;
    to: SceneId;
  };
  "scene:loadingProgress": {
    progress: number;
    status: string;
  };
  "scene:transitionComplete": {
    sceneId: SceneId;
    transitionCount: number;
  };
  "scene:transitionFailed": {
    from: SceneId | null;
    to: SceneId;
    reason: string;
  };
  "game:paused": {
    reason: "user" | "visibility" | "contextLoss" | "settings";
  };
  "settings:visibilityChanged": {
    open: boolean;
  };
  "game:resumed": {
    reason: "user" | "visibility" | "contextRestored" | "settings";
  };
  "input:modeChanged": {
    mode: InputMode;
  };
  "engine:warning": {
    message: string;
  };
  "engine:error": {
    message: string;
    details?: string;
  };
}

export type EventHandler<K extends keyof GameEventMap> = (payload: GameEventMap[K]) => void;

export class EventBus {
  private readonly listeners = new Map<keyof GameEventMap, Set<EventHandler<never>>>();

  public on<K extends keyof GameEventMap>(event: K, handler: EventHandler<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as EventHandler<never>);
    return () => this.off(event, handler);
  }

  public once<K extends keyof GameEventMap>(event: K, handler: EventHandler<K>): () => void {
    const unsubscribe = this.on(event, (payload) => {
      unsubscribe();
      handler(payload);
    });
    return unsubscribe;
  }

  public off<K extends keyof GameEventMap>(event: K, handler: EventHandler<K>): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.delete(handler as EventHandler<never>);
    if (set.size === 0) {
      this.listeners.delete(event);
    }
  }

  public emit<K extends keyof GameEventMap>(event: K, payload: GameEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return;

    const snapshot = Array.from(set);
    for (let i = 0; i < snapshot.length; i++) {
      try {
        (snapshot[i] as EventHandler<K>)(payload);
      } catch (err) {
        Logger.error("EventBus", `Unhandled error in listener for "${String(event)}"`, err);
      }
    }
  }

  public getListenerCount(): number {
    let total = 0;
    for (const set of this.listeners.values()) {
      total += set.size;
    }
    return total;
  }

  public clear(): void {
    this.listeners.clear();
  }
}
