import type { EventBus } from "../core/EventBus";
import { GamepadInput } from "./GamepadInput";
import type { InputAction, InputAxis } from "./InputBindings";
import { KeyboardInput } from "./KeyboardInput";
import { TouchInput } from "./TouchInput";

export type InputMode = "keyboard-mouse" | "gamepad" | "touch";

const ALL_ACTIONS: readonly InputAction[] = [
  "interact",
  "sprint",
  "walkToggle",
  "crouch",
  "strafeLock",
  "jump",
  "dodge",
  "primaryAction",
  "secondaryAction",
  "ascend",
  "descend",
  "speedUp",
  "speedDown",
  "resetCamera",
  "pause",
  "toggleHud",
  "cycleQuality",
];

export class InputManager {
  private readonly eventBus: EventBus;
  private readonly keyboard: KeyboardInput;
  private readonly gamepad: GamepadInput;
  private readonly touch: TouchInput;

  private activeMode: InputMode;
  private readonly axes: Record<InputAxis, number> = {
    moveX: 0,
    moveY: 0,
    lookX: 0,
    lookY: 0,
    zoom: 0,
  };

  private readonly currentActions = new Set<InputAction>();
  private readonly previousActions = new Set<InputAction>();

  constructor(canvas: HTMLCanvasElement, eventBus: EventBus, preferTouch: boolean) {
    this.eventBus = eventBus;
    this.keyboard = new KeyboardInput(canvas);
    this.gamepad = new GamepadInput();
    this.touch = new TouchInput();
    this.activeMode = preferTouch ? "touch" : "keyboard-mouse";
  }

  public rebindCanvas(nextCanvas: HTMLCanvasElement): void {
    this.keyboard.rebindCanvas(nextCanvas);
  }

  public update(deltaSec: number): void {
    this.gamepad.poll(deltaSec);

    this.previousActions.clear();
    for (const action of this.currentActions) {
      this.previousActions.add(action);
    }
    this.currentActions.clear();

    const kbMove = this.keyboard.getMoveAxes();
    const gpMove = this.gamepad.getMoveAxes();
    const tcMove = this.touch.getMoveAxes();

    let moveX = kbMove.x + gpMove.x + tcMove.x;
    let moveY = kbMove.y + gpMove.y + tcMove.y;
    const moveMag = Math.hypot(moveX, moveY);
    if (moveMag > 1) {
      moveX /= moveMag;
      moveY /= moveMag;
    }

    const kbLook = this.keyboard.consumeLookDelta();
    const gpLook = this.gamepad.getLookDelta();
    const tcLook = this.touch.consumeLookDelta();

    this.axes.moveX = moveX;
    this.axes.moveY = moveY;
    this.axes.lookX = kbLook.x + gpLook.x + tcLook.x;
    this.axes.lookY = kbLook.y + gpLook.y + tcLook.y;
    this.axes.zoom = this.keyboard.consumeZoomDelta();

    for (const action of ALL_ACTIONS) {
      if (
        this.keyboard.isActionDown(action) ||
        this.gamepad.isActionDown(action) ||
        this.touch.isActionDown(action)
      ) {
        this.currentActions.add(action);
      }
    }

    this.updateActiveInputMode();
  }

  private updateActiveInputMode(): void {
    const kbTime = this.keyboard.getLastActivityMs();
    const gpTime = this.gamepad.getLastActivityMs();
    const tcTime = this.touch.getLastActivityMs();

    const maxTime = Math.max(kbTime, gpTime, tcTime);
    if (maxTime <= 0) return;

    let nextMode: InputMode = this.activeMode;
    if (maxTime === tcTime) nextMode = "touch";
    else if (maxTime === gpTime) nextMode = "gamepad";
    else nextMode = "keyboard-mouse";

    if (nextMode !== this.activeMode) {
      this.activeMode = nextMode;
      this.eventBus.emit("input:modeChanged", { mode: nextMode });
    }
  }

  public getAxis(axis: InputAxis): number {
    return this.axes[axis];
  }

  public getMoveVector(): { x: number; y: number } {
    return { x: this.axes.moveX, y: this.axes.moveY };
  }

  public getLookDelta(): { x: number; y: number } {
    return { x: this.axes.lookX, y: this.axes.lookY };
  }

  public isActionDown(action: InputAction): boolean {
    return this.currentActions.has(action);
  }

  public isActionJustPressed(action: InputAction): boolean {
    return this.currentActions.has(action) && !this.previousActions.has(action);
  }

  public isActionJustReleased(action: InputAction): boolean {
    return !this.currentActions.has(action) && this.previousActions.has(action);
  }

  public getActiveMode(): InputMode {
    return this.activeMode;
  }

  public getTouchBridge(): TouchInput {
    return this.touch;
  }

  public isGamepadConnected(): boolean {
    return this.gamepad.isConnected();
  }

  public clearTransientState(): void {
    this.keyboard.clearAll();
    this.touch.clearAll();
    this.currentActions.clear();
    this.previousActions.clear();
    this.axes.moveX = 0;
    this.axes.moveY = 0;
    this.axes.lookX = 0;
    this.axes.lookY = 0;
    this.axes.zoom = 0;
  }

  public dispose(): void {
    this.keyboard.dispose();
    this.gamepad.dispose();
    this.touch.clearAll();
  }
}
