import type { InputAction } from "../input/InputBindings";
import type { TouchInput } from "../input/TouchInput";

export interface TouchButtonConfig {
  readonly action: InputAction;
  readonly label: string;
}

const DEFAULT_TOUCH_BUTTONS: readonly TouchButtonConfig[] = [
  { action: "sprint", label: "Sprint" },
  { action: "jump", label: "Jump" },
  { action: "dodge", label: "Dodge" },
  { action: "crouch", label: "Crouch" },
  { action: "strafeLock", label: "Strafe" },
  { action: "resetCamera", label: "Reset" },
];

export class MobileControls {
  private readonly root: HTMLElement;
  private readonly touchInput: TouchInput;
  private readonly buttonsConfig: readonly TouchButtonConfig[];
  private domAbort = new AbortController();

  private visible = false;
  private joystickZone: HTMLDivElement | null = null;
  private joystickKnob: HTMLDivElement | null = null;
  private lookZone: HTMLDivElement | null = null;
  private buttonCluster: HTMLDivElement | null = null;

  private activeJoystickPointerId: number | null = null;
  private activeLookPointerId: number | null = null;
  private lastLookX = 0;
  private lastLookY = 0;

  private readonly maxRadiusPx = 42;

  constructor(
    root: HTMLElement,
    touchInput: TouchInput,
    buttonsConfig: readonly TouchButtonConfig[] = DEFAULT_TOUCH_BUTTONS
  ) {
    this.root = root;
    this.touchInput = touchInput;
    this.buttonsConfig = buttonsConfig;
    this.buildDOM();
  }

  private buildDOM(): void {
    this.domAbort.abort();
    this.domAbort = new AbortController();
    const { signal } = this.domAbort;

    this.root.innerHTML = "";

    this.lookZone = document.createElement("div");
    this.lookZone.className = "mobile-look-zone";
    this.lookZone.addEventListener(
      "pointerdown",
      (e) => {
        if (this.activeLookPointerId !== null) return;
        this.activeLookPointerId = e.pointerId;
        this.lastLookX = e.clientX;
        this.lastLookY = e.clientY;
        this.lookZone?.setPointerCapture(e.pointerId);
      },
      { signal }
    );
    this.lookZone.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerId !== this.activeLookPointerId) return;
        const dx = e.clientX - this.lastLookX;
        const dy = e.clientY - this.lastLookY;
        this.lastLookX = e.clientX;
        this.lastLookY = e.clientY;
        this.touchInput.addLookDelta(dx, dy);
      },
      { signal }
    );
    const endLook = (e: PointerEvent) => {
      if (e.pointerId !== this.activeLookPointerId) return;
      this.activeLookPointerId = null;
    };
    this.lookZone.addEventListener("pointerup", endLook, { signal });
    this.lookZone.addEventListener("pointercancel", endLook, { signal });

    this.joystickZone = document.createElement("div");
    this.joystickZone.className = "mobile-joystick-zone";
    this.joystickKnob = document.createElement("div");
    this.joystickKnob.className = "mobile-joystick-knob";
    this.joystickZone.appendChild(this.joystickKnob);

    this.joystickZone.addEventListener(
      "pointerdown",
      (e) => {
        if (this.activeJoystickPointerId !== null) return;
        this.activeJoystickPointerId = e.pointerId;
        this.joystickZone?.setPointerCapture(e.pointerId);
        this.updateJoystickFromPointer(e.clientX, e.clientY);
      },
      { signal }
    );
    this.joystickZone.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerId !== this.activeJoystickPointerId) return;
        this.updateJoystickFromPointer(e.clientX, e.clientY);
      },
      { signal }
    );
    const endJoystick = (e: PointerEvent) => {
      if (e.pointerId !== this.activeJoystickPointerId) return;
      this.activeJoystickPointerId = null;
      this.resetJoystickVisual();
      this.touchInput.setVirtualJoystick(0, 0);
    };
    this.joystickZone.addEventListener("pointerup", endJoystick, { signal });
    this.joystickZone.addEventListener("pointercancel", endJoystick, { signal });

    this.buttonCluster = document.createElement("div");
    this.buttonCluster.className = "mobile-actions-cluster";

    for (const cfg of this.buttonsConfig) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mobile-action-btn";
      btn.textContent = cfg.label;
      btn.addEventListener(
        "pointerdown",
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          btn.classList.add("active");
          this.touchInput.setActionState(cfg.action, true);
        },
        { signal }
      );
      const release = (e: PointerEvent) => {
        e.stopPropagation();
        btn.classList.remove("active");
        this.touchInput.setActionState(cfg.action, false);
      };
      btn.addEventListener("pointerup", release, { signal });
      btn.addEventListener("pointercancel", release, { signal });
      btn.addEventListener("pointerleave", release, { signal });
      this.buttonCluster.appendChild(btn);
    }

    this.root.appendChild(this.lookZone);
    this.root.appendChild(this.joystickZone);
    this.root.appendChild(this.buttonCluster);
    this.setVisible(false);
  }

  private updateJoystickFromPointer(clientX: number, clientY: number): void {
    if (!this.joystickZone || !this.joystickKnob) return;
    const rect = this.joystickZone.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    if (dist > this.maxRadiusPx) {
      dx = (dx / dist) * this.maxRadiusPx;
      dy = (dy / dist) * this.maxRadiusPx;
    }

    this.joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.touchInput.setVirtualJoystick(dx / this.maxRadiusPx, -dy / this.maxRadiusPx);
  }

  private resetJoystickVisual(): void {
    if (this.joystickKnob) {
      this.joystickKnob.style.transform = "translate(0px, 0px)";
    }
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.classList.toggle("hidden", !visible);
    if (!visible) {
      this.activeJoystickPointerId = null;
      this.activeLookPointerId = null;
      this.resetJoystickVisual();
      this.touchInput.clearAll();
    }
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public dispose(): void {
    this.domAbort.abort();
    this.touchInput.clearAll();
    this.root.innerHTML = "";
  }
}
