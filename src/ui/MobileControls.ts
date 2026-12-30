import type { InputAction } from "../input/InputBindings";
import { ShieldGesture } from "../combat/ShieldGesture";
import type { TouchInput } from "../input/TouchInput";
import {
  cloneUserSettings,
  createDefaultControlLayout,
  VIRTUAL_CONTROL_META,
  type UserSettings,
  type UserSettingsManager,
  type VirtualControlId,
  type VirtualControlMeta,
  type VirtualControlPlacement,
} from "./UserSettings";

interface ActiveButtonPointer {
  readonly pointerId: number;
  readonly action: InputAction;
  readonly buttonEl: HTMLButtonElement;
  readonly controlId: VirtualControlId;
}

const CONTROL_ICONS: Record<VirtualControlId, string> = {
  joystick: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 10c5 9 11 13 11 22 0 7-4 13-11 18-7-5-11-11-11-18 0-9 6-13 11-22zm0 11c-2.5 4.5-4.5 7-4.5 11.5 0 3.5 1.8 6.5 4.5 9 2.7-2.5 4.5-5.5 4.5-9 0-4.5-2-7-4.5-11.5z" fill="currentColor"/></svg>`,
  primaryAction: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M49 11L25 35l-4-4-4 4 5 5-8 8 4 4 8-8 5 5 4-4-4-4 24-24 2-8-8 2z" fill="currentColor"/></svg>`,
  strafeLock: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 8L12 16v15c0 13 8.5 22 20 27 11.5-5 20-14 20-27V16L32 8zm0 8l13 5.2V31c0 9-5.5 15.6-13 19.6-7.5-4-13-10.6-13-19.6v-9.8L32 16z" fill="currentColor"/><path d="M32 20l2.6 7.4L42 30l-7.4 2.6L32 40l-2.6-7.4L22 30l7.4-2.6z" fill="currentColor"/></svg>`,
  dodge: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M16 42h18c9 0 16-5 19-12l-6-2c-2 5-7 8-13 8H24l12-16-8-5-14 19-2 4c-1 2 1 4 4 4zm-6 8h36v-4H10v4z" fill="currentColor"/></svg>`,
  interact: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M26 12a3 3 0 0 1 6 0v14h2V10a3 3 0 0 1 6 0v16h2V14a3 3 0 0 1 6 0v22c0 10-7 18-17 18h-4c-8 0-14-6-15-14l-2-12a3 3 0 0 1 6-1l2 7h4V12z" fill="currentColor"/></svg>`,
  jump: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 12L14 30l5 5 9-9v24h8V26l9 9 5-5L32 12z" fill="currentColor"/></svg>`,
  sprint: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 22h22l-5-7h9l10 11-10 11h-9l5-7H14v-8zm6 18h20l-4-5h8l8 9-8 9h-8l4-5H20v-8z" fill="currentColor"/></svg>`,
  crouch: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 14a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm-14 22l14 14 14-14-5-5-9 9-9-9-5 5z" fill="currentColor"/></svg>`,
};

function isAndroidOrIOSPlatform(): boolean {
  if (typeof navigator === "undefined") return false;

  const userAgent = navigator.userAgent ?? "";
  const platform = navigator.platform ?? "";
  const isAndroid = /Android/i.test(userAgent);
  const isIOS =
    /iPhone|iPad|iPod/i.test(userAgent) ||
    (platform === "MacIntel" && navigator.maxTouchPoints > 1);

  return isAndroid || isIOS;
}

export class MobileControls {
  private readonly shieldGesture = new ShieldGesture(
    () => {
      this.touchInput.pressAction("parry", -99);
      this.touchInput.releasePointer(-99);
    },
    (pressed) => this.touchInput.setActionState("secondaryAction", pressed)
  );
  private readonly root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private readonly touchInput: TouchInput;
  private readonly settingsManager: UserSettingsManager;
  private readonly supportsMobilePlatform: boolean;
  private domAbort = new AbortController();
  private canvasAbort = new AbortController();

  private visible = false;
  private blocked = false;
  private editMode = false;
  private editDraft: UserSettings | null = null;
  private editOnExit: ((saved: boolean) => void) | null = null;
  private selectedControlId: VirtualControlId | null = null;

