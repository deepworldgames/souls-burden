import "./styles/main.css";
import { Game } from "./core/Game";
import { GameConfig } from "./core/GameConfig";
import { HUDManager } from "./ui/HUDManager";
import { Logger } from "./utils/Logger";

declare global {
  interface Window {
    __SOULS_BURDEN__?: Game;
  }
}

function getRequiredElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Required DOM mount element "#${id}" was not found.`);
  }
  return el as T;
}

async function bootstrap(): Promise<void> {
  const lifecycleAbort = new AbortController();
  const { signal } = lifecycleAbort;

  window.addEventListener(
    "error",
    (event) => {
      Logger.error("GlobalError", event.message || "Uncaught window error", event.error);
    },
    { signal }
  );

  window.addEventListener(
    "unhandledrejection",
    (event) => {
      Logger.error("UnhandledRejection", "Unhandled promise rejection", event.reason);
    },
    { signal }
  );

  let game: Game | null = null;
  try {
    const canvas = getRequiredElement<HTMLCanvasElement>("render-canvas");
    const hudRoot = getRequiredElement<HTMLElement>("hud-root");
    const mobileControlsRoot = getRequiredElement<HTMLElement>("mobile-controls-root");

    game = new Game({ canvas, hudRoot, mobileControlsRoot });
    if (GameConfig.debug.exposeWindowHandle) {
      window.__SOULS_BURDEN__ = game;
    }

    window.addEventListener(
      "beforeunload",
      () => {
        lifecycleAbort.abort();
        game?.dispose();
      },
      { once: true }
    );

    await game.boot();
  } catch (err) {
    // If Game already reported structured diagnostics in boot(), avoid overwriting them.
    if (!game) {
      const message = err instanceof Error ? err.message : String(err);
      const details = [
        "Failed Stage : DOM_MOUNT",
        `Base URL     : ${import.meta.env.BASE_URL || "/"}`,
        `Page URL     : ${window.location.href}`,
        err instanceof Error && err.stack ? `\nStack Trace:\n${err.stack}` : "",
      ].join("\n");
      Logger.fatal("Bootstrap", `[DOM_MOUNT] ${message}`, err);
      HUDManager.showFatalError(`[DOM_MOUNT] ${message}`, details);
    }
  }
}

void bootstrap();
