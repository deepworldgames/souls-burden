import { Logger } from "../utils/Logger";
import {
  DEFAULT_GAMEPAD_BINDINGS,
  type GamepadBindingMap,
  type InputAction,
} from "./InputBindings";

export class GamepadInput {
  private readonly bindings: GamepadBindingMap;
  private activeGamepadIndex: number | null = null;
  private lastActivityMs = 0;

  private moveX = 0;
  private moveY = 0;
  private lookX = 0;
  private lookY = 0;
  private lookSensitivityX = 1;
  private lookSensitivityY = 1;
  private invertLookY = false;
  private readonly actionsDown = new Set<InputAction>();

  private readonly boundConnected: (e: GamepadEvent) => void;
  private readonly boundDisconnected: (e: GamepadEvent) => void;

  constructor(bindings: GamepadBindingMap = DEFAULT_GAMEPAD_BINDINGS) {
    this.bindings = bindings;
    this.boundConnected = (e) => {
      if (this.activeGamepadIndex === null) {
        this.activeGamepadIndex = e.gamepad.index;
      }
      Logger.info("GamepadInput", `Controller connected: ${e.gamepad.id}`);
    };
    this.boundDisconnected = (e) => {
      if (this.activeGamepadIndex === e.gamepad.index) {
        this.activeGamepadIndex = null;
        this.resetState();
      }
      Logger.info("GamepadInput", `Controller disconnected: ${e.gamepad.id}`);
    };

    window.addEventListener("gamepadconnected", this.boundConnected);
    window.addEventListener("gamepaddisconnected", this.boundDisconnected);
  }

  public poll(deltaSec: number): void {
    if (typeof navigator.getGamepads !== "function") {
      return;
    }

    const pads = navigator.getGamepads();
    let pad: Gamepad | null =
      this.activeGamepadIndex !== null ? pads[this.activeGamepadIndex] ?? null : null;

    if (!pad) {
      for (const candidate of pads) {
        if (candidate && candidate.connected) {
          pad = candidate;
          this.activeGamepadIndex = candidate.index;
          break;
        }
      }
    }

    if (!pad || !pad.connected) {
      this.resetState();
      return;
    }

    const dz = this.bindings.deadzone;
    const rawMoveX = this.applyDeadzone(pad.axes[0] ?? 0, dz);
    const rawMoveY = this.applyDeadzone(-(pad.axes[1] ?? 0), dz);
    const rawLookX = this.applyDeadzone(pad.axes[2] ?? 0, dz);
    const rawLookY = this.applyDeadzone(pad.axes[3] ?? 0, dz);

    this.moveX = rawMoveX;
    this.moveY = rawMoveY;
    this.lookX = rawLookX * this.bindings.lookSensitivity * this.lookSensitivityX * deltaSec;
    const verticalSign = this.invertLookY ? -1 : 1;
    this.lookY = rawLookY * this.bindings.lookSensitivity * this.lookSensitivityY * verticalSign * deltaSec;

    this.actionsDown.clear();
    let anyActive =
      rawMoveX !== 0 || rawMoveY !== 0 || rawLookX !== 0 || rawLookY !== 0;

    for (const [action, btnIndex] of Object.entries(this.bindings.actions)) {
      if (btnIndex === undefined) continue;
      const button = pad.buttons[btnIndex];
      if (button && (button.pressed || button.value > 0.5)) {
        this.actionsDown.add(action as InputAction);
        anyActive = true;
      }
    }

    if (anyActive) {
      this.lastActivityMs = performance.now();
    }
  }

  private applyDeadzone(value: number, deadzone: number): number {
    if (Math.abs(value) < deadzone) return 0;
    const sign = Math.sign(value);
    return (sign * (Math.abs(value) - deadzone)) / (1 - deadzone);
  }

  public setLookSensitivity(x: number, y: number, invertY: boolean): void {
    this.lookSensitivityX = Math.max(0.05, Math.min(5, x));
    this.lookSensitivityY = Math.max(0.05, Math.min(5, y));
    this.invertLookY = invertY;
  }

  public clearAll(): void {
    this.resetState();
    this.lastActivityMs = 0;
  }

  public getMoveAxes(): { x: number; y: number } {
    return { x: this.moveX, y: this.moveY };
  }

  public getLookDelta(): { x: number; y: number } {
    return { x: this.lookX, y: this.lookY };
  }

  public isActionDown(action: InputAction): boolean {
    return this.actionsDown.has(action);
  }

  public isConnected(): boolean {
    return this.activeGamepadIndex !== null;
  }

  public getLastActivityMs(): number {
    return this.lastActivityMs;
  }

  private resetState(): void {
    this.moveX = 0;
    this.moveY = 0;
    this.lookX = 0;
    this.lookY = 0;
    this.actionsDown.clear();
  }

  public dispose(): void {
    window.removeEventListener("gamepadconnected", this.boundConnected);
    window.removeEventListener("gamepaddisconnected", this.boundDisconnected);
    this.resetState();
  }
}