  private joystickZone: HTMLDivElement | null = null;
  private joystickKnob: HTMLDivElement | null = null;
  private editOverlayBar: HTMLDivElement | null = null;
  private readonly controlElements = new Map<VirtualControlId, HTMLElement>();
  private readonly actionButtons = new Map<VirtualControlId, HTMLButtonElement>();

  // Multi-touch pointer tracking (independent pointerId per control)
  private activeJoystickPointerId: number | null = null;
  private joystickCenterX = 0;
  private joystickCenterY = 0;
  private activeLookPointerId: number | null = null;
  private lastLookX = 0;
  private lastLookY = 0;
  private readonly activeButtonPointers = new Map<number, ActiveButtonPointer>();

  // Layout editor drag tracking
  private editDragPointerId: number | null = null;
  private editDragControlId: VirtualControlId | null = null;
  private editDragOffsetX = 0;
  private editDragOffsetY = 0;

  private currentSettings: UserSettings;

  constructor(
    root: HTMLElement,
    canvas: HTMLCanvasElement,
    touchInput: TouchInput,
    settingsManager: UserSettingsManager
  ) {
    this.root = root;
    this.canvas = canvas;
    this.touchInput = touchInput;
    this.settingsManager = settingsManager;
    this.supportsMobilePlatform = isAndroidOrIOSPlatform();
    this.currentSettings = settingsManager.get();

    this.buildDOM();
    this.attachCanvasTouchLook(this.canvas);
    this.applySettings(this.currentSettings);
  }

  public rebindCanvas(nextCanvas: HTMLCanvasElement): void {
    if (this.canvas === nextCanvas) return;
    this.releaseAllPointers();
    this.canvas = nextCanvas;
    this.attachCanvasTouchLook(this.canvas);
  }

  public setBlocked(blocked: boolean): void {
    if (this.blocked === blocked) return;
    this.blocked = blocked;
    if (blocked && !this.editMode) {
      this.releaseAllPointers();
    }
  }

  private attachCanvasTouchLook(target: HTMLCanvasElement): void {
    this.canvasAbort.abort();
    this.canvasAbort = new AbortController();
    const { signal } = this.canvasAbort;

    target.addEventListener("pointerdown", (e) => this.onCanvasTouchDown(e), { signal });
    target.addEventListener(
      "lostpointercapture",
      (e) => {
        if (e.pointerId === this.activeLookPointerId) {
          this.activeLookPointerId = null;
        }
        if (e.pointerId === this.activeJoystickPointerId) {
          this.releaseJoystick();
        }
      },
      { signal }
    );
  }

