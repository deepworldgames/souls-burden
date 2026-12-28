import type { EventBus, SceneId } from "../core/EventBus";
import type { InputMode } from "../input/InputManager";
import type { GraphicsConfig, QualityProfile } from "../rendering/GraphicsSettings";
import type { RenderCapabilities } from "../rendering/RenderCapabilities";
import type { ShaderValidationStatus } from "../rendering/ShaderLibrary";
import type { PerformanceSnapshot } from "../utils/PerformanceMonitor";

export interface HUDCallbacks {
  onSelectQuality: (profile: QualityProfile) => void;
  onUpdateCustomConfig: <K extends keyof GraphicsConfig>(key: K, value: GraphicsConfig[K]) => void;
  onTogglePause: () => void;
  onReloadScene: () => void;
  onSwitchScene: () => void;
  onOpenRigTest: () => void;
  onOpenMorphTest: () => void;
  onOpenLocomotionTest: () => void;
  onToggleCharDiagnostics: () => void;
  onToggleMobileControls: () => void;
  onResetCamera: () => void;
  onSunElevationChange: (deg: number) => void;
  onSunAzimuthChange: (deg: number) => void;
  onCloudDensityChange: (density: number) => void;
  onCameraSpeedChange: (speed: number) => void;
}

export class HUDManager {
  private readonly root: HTMLElement;
  private readonly eventBus: EventBus;
  private readonly callbacks: HUDCallbacks;
  private readonly unsubscribers: Array<() => void> = [];
  private readonly domAbort = new AbortController();
  private readonly toastTimers = new Set<number>();

  private loadingOverlay: HTMLElement | null = null;
  private loadingFill: HTMLElement | null = null;
  private loadingStatus: HTMLElement | null = null;
  private orientationHint: HTMLElement | null = null;
  private orientationDismissed = false;

  private fpsValueEl: HTMLElement | null = null;
  private frameTimeValueEl: HTMLElement | null = null;
  private drawCallsValueEl: HTMLElement | null = null;
  private meshesValueEl: HTMLElement | null = null;
  private physicsValueEl: HTMLElement | null = null;
  private resourcesValueEl: HTMLElement | null = null;
  private shaderValueEl: HTMLElement | null = null;
  private inputModeValueEl: HTMLElement | null = null;
  private sceneValueEl: HTMLElement | null = null;
  private heapValueEl: HTMLElement | null = null;
  private backendBadgeEl: HTMLElement | null = null;
  private gpuNameEl: HTMLElement | null = null;

  private qualitySelectEl: HTMLSelectElement | null = null;
  private customBoxEl: HTMLElement | null = null;
  private customBloomEl: HTMLInputElement | null = null;
  private customSsaoEl: HTMLInputElement | null = null;
  private customShadowsEl: HTMLInputElement | null = null;
  private customScaleEl: HTMLInputElement | null = null;
  private customScaleLabelEl: HTMLElement | null = null;
  private envControlsBoxEl: HTMLElement | null = null;
  private envToggleBtnEl: HTMLButtonElement | null = null;
  private clampNoteEl: HTMLElement | null = null;
  private pauseBtnEl: HTMLButtonElement | null = null;
  private switchSceneBtnEl: HTMLButtonElement | null = null;
  private rigTestBtnEl: HTMLButtonElement | null = null;
  private morphTestBtnEl: HTMLButtonElement | null = null;
  private locoTestBtnEl: HTMLButtonElement | null = null;
  private charDiagBtnEl: HTMLButtonElement | null = null;
  private hintsEl: HTMLElement | null = null;
  private toastContainerEl: HTMLElement | null = null;

  private visible = true;
  private envPanelOpen = false;
  private lastMetricsRenderMs = 0;

  constructor(root: HTMLElement, eventBus: EventBus, callbacks: HUDCallbacks) {
    this.root = root;
    this.eventBus = eventBus;
    this.callbacks = callbacks;

    this.loadingOverlay = document.getElementById("loading-overlay");
    this.loadingFill = document.getElementById("loading-progress-fill");
    this.loadingStatus = document.getElementById("loading-status-text");
    this.orientationHint = document.getElementById("orientation-hint");

    const { signal } = this.domAbort;
    const dismissBtn = document.getElementById("dismiss-orientation-btn");
    dismissBtn?.addEventListener(
      "click",
      () => {
        this.orientationDismissed = true;
        this.orientationHint?.classList.add("hidden");
      },
      { signal }
    );

    this.buildHUD();
    this.bindEvents();

    const onOrientationChange = () => this.checkOrientation();
    window.addEventListener("resize", onOrientationChange, { passive: true, signal });
    window.addEventListener("orientationchange", onOrientationChange, { passive: true, signal });
  }

