import {
  DEFAULT_KEYBOARD_BINDINGS,
  type InputAction,
  type KeyboardBindingMap,
} from "./InputBindings";

export class KeyboardInput {
  private canvas: HTMLCanvasElement;
  private readonly bindings: KeyboardBindingMap;
  private readonly windowAbort = new AbortController();
  private canvasAbort = new AbortController();

  private readonly keysDown = new Set<string>();
  private readonly queuedCodes = new Set<string>();
  private activeDragPointerId: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pendingLookX = 0;
  private pendingLookY = 0;
  private pendingZoom = 0;
  private lastActivityMs = 0;

  private sensitivityX = 1.0;
  private sensitivityY = 1.0;
  private invertY = false;
  private blocked = false;

  constructor(canvas: HTMLCanvasElement, bindings: KeyboardBindingMap = DEFAULT_KEYBOARD_BINDINGS) {
    this.canvas = canvas;
    this.bindings = bindings;

    const { signal } = this.windowAbort;
    window.addEventListener("keydown", (e) => this.onKeyDown(e), { signal });
    window.addEventListener("keyup", (e) => this.onKeyUp(e), { signal });
    window.addEventListener("blur", () => this.clearAll(), { signal });
    window.addEventListener("pagehide", () => this.clearAll(), { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) this.clearAll();
      },
      { signal }
    );
    document.addEventListener(
      "pointerlockchange",
      () => {
        if (document.pointerLockElement !== this.canvas) {
          this.activeDragPointerId = null;
        }
      },
      { signal }
    );
    window.addEventListener("pointermove", (e) => this.onWindowPointerMove(e), { signal });
    window.addEventListener("pointerup", (e) => this.onWindowPointerUp(e), { signal });
    window.addEventListener("pointercancel", (e) => this.onWindowPointerUp(e), { signal });

