import type { InputAction } from "./InputBindings";

/**
 * Receives normalized virtual joystick, touch-look drag deltas, and virtual
 * button states from MobileControls so gameplay never reads DOM touch events.
 */
export class TouchInput {
  private moveX = 0;
  private moveY = 0;
  private pendingLookX = 0;
  private pendingLookY = 0;
  private readonly actionsDown = new Set<InputAction>();
  private lastActivityMs = 0;

  public setVirtualJoystick(x: number, y: number): void {
    this.moveX = Math.max(-1, Math.min(1, x));
    this.moveY = Math.max(-1, Math.min(1, y));
    if (Math.abs(this.moveX) > 0.01 || Math.abs(this.moveY) > 0.01) {
      this.lastActivityMs = performance.now();
    }
  }

  public addLookDelta(dxPixels: number, dyPixels: number): void {
    this.pendingLookX += dxPixels * 0.0075;
    this.pendingLookY += dyPixels * 0.0075;
    this.lastActivityMs = performance.now();
  }

  public setActionState(action: InputAction, pressed: boolean): void {
    if (pressed) {
      this.actionsDown.add(action);
      this.lastActivityMs = performance.now();
    } else {
      this.actionsDown.delete(action);
    }
  }

  public getMoveAxes(): { x: number; y: number } {
    return { x: this.moveX, y: this.moveY };
  }

  public consumeLookDelta(): { x: number; y: number } {
    const out = { x: this.pendingLookX, y: this.pendingLookY };
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    return out;
  }

  public isActionDown(action: InputAction): boolean {
    return this.actionsDown.has(action);
  }

  public getLastActivityMs(): number {
    return this.lastActivityMs;
  }

  public clearAll(): void {
    this.moveX = 0;
    this.moveY = 0;
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    this.actionsDown.clear();
  }
}