  private buildDOM(): void {
    this.domAbort.abort();
    this.domAbort = new AbortController();
    const { signal } = this.domAbort;

    this.root.innerHTML = "";
    this.controlElements.clear();
    this.actionButtons.clear();

    // 1. Virtual Joystick (dark-fantasy runic ring)
    this.joystickZone = document.createElement("div");
    this.joystickZone.className = "mobile-control-item mobile-joystick-zone";
    this.joystickZone.dataset.controlId = "joystick";
    this.joystickZone.innerHTML = `
      <div class="joystick-ring-outer"></div>
      <div class="joystick-ring-inner"></div>
      <div class="mobile-joystick-knob">${CONTROL_ICONS.joystick}</div>
      <span class="mobile-control-label">MOVIMENTAÇÃO</span>
    `;
    this.joystickKnob = this.joystickZone.querySelector<HTMLDivElement>(".mobile-joystick-knob");

    this.joystickZone.addEventListener("pointerdown", (e) => this.onJoystickPointerDown(e), {
      signal,
    });
    this.joystickZone.addEventListener(
      "lostpointercapture",
      (e) => {
        if (this.editMode && e.pointerId === this.editDragPointerId) {
          this.endEditDrag();
          return;
        }
        if (e.pointerId === this.activeJoystickPointerId) {
          this.releaseJoystick();
        }
      },
      { signal }
    );

    this.controlElements.set("joystick", this.joystickZone);
    this.root.appendChild(this.joystickZone);

    // 2. Action Buttons
    for (const meta of VIRTUAL_CONTROL_META) {
      if (meta.id === "joystick" || !meta.action) continue;
      const btn = this.createActionButton(meta, signal);
      this.controlElements.set(meta.id, btn);
      this.actionButtons.set(meta.id, btn);
      this.root.appendChild(btn);
    }

    // 3. Layout Editor Floating Toolbar (hidden unless editing)
    this.editOverlayBar = document.createElement("div");
    this.editOverlayBar.className = "controls-edit-bar hidden";
    this.editOverlayBar.innerHTML = `
      <div class="controls-edit-info">
        <strong>MODO DE PERSONALIZAÇÃO</strong>
        <span>Arraste o analógico e os botões para ajustar a posição</span>
      </div>
      <div class="controls-edit-actions">
        <button type="button" class="sb-btn" data-edit-act="reset">Restaurar Padrão</button>
        <button type="button" class="sb-btn" data-edit-act="cancel">Cancelar</button>
        <button type="button" class="sb-btn sb-btn-primary" data-edit-act="save">Salvar Layout</button>
      </div>
    `;
    this.editOverlayBar.addEventListener("pointerdown", (e) => e.stopPropagation(), { signal });
    this.editOverlayBar
      .querySelector<HTMLButtonElement>('[data-edit-act="reset"]')
      ?.addEventListener(
        "click",
        () => {
          if (!this.editDraft) return;
          this.editDraft.controls.layout = createDefaultControlLayout();
          this.applyVisualLayout(this.editDraft);
        },
        { signal }
      );
    this.editOverlayBar
      .querySelector<HTMLButtonElement>('[data-edit-act="cancel"]')
      ?.addEventListener("click", () => this.exitEditMode(false), { signal });
    this.editOverlayBar
      .querySelector<HTMLButtonElement>('[data-edit-act="save"]')
      ?.addEventListener("click", () => this.exitEditMode(true), { signal });
    this.root.appendChild(this.editOverlayBar);

    // 4. Global Window Safety Net (guarantees multi-touch continuity & zero stuck pointers)
    window.addEventListener("pointermove", (e) => this.onGlobalPointerMove(e), { signal });
    window.addEventListener("pointerup", (e) => this.onGlobalPointerEnd(e), { signal });
    window.addEventListener("pointercancel", (e) => this.onGlobalPointerEnd(e), { signal });
    window.addEventListener("touchcancel", () => this.releaseAllPointers(), {
      passive: true,
      signal,
    });
    window.addEventListener("blur", () => this.releaseAllPointers(), { signal });
    window.addEventListener("pagehide", () => this.releaseAllPointers(), { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) this.releaseAllPointers();
      },
      { signal }
    );
    window.addEventListener(
      "resize",
      () => {
        this.releaseAllPointers();
        this.applyVisualLayout(this.editDraft ?? this.currentSettings);
      },
      { passive: true, signal }
    );
    window.addEventListener(
      "orientationchange",
      () => {
        this.releaseAllPointers();
        this.applyVisualLayout(this.editDraft ?? this.currentSettings);
      },
      { passive: true, signal }
    );
    this.root.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
  }

  private createActionButton(meta: VirtualControlMeta, signal: AbortSignal): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `mobile-control-item mobile-action-btn accent-${meta.accent}`;
    btn.dataset.controlId = meta.id;
    btn.setAttribute("aria-label", meta.label);
    btn.innerHTML = `
      <span class="mobile-btn-icon">${CONTROL_ICONS[meta.id]}</span>
      <span class="mobile-control-label">${meta.shortLabel}</span>
    `;

    btn.addEventListener(
      "pointerdown",
      (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (this.editMode) {
          this.beginEditDrag(meta.id, btn, e);
          return;
        }
        if (this.blocked || !meta.action) return;

        // Release any stale mapping for this pointerId before registering
        if (this.activeButtonPointers.has(e.pointerId)) {
          this.releaseButtonPointer(e.pointerId);
        }

        this.safeSetCapture(btn, e.pointerId);
        this.activeButtonPointers.set(e.pointerId, {
          pointerId: e.pointerId,
          action: meta.action,
          buttonEl: btn,
          controlId: meta.id,
        });
        btn.classList.add("active");
        if (meta.id === "strafeLock") this.shieldGesture.down(e.pointerId);
        else this.touchInput.pressAction(meta.action, e.pointerId);
      },
      { signal }
    );

    if (meta.id === "strafeLock") {
      btn.addEventListener("pointerup", (e) => this.shieldGesture.up(e.pointerId), { signal });
      btn.addEventListener("pointercancel", (e) => this.shieldGesture.cancel(e.pointerId), { signal });
    }

    btn.addEventListener(
      "lostpointercapture",
      (e) => {
        if (this.editMode && e.pointerId === this.editDragPointerId) {
          this.endEditDrag();
          return;
        }
        this.releaseButtonPointer(e.pointerId);
      },
      { signal }
    );

    return btn;
  }

  /**
   * Handles touch camera look & optional floating joystick directly on the canvas,
   * so desktop mouse events on the canvas are NEVER blocked by an overlay div.
   */
  private onCanvasTouchDown(e: PointerEvent): void {
    if (!this.supportsMobilePlatform || this.editMode || this.blocked) return;
    if (e.pointerType !== "touch") return;

    e.preventDefault();

    // Floating joystick mode: touching left half spawns joystick at finger position
    if (
      this.visible &&
      this.currentSettings.controls.joystickMode === "floating" &&
      this.activeJoystickPointerId === null &&
      e.clientX < window.innerWidth * 0.46 &&
      this.joystickZone
    ) {
      this.activeJoystickPointerId = e.pointerId;
      this.joystickCenterX = e.clientX;
      this.joystickCenterY = e.clientY;
      this.joystickZone.style.left = `${e.clientX}px`;
      this.joystickZone.style.top = `${e.clientY}px`;
      this.joystickZone.classList.add("active");
      this.safeSetCapture(this.canvas, e.pointerId);
      this.updateJoystickFromPointer(e.clientX, e.clientY);
      return;
    }

    if (this.activeLookPointerId !== null) return;
    this.activeLookPointerId = e.pointerId;
    this.lastLookX = e.clientX;
    this.lastLookY = e.clientY;
    this.safeSetCapture(this.canvas, e.pointerId);
  }

  private onJoystickPointerDown(e: PointerEvent): void {
    e.preventDefault();
    e.stopPropagation();

    if (this.editMode && this.joystickZone) {
      this.beginEditDrag("joystick", this.joystickZone, e);
      return;
    }
    if (this.blocked || !this.joystickZone) return;
    if (this.activeJoystickPointerId !== null && this.activeJoystickPointerId !== e.pointerId) {
      return;
    }

    this.activeJoystickPointerId = e.pointerId;
    const rect = this.joystickZone.getBoundingClientRect();
    this.joystickCenterX = rect.left + rect.width / 2;
    this.joystickCenterY = rect.top + rect.height / 2;
    this.joystickZone.classList.add("active");
    this.safeSetCapture(this.joystickZone, e.pointerId);
    this.updateJoystickFromPointer(e.clientX, e.clientY);
  }

  private onGlobalPointerMove(e: PointerEvent): void {
    if (this.editMode) {
      if (e.pointerId === this.editDragPointerId) {
        if (e.pointerType !== "touch" && e.buttons === 0) {
          this.endEditDrag();
          return;
        }
        e.preventDefault();
        this.updateEditDrag(e.clientX, e.clientY);
      }
      return;
    }

    // Guard against desktop mouse/pen released outside the browser window/iframe
    if (e.pointerType !== "touch" && e.buttons === 0) {
      if (e.pointerId === this.activeJoystickPointerId) {
        this.releaseJoystick();
      }
      if (e.pointerId === this.activeLookPointerId) {
        this.activeLookPointerId = null;
      }
      if (this.activeButtonPointers.has(e.pointerId)) {
        this.releaseButtonPointer(e.pointerId);
      }
      return;
    }

    if (this.blocked) return;

    if (e.pointerId === this.activeJoystickPointerId) {
      this.updateJoystickFromPointer(e.clientX, e.clientY);
    }

    if (e.pointerId === this.activeLookPointerId) {
      const dx = e.clientX - this.lastLookX;
      const dy = e.clientY - this.lastLookY;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;
      this.touchInput.addLookDelta(dx, dy);
    }
  }

  private onGlobalPointerEnd(e: PointerEvent): void {
    if (this.editMode && e.pointerId === this.editDragPointerId) {
      this.endEditDrag();
      return;
    }

    if (e.pointerId === this.activeJoystickPointerId) {
      this.releaseJoystick();
    }
    if (e.pointerId === this.activeLookPointerId) {
      this.activeLookPointerId = null;
    }
    this.releaseButtonPointer(e.pointerId);
  }

  private releaseButtonPointer(pointerId: number): void {
    if (this.activeButtonPointers.get(pointerId)?.controlId === "strafeLock") {
      this.shieldGesture.cancel(pointerId);
    }
    const entry = this.activeButtonPointers.get(pointerId);
    if (!entry) return;

    this.activeButtonPointers.delete(pointerId);
    this.touchInput.releasePointer(pointerId);

    // Keep .active highlight only if another finger is still holding this exact button
    let stillHeld = false;
    for (const other of this.activeButtonPointers.values()) {
      if (other.controlId === entry.controlId) {
        stillHeld = true;
        break;
      }
    }
    if (!stillHeld) {
      entry.buttonEl.classList.remove("active");
    }
  }

  private getEffectiveJoystickMaxRadiusPx(): number {
    if (!this.joystickZone) return 48;
    const rect = this.joystickZone.getBoundingClientRect();
    return Math.max(28, rect.width * 0.34);
  }

  private updateJoystickFromPointer(clientX: number, clientY: number): void {
    if (!this.joystickKnob) return;
    const maxR = this.getEffectiveJoystickMaxRadiusPx();

    let dx = clientX - this.joystickCenterX;
    let dy = clientY - this.joystickCenterY;
    const dist = Math.hypot(dx, dy);

    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }

    this.joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.touchInput.setVirtualJoystick(dx / maxR, -dy / maxR);
  }

  private releaseJoystick(): void {
    this.activeJoystickPointerId = null;
    this.joystickZone?.classList.remove("active");
    if (this.joystickKnob) {
      this.joystickKnob.style.transform = "translate(0px, 0px)";
    }
    this.touchInput.setVirtualJoystick(0, 0);
    // Restore home anchor if floating joystick moved it
    if (this.currentSettings.controls.joystickMode === "floating") {
      this.applyControlPlacement("joystick", this.currentSettings);
    }
  }

  private safeSetCapture(el: HTMLElement | null, pointerId: number): void {
    if (!el || typeof el.setPointerCapture !== "function") return;
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Safe fallback: global window listeners already track pointerId
    }
  }

  public releaseAllPointers(): void {
    this.shieldGesture.cancelAll();
    this.activeLookPointerId = null;
    this.releaseJoystick();
    for (const entry of this.activeButtonPointers.values()) {
      entry.buttonEl.classList.remove("active");
    }
    this.activeButtonPointers.clear();
    this.endEditDrag();
    this.touchInput.clearAll();
  }

  // ---- Customization & Visual Layout ----

  public applySettings(settings: UserSettings): void {
    this.currentSettings = cloneUserSettings(settings);
    const vis = this.currentSettings.controls.visibility;
    const shouldShow = this.supportsMobilePlatform && (this.editMode || vis !== "hidden");

    this.setVisible(shouldShow);
    this.applyVisualLayout(this.editDraft ?? this.currentSettings);
  }

  private applyVisualLayout(settings: UserSettings): void {
    this.root.style.setProperty("--controls-opacity", String(settings.controls.opacity));
    this.root.classList.toggle("hide-labels", !settings.controls.showLabels);

    for (const meta of VIRTUAL_CONTROL_META) {
      const el = this.controlElements.get(meta.id);
      if (el) {
        const shouldHideSecondary =
          meta.group === "secondary" && !settings.controls.showSecondaryButtons;
        el.classList.toggle("hidden", shouldHideSecondary);
      }
      this.applyControlPlacement(meta.id, settings);
    }
  }

  private applyControlPlacement(id: VirtualControlId, settings: UserSettings): void {
    const el = this.controlElements.get(id);
    const meta = VIRTUAL_CONTROL_META.find((m) => m.id === id);
    if (!el || !meta) return;

    const placement: VirtualControlPlacement = settings.controls.layout[id];
    const vw = Math.max(320, window.innerWidth);
    const vh = Math.max(240, window.innerHeight);

    const responsiveFactor = Math.min(1.08, Math.max(0.72, Math.min(vw / 960, vh / 540)));
    const groupScale =
      id === "joystick"
        ? settings.controls.scale * settings.controls.joystickScale
        : settings.controls.scale;
    const sizePx = Math.round(meta.baseSizePx * groupScale * placement.scale * responsiveFactor);

    const half = sizePx / 2 + 8;
    const rawX = (placement.xPct / 100) * vw;
    const rawY = (placement.yPct / 100) * vh;
    const clampedX = Math.max(half, Math.min(vw - half, rawX));
    const clampedY = Math.max(half + 44, Math.min(vh - half, rawY));

    el.style.width = `${sizePx}px`;
    el.style.height = `${sizePx}px`;
    el.style.left = `${clampedX}px`;
    el.style.top = `${clampedY}px`;
    el.classList.toggle("selected", this.editMode && this.selectedControlId === id);
  }

  // ---- Interactive On-Screen Layout Editor ----

  public enterEditMode(onExit?: (saved: boolean) => void): void {
    if (!this.supportsMobilePlatform) return;
    this.releaseAllPointers();
    this.editMode = true;
    this.editDraft = this.settingsManager.get();
    this.editOnExit = onExit ?? null;
    this.selectedControlId = "joystick";

    this.root.classList.add("edit-mode");
    this.editOverlayBar?.classList.remove("hidden");
    this.setVisible(true);
    this.applyVisualLayout(this.editDraft);
  }

  public exitEditMode(save: boolean): void {
    if (!this.editMode) return;
    this.endEditDrag();

    if (save && this.editDraft) {
      this.settingsManager.replace(this.editDraft, true);
    }

    const cb = this.editOnExit;
    this.editMode = false;
    this.editDraft = null;
    this.editOnExit = null;
    this.selectedControlId = null;

    this.root.classList.remove("edit-mode");
    this.editOverlayBar?.classList.add("hidden");
    this.applySettings(this.settingsManager.get());
    cb?.(save);
  }

  public isEditMode(): boolean {
    return this.editMode;
  }

  private beginEditDrag(id: VirtualControlId, el: HTMLElement, e: PointerEvent): void {
    if (!this.editDraft) return;
    this.selectedControlId = id;
    this.editDragPointerId = e.pointerId;
    this.editDragControlId = id;

    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    this.editDragOffsetX = e.clientX - cx;
    this.editDragOffsetY = e.clientY - cy;

    this.safeSetCapture(el, e.pointerId);
    this.applyVisualLayout(this.editDraft);
  }

  private updateEditDrag(clientX: number, clientY: number): void {
    if (!this.editDraft || !this.editDragControlId) return;
    const vw = Math.max(320, window.innerWidth);
    const vh = Math.max(240, window.innerHeight);

    const nextX = clientX - this.editDragOffsetX;
    const nextY = clientY - this.editDragOffsetY;

    const xPct = Math.max(4, Math.min(96, Math.round((nextX / vw) * 1000) / 10));
    const yPct = Math.max(14, Math.min(94, Math.round((nextY / vh) * 1000) / 10));

    this.editDraft.controls.layout[this.editDragControlId].xPct = xPct;
    this.editDraft.controls.layout[this.editDragControlId].yPct = yPct;
    this.applyControlPlacement(this.editDragControlId, this.editDraft);
  }

  private endEditDrag(): void {
    this.editDragPointerId = null;
    this.editDragControlId = null;
  }

  public setVisible(visible: boolean): void {
    const shouldBeVisible = visible && this.supportsMobilePlatform;
    this.visible = shouldBeVisible;
    this.root.classList.toggle("hidden", !shouldBeVisible);
    if (!shouldBeVisible) {
      this.releaseAllPointers();
    }
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public dispose(): void {
    this.releaseAllPointers();
    this.domAbort.abort();
    this.canvasAbort.abort();
    this.controlElements.clear();
    this.actionButtons.clear();
    this.root.innerHTML = "";
  }
}