  private buildHUD(): void {
    const { signal } = this.domAbort;

    this.root.innerHTML = `
      <div class="hud-top-row">
        <div class="hud-panel hud-telemetry">
          <div class="hud-header-line">
            <span class="hud-brand">SOUL&rsquo;S BURDEN // M02D.9</span>
            <span id="hud-backend-badge" class="backend-badge">INIT</span>
          </div>
          <div class="telemetry-grid">
            <div class="metric-row"><span class="metric-label">FPS</span><span id="hud-fps" class="metric-value">--</span></div>
            <div class="metric-row"><span class="metric-label">FRAME</span><span id="hud-frametime" class="metric-value">-- ms</span></div>
            <div class="metric-row"><span class="metric-label">DRAWS</span><span id="hud-draws" class="metric-value">0</span></div>
            <div class="metric-row"><span class="metric-label">MESHES</span><span id="hud-meshes" class="metric-value">0</span></div>
            <div class="metric-row"><span class="metric-label">BODIES</span><span id="hud-physics" class="metric-value">0</span></div>
            <div class="metric-row"><span class="metric-label">M/T/G</span><span id="hud-resources" class="metric-value">0/0/0</span></div>
            <div class="metric-row"><span class="metric-label">SHADER</span><span id="hud-shader" class="metric-value">WAIT</span></div>
            <div class="metric-row"><span class="metric-label">HEAP</span><span id="hud-heap" class="metric-value">N/A</span></div>
            <div class="metric-row"><span class="metric-label">INPUT</span><span id="hud-input" class="metric-value">KB/M</span></div>
            <div class="metric-row"><span class="metric-label">SCENE</span><span id="hud-scene" class="metric-value">boot</span></div>
          </div>
          <div id="hud-gpu-name" class="gpu-renderer-line">Detecting GPU...</div>
        </div>

        <div class="hud-panel hud-controls">
          <div class="control-row">
            <label for="hud-quality-select">Quality</label>
            <select id="hud-quality-select" class="sb-select">
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="ULTRA">ULTRA</option>
              <option value="CUSTOM">CUSTOM</option>
            </select>
          </div>

          <div id="hud-custom-box" class="custom-quality-box hidden">
            <label class="custom-toggle">
              <input id="hud-custom-shadows" type="checkbox" /> Shadows
            </label>
            <label class="custom-toggle">
              <input id="hud-custom-bloom" type="checkbox" /> Bloom
            </label>
            <label class="custom-toggle">
              <input id="hud-custom-ssao" type="checkbox" /> SSAO
            </label>
            <div class="custom-scale-row">
              <span>Scale</span>
              <input id="hud-custom-scale" type="range" min="0.5" max="1.2" step="0.05" value="1.0" />
              <span id="hud-custom-scale-val">100%</span>
            </div>
          </div>

          <div id="hud-env-box" class="env-controls-box hidden">
            <div class="env-slider-row">
              <span>Sun Elev</span>
              <input id="hud-sun-elev" type="range" min="6" max="70" step="1" value="24" />
              <span id="hud-sun-elev-val">24&deg;</span>
            </div>
            <div class="env-slider-row">
              <span>Sun Azim</span>
              <input id="hud-sun-azim" type="range" min="0" max="360" step="2" value="38" />
              <span id="hud-sun-azim-val">38&deg;</span>
            </div>
            <div class="env-slider-row">
              <span>Clouds</span>
              <input id="hud-cloud-density" type="range" min="0" max="1" step="0.02" value="0.58" />
              <span id="hud-cloud-density-val">58%</span>
            </div>
            <div class="env-slider-row">
              <span>Cam Spd</span>
              <input id="hud-cam-speed" type="range" min="3" max="36" step="1" value="12" />
              <span id="hud-cam-speed-val">12 m/s</span>
            </div>
          </div>

          <div id="hud-clamp-note" class="capability-note hidden"></div>

          <div class="btn-group">
            <button id="hud-btn-env" type="button" class="sb-btn sb-btn-primary">Sky / Sun</button>
            <button id="hud-btn-reset-cam" type="button" class="sb-btn">Reset Cam</button>
            <button id="hud-btn-pause" type="button" class="sb-btn">Pause</button>
            <button id="hud-btn-reload" type="button" class="sb-btn">Reload</button>
            <button id="hud-btn-touch" type="button" class="sb-btn">Touch UI</button>
            <button id="hud-btn-scene" type="button" class="sb-btn">Tech Test</button>
            <button id="hud-btn-rig" type="button" class="sb-btn">Rig Test</button>
            <button id="hud-btn-morph" type="button" class="sb-btn">Morph Test</button>
            <button id="hud-btn-loco" type="button" class="sb-btn">Locomotion</button>
            <button id="hud-btn-char-diag" type="button" class="sb-btn">Char Debug</button>
          </div>
        </div>
      </div>

      <div class="hud-bottom-row">
        <div id="hud-hints" class="hud-panel hud-hints">
          <strong>WASD</strong> Move &middot; <strong>Space</strong> Jump &middot; <strong>Shift</strong> Sprint &middot; <strong>Drag</strong> Camera &middot;
          <strong>V</strong> Reset Camera &middot; <strong>Q</strong> Quality &middot; <strong>H</strong> HUD
        </div>
      </div>
    `;

    this.toastContainerEl = document.createElement("div");
    this.toastContainerEl.className = "hud-toast-container";
    document.body.appendChild(this.toastContainerEl);

    this.fpsValueEl = document.getElementById("hud-fps");
    this.frameTimeValueEl = document.getElementById("hud-frametime");
    this.drawCallsValueEl = document.getElementById("hud-draws");
    this.meshesValueEl = document.getElementById("hud-meshes");
    this.physicsValueEl = document.getElementById("hud-physics");
    this.resourcesValueEl = document.getElementById("hud-resources");
    this.shaderValueEl = document.getElementById("hud-shader");
    this.heapValueEl = document.getElementById("hud-heap");
    this.inputModeValueEl = document.getElementById("hud-input");
    this.sceneValueEl = document.getElementById("hud-scene");
    this.backendBadgeEl = document.getElementById("hud-backend-badge");
    this.gpuNameEl = document.getElementById("hud-gpu-name");

    this.qualitySelectEl = document.getElementById("hud-quality-select") as HTMLSelectElement;
    this.customBoxEl = document.getElementById("hud-custom-box");
    this.customShadowsEl = document.getElementById("hud-custom-shadows") as HTMLInputElement;
    this.customBloomEl = document.getElementById("hud-custom-bloom") as HTMLInputElement;
    this.customSsaoEl = document.getElementById("hud-custom-ssao") as HTMLInputElement;
    this.customScaleEl = document.getElementById("hud-custom-scale") as HTMLInputElement;
    this.customScaleLabelEl = document.getElementById("hud-custom-scale-val");
    this.envControlsBoxEl = document.getElementById("hud-env-box");
    this.envToggleBtnEl = document.getElementById("hud-btn-env") as HTMLButtonElement;
    this.clampNoteEl = document.getElementById("hud-clamp-note");
    this.pauseBtnEl = document.getElementById("hud-btn-pause") as HTMLButtonElement;
    this.switchSceneBtnEl = document.getElementById("hud-btn-scene") as HTMLButtonElement;
    this.rigTestBtnEl = document.getElementById("hud-btn-rig") as HTMLButtonElement;
    this.morphTestBtnEl = document.getElementById("hud-btn-morph") as HTMLButtonElement;
    this.locoTestBtnEl = document.getElementById("hud-btn-loco") as HTMLButtonElement;
    this.charDiagBtnEl = document.getElementById("hud-btn-char-diag") as HTMLButtonElement;
    this.hintsEl = document.getElementById("hud-hints");

    this.qualitySelectEl?.addEventListener(
      "change",
      () => {
        const value = this.qualitySelectEl?.value as QualityProfile;
        this.callbacks.onSelectQuality(value);
      },
      { signal }
    );

    this.customShadowsEl?.addEventListener(
      "change",
      () => {
        this.callbacks.onUpdateCustomConfig(
          "shadowQuality",
          this.customShadowsEl?.checked ? "high" : "off"
        );
      },
      { signal }
    );

    this.customBloomEl?.addEventListener(
      "change",
      () => {
        const checked = Boolean(this.customBloomEl?.checked);
        if (checked) this.callbacks.onUpdateCustomConfig("postProcessing", true);
        this.callbacks.onUpdateCustomConfig("bloom", checked);
      },
      { signal }
    );

    this.customSsaoEl?.addEventListener(
      "change",
      () => {
        const checked = Boolean(this.customSsaoEl?.checked);
        if (checked) this.callbacks.onUpdateCustomConfig("postProcessing", true);
        this.callbacks.onUpdateCustomConfig("ambientOcclusion", checked ? "low" : "off");
      },
      { signal }
    );

    this.customScaleEl?.addEventListener(
      "input",
      () => {
        const scale = Number(this.customScaleEl?.value ?? 1);
        if (this.customScaleLabelEl) {
          this.customScaleLabelEl.textContent = `${Math.round(scale * 100)}%`;
        }
        this.callbacks.onUpdateCustomConfig("renderScale", scale);
      },
      { signal }
    );

    // Environment atmosphere & free-camera sliders
    const sunElevInput = document.getElementById("hud-sun-elev") as HTMLInputElement | null;
    const sunElevVal = document.getElementById("hud-sun-elev-val");
    sunElevInput?.addEventListener(
      "input",
      () => {
        const v = Number(sunElevInput.value);
        if (sunElevVal) sunElevVal.textContent = `${Math.round(v)}\u00B0`;
        this.callbacks.onSunElevationChange(v);
      },
      { signal }
    );

    const sunAzimInput = document.getElementById("hud-sun-azim") as HTMLInputElement | null;
    const sunAzimVal = document.getElementById("hud-sun-azim-val");
    sunAzimInput?.addEventListener(
      "input",
      () => {
        const v = Number(sunAzimInput.value);
        if (sunAzimVal) sunAzimVal.textContent = `${Math.round(v)}\u00B0`;
        this.callbacks.onSunAzimuthChange(v);
      },
      { signal }
    );

    const cloudInput = document.getElementById("hud-cloud-density") as HTMLInputElement | null;
    const cloudVal = document.getElementById("hud-cloud-density-val");
    cloudInput?.addEventListener(
      "input",
      () => {
        const v = Number(cloudInput.value);
        if (cloudVal) cloudVal.textContent = `${Math.round(v * 100)}%`;
        this.callbacks.onCloudDensityChange(v);
      },
      { signal }
    );

    const camSpdInput = document.getElementById("hud-cam-speed") as HTMLInputElement | null;
    const camSpdVal = document.getElementById("hud-cam-speed-val");
    camSpdInput?.addEventListener(
      "input",
      () => {
        const v = Number(camSpdInput.value);
        if (camSpdVal) camSpdVal.textContent = `${Math.round(v)} m/s`;
        this.callbacks.onCameraSpeedChange(v);
      },
      { signal }
    );

    this.envToggleBtnEl?.addEventListener(
      "click",
      () => {
        this.envPanelOpen = !this.envPanelOpen;
        this.envControlsBoxEl?.classList.toggle("hidden", !this.envPanelOpen);
      },
      { signal }
    );

    document.getElementById("hud-btn-reset-cam")?.addEventListener(
      "click",
      () => this.callbacks.onResetCamera(),
      { signal }
    );
    document.getElementById("hud-btn-pause")?.addEventListener(
      "click",
      () => this.callbacks.onTogglePause(),
      { signal }
    );
    document.getElementById("hud-btn-reload")?.addEventListener(
      "click",
      () => this.callbacks.onReloadScene(),
      { signal }
    );
    document.getElementById("hud-btn-touch")?.addEventListener(
      "click",
      () => this.callbacks.onToggleMobileControls(),
      { signal }
    );
    this.switchSceneBtnEl?.addEventListener(
      "click",
      () => this.callbacks.onSwitchScene(),
      { signal }
    );
    this.rigTestBtnEl?.addEventListener(
      "click",
      () => this.callbacks.onOpenRigTest(),
      { signal }
    );
    this.morphTestBtnEl?.addEventListener(
      "click",
      () => this.callbacks.onOpenMorphTest(),
      { signal }
    );
    this.locoTestBtnEl?.addEventListener(
      "click",
      () => this.callbacks.onOpenLocomotionTest(),
      { signal }
    );
    this.charDiagBtnEl?.addEventListener(
      "click",
      () => this.callbacks.onToggleCharDiagnostics(),
      { signal }
    );
  }

