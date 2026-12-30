import type { EventBus } from "../core/EventBus";
import { GamepadInput } from "./GamepadInput";
import type { InputAction, InputAxis } from "./InputBindings";
import { KeyboardInput } from "./KeyboardInput";
import { TouchInput } from "./TouchInput";

export type InputMode = "keyboard-mouse" | "gamepad" | "touch";

const ALL_ACTIONS: readonly InputAction[] = [
  "interact",
  "parry",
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
  private gameplayBlocked = false;
  private inFixedStep = false;

  private readonly axes: Record<InputAxis, number> = {
    moveX: 0,
    moveY: 0,
    lookX: 0,
    lookY: 0,
    zoom: 0,
  };

  private readonly currentActions = new Set<InputAction>();
  private readonly previousActions = new Set<InputAction>();
  private readonly frameJustPressed = new Set<InputAction>();
  private readonly pendingFixedJustPressed = new Set<InputAction>();
  private readonly fixedStepJustPressed = new Set<InputAction>();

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

  public setGameplayBlocked(blocked: boolean): void {
    if (this.gameplayBlocked === blocked) return;
    this.gameplayBlocked = blocked;
    this.keyboard.setBlocked(blocked);
    this.touch.setBlocked(blocked);
    this.clearTransientState();
  }

  public isGameplayBlocked(): boolean {
    return this.gameplayBlocked;
  }

  public setCameraSensitivity(x: number, y: number, invertY: boolean): void {
    this.keyboard.setLookSensitivity(x, y, invertY);
    this.touch.setLookSensitivity(x, y, invertY);
    this.gamepad.setLookSensitivity(x, y, invertY);
  }

  public setTouchDeadzone(deadzone: number): void {
    this.touch.setDeadzone(deadzone);
  }

  public beginFixedStep(): void {
    this.inFixedStep = true;
    this.fixedStepJustPressed.clear();
    if (this.gameplayBlocked) {
      this.pendingFixedJustPressed.clear();
      return;
    }
    for (const action of this.pendingFixedJustPressed) {
      this.fixedStepJustPressed.add(action);
    }
    this.pendingFixedJustPressed.clear();
  }

  public endFixedStep(): void {
    this.fixedStepJustPressed.clear();
    this.inFixedStep = false;
  }

  public update(deltaSec: number): void {
    if (this.gameplayBlocked) {
      this.keyboard.consumeLookDelta();
      this.keyboard.consumeZoomDelta();
      this.keyboard.consumeQueuedActions();
      this.touch.consumeLookDelta();
      this.touch.consumeQueuedPresses();
      this.axes.moveX = 0;
      this.axes.moveY = 0;
      this.axes.lookX = 0;
      this.axes.lookY = 0;
      this.axes.zoom = 0;
      this.frameJustPressed.clear();
      this.pendingFixedJustPressed.clear();
      this.fixedStepJustPressed.clear();
      return;
    }

    this.gamepad.poll(deltaSec);

    this.previousActions.clear();
    for (const action of this.currentActions) {
      this.previousActions.add(action);
    }
    this.currentActions.clear();
    this.frameJustPressed.clear();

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

    const queuedTouch = this.touch.consumeQueuedPresses();
    const queuedKb = this.keyboard.consumeQueuedActions();

    for (const action of ALL_ACTIONS) {
      const heldNow =
        this.keyboard.isActionDown(action) ||
        this.gamepad.isActionDown(action) ||
        this.touch.isActionDown(action);

      const tappedBetweenFrames = queuedTouch.has(action) || queuedKb.has(action);

      if (heldNow) {
        this.currentActions.add(action);
      }

      if ((heldNow && !this.previousActions.has(action)) || tappedBetweenFrames) {
        this.frameJustPressed.add(action);
        this.pendingFixedJustPressed.add(action);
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
    return this.gameplayBlocked ? 0 : this.axes[axis];
  }

  public getMoveVector(): { x: number; y: number } {
    if (this.gameplayBlocked) return { x: 0, y: 0 };
    return { x: this.axes.moveX, y: this.axes.moveY };
  }

  public getLookDelta(): { x: number; y: number } {
    if (this.gameplayBlocked) return { x: 0, y: 0 };
    return { x: this.axes.lookX, y: this.axes.lookY };
  }

  public isActionDown(action: InputAction): boolean {
    if (this.gameplayBlocked) return false;
    return this.currentActions.has(action);
  }

  public isActionJustPressed(action: InputAction): boolean {
    if (this.gameplayBlocked) return false;
    return this.inFixedStep
      ? this.fixedStepJustPressed.has(action)
      : this.frameJustPressed.has(action);
  }

  public isActionJustReleased(action: InputAction): boolean {
    if (this.gameplayBlocked) return false;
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
    this.gamepad.clearAll();
    this.currentActions.clear();
    this.previousActions.clear();
    this.frameJustPressed.clear();
    this.pendingFixedJustPressed.clear();
    this.fixedStepJustPressed.clear();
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
