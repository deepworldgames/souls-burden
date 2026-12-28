import type { AudioBus } from "../audio/AudioManager";
import type { EventBus, SceneId } from "../core/EventBus";
import type { InputMode } from "../input/InputManager";
import type { GraphicsConfig, QualityProfile } from "../rendering/GraphicsSettings";
import type { RenderCapabilities } from "../rendering/RenderCapabilities";
import type { ShaderValidationStatus } from "../rendering/ShaderLibrary";
import type { PerformanceSnapshot } from "../utils/PerformanceMonitor";
import {
  VIRTUAL_CONTROL_META,
  type JoystickMode,
  type UserSettings,
  type UserSettingsManager,
  type VirtualControlId,
  type VirtualControlsVisibility,
} from "./UserSettings";

export interface HUDCallbacks {
  onSelectQuality: (profile: QualityProfile) => void;
  onUpdateCustomConfig: <K extends keyof GraphicsConfig>(key: K, value: GraphicsConfig[K]) => void;
  onTogglePause: () => void;
  onReloadScene: () => void;
  onNavigateScene: (target: Exclude<SceneId, "boot" | "loading">) => void;
  onToggleCharDiagnostics: () => boolean;
  onResetCamera: () => void;
  onSunElevationChange: (deg: number) => void;
  onSunAzimuthChange: (deg: number) => void;
  onCloudDensityChange: (density: number) => void;
  onCameraSpeedChange: (speed: number) => void;
  onAudioVolumeChange: (bus: AudioBus, volume: number) => void;
  onAudioMuteChange: (muted: boolean) => void;
  onTestAudioChime: () => void;
  onSettingsOpenChanged: (open: boolean) => void;
  onEnterControlsLayoutEditor: () => void;
}

type SettingsTabId =
  | "controls"
  | "layout"
  | "camera"
  | "hud"
  | "graphics"
  | "audio"
  | "world";

const GEAR_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M27.6 6h8.8l1.6 7.4c1.9.6 3.7 1.3 5.4 2.3l6.4-4 6.2 6.2-4 6.4c1 1.7 1.7 3.5 2.3 5.4L62 31.3v8.8l-7.4 1.6c-.6 1.9-1.3 3.7-2.3 5.4l4 6.4-6.2 6.2-6.4-4c-1.7 1-3.5 1.7-5.4 2.3L36.4 62h-8.8L26 54.6c-1.9-.6-3.7-1.3-5.4-2.3l-6.4 4L8 50.1l4-6.4c-1-1.7-1.7-3.5-2.3-5.4L2 36.7v-8.8l7.4-1.6c.6-1.9 1.3-3.7 2.3-5.4l-4-6.4 6.2-6.2 6.4 4c1.7-1 3.5-1.7 5.4-2.3L27.6 6zM32 21a11 11 0 1 0 0 22 11 11 0 0 0 0-22z" fill="currentColor"/></svg>`;