  private bindEvents(): void {
    this.unsubscribers.push(
      this.eventBus.on("scene:loadingProgress", ({ progress, status }) => {
        this.setLoadingOverlay(true, progress, status);
      }),
      this.eventBus.on("scene:transitionComplete", ({ sceneId }) => {
        this.setSceneLabel(sceneId);
        if (sceneId === "arena" || sceneId === "test" || sceneId === "rig-test" || sceneId === "morph-test" || sceneId === "locomotion-test") {
          this.setLoadingOverlay(false, 1, "Ready");
          if (this.switchSceneBtnEl) {
            this.switchSceneBtnEl.textContent = sceneId === "arena" ? "Tech Test" : "PvP Arena";
          }
          if (this.rigTestBtnEl) {
            this.rigTestBtnEl.textContent = sceneId === "rig-test" ? "Exit Rig" : "Rig Test";
          }
          if (this.morphTestBtnEl) {
            this.morphTestBtnEl.textContent = sceneId === "morph-test" ? "Exit Morph" : "Morph Test";
          }
          if (this.locoTestBtnEl) {
            this.locoTestBtnEl.textContent = sceneId === "locomotion-test" ? "Exit Lab" : "Locomotion";
          }
          if (this.envToggleBtnEl) {
            this.envToggleBtnEl.classList.toggle("hidden", sceneId !== "arena");
          }
          if (this.charDiagBtnEl) {
            this.charDiagBtnEl.classList.toggle("hidden", sceneId !== "arena");
          }
          if (sceneId !== "arena") {
            this.envPanelOpen = false;
            this.envControlsBoxEl?.classList.add("hidden");
          }
          if (this.hintsEl) {
            this.hintsEl.innerHTML =
              sceneId === "arena"
                ? "<strong>WASD</strong> Run &middot; <strong>Alt</strong> Walk &middot; <strong>Shift</strong> Sprint &middot; <strong>C</strong> Crouch &middot; <strong>Tab/RMB</strong> Strafe &middot; <strong>Ctrl</strong> Dodge/Backstep &middot; <strong>Space</strong> Jump"
                : sceneId === "rig-test"
                  ? "<strong>Drag</strong> Orbit Characters &middot; <strong>Wheel</strong> Zoom &middot; <strong>V</strong> Reset &middot; Use Pose Panel to test joint skinning"
                  : sceneId === "morph-test"
                    ? "<strong>Drag</strong> Orbit &middot; <strong>Wheel</strong> Zoom &middot; <strong>V</strong> Reset &middot; Use Morph Panel (10 categories, 38 sliders) + Rig Poses"
                    : sceneId === "locomotion-test"
                      ? "<strong>WASD</strong> Move &middot; <strong>Alt</strong> Walk &middot; <strong>Shift</strong> Sprint &middot; <strong>C</strong> Crouch &middot; <strong>Tab/RMB</strong> Strafe &middot; <strong>Ctrl</strong> Dodge &middot; Use Lab Panel for showcase triggers"
                  : "<strong>WASD</strong> Pan &middot; <strong>Drag</strong> Orbit &middot; <strong>Wheel</strong> Zoom &middot; <strong>E</strong> Drop Physics Cube &middot; <strong>Q</strong> Quality &middot; <strong>H</strong> HUD";
          }
        }
      }),
      this.eventBus.on("scene:transitionFailed", ({ to, reason }) => {
        this.setLoadingOverlay(false, 0, "Transition error");
        this.showToast(`Scene "${to}" failed: ${reason}`, "error");
      }),
      this.eventBus.on("graphics:qualityChanged", ({ profile, config, clampedReasons }) => {
        this.syncQualityUI(profile, config, clampedReasons);
      }),
      this.eventBus.on("graphics:contextLost", ({ backend, reason, recoverable }) => {
        const suffix = recoverable ? " Attempting recovery..." : "";
        this.showToast(`${backend} lost: ${reason}.${suffix}`, "error");
      }),
      this.eventBus.on("graphics:contextRestored", ({ backend, capabilities, rebuiltEngine }) => {
        this.setCapabilitiesInfo(capabilities, null);
        this.showToast(
          rebuiltEngine
            ? `Graphics recovered on ${backend}.`
            : `${backend} graphics context restored.`,
          "info"
        );
      }),
      this.eventBus.on("shader:statusChanged", ({ status, details }) => {
        this.setShaderStatus(status);
        if (status === "fallback" && details) {
          this.showToast("Custom shader fell back to PBR (check console).", "warn");
        }
      }),
      this.eventBus.on("game:paused", () => {
        if (this.pauseBtnEl) this.pauseBtnEl.textContent = "Resume";
      }),
      this.eventBus.on("game:resumed", () => {
        if (this.pauseBtnEl) this.pauseBtnEl.textContent = "Pause";
      }),
      this.eventBus.on("input:modeChanged", ({ mode }) => {
        this.setInputMode(mode);
      }),
      this.eventBus.on("engine:warning", ({ message }) => {
        this.showToast(message, "warn");
      }),
      this.eventBus.on("engine:error", ({ message }) => {
        this.showToast(message, "error");
      })
    );
  }

