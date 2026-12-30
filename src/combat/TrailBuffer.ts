export type TrailStyle = "light" | "heavy" | "critical";

interface TrailSample {
  base: number[];
  tip: number[];
  alpha: number;
  age: number;
  style: TrailStyle;
}

/** Paletas em estilo aço sombrio realista (leve prateado, pesado forjado quente, crítico luminoso). */
const PALETTES: Record<TrailStyle, readonly [number, number, number, number, number, number]> = {
  light: [0.70, 0.77, 0.86, 0.94, 0.97, 1.0],
  heavy: [0.94, 0.56, 0.24, 1.0, 0.92, 0.76],
  critical: [0.80, 0.88, 1.0, 1.0, 0.98, 0.88],
};

/** Histórico da lâmina em buffers fixos com afilamento suave e diferenciação por tipo de golpe. */
export class TrailBuffer {
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  private samples: TrailSample[] = [];
  readonly size: number;

  constructor(size = 72) {
    this.size = size;
    this.positions = new Float32Array(size * 6);
    this.colors = new Float32Array(size * 8);
  }

  get count(): number { return this.samples.length; }

  push(base: number[], tip: number[], alpha: number, style: TrailStyle = "light"): void {
    this.samples.unshift({ base, tip, alpha, age: 0, style });
    if (this.samples.length > this.size) this.samples.pop();
  }

  step(dt: number, life: number): void {
    for (const sample of this.samples) sample.age += dt;
    this.samples = this.samples.filter((sample) => sample.age < life);
    const last = this.samples.length - 1;
    for (let i = 0; i < this.size && last >= 0; i++) {
      const sample = this.samples[Math.min(i, last)]!;
      const ageRatio = life > 0 ? Math.max(0, Math.min(1, sample.age / life)) : 1;
      // Decaimento cúbico suave + suavização sutil da ponta frontal para evitar borda dura.
      const fade = (1 - ageRatio) * (1 - ageRatio);
      const headSoft = i === 0 && last > 1 ? 0.82 : 1;
      const alpha = i > last ? 0 : sample.alpha * fade * headSoft;

      // Afilamento progressivo da cauda em direção ao fio da lâmina conforme envelhece.
      const taper = ageRatio * 0.45;
      const bx = sample.base[0]! + (sample.tip[0]! - sample.base[0]!) * taper;
      const by = sample.base[1]! + (sample.tip[1]! - sample.base[1]!) * taper;
      const bz = sample.base[2]! + (sample.tip[2]! - sample.base[2]!) * taper;

      this.positions[i * 6] = bx;
      this.positions[i * 6 + 1] = by;
      this.positions[i * 6 + 2] = bz;
      this.positions[i * 6 + 3] = sample.tip[0]!;
      this.positions[i * 6 + 4] = sample.tip[1]!;
      this.positions[i * 6 + 5] = sample.tip[2]!;

      const [br, bg, bb, tr, tg, tb] = PALETTES[sample.style];
      this.colors[i * 8] = br;
      this.colors[i * 8 + 1] = bg;
      this.colors[i * 8 + 2] = bb;
      this.colors[i * 8 + 3] = alpha * 0.12;
      this.colors[i * 8 + 4] = tr;
      this.colors[i * 8 + 5] = tg;
      this.colors[i * 8 + 6] = tb;
      this.colors[i * 8 + 7] = alpha;
    }
  }
}
