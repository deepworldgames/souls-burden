/** Mobile shield gesture: a short tap parries; a sustained press holds block. */
export const SHIELD_HOLD_MS = 200;

export class ShieldGesture {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pointerId: number | null = null;
  private holding = false;
  private readonly parry: () => void;
  private readonly block: (pressed: boolean) => void;

  constructor(parry: () => void, block: (pressed: boolean) => void) {
    this.parry = parry;
    this.block = block;
  }

  down(pointerId: number): void {
    if (this.pointerId !== null) return;
    this.pointerId = pointerId;
    this.timer = setTimeout(() => {
      if (this.pointerId !== pointerId) return;
      this.holding = true;
      this.block(true);
    }, SHIELD_HOLD_MS);
  }

  up(pointerId: number): void {
    if (this.pointerId !== pointerId) return;
    const shouldParry = !this.holding;
    this.clearGesture();
    if (shouldParry) this.parry();
  }

  cancel(pointerId?: number): void {
    if (pointerId !== undefined && this.pointerId !== pointerId) return;
    this.clearGesture();
  }

  cancelAll(): void {
    this.cancel();
  }

  private clearGesture(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (this.holding) this.block(false);
    this.pointerId = null;
    this.holding = false;
  }
}