  public setCapabilitiesInfo(caps: RenderCapabilities, fallbackReason: string | null): void {
    if (this.backendBadgeEl) {
      this.backendBadgeEl.textContent = caps.backend === "WebGPU" ? "WebGPU" : "WebGL 2";
      this.backendBadgeEl.className = `backend-badge ${
        caps.backend === "WebGPU" ? "webgpu" : "webgl2"
      }`;
    }
    if (this.gpuNameEl) {
      const wgslTag = caps.supportsWGSL ? "WGSL" : "GLSL";
      this.gpuNameEl.textContent = `${caps.rendererName} [${caps.estimatedTier.toUpperCase()} | ${wgslTag}]`;
      this.gpuNameEl.title = this.gpuNameEl.textContent;
    }
    if (fallbackReason) {
      this.showToast(`WebGL 2 fallback active: ${fallbackReason}`, "warn");
    }
    this.checkOrientation(caps.isMobile);
  }

  public setShaderStatus(status: ShaderValidationStatus): void {
    if (!this.shaderValueEl) return;
    const map: Record<ShaderValidationStatus, { text: string; cls: string }> = {
      pending: { text: "COMP", cls: "warn" },
      "wgsl-ok": { text: "WGSL OK", cls: "good" },
      "glsl-ok": { text: "GLSL OK", cls: "good" },
      fallback: { text: "FALLBACK", cls: "warn" },
    };
    const info = map[status];
    this.shaderValueEl.textContent = info.text;
    this.shaderValueEl.className = `metric-value ${info.cls}`;
  }

