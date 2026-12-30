export type InputAction =
  | "interact"
  | "toggleEquipment"
  | "parry"
  | "sprint"
  | "walkToggle"
  | "crouch"
  | "strafeLock"
  | "jump"
  | "dodge"
  | "primaryAction"
  | "secondaryAction"
  | "ascend"
  | "descend"
  | "speedUp"
  | "speedDown"
  | "resetCamera"
  | "pause"
  | "toggleHud"
  | "cycleQuality";

export type InputAxis = "moveX" | "moveY" | "lookX" | "lookY" | "zoom";

export interface KeyboardBindingMap {
  readonly moveForward: readonly string[];
  readonly moveBackward: readonly string[];
  readonly moveLeft: readonly string[];
  readonly moveRight: readonly string[];
  readonly actions: Record<InputAction, readonly string[]>;
}

export interface GamepadBindingMap {
  readonly deadzone: number;
  readonly lookSensitivity: number;
  readonly actions: Partial<Record<InputAction, number>>;
}

export const DEFAULT_KEYBOARD_BINDINGS: KeyboardBindingMap = {
  moveForward: ["KeyW", "ArrowUp"],
  moveBackward: ["KeyS", "ArrowDown"],
  moveLeft: ["KeyA", "ArrowLeft"],
  moveRight: ["KeyD", "ArrowRight"],
  actions: {
    interact: ["KeyE"],
    toggleEquipment: ["KeyR"],
    parry: ["KeyF"],
    sprint: ["ShiftLeft", "ShiftRight"],
    walkToggle: ["AltLeft", "AltRight"],
    crouch: ["KeyC"],
    strafeLock: ["Tab", "KeyZ"],
    jump: ["Space"],
    dodge: ["ControlLeft", "KeyB"],
    primaryAction: ["Mouse0"],
    secondaryAction: ["Mouse2"],
    ascend: ["Space", "KeyR"],
    descend: ["KeyF"],
    speedUp: ["BracketRight", "Equal"],
    speedDown: ["BracketLeft", "Minus"],
    resetCamera: ["KeyV"],
    pause: ["Escape", "KeyP"],
    toggleHud: ["KeyH", "F1"],
    cycleQuality: ["KeyQ", "F2"],
  },
};

export const DEFAULT_GAMEPAD_BINDINGS: GamepadBindingMap = {
  deadzone: 0.16,
  lookSensitivity: 2.4,
  actions: {
    interact: 0, // A / Cross
    dodge: 1, // B / Circle
    crouch: 2, // X / Square
    jump: 3, // Y / Triangle
    descend: 4, // LB / L1 (free-flight only)
    secondaryAction: 4, // LB / L1: defesa
    parry: 6, // LT / L2
    primaryAction: 5, // RB / R1: ataque
    cycleQuality: 8, // Select / Share
    pause: 9, // Start / Options
    sprint: 10, // L3
    resetCamera: 11, // R3
  },
};