const SOUL_EMBLEM_SVG = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3c3.5 6.5 7 9.5 7 15.5 0 4.8-3.1 8.5-7 10.5-3.9-2-7-5.7-7-10.5C9 12.5 12.5 9.5 16 3z" fill="url(#sbSoulGrad)"/><defs><radialGradient id="sbSoulGrad" cx="50%" cy="42%" r="55%"><stop offset="0%" stop-color="#e2f7ff"/><stop offset="55%" stop-color="#5cc8ff"/><stop offset="100%" stop-color="#1e4b8a"/></radialGradient></defs></svg>`;

export class HUDManager {
  private readonly root: HTMLElement;
  private readonly eventBus: EventBus;
  private readonly settingsManager: UserSettingsManager;
  private readonly callbacks: HUDCallbacks;
  private readonly unsubscribers: Array<() => void> = [];
  private readonly domAbort = new AbortController();
  private readonly toastTimers = new Set<number>();

  private loadingOverlay: HTMLElement | null = null;
  private loadingFill: HTMLElement | null = null;
  private loadingStatus: HTMLElement | null = null;
  private orientationHint: HTMLElement | null = null;
  private orientationDismissed = false;

  // Main clean HUD elements
  private statusBarEl: HTMLElement | null = null;
  private hpFillEl: HTMLElement | null = null;
  private staminaFillEl: HTMLElement | null = null;
  private sharedFillEl: HTMLElement | null = null;
  private soulsValueEl: HTMLElement | null = null;
  private telemetryPanelEl: HTMLElement | null = null;
  private hintsEl: HTMLElement | null = null;
  private settingsBtnEl: HTMLButtonElement | null = null;
  private settingsBackdropEl: HTMLElement | null = null;
  private toastContainerEl: HTMLElement | null = null;

  // Telemetry metrics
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

  // Graphics & World references inside Settings Modal
  private qualitySelectEl: HTMLSelectElement | null = null;
  private customBoxEl: HTMLElement | null = null;
  private customShadowsEl: HTMLInputElement | null = null;
  private customBloomEl: HTMLInputElement | null = null;
  private customSsaoEl: HTMLInputElement | null = null;
  private customScaleEl: HTMLInputElement | null = null;
  private customScaleLabelEl: HTMLElement | null = null;
  private clampNoteEl: HTMLElement | null = null;
  private settingsGpuInfoEl: HTMLElement | null = null;
  private pauseBtnEl: HTMLButtonElement | null = null;
  private charDiagBtnEl: HTMLButtonElement | null = null;
  private arenaEnvSectionEl: HTMLElement | null = null;
  private selectedLayoutControl: VirtualControlId = "joystick";

  private settingsOpen = false;
  private showTelemetryCached = false;
  private activeTab: SettingsTabId = "controls";
  private activeSceneId: SceneId = "arena";
  private lastMetricsRenderMs = 0;

  constructor(
    root: HTMLElement,
    eventBus: EventBus,
    settingsManager: UserSettingsManager,
    callbacks: HUDCallbacks
  ) {
    this.root = root;
    this.eventBus = eventBus;
    this.settingsManager = settingsManager;
    this.callbacks = callbacks;

    this.loadingOverlay = document.getElementById("loading-overlay");
    this.loadingFill = document.getElementById("loading-progress-fill");
    this.loadingStatus = document.getElementById("loading-status-text");
    this.orientationHint = document.getElementById("orientation-hint");

    const { signal } = this.domAbort;
    document.getElementById("dismiss-orientation-btn")?.addEventListener(
      "click",
      () => {
        this.orientationDismissed = true;
        this.orientationHint?.classList.add("hidden");
      },
      { signal }
    );

    this.buildHUD();
    this.bindEvents();
    this.syncSettingsToUI(this.settingsManager.get());

    const unsubSettings = this.settingsManager.subscribe((next) => this.syncSettingsToUI(next));
    this.unsubscribers.push(unsubSettings);

    const onOrientationChange = () => this.checkOrientation();
    window.addEventListener("resize", onOrientationChange, { passive: true, signal });
    window.addEventListener("orientationchange", onOrientationChange, { passive: true, signal });
  }

  private buildHUD(): void {
    const { signal } = this.domAbort;

    const layoutOptionsHtml = VIRTUAL_CONTROL_META.map(
      (m) => `<option value="${m.id}">${m.label}</option>`
    ).join("");

    this.root.innerHTML = `
      <div class="hud-top-row">
        <div class="hud-top-left-stack">
          <div id="hud-status-bar" class="sb-status-hud" aria-label="Status do Personagem">
            <div class="sb-status-rows">
              <div class="sb-bar-row sb-bar-hp">
                <span class="sb-bar-label">HP</span>
                <div class="sb-bar-track"><div id="hud-hp-fill" class="sb-bar-fill" style="width: 100%"></div></div>
              </div>
              <div class="sb-bar-row sb-bar-stamina">
                <span class="sb-bar-label">STAMINA</span>
                <div class="sb-bar-track"><div id="hud-stamina-fill" class="sb-bar-fill" style="width: 100%"></div></div>
              </div>
              <div class="sb-bar-row sb-bar-shared">
                <span class="sb-bar-label">SHARED</span>
                <div class="sb-bar-track"><div id="hud-shared-fill" class="sb-bar-fill" style="width: 78%"></div></div>
              </div>
            </div>
            <div class="sb-souls-pill">
              <span class="sb-soul-icon">${SOUL_EMBLEM_SVG}</span>
              <span id="hud-souls-val" class="sb-souls-count">0</span>
            </div>
          </div>

          <div id="hud-telemetry-panel" class="hud-panel hud-telemetry hidden">
            <div class="hud-header-line">
              <span class="hud-brand">SOUL&rsquo;S BURDEN</span>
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
        </div>

        <button
          id="hud-settings-btn"
          type="button"
          class="hud-gear-btn"
          aria-label="Abrir Ajustes e Configurações"
          title="Ajustes / Opções (Esc)"
        >
          ${GEAR_SVG}
        </button>
      </div>

      <div class="hud-bottom-row">
        <div id="hud-hints" class="hud-panel hud-hints hidden">
          <strong>WASD</strong> Mover &middot; <strong>Space</strong> Pular &middot; <strong>Shift</strong> Correr &middot; <strong>Ctrl</strong> Esquiva &middot; <strong>Arrastar</strong> Câmera &middot; <strong>Esc</strong> Ajustes
        </div>
      </div>

      <div id="sb-settings-backdrop" class="sb-settings-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="sb-settings-title">
        <div class="sb-settings-modal">
          <header class="sb-settings-header">
            <div class="sb-settings-title-wrap">
              <span class="sb-settings-gear-mini">${GEAR_SVG}</span>
              <div>
                <h2 id="sb-settings-title">AJUSTES &amp; PERSONALIZAÇÃO</h2>
                <p class="sb-settings-subtitle">Soul&rsquo;s Burden &middot; Aplicado imediatamente</p>
              </div>
            </div>
            <button id="sb-settings-close-x" type="button" class="sb-icon-close" aria-label="Fechar ajustes">&times;</button>
          </header>

          <div class="sb-settings-body">
            <nav class="sb-settings-tabs" aria-label="Categorias de configurações">
              <button type="button" class="sb-tab-btn active" data-tab="controls">Controles</button>
              <button type="button" class="sb-tab-btn" data-tab="layout">Layout &amp; Visual</button>
              <button type="button" class="sb-tab-btn" data-tab="camera">Câmera</button>
              <button type="button" class="sb-tab-btn" data-tab="hud">Interface &amp; HUD</button>
              <button type="button" class="sb-tab-btn" data-tab="graphics">Gráficos</button>
              <button type="button" class="sb-tab-btn" data-tab="audio">Áudio</button>
              <button type="button" class="sb-tab-btn" data-tab="world">Mundo &amp; Cenas</button>
            </nav>

            <div class="sb-settings-content">
              <!-- TAB 1: CONTROLES -->
              <section class="sb-tab-panel active" data-panel="controls">
                <h3 class="sb-section-title">Controles na Tela &amp; Entrada</h3>
                <div class="sb-setting-row">
                  <div class="sb-setting-info">
                    <label for="set-ctrl-vis">Controles Virtuais</label>
                    <small>Exibir automaticamente em toque, sempre ativo ou oculto.</small>
                  </div>
                  <select id="set-ctrl-vis" class="sb-select">
                    <option value="auto">Automático (Touch)</option>
                    <option value="always">Sempre Visível</option>
                    <option value="hidden">Oculto</option>
                  </select>
                </div>

                <div class="sb-setting-row">
                  <div class="sb-setting-info">
                    <label for="set-joy-mode">Modo do Analógico</label>
                    <small>Fixo na posição escolhida ou flutuante onde tocar no lado esquerdo.</small>
                  </div>
                  <select id="set-joy-mode" class="sb-select">
                    <option value="fixed">Fixo</option>
                    <option value="floating">Flutuante</option>
                  </select>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info">
                    <label for="set-deadzone">Zona Morta do Analógico</label>
                    <small>Evita movimentos acidentais com micro-toques.</small>
                  </div>
                  <div class="sb-slider-wrap">
                    <input id="set-deadzone" type="range" min="0.04" max="0.30" step="0.01" />
                    <span id="set-deadzone-val" class="sb-slider-val">10%</span>
                  </div>
                </div>

                <div class="sb-setting-row">
                  <div class="sb-setting-info">
                    <label for="set-ctrl-labels">Exibir Nomes nos Botões</label>
                    <small>Mostra legendas curtas abaixo dos ícones virtuais.</small>
                  </div>
                  <label class="sb-switch">
                    <input id="set-ctrl-labels" type="checkbox" />
                    <span class="sb-switch-track"></span>
                  </label>
                </div>

                <div class="sb-setting-row">
                  <div class="sb-setting-info">
                    <label for="set-ctrl-secondary">Botões Auxiliares (Pular / Correr / Agachar)</label>
                    <small>Mantém a tela limpa apenas com os botões essenciais quando desativado.</small>
                  </div>
                  <label class="sb-switch">
                    <input id="set-ctrl-secondary" type="checkbox" />
                    <span class="sb-switch-track"></span>
                  </label>
                </div>

                <div class="sb-action-card">
                  <div>
                    <strong>Personalizar Posições na Tela</strong>
                    <p>Abra o modo visual para arrastar o analógico e cada botão diretamente sobre o jogo.</p>
                  </div>
                  <button id="set-open-layout-editor" type="button" class="sb-btn sb-btn-primary">Editar na Tela</button>
                </div>
              </section>

              <!-- TAB 2: LAYOUT & VISUAL DOS CONTROLES -->
              <section class="sb-tab-panel" data-panel="layout">
                <h3 class="sb-section-title">Tamanho, Transparência e Posição</h3>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info">
                    <label for="set-ctrl-scale">Tamanho Geral dos Controles</label>
                    <small>Ajusta a escala global de todos os botões e do analógico.</small>
                  </div>
                  <div class="sb-slider-wrap">
                    <input id="set-ctrl-scale" type="range" min="0.65" max="1.50" step="0.05" />
                    <span id="set-ctrl-scale-val" class="sb-slider-val">100%</span>
                  </div>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info">
                    <label for="set-joy-scale">Tamanho do Analógico</label>
                    <small>Multiplicador dedicado para o direcional de movimentação.</small>
                  </div>
                  <div class="sb-slider-wrap">
                    <input id="set-joy-scale" type="range" min="0.75" max="1.45" step="0.05" />
                    <span id="set-joy-scale-val" class="sb-slider-val">100%</span>
                  </div>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info">
                    <label for="set-ctrl-opacity">Transparência dos Controles</label>
                    <small>Controla a opacidade visual sobre o cenário.</small>
                  </div>
                  <div class="sb-slider-wrap">
                    <input id="set-ctrl-opacity" type="range" min="0.25" max="1.00" step="0.02" />
                    <span id="set-ctrl-opacity-val" class="sb-slider-val">90%</span>
                  </div>
                </div>

                <div class="sb-divider"></div>
                <h4 class="sb-subsection-title">Ajuste Fino de Posição Individual</h4>

                <div class="sb-setting-row">
                  <div class="sb-setting-info">
                    <label for="set-layout-target">Controle Selecionado</label>
                  </div>
                  <select id="set-layout-target" class="sb-select">${layoutOptionsHtml}</select>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info"><label for="set-layout-x">Posição Horizontal (X)</label></div>
                  <div class="sb-slider-wrap">
                    <input id="set-layout-x" type="range" min="4" max="96" step="0.5" />
                    <span id="set-layout-x-val" class="sb-slider-val">14.5%</span>
                  </div>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info"><label for="set-layout-y">Posição Vertical (Y)</label></div>
                  <div class="sb-slider-wrap">
                    <input id="set-layout-y" type="range" min="14" max="94" step="0.5" />
                    <span id="set-layout-y-val" class="sb-slider-val">75.0%</span>
                  </div>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info"><label for="set-layout-item-scale">Escala Individual</label></div>
                  <div class="sb-slider-wrap">
                    <input id="set-layout-item-scale" type="range" min="0.65" max="1.50" step="0.05" />
                    <span id="set-layout-item-scale-val" class="sb-slider-val">100%</span>
                  </div>
                </div>

                <div class="btn-group">
                  <button id="set-open-layout-editor-2" type="button" class="sb-btn sb-btn-primary">Arrastar na Tela</button>
                  <button id="set-reset-controls" type="button" class="sb-btn">Restaurar Controles Padrão</button>
                </div>
              </section>

              <!-- TAB 3: CÂMERA -->
              <section class="sb-tab-panel" data-panel="camera">
                <h3 class="sb-section-title">Sensibilidade e Comportamento da Câmera</h3>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info">
                    <label for="set-cam-sens-x">Sensibilidade Horizontal (X)</label>
                    <small>Aplica-se a toque, mouse e controle.</small>
                  </div>
                  <div class="sb-slider-wrap">
                    <input id="set-cam-sens-x" type="range" min="0.3" max="2.5" step="0.05" />
                    <span id="set-cam-sens-x-val" class="sb-slider-val">1.00x</span>
                  </div>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info">
                    <label for="set-cam-sens-y">Sensibilidade Vertical (Y)</label>
                    <small>Controla a velocidade de inclinação vertical da câmera.</small>
                  </div>
                  <div class="sb-slider-wrap">
                    <input id="set-cam-sens-y" type="range" min="0.3" max="2.5" step="0.05" />
                    <span id="set-cam-sens-y-val" class="sb-slider-val">1.00x</span>
                  </div>
                </div>

                <div class="sb-setting-row">
                  <div class="sb-setting-info">
                    <label for="set-cam-invert-y">Inverter Eixo Vertical (Y)</label>
                  </div>
                  <label class="sb-switch">
                    <input id="set-cam-invert-y" type="checkbox" />
                    <span class="sb-switch-track"></span>
                  </label>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info">
                    <label for="set-cam-speed">Velocidade da Câmera Livre</label>
                  </div>
                  <div class="sb-slider-wrap">
                    <input id="set-cam-speed" type="range" min="3" max="36" step="1" />
                    <span id="set-cam-speed-val" class="sb-slider-val">12 m/s</span>
                  </div>
                </div>

                <div class="btn-group">
                  <button id="hud-btn-reset-cam" type="button" class="sb-btn">Resetar Posição da Câmera</button>
                </div>
              </section>

              <!-- TAB 4: INTERFACE & HUD -->
              <section class="sb-tab-panel" data-panel="hud">
                <h3 class="sb-section-title">Opções de Interface e HUD</h3>

                <div class="sb-setting-row">
                  <div class="sb-setting-info">
                    <label for="set-hud-status">Exibir Barra de Status (HP / Stamina / Shared)</label>
                    <small>Mostra o painel compacto de status no canto superior esquerdo.</small>
                  </div>
                  <label class="sb-switch">
                    <input id="set-hud-status" type="checkbox" />
                    <span class="sb-switch-track"></span>
                  </label>
                </div>

                <div class="sb-setting-row">
                  <div class="sb-setting-info">
                    <label for="set-hud-telemetry">Exibir Telemetria / FPS</label>
                    <small>Mostra métricas técnicas no canto superior esquerdo (atalho: H).</small>
                  </div>
                  <label class="sb-switch">
                    <input id="set-hud-telemetry" type="checkbox" />
                    <span class="sb-switch-track"></span>
                  </label>
                </div>

                <div class="sb-setting-row">
                  <div class="sb-setting-info">
                    <label for="set-hud-hints">Exibir Dicas de Atalhos</label>
                    <small>Barra discreta com comandos de teclado na base da tela.</small>
                  </div>
                  <label class="sb-switch">
                    <input id="set-hud-hints" type="checkbox" />
                    <span class="sb-switch-track"></span>
                  </label>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info">
                    <label for="set-hud-scale">Escala da Interface</label>
                  </div>
                  <div class="sb-slider-wrap">
                    <input id="set-hud-scale" type="range" min="0.80" max="1.25" step="0.05" />
                    <span id="set-hud-scale-val" class="sb-slider-val">100%</span>
                  </div>
                </div>

                <div class="btn-group">
                  <button id="hud-btn-pause" type="button" class="sb-btn">Pausar Simulação</button>
                  <button id="hud-btn-char-diag" type="button" class="sb-btn">Diagnóstico do Personagem</button>
                </div>
              </section>

              <!-- TAB 5: GRÁFICOS -->
              <section class="sb-tab-panel" data-panel="graphics">
                <h3 class="sb-section-title">Configurações Gráficas</h3>

                <div class="sb-setting-row">
                  <div class="sb-setting-info">
                    <label for="hud-quality-select">Perfil de Qualidade</label>
                    <small>Ajustado automaticamente conforme os limites do hardware.</small>
                  </div>
                  <select id="hud-quality-select" class="sb-select">
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                    <option value="ULTRA">ULTRA</option>
                    <option value="CUSTOM">CUSTOM</option>
                  </select>
                </div>

                <div id="hud-custom-box" class="sb-custom-graphics hidden">
                  <div class="sb-setting-row">
                    <div class="sb-setting-info"><label for="hud-custom-shadows">Sombras Dinâmicas</label></div>
                    <label class="sb-switch"><input id="hud-custom-shadows" type="checkbox" /><span class="sb-switch-track"></span></label>
                  </div>
                  <div class="sb-setting-row">
                    <div class="sb-setting-info"><label for="hud-custom-bloom">Bloom</label></div>
                    <label class="sb-switch"><input id="hud-custom-bloom" type="checkbox" /><span class="sb-switch-track"></span></label>
                  </div>
                  <div class="sb-setting-row">
                    <div class="sb-setting-info"><label for="hud-custom-ssao">Oclusão de Ambiente (SSAO)</label></div>
                    <label class="sb-switch"><input id="hud-custom-ssao" type="checkbox" /><span class="sb-switch-track"></span></label>
                  </div>
                  <div class="sb-setting-row slider-row">
                    <div class="sb-setting-info"><label for="hud-custom-scale">Escala de Renderização</label></div>
                    <div class="sb-slider-wrap">
                      <input id="hud-custom-scale" type="range" min="0.5" max="1.2" step="0.05" value="1.0" />
                      <span id="hud-custom-scale-val" class="sb-slider-val">100%</span>
                    </div>
                  </div>
                </div>

                <div id="hud-clamp-note" class="capability-note hidden"></div>
                <div id="sb-settings-gpu-info" class="sb-info-pill">Detectando GPU...</div>
              </section>

              <!-- TAB 6: ÁUDIO -->
              <section class="sb-tab-panel" data-panel="audio">
                <h3 class="sb-section-title">Áudio &amp; Mixagem</h3>

                <div class="sb-setting-row">
                  <div class="sb-setting-info">
                    <label for="set-audio-muted">Silenciar Áudio</label>
                  </div>
                  <label class="sb-switch">
                    <input id="set-audio-muted" type="checkbox" />
                    <span class="sb-switch-track"></span>
                  </label>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info"><label for="set-audio-master">Volume Geral</label></div>
                  <div class="sb-slider-wrap">
                    <input id="set-audio-master" type="range" min="0" max="1" step="0.02" />
                    <span id="set-audio-master-val" class="sb-slider-val">80%</span>
                  </div>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info"><label for="set-audio-music">Música</label></div>
                  <div class="sb-slider-wrap">
                    <input id="set-audio-music" type="range" min="0" max="1" step="0.02" />
                    <span id="set-audio-music-val" class="sb-slider-val">100%</span>
                  </div>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info"><label for="set-audio-sfx">Efeitos Sonoros (SFX)</label></div>
                  <div class="sb-slider-wrap">
                    <input id="set-audio-sfx" type="range" min="0" max="1" step="0.02" />
                    <span id="set-audio-sfx-val" class="sb-slider-val">100%</span>
                  </div>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info"><label for="set-audio-ambient">Ambiente</label></div>
                  <div class="sb-slider-wrap">
                    <input id="set-audio-ambient" type="range" min="0" max="1" step="0.02" />
                    <span id="set-audio-ambient-val" class="sb-slider-val">100%</span>
                  </div>
                </div>

                <div class="sb-setting-row slider-row">
                  <div class="sb-setting-info"><label for="set-audio-ui">Interface (UI)</label></div>
                  <div class="sb-slider-wrap">
                    <input id="set-audio-ui" type="range" min="0" max="1" step="0.02" />
                    <span id="set-audio-ui-val" class="sb-slider-val">100%</span>
                  </div>
                </div>

                <div class="btn-group">
                  <button id="set-audio-test" type="button" class="sb-btn">Testar Áudio</button>
                </div>
              </section>

              <!-- TAB 7: MUNDO & CENAS -->
              <section class="sb-tab-panel" data-panel="world">
                <div id="set-arena-env-section">
                  <h3 class="sb-section-title">Atmosfera da Arena</h3>
                  <div class="sb-setting-row slider-row">
                    <div class="sb-setting-info"><label for="hud-sun-elev">Elevação do Sol</label></div>
                    <div class="sb-slider-wrap">
                      <input id="hud-sun-elev" type="range" min="6" max="70" step="1" value="24" />
                      <span id="hud-sun-elev-val" class="sb-slider-val">24&deg;</span>
                    </div>
                  </div>
                  <div class="sb-setting-row slider-row">
                    <div class="sb-setting-info"><label for="hud-sun-azim">Azimute do Sol</label></div>
                    <div class="sb-slider-wrap">
                      <input id="hud-sun-azim" type="range" min="0" max="360" step="2" value="38" />
                      <span id="hud-sun-azim-val" class="sb-slider-val">38&deg;</span>
                    </div>
                  </div>
                  <div class="sb-setting-row slider-row">
                    <div class="sb-setting-info"><label for="hud-cloud-density">Densidade de Nuvens</label></div>
                    <div class="sb-slider-wrap">
                      <input id="hud-cloud-density" type="range" min="0" max="1" step="0.02" value="0.58" />
                      <span id="hud-cloud-density-val" class="sb-slider-val">58%</span>
                    </div>
                  </div>
                  <div class="sb-divider"></div>
                </div>

                <h3 class="sb-section-title">Cenas &amp; Laboratórios</h3>
                <div class="btn-group">
                  <button type="button" class="sb-btn" data-scene-target="arena">Arena PvP</button>
                  <button type="button" class="sb-btn" data-scene-target="test">Tech Test</button>
                  <button type="button" class="sb-btn" data-scene-target="rig-test">Rig Test</button>
                  <button type="button" class="sb-btn" data-scene-target="morph-test">Criador / Morph</button>
                  <button type="button" class="sb-btn" data-scene-target="locomotion-test">Locomotion Lab</button>
                  <button id="hud-btn-reload" type="button" class="sb-btn">Recarregar Cena</button>
                </div>
              </section>
            </div>
          </div>

          <footer class="sb-settings-footer">
            <button id="sb-settings-reset-all" type="button" class="sb-btn">Restaurar Tudo</button>
            <div class="sb-settings-footer-right">
              <button id="sb-settings-save" type="button" class="sb-btn">Salvar Preferências</button>
              <button id="sb-settings-close" type="button" class="sb-btn sb-btn-primary">Fechar</button>
            </div>
          </footer>
        </div>
      </div>
    `;

    this.toastContainerEl = document.createElement("div");
    this.toastContainerEl.className = "hud-toast-container";
    document.body.appendChild(this.toastContainerEl);

    this.cacheDOMReferences();
    this.bindSettingsControls(signal);
  }

  private cacheDOMReferences(): void {
    this.statusBarEl = document.getElementById("hud-status-bar");
    this.hpFillEl = document.getElementById("hud-hp-fill");
    this.staminaFillEl = document.getElementById("hud-stamina-fill");
    this.sharedFillEl = document.getElementById("hud-shared-fill");
    this.soulsValueEl = document.getElementById("hud-souls-val");
    this.telemetryPanelEl = document.getElementById("hud-telemetry-panel");
    this.hintsEl = document.getElementById("hud-hints");
    this.settingsBtnEl = document.getElementById("hud-settings-btn") as HTMLButtonElement | null;
    this.settingsBackdropEl = document.getElementById("sb-settings-backdrop");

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

    this.qualitySelectEl = document.getElementById("hud-quality-select") as HTMLSelectElement | null;
    this.customBoxEl = document.getElementById("hud-custom-box");
    this.customShadowsEl = document.getElementById("hud-custom-shadows") as HTMLInputElement | null;
    this.customBloomEl = document.getElementById("hud-custom-bloom") as HTMLInputElement | null;
    this.customSsaoEl = document.getElementById("hud-custom-ssao") as HTMLInputElement | null;
    this.customScaleEl = document.getElementById("hud-custom-scale") as HTMLInputElement | null;
    this.customScaleLabelEl = document.getElementById("hud-custom-scale-val");
    this.clampNoteEl = document.getElementById("hud-clamp-note");
    this.settingsGpuInfoEl = document.getElementById("sb-settings-gpu-info");
    this.pauseBtnEl = document.getElementById("hud-btn-pause") as HTMLButtonElement | null;
    this.charDiagBtnEl = document.getElementById("hud-btn-char-diag") as HTMLButtonElement | null;
    this.arenaEnvSectionEl = document.getElementById("set-arena-env-section");
  }

  private bindSettingsControls(signal: AbortSignal): void {
    // Open / Close Settings (never leak touches to canvas)
    this.settingsBtnEl?.addEventListener(
      "pointerdown",
      (e) => {
        e.stopPropagation();
      },
      { signal }
    );
    this.settingsBtnEl?.addEventListener(
      "click",
      (e) => {
        e.stopPropagation();
        this.openSettings();
      },
      { signal }
    );

    const closeHandler = (e: Event) => {
      e.stopPropagation();
      this.closeSettings();
    };
    document.getElementById("sb-settings-close-x")?.addEventListener("click", closeHandler, {
      signal,
    });
    document.getElementById("sb-settings-close")?.addEventListener("click", closeHandler, {
      signal,
    });
    this.settingsBackdropEl?.addEventListener(
      "pointerdown",
      (e) => {
        e.stopPropagation();
        if (e.target === this.settingsBackdropEl) {
          this.closeSettings();
        }
      },
      { signal }
    );

    // Tabs
    this.root.querySelectorAll<HTMLButtonElement>(".sb-tab-btn").forEach((btn) => {
      btn.addEventListener(
        "click",
        () => {
          const tab = btn.dataset.tab as SettingsTabId | undefined;
          if (tab) this.selectTab(tab);
        },
        { signal }
      );
    });

    // Controls tab
    const ctrlVis = document.getElementById("set-ctrl-vis") as HTMLSelectElement | null;
    ctrlVis?.addEventListener(
      "change",
      () => {
        this.settingsManager.update((d) => {
          d.controls.visibility = ctrlVis.value as VirtualControlsVisibility;
        });
      },
      { signal }
    );

    const joyMode = document.getElementById("set-joy-mode") as HTMLSelectElement | null;
    joyMode?.addEventListener(
      "change",
      () => {
        this.settingsManager.update((d) => {
          d.controls.joystickMode = joyMode.value as JoystickMode;
        });
      },
      { signal }
    );

    const deadzone = document.getElementById("set-deadzone") as HTMLInputElement | null;
    deadzone?.addEventListener(
      "input",
      () => {
        this.settingsManager.update((d) => {
          d.controls.deadzone = Number(deadzone.value);
        });
      },
      { signal }
    );

    const ctrlLabels = document.getElementById("set-ctrl-labels") as HTMLInputElement | null;
    ctrlLabels?.addEventListener(
      "change",
      () => {
        this.settingsManager.update((d) => {
          d.controls.showLabels = ctrlLabels.checked;
        });
      },
      { signal }
    );

    const ctrlSecondary = document.getElementById("set-ctrl-secondary") as HTMLInputElement | null;
    ctrlSecondary?.addEventListener(
      "change",
      () => {
        this.settingsManager.update((d) => {
          d.controls.showSecondaryButtons = ctrlSecondary.checked;
        });
      },
      { signal }
    );

    const launchEditor = () => {
      this.settingsBackdropEl?.classList.add("hidden");
      this.callbacks.onEnterControlsLayoutEditor();
    };
    document.getElementById("set-open-layout-editor")?.addEventListener("click", launchEditor, {
      signal,
    });
    document.getElementById("set-open-layout-editor-2")?.addEventListener("click", launchEditor, {
      signal,
    });

    // Layout & Visual tab
    const ctrlScale = document.getElementById("set-ctrl-scale") as HTMLInputElement | null;
    ctrlScale?.addEventListener(
      "input",
      () => {
        this.settingsManager.update((d) => {
          d.controls.scale = Number(ctrlScale.value);
        });
      },
      { signal }
    );

    const joyScale = document.getElementById("set-joy-scale") as HTMLInputElement | null;
    joyScale?.addEventListener(
      "input",
      () => {
        this.settingsManager.update((d) => {
          d.controls.joystickScale = Number(joyScale.value);
        });
      },
      { signal }
    );

    const ctrlOpacity = document.getElementById("set-ctrl-opacity") as HTMLInputElement | null;
    ctrlOpacity?.addEventListener(
      "input",
      () => {
        this.settingsManager.update((d) => {
          d.controls.opacity = Number(ctrlOpacity.value);
        });
      },
      { signal }
    );

    const layoutTarget = document.getElementById("set-layout-target") as HTMLSelectElement | null;
    layoutTarget?.addEventListener(
      "change",
      () => {
        this.selectedLayoutControl = layoutTarget.value as VirtualControlId;
        this.syncSelectedControlSliders(this.settingsManager.get());
      },
      { signal }
    );

    const layoutX = document.getElementById("set-layout-x") as HTMLInputElement | null;
    layoutX?.addEventListener(
      "input",
      () => {
        this.settingsManager.update((d) => {
          d.controls.layout[this.selectedLayoutControl].xPct = Number(layoutX.value);
        });
      },
      { signal }
    );

    const layoutY = document.getElementById("set-layout-y") as HTMLInputElement | null;
    layoutY?.addEventListener(
      "input",
      () => {
        this.settingsManager.update((d) => {
          d.controls.layout[this.selectedLayoutControl].yPct = Number(layoutY.value);
        });
      },
      { signal }
    );

    const layoutItemScale = document.getElementById(
      "set-layout-item-scale"
    ) as HTMLInputElement | null;
    layoutItemScale?.addEventListener(
      "input",
      () => {
        this.settingsManager.update((d) => {
          d.controls.layout[this.selectedLayoutControl].scale = Number(layoutItemScale.value);
        });
      },
      { signal }
    );

    document.getElementById("set-reset-controls")?.addEventListener(
      "click",
      () => {
        this.settingsManager.resetControlsDefaults();
        this.showToast("Controles restaurados para o padrão.", "info");
      },
      { signal }
    );

    // Camera tab
    const sensX = document.getElementById("set-cam-sens-x") as HTMLInputElement | null;
    sensX?.addEventListener(
      "input",
      () => {
        this.settingsManager.update((d) => {
          d.camera.sensitivityX = Number(sensX.value);
        });
      },
      { signal }
    );

    const sensY = document.getElementById("set-cam-sens-y") as HTMLInputElement | null;
    sensY?.addEventListener(
      "input",
      () => {
        this.settingsManager.update((d) => {
          d.camera.sensitivityY = Number(sensY.value);
        });
      },
      { signal }
    );

    const invertY = document.getElementById("set-cam-invert-y") as HTMLInputElement | null;
    invertY?.addEventListener(
      "change",
      () => {
        this.settingsManager.update((d) => {
          d.camera.invertY = invertY.checked;
        });
      },
      { signal }
    );

    const camSpeed = document.getElementById("set-cam-speed") as HTMLInputElement | null;
    camSpeed?.addEventListener(
      "input",
      () => {
        const speed = Number(camSpeed.value);
        this.settingsManager.update((d) => {
          d.camera.freeMoveSpeed = speed;
        });
        this.callbacks.onCameraSpeedChange(speed);
      },
      { signal }
    );

    document.getElementById("hud-btn-reset-cam")?.addEventListener(
      "click",
      () => {
        this.callbacks.onResetCamera();
        this.showToast("Câmera reposicionada.", "info");
      },
      { signal }
    );

    // Interface & HUD tab
    const hudStatus = document.getElementById("set-hud-status") as HTMLInputElement | null;
    hudStatus?.addEventListener(
      "change",
      () => {
        this.settingsManager.update((d) => {
          d.hud.showStatusBar = hudStatus.checked;
        });
      },
      { signal }
    );

    const hudTelemetry = document.getElementById("set-hud-telemetry") as HTMLInputElement | null;
    hudTelemetry?.addEventListener(
      "change",
      () => {
        this.settingsManager.update((d) => {
          d.hud.showTelemetry = hudTelemetry.checked;
        });
      },
      { signal }
    );

    const hudHints = document.getElementById("set-hud-hints") as HTMLInputElement | null;
    hudHints?.addEventListener(
      "change",
      () => {
        this.settingsManager.update((d) => {
          d.hud.showHints = hudHints.checked;
        });
      },
      { signal }
    );

    const hudScale = document.getElementById("set-hud-scale") as HTMLInputElement | null;
    hudScale?.addEventListener(
      "input",
      () => {
        this.settingsManager.update((d) => {
          d.hud.hudScale = Number(hudScale.value);
        });
      },
      { signal }
    );

    this.pauseBtnEl?.addEventListener("click", () => this.callbacks.onTogglePause(), { signal });
    this.charDiagBtnEl?.addEventListener(
      "click",
      () => {
        const active = this.callbacks.onToggleCharDiagnostics();
        if (this.charDiagBtnEl) {
          this.charDiagBtnEl.classList.toggle("sb-btn-primary", active);
        }
      },
      { signal }
    );

    // Graphics tab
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

    // Audio tab
    const audioMuted = document.getElementById("set-audio-muted") as HTMLInputElement | null;
    audioMuted?.addEventListener(
      "change",
      () => {
        this.settingsManager.update((d) => {
          d.audio.muted = audioMuted.checked;
        });
        this.callbacks.onAudioMuteChange(audioMuted.checked);
      },
      { signal }
    );

    const audioBuses: AudioBus[] = ["master", "music", "sfx", "ambient", "ui"];
    for (const bus of audioBuses) {
      const slider = document.getElementById(`set-audio-${bus}`) as HTMLInputElement | null;
      slider?.addEventListener(
        "input",
        () => {
          const v = Number(slider.value);
          this.settingsManager.update((d) => {
            d.audio[bus] = v;
          });
          this.callbacks.onAudioVolumeChange(bus, v);
        },
        { signal }
      );
    }

    document.getElementById("set-audio-test")?.addEventListener(
      "click",
      () => this.callbacks.onTestAudioChime(),
      { signal }
    );

    // World & Scenes tab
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

    this.root.querySelectorAll<HTMLButtonElement>("[data-scene-target]").forEach((btn) => {
      btn.addEventListener(
        "click",
        () => {
          const target = btn.dataset.sceneTarget as Exclude<SceneId, "boot" | "loading"> | undefined;
          if (!target) return;
          this.closeSettings();
          this.callbacks.onNavigateScene(target);
        },
        { signal }
      );
    });

    document.getElementById("hud-btn-reload")?.addEventListener(
      "click",
      () => {
        this.closeSettings();
        this.callbacks.onReloadScene();
      },
      { signal }
    );

    // Footer buttons
    document.getElementById("sb-settings-save")?.addEventListener(
      "click",
      () => {
        const ok = this.settingsManager.save();
        this.showToast(
          ok ? "Preferências salvas com sucesso." : "Preferências aplicadas nesta sessão.",
          ok ? "info" : "warn"
        );
      },
      { signal }
    );

    document.getElementById("sb-settings-reset-all")?.addEventListener(
      "click",
      () => {
        this.settingsManager.resetAllDefaults();
        this.showToast("Todas as preferências foram restauradas para o padrão.", "info");
      },
      { signal }
    );
  }

  private selectTab(tab: SettingsTabId): void {
    this.activeTab = tab;
    this.root.querySelectorAll<HTMLButtonElement>(".sb-tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    this.root.querySelectorAll<HTMLElement>(".sb-tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.dataset.panel === tab);
    });
  }

  private syncSettingsToUI(s: UserSettings): void {
    this.showTelemetryCached = s.hud.showTelemetry;

    // Main HUD visibility & scale
    this.statusBarEl?.classList.toggle("hidden", !s.hud.showStatusBar);
    this.telemetryPanelEl?.classList.toggle("hidden", !s.hud.showTelemetry);
    this.hintsEl?.classList.toggle("hidden", !s.hud.showHints);
    this.root.style.setProperty("--hud-scale", String(s.hud.hudScale));

    // Controls tab
    this.setInputVal("set-ctrl-vis", s.controls.visibility);
    this.setInputVal("set-joy-mode", s.controls.joystickMode);
    this.setInputVal("set-deadzone", String(s.controls.deadzone));
    this.setText("set-deadzone-val", `${Math.round(s.controls.deadzone * 100)}%`);
    this.setCheckbox("set-ctrl-labels", s.controls.showLabels);
    this.setCheckbox("set-ctrl-secondary", s.controls.showSecondaryButtons);

    // Layout tab
    this.setInputVal("set-ctrl-scale", String(s.controls.scale));
    this.setText("set-ctrl-scale-val", `${Math.round(s.controls.scale * 100)}%`);
    this.setInputVal("set-joy-scale", String(s.controls.joystickScale));
    this.setText("set-joy-scale-val", `${Math.round(s.controls.joystickScale * 100)}%`);
    this.setInputVal("set-ctrl-opacity", String(s.controls.opacity));
    this.setText("set-ctrl-opacity-val", `${Math.round(s.controls.opacity * 100)}%`);
    this.syncSelectedControlSliders(s);

    // Camera tab
    this.setInputVal("set-cam-sens-x", String(s.camera.sensitivityX));
    this.setText("set-cam-sens-x-val", `${s.camera.sensitivityX.toFixed(2)}x`);
    this.setInputVal("set-cam-sens-y", String(s.camera.sensitivityY));
    this.setText("set-cam-sens-y-val", `${s.camera.sensitivityY.toFixed(2)}x`);
    this.setCheckbox("set-cam-invert-y", s.camera.invertY);
    this.setInputVal("set-cam-speed", String(s.camera.freeMoveSpeed));
    this.setText("set-cam-speed-val", `${Math.round(s.camera.freeMoveSpeed)} m/s`);

    // HUD tab
    this.setCheckbox("set-hud-status", s.hud.showStatusBar);
    this.setCheckbox("set-hud-telemetry", s.hud.showTelemetry);
    this.setCheckbox("set-hud-hints", s.hud.showHints);
    this.setInputVal("set-hud-scale", String(s.hud.hudScale));
    this.setText("set-hud-scale-val", `${Math.round(s.hud.hudScale * 100)}%`);

    // Audio tab
    this.setCheckbox("set-audio-muted", s.audio.muted);
    const audioBuses: AudioBus[] = ["master", "music", "sfx", "ambient", "ui"];
    for (const bus of audioBuses) {
      this.setInputVal(`set-audio-${bus}`, String(s.audio[bus]));
      this.setText(`set-audio-${bus}-val`, `${Math.round(s.audio[bus] * 100)}%`);
    }
  }

  private syncSelectedControlSliders(s: UserSettings): void {
    const p = s.controls.layout[this.selectedLayoutControl];
    this.setInputVal("set-layout-target", this.selectedLayoutControl);
    this.setInputVal("set-layout-x", String(p.xPct));
    this.setText("set-layout-x-val", `${p.xPct.toFixed(1)}%`);
    this.setInputVal("set-layout-y", String(p.yPct));
    this.setText("set-layout-y-val", `${p.yPct.toFixed(1)}%`);
    this.setInputVal("set-layout-item-scale", String(p.scale));
    this.setText("set-layout-item-scale-val", `${Math.round(p.scale * 100)}%`);
  }

  private setInputVal(id: string, value: string): void {
    const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
    if (el && el.value !== value) el.value = value;
  }

  private setCheckbox(id: string, checked: boolean): void {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.checked = checked;
  }

  private setText(id: string, text: string): void {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  public setStatusValues(
    hpRatio: number,
    staminaRatio: number,
    sharedRatio: number,
    souls?: number
  ): void {
    const clampPct = (v: number) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
    if (this.hpFillEl) this.hpFillEl.style.width = clampPct(hpRatio);
    if (this.staminaFillEl) this.staminaFillEl.style.width = clampPct(staminaRatio);
    if (this.sharedFillEl) this.sharedFillEl.style.width = clampPct(sharedRatio);
    if (souls !== undefined && this.soulsValueEl) {
      this.soulsValueEl.textContent = Math.max(0, Math.floor(souls)).toLocaleString("pt-BR");
    }
  }

  public openSettings(tab?: SettingsTabId): void {
    if (tab) this.selectTab(tab);
    if (!this.settingsOpen) {
      this.settingsOpen = true;
      this.callbacks.onSettingsOpenChanged(true);
      this.eventBus.emit("settings:visibilityChanged", { open: true });
    }
    this.settingsBackdropEl?.classList.remove("hidden");
    this.settingsBtnEl?.classList.add("active");
    this.syncSettingsToUI(this.settingsManager.get());
  }

  public closeSettings(): void {
    if (!this.settingsOpen) return;
    this.settingsOpen = false;
    this.settingsBackdropEl?.classList.add("hidden");
    this.settingsBtnEl?.classList.remove("active");
    this.callbacks.onSettingsOpenChanged(false);
    this.eventBus.emit("settings:visibilityChanged", { open: false });
  }

  public toggleSettings(): void {
    if (this.settingsOpen) this.closeSettings();
    else this.openSettings();
  }

  public isSettingsOpen(): boolean {
    return this.settingsOpen;
  }

  public restoreSettingsPanelAfterLayoutEdit(): void {
    if (this.settingsOpen) {
      this.settingsBackdropEl?.classList.remove("hidden");
      this.selectTab("layout");
      this.syncSettingsToUI(this.settingsManager.get());
    }
  }

  private bindEvents(): void {
    this.unsubscribers.push(
      this.eventBus.on("scene:loadingProgress", ({ progress, status }) => {
        this.setLoadingOverlay(true, progress, status);
      }),
      this.eventBus.on("scene:transitionComplete", ({ sceneId }) => {
        this.activeSceneId = sceneId;
        this.setSceneLabel(sceneId);
        if (
          sceneId === "arena" ||
          sceneId === "test" ||
          sceneId === "rig-test" ||
          sceneId === "morph-test" ||
          sceneId === "locomotion-test"
        ) {
          this.setLoadingOverlay(false, 1, "Ready");
          const isArena = sceneId === "arena";
          this.arenaEnvSectionEl?.classList.toggle("hidden", !isArena);
          this.charDiagBtnEl?.classList.toggle("hidden", !isArena);

          this.root.querySelectorAll<HTMLButtonElement>("[data-scene-target]").forEach((btn) => {
            btn.classList.toggle("sb-btn-primary", btn.dataset.sceneTarget === sceneId);
          });

          if (this.hintsEl) {
            this.hintsEl.innerHTML =
              sceneId === "arena"
                ? "<strong>WASD</strong> Correr &middot; <strong>Alt</strong> Andar &middot; <strong>Shift</strong> Sprint &middot; <strong>C</strong> Agachar &middot; <strong>Tab/RMB</strong> Defender &middot; <strong>Ctrl</strong> Esquiva &middot; <strong>Space</strong> Pular &middot; <strong>Esc</strong> Ajustes"
                : sceneId === "rig-test"
                  ? "<strong>Arrastar</strong> Orbitar &middot; <strong>Scroll</strong> Zoom &middot; <strong>V</strong> Resetar &middot; <strong>Esc</strong> Ajustes"
                  : sceneId === "morph-test"
                    ? "<strong>Arrastar</strong> Orbitar &middot; <strong>Scroll</strong> Zoom &middot; <strong>V</strong> Resetar &middot; <strong>Esc</strong> Ajustes"
                    : sceneId === "locomotion-test"
                      ? "<strong>WASD</strong> Mover &middot; <strong>Shift</strong> Sprint &middot; <strong>Ctrl</strong> Esquiva &middot; <strong>Esc</strong> Ajustes"
                      : "<strong>WASD</strong> Mover &middot; <strong>Arrastar</strong> Câmera &middot; <strong>E</strong> Interagir &middot; <strong>Esc</strong> Ajustes";
          }
        }
      }),
      this.eventBus.on("scene:transitionFailed", ({ to, reason }) => {
        this.setLoadingOverlay(false, 0, "Transition error");
        this.showToast(`Cena "${to}" falhou: ${reason}`, "error");
      }),
      this.eventBus.on("graphics:qualityChanged", ({ profile, config, clampedReasons }) => {
        this.syncQualityUI(profile, config, clampedReasons);
      }),
      this.eventBus.on("graphics:contextLost", ({ backend, reason, recoverable }) => {
        const suffix = recoverable ? " Tentando recuperar..." : "";
        this.showToast(`${backend} perdido: ${reason}.${suffix}`, "error");
      }),
      this.eventBus.on("graphics:contextRestored", ({ backend, capabilities, rebuiltEngine }) => {
        this.setCapabilitiesInfo(capabilities, null);
        this.showToast(
          rebuiltEngine
            ? `Gráficos recuperados em ${backend}.`
            : `Contexto ${backend} restaurado.`,
          "info"
        );
      }),
      this.eventBus.on("shader:statusChanged", ({ status, details }) => {
        this.setShaderStatus(status);
        if (status === "fallback" && details) {
          this.showToast("Shader customizado recaiu para PBR padrão.", "warn");
        }
      }),
      this.eventBus.on("game:paused", ({ reason }) => {
        if (reason === "user" && this.pauseBtnEl) {
          this.pauseBtnEl.textContent = "Retomar Simulação";
        }
      }),
      this.eventBus.on("game:resumed", ({ reason }) => {
        if (reason === "user" && this.pauseBtnEl) {
          this.pauseBtnEl.textContent = "Pausar Simulação";
        }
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
    const wgslTag = caps.supportsWGSL ? "WGSL" : "GLSL";
    const summary = `${caps.backend} · ${caps.rendererName} [${caps.estimatedTier.toUpperCase()} | ${wgslTag}]`;

    if (this.backendBadgeEl) {
      this.backendBadgeEl.textContent = caps.backend === "WebGPU" ? "WebGPU" : "WebGL 2";
      this.backendBadgeEl.className = `backend-badge ${
        caps.backend === "WebGPU" ? "webgpu" : "webgl2"
      }`;
    }
    if (this.gpuNameEl) {
      this.gpuNameEl.textContent = summary;
      this.gpuNameEl.title = summary;
    }
    if (this.settingsGpuInfoEl) {
      this.settingsGpuInfoEl.textContent = summary;
    }
    if (fallbackReason) {
      this.showToast(`Fallback WebGL 2 ativo: ${fallbackReason}`, "warn");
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
    if (this.qualitySelectEl) this.qualitySelectEl.value = profile;
    if (this.customBoxEl) this.customBoxEl.classList.toggle("hidden", profile !== "CUSTOM");
    if (this.customShadowsEl) this.customShadowsEl.checked = config.shadowQuality !== "off";
    if (this.customBloomEl) this.customBloomEl.checked = config.bloom;
    if (this.customSsaoEl) this.customSsaoEl.checked = config.ambientOcclusion !== "off";
    if (this.customScaleEl) this.customScaleEl.value = String(config.renderScale);
    if (this.customScaleLabelEl) {
      this.customScaleLabelEl.textContent = `${Math.round(config.renderScale * 100)}%`;
    }
    if (this.clampNoteEl) {
      if (clampedReasons.length > 0) {
        this.clampNoteEl.textContent = `Limites de hardware aplicados: ${clampedReasons.join(" | ")}`;
        this.clampNoteEl.classList.remove("hidden");
      } else {
        this.clampNoteEl.classList.add("hidden");
      }
    }
  }

  public updateMetrics(snapshot: PerformanceSnapshot, physicsBodyCount: number): void {
    if (!this.showTelemetryCached) return;
    const now = performance.now();
    if (now - this.lastMetricsRenderMs < 150) return;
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
    if (this.drawCallsValueEl) this.drawCallsValueEl.textContent = `${snapshot.drawCalls}`;
    if (this.meshesValueEl) this.meshesValueEl.textContent = `${snapshot.activeMeshes}`;
    if (this.physicsValueEl) this.physicsValueEl.textContent = `${physicsBodyCount}`;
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

  /** H key toggles optional telemetry panel without hiding the Settings gear icon. */
  public toggleVisibility(): void {
    const current = this.settingsManager.get().hud.showTelemetry;
    this.settingsManager.update((d) => {
      d.hud.showTelemetry = !current;
    });
  }

  public getActiveSceneId(): SceneId {
    return this.activeSceneId;
  }

  public getActiveTab(): SettingsTabId {
    return this.activeTab;
  }

  public showToast(message: string, severity: "info" | "warn" | "error" = "info"): void {
    if (!this.toastContainerEl) return;
    const toast = document.createElement("div");
    toast.className = `hud-toast ${severity}`;
    toast.textContent = message;
    this.toastContainerEl.appendChild(toast);

    const timer = window.setTimeout(
      () => {
        this.toastTimers.delete(timer);
        toast.remove();
      },
      severity === "error" ? 7000 : 3800
    );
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