  public syncQualityUI(
    profile: QualityProfile,
    config: GraphicsConfig,
    clampedReasons: readonly string[]
  ): void {
    if (this.qualitySelectEl) {
      this.qualitySelectEl.value = profile;
    }
    if (this.customBoxEl) {
      this.customBoxEl.classList.toggle("hidden", profile !== "CUSTOM");
    }
    if (this.customShadowsEl) {
      this.customShadowsEl.checked = config.shadowQuality !== "off";
    }
    if (this.customBloomEl) {
      this.customBloomEl.checked = config.bloom;
    }
    if (this.customSsaoEl) {
      this.customSsaoEl.checked = config.ambientOcclusion !== "off";
    }
    if (this.customScaleEl) {
      this.customScaleEl.value = String(config.renderScale);
    }
    if (this.customScaleLabelEl) {
      this.customScaleLabelEl.textContent = `${Math.round(config.renderScale * 100)}%`;
    }
    if (this.clampNoteEl) {
      if (clampedReasons.length > 0) {
        this.clampNoteEl.textContent = `Hardware limits applied: ${clampedReasons.join(" | ")}`;
        this.clampNoteEl.classList.remove("hidden");
      } else {
        this.clampNoteEl.classList.add("hidden");
      }
    }
  }

  public updateMetrics(snapshot: PerformanceSnapshot, physicsBodyCount: number): void {
    const now = performance.now();
    if (now - this.lastMetricsRenderMs < 150) {
      return;
    }
    this.lastMetricsRenderMs = now;

    if (this.fpsValueEl) {
      const fps = Math.round(snapshot.smoothedFps);
      this.fpsValueEl.textContent = `${fps}`;
      this.fpsValueEl.className = `metric-value ${
        fps >= 52 ? "good" : fps >= 30 ? "warn" : "bad"
      }`;
    }
    if (this.frameTimeValueEl) {
      this.frameTimeValueEl.textContent = `${snapshot.avgFrameTimeMs.toFixed(1)} ms`;
    }
    if (this.drawCallsValueEl) {
      this.drawCallsValueEl.textContent = `${snapshot.drawCalls}`;
    }
    if (this.meshesValueEl) {
      this.meshesValueEl.textContent = `${snapshot.activeMeshes}`;
    }
    if (this.physicsValueEl) {
      this.physicsValueEl.textContent = `${physicsBodyCount}`;
    }
    if (this.resourcesValueEl) {
      this.resourcesValueEl.textContent = `${snapshot.materialCount}/${snapshot.textureCount}/${snapshot.geometryCount}`;
    }
    if (this.heapValueEl) {
      this.heapValueEl.textContent =
        snapshot.heapUsedMb !== null ? `${snapshot.heapUsedMb.toFixed(0)} MB` : "N/A";
    }
  }