    this.attachCanvasListeners(this.canvas);
  }

  public setBlocked(blocked: boolean): void {
    this.blocked = blocked;
    if (blocked) {
      if (document.pointerLockElement === this.canvas) {
        document.exitPointerLock?.();
      }
      this.clearAll();
    }
  }

  public setLookSensitivity(x: number, y: number, invertY: boolean): void {
    this.sensitivityX = Math.max(0.2, Math.min(3.0, Number.isFinite(x) ? x : 1.0));
    this.sensitivityY = Math.max(0.2, Math.min(3.0, Number.isFinite(y) ? y : 1.0));
    this.invertY = invertY;
  }

  public rebindCanvas(nextCanvas: HTMLCanvasElement): void {
    if (this.canvas === nextCanvas) return;
    this.canvasAbort.abort();
    this.canvas = nextCanvas;
    this.clearAll();
    this.attachCanvasListeners(this.canvas);
  }

  private attachCanvasListeners(target: HTMLCanvasElement): void {
    this.canvasAbort.abort();
    this.canvasAbort = new AbortController();
    const { signal } = this.canvasAbort;

    target.addEventListener("pointerdown", (e) => this.onCanvasPointerDown(e), { signal });
    target.addEventListener(
      "lostpointercapture",
      (e) => {
        if (e.pointerId === this.activeDragPointerId) {
          this.activeDragPointerId = null;
        }
      },
      { signal }
    );
    target.addEventListener("wheel", (e) => this.onWheel(e), { passive: false, signal });
    target.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    target.addEventListener("dblclick", (e) => this.onDblClick(e), { signal });
  }

  private isDesktopPointer(e: PointerEvent): boolean {
    return e.pointerType === "mouse" || e.pointerType === "pen";
  }

  private isInteractiveUiTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (
      tag === "INPUT" ||
      tag === "SELECT" ||
      tag === "TEXTAREA" ||
      tag === "BUTTON" ||
      tag === "LABEL"
    ) {
      return true;
    }
    return Boolean(
      target.closest(
        ".hud-gear-btn, .sb-settings-backdrop, .hud-panel, .mobile-control-item, .controls-edit-bar, [role='dialog']"
      )
    );
  }

  private onDblClick(e: MouseEvent): void {
    if (this.blocked || this.isInteractiveUiTarget(e.target)) return;
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    } else if (typeof this.canvas.requestPointerLock === "function") {
      try {
        void this.canvas.requestPointerLock();
      } catch {
        // Ignore if browser rejects pointer lock gesture
      }
    }
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (this.blocked) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
      return;
    }
    if (
      e.code === "F1" ||
      e.code === "Space" ||
      e.code === "Tab" ||
      e.code === "AltLeft" ||
      e.code === "AltRight"
    ) {
      e.preventDefault();
    }
    if (!this.keysDown.has(e.code)) {
      this.queuedCodes.add(e.code);
    }
    this.keysDown.add(e.code);
    this.lastActivityMs = performance.now();
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
  }

  private onCanvasPointerDown(e: PointerEvent): void {
    if (this.blocked || !this.isDesktopPointer(e)) return;
    if (this.isInteractiveUiTarget(e.target)) return;

    const code = `Mouse${e.button}`;
    if (!this.keysDown.has(code)) {
      this.queuedCodes.add(code);
    }
    this.keysDown.add(code);

    if (this.activeDragPointerId === null) {
      this.activeDragPointerId = e.pointerId;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Fallback to window pointermove/pointerup listeners
      }
    }

    this.lastActivityMs = performance.now();
    this.canvas.focus({ preventScroll: true });
  }

  private onWindowPointerUp(e: PointerEvent): void {
    if (!this.isDesktopPointer(e)) return;
    this.keysDown.delete(`Mouse${e.button}`);

    if (e.pointerId === this.activeDragPointerId) {
      if (e.buttons === 0 || e.type === "pointercancel") {
        this.activeDragPointerId = null;
        if (this.canvas.hasPointerCapture?.(e.pointerId)) {
          try {
            this.canvas.releasePointerCapture(e.pointerId);
          } catch {
            // Already released
          }
        }
      }
    }
    if (e.buttons === 0) {
      this.clearMouseButtons();
    }
  }

  private onWindowPointerMove(e: PointerEvent): void {
    if (this.blocked || !this.isDesktopPointer(e)) return;
    const ySign = this.invertY ? -1 : 1;

    if (document.pointerLockElement === this.canvas) {
      this.pendingLookX += e.movementX * 0.0032 * this.sensitivityX;
      this.pendingLookY += e.movementY * 0.0032 * this.sensitivityY * ySign;
      this.lastActivityMs = performance.now();
      return;
    }

    if (e.pointerId !== this.activeDragPointerId) return;
    if (e.buttons === 0) {
      this.clearMouseButtons();
      return;
    }

    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    this.pendingLookX += dx * 0.0052 * this.sensitivityX;
    this.pendingLookY += dy * 0.0052 * this.sensitivityY * ySign;
    this.lastActivityMs = performance.now();
  }

  private onWheel(e: WheelEvent): void {
    if (this.blocked) return;
    e.preventDefault();
    this.pendingZoom += Math.sign(e.deltaY);
    this.lastActivityMs = performance.now();
  }

  private clearMouseButtons(): void {
    this.keysDown.delete("Mouse0");
    this.keysDown.delete("Mouse1");
    this.keysDown.delete("Mouse2");
    this.activeDragPointerId = null;
  }

  private isAnyCodeDown(codes: readonly string[]): boolean {
    for (const code of codes) {
      if (this.keysDown.has(code)) return true;
    }
    return false;
  }

  public consumeQueuedActions(): Set<InputAction> {
    const triggered = new Set<InputAction>();
    if (this.queuedCodes.size === 0) return triggered;

    for (const [action, codes] of Object.entries(this.bindings.actions) as Array<
      [InputAction, readonly string[]]
    >) {
      for (const code of codes) {
        if (this.queuedCodes.has(code)) {
          triggered.add(action);
          break;
        }
      }
    }
    this.queuedCodes.clear();
    return triggered;
  }

  public getMoveAxes(): { x: number; y: number } {
    if (this.blocked) return { x: 0, y: 0 };
    let x = 0;
    let y = 0;
    if (this.isAnyCodeDown(this.bindings.moveRight)) x += 1;
    if (this.isAnyCodeDown(this.bindings.moveLeft)) x -= 1;
    if (this.isAnyCodeDown(this.bindings.moveForward)) y += 1;
    if (this.isAnyCodeDown(this.bindings.moveBackward)) y -= 1;

    const mag = Math.hypot(x, y);
    if (mag > 1) {
      x /= mag;
      y /= mag;
    }
    return { x, y };
  }

  public consumeLookDelta(): { x: number; y: number } {
    const out = { x: this.pendingLookX, y: this.pendingLookY };
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    return out;
  }

  public consumeZoomDelta(): number {
    const out = this.pendingZoom;
    this.pendingZoom = 0;
    return out;
  }

  public isActionDown(action: InputAction): boolean {
    if (this.blocked) return false;
    return this.isAnyCodeDown(this.bindings.actions[action]);
  }

  public getLastActivityMs(): number {
    return this.lastActivityMs;
  }

  public clearAll(): void {
    this.keysDown.clear();
    this.queuedCodes.clear();
    this.activeDragPointerId = null;
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    this.pendingZoom = 0;
  }

  public dispose(): void {
    this.windowAbort.abort();
    this.canvasAbort.abort();
    this.clearAll();
  }
}
