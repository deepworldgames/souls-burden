import type { InputAction } from "./InputBindings";

/**
 * Receives normalized virtual joystick, touch-look drag deltas, and multi-touch
 * pointer-tracked virtual button states from MobileControls.
 */
export class TouchInput {
  private moveX = 0;
  private moveY = 0;
  private pendingLookX = 0;
  private pendingLookY = 0;

  private deadzone = 0.1;
  private sensitivityX = 1.0;
  private sensitivityY = 1.0;
  private invertY = false;
  private blocked = false;

  private readonly pointerActions = new Map<number, InputAction>();
  private readonly manualActions = new Set<InputAction>();
  private readonly queuedPresses = new Set<InputAction>();
  private lastActivityMs = 0;

  public setBlocked(blocked: boolean): void {
    this.blocked = blocked;
    if (blocked) {
      this.clearAll();
    }
  }

  public isBlocked(): boolean {
    return this.blocked;
  }

  public setDeadzone(deadzone: number): void {
    this.deadzone = Math.max(0.02, Math.min(0.35, Number.isFinite(deadzone) ? deadzone : 0.1));
  }

  public setLookSensitivity(x: number, y: number, invertY: boolean): void {
    this.sensitivityX = Math.max(0.2, Math.min(3.0, Number.isFinite(x) ? x : 1.0));
    this.sensitivityY = Math.max(0.2, Math.min(3.0, Number.isFinite(y) ? y : 1.0));
    this.invertY = invertY;
  }

  public setVirtualJoystick(rawX: number, rawY: number): void {
    if (this.blocked) {
      this.moveX = 0;
      this.moveY = 0;
      return;
    }

    const x = Number.isFinite(rawX) ? rawX : 0;
    const y = Number.isFinite(rawY) ? rawY : 0;
    const mag = Math.hypot(x, y);

    if (mag <= this.deadzone) {
      this.moveX = 0;
      this.moveY = 0;
      return;
    }

    const clampedMag = Math.min(1, mag);
    const normalizedMag = (clampedMag - this.deadzone) / Math.max(1e-4, 1 - this.deadzone);
    const dirX = x / mag;
    const dirY = y / mag;

    this.moveX = Math.max(-1, Math.min(1, dirX * normalizedMag));
    this.moveY = Math.max(-1, Math.min(1, dirY * normalizedMag));
    this.lastActivityMs = performance.now();
  }

  public addLookDelta(dxPixels: number, dyPixels: number): void {
    if (this.blocked) return;
    if (!Number.isFinite(dxPixels) || !Number.isFinite(dyPixels)) return;
    // Clamp extreme single-event spikes caused by multi-touch OS handoffs
    const dx = Math.max(-160, Math.min(160, dxPixels));
    const dy = Math.max(-160, Math.min(160, dyPixels));
    const ySign = this.invertY ? -1 : 1;

    this.pendingLookX += dx * 0.0075 * this.sensitivityX;
    this.pendingLookY += dy * 0.0075 * this.sensitivityY * ySign;
    this.lastActivityMs = performance.now();
  }

  public pressAction(action: InputAction, pointerId: number): void {
    if (this.blocked) return;
    this.pointerActions.set(pointerId, action);
    this.queuedPresses.add(action);
    this.lastActivityMs = performance.now();
  }

  public releasePointer(pointerId: number): void {
    this.pointerActions.delete(pointerId);
  }

  public setActionState(action: InputAction, pressed: boolean): void {
    if (this.blocked) {
      this.manualActions.delete(action);
      return;
    }
    if (pressed) {
      this.manualActions.add(action);
      this.queuedPresses.add(action);
      this.lastActivityMs = performance.now();
    } else {
      this.manualActions.delete(action);
    }
  }

  public getMoveAxes(): { x: number; y: number } {
    if (this.blocked) return { x: 0, y: 0 };
    return { x: this.moveX, y: this.moveY };
  }

  public consumeLookDelta(): { x: number; y: number } {
    const out = this.blocked
      ? { x: 0, y: 0 }
      : { x: this.pendingLookX, y: this.pendingLookY };
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    return out;
  }

  public consumeQueuedPresses(): Set<InputAction> {
    const out = this.blocked ? new Set<InputAction>() : new Set(this.queuedPresses);
    this.queuedPresses.clear();
    return out;
  }

  public isActionDown(action: InputAction): boolean {
    if (this.blocked) return false;
    if (this.manualActions.has(action)) return true;
    for (const activeAction of this.pointerActions.values()) {
      if (activeAction === action) return true;
    }
    return false;
  }

  public getActivePointerCount(): number {
    return this.pointerActions.size;
  }

  public getLastActivityMs(): number {
    return this.lastActivityMs;
  }

  public clearAll(): void {
    this.moveX = 0;
    this.moveY = 0;
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    this.pointerActions.clear();
    this.manualActions.clear();
    this.queuedPresses.clear();
  }
}