  public setInputMode(mode: InputMode): void {
    if (!this.inputModeValueEl) return;
    const labels: Record<InputMode, string> = {
      "keyboard-mouse": "KB / Mouse",
      gamepad: "Gamepad",
      touch: "Touch",
    };
    this.inputModeValueEl.textContent = labels[mode];
  }

  public setSceneLabel(sceneId: SceneId): void {
    if (this.sceneValueEl) {
      this.sceneValueEl.textContent = sceneId;
    }
  }

  public setLoadingOverlay(visible: boolean, progress: number, status: string): void {
    if (!this.loadingOverlay) return;
    this.loadingOverlay.classList.toggle("hidden", !visible);
    if (this.loadingFill) {
      this.loadingFill.style.width = `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`;
    }
    if (this.loadingStatus) {
      this.loadingStatus.textContent = status;
    }
  }

  public toggleVisibility(): void {
    this.visible = !this.visible;
    this.root.classList.toggle("hidden", !this.visible);
  }

  public showToast(message: string, severity: "info" | "warn" | "error" = "info"): void {
    if (!this.toastContainerEl) return;
    const toast = document.createElement("div");
    toast.className = `hud-toast ${severity}`;
    toast.textContent = message;
    this.toastContainerEl.appendChild(toast);

    const timer = window.setTimeout(() => {
      this.toastTimers.delete(timer);
      toast.remove();
    }, severity === "error" ? 7000 : 4200);
    this.toastTimers.add(timer);
  }

  public static showFatalError(message: string, details?: string): void {
    const overlay = document.getElementById("fatal-error-overlay");
    const msgEl = document.getElementById("fatal-error-message");
    const detEl = document.getElementById("fatal-error-details");
    const reloadBtn = document.getElementById("fatal-reload-btn");

    if (msgEl) msgEl.textContent = message;
    if (detEl) detEl.textContent = details ?? "";
    overlay?.classList.remove("hidden");
    reloadBtn?.addEventListener("click", () => window.location.reload(), { once: true });
  }

  private checkOrientation(forceMobileCheck?: boolean): void {
    if (!this.orientationHint || this.orientationDismissed) return;
    const isSmallViewport = window.innerWidth <= 920 || window.innerHeight <= 920;
    const isTouch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
    const isPortrait = window.innerHeight > window.innerWidth;

    const showHint = (forceMobileCheck ?? (isTouch && isSmallViewport)) && isPortrait;
    this.orientationHint.classList.toggle("hidden", !showHint);
  }

  public dispose(): void {
    this.domAbort.abort();
    for (const timer of this.toastTimers) {
      window.clearTimeout(timer);
    }
    this.toastTimers.clear();
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
    this.toastContainerEl?.remove();
    this.root.innerHTML = "";
  }
}
