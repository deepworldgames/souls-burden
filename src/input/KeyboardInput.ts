import {
  DEFAULT_KEYBOARD_BINDINGS,
  type InputAction,
  type KeyboardBindingMap,
} from "./InputBindings";

export class KeyboardInput {
  private canvas: HTMLCanvasElement;
  private readonly bindings: KeyboardBindingMap;

  private readonly keysDown = new Set<string>();
  private pointerDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pendingLookX = 0;
  private pendingLookY = 0;
  private pendingZoom = 0;
  private lastActivityMs = 0;

  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private readonly boundBlur: () => void;
  private readonly boundMouseDown: (e: MouseEvent) => void;
  private readonly boundMouseUp: (e: MouseEvent) => void;
  private readonly boundMouseMove: (e: MouseEvent) => void;
  private readonly boundWheel: (e: WheelEvent) => void;
  private readonly boundContextMenu: (e: MouseEvent) => void;
  private readonly boundDblClick: () => void;

  constructor(canvas: HTMLCanvasElement, bindings: KeyboardBindingMap = DEFAULT_KEYBOARD_BINDINGS) {
    this.canvas = canvas;
    this.bindings = bindings;

    this.boundKeyDown = (e) => this.onKeyDown(e);
    this.boundKeyUp = (e) => this.onKeyUp(e);
    this.boundBlur = () => this.clearAll();
    this.boundMouseDown = (e) => this.onMouseDown(e);
    this.boundMouseUp = (e) => this.onMouseUp(e);
    this.boundMouseMove = (e) => this.onMouseMove(e);
    this.boundWheel = (e) => this.onWheel(e);
    this.boundContextMenu = (e) => e.preventDefault();
    this.boundDblClick = () => this.togglePointerLock();

    window.addEventListener("keydown", this.boundKeyDown);
    window.addEventListener("keyup", this.boundKeyUp);
    window.addEventListener("blur", this.boundBlur);
    window.addEventListener("mouseup", this.boundMouseUp);
    window.addEventListener("mousemove", this.boundMouseMove);
    this.attachCanvasListeners(this.canvas);
  }

  public rebindCanvas(nextCanvas: HTMLCanvasElement): void {
    if (this.canvas === nextCanvas) return;
    this.detachCanvasListeners(this.canvas);
    this.canvas = nextCanvas;
    this.clearAll();
    this.attachCanvasListeners(this.canvas);
  }

  private attachCanvasListeners(target: HTMLCanvasElement): void {
    target.addEventListener("mousedown", this.boundMouseDown);
    target.addEventListener("wheel", this.boundWheel, { passive: false });
    target.addEventListener("contextmenu", this.boundContextMenu);
    target.addEventListener("dblclick", this.boundDblClick);
  }

  private detachCanvasListeners(target: HTMLCanvasElement): void {
    target.removeEventListener("mousedown", this.boundMouseDown);
    target.removeEventListener("wheel", this.boundWheel);
    target.removeEventListener("contextmenu", this.boundContextMenu);
    target.removeEventListener("dblclick", this.boundDblClick);
  }

  private togglePointerLock(): void {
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
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
      return;
    }
    if (e.code === "F1" || e.code === "Space" || e.code === "Tab" || e.code === "AltLeft") {
      e.preventDefault();
    }
    this.keysDown.add(e.code);
    this.lastActivityMs = performance.now();
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
  }

  private onMouseDown(e: MouseEvent): void {
    this.keysDown.add(`Mouse${e.button}`);
    this.pointerDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.lastActivityMs = performance.now();
    this.canvas.focus();
  }

  private onMouseUp(e: MouseEvent): void {
    this.keysDown.delete(`Mouse${e.button}`);
    this.pointerDragging = false;
  }

  private onMouseMove(e: MouseEvent): void {
    if (document.pointerLockElement === this.canvas) {
      this.pendingLookX += e.movementX * 0.0032;
      this.pendingLookY += e.movementY * 0.0032;
      this.lastActivityMs = performance.now();
      return;
    }

    if (!this.pointerDragging) return;

    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    this.pendingLookX += dx * 0.0052;
    this.pendingLookY += dy * 0.0052;
    this.lastActivityMs = performance.now();
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.pendingZoom += Math.sign(e.deltaY);
    this.lastActivityMs = performance.now();
  }

  private isAnyCodeDown(codes: readonly string[]): boolean {
    for (const code of codes) {
      if (this.keysDown.has(code)) return true;
    }
    return false;
  }

  public getMoveAxes(): { x: number; y: number } {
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
    return this.isAnyCodeDown(this.bindings.actions[action]);
  }

  public getLastActivityMs(): number {
    return this.lastActivityMs;
  }

  public clearAll(): void {
    this.keysDown.clear();
    this.pointerDragging = false;
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    this.pendingZoom = 0;
  }

  public dispose(): void {
    window.removeEventListener("keydown", this.boundKeyDown);
    window.removeEventListener("keyup", this.boundKeyUp);
    window.removeEventListener("blur", this.boundBlur);
    window.removeEventListener("mouseup", this.boundMouseUp);
    window.removeEventListener("mousemove", this.boundMouseMove);
    this.detachCanvasListeners(this.canvas);
    this.clearAll();
  }
}
