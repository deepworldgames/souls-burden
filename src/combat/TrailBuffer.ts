/** Histórico da lâmina em buffers fixos. */
export class TrailBuffer {
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  private samples: { base: number[]; tip: number[]; alpha: number; age: number }[] = [];
  readonly size: number;

  constructor(size = 24) {
    this.size = size;
    this.positions = new Float32Array(size * 6);
    this.colors = new Float32Array(size * 8);
  }

  get count(): number { return this.samples.length; }

  push(base: number[], tip: number[], alpha: number): void {
    this.samples.unshift({ base, tip, alpha, age: 0 });
    if (this.samples.length > this.size) this.samples.pop();
  }

  step(dt: number, life: number): void {
    for (const sample of this.samples) sample.age += dt;
    this.samples = this.samples.filter((sample) => sample.age < life);
    const last = this.samples.length - 1;
    for (let i = 0; i < this.size && last >= 0; i++) {
      const sample = this.samples[Math.min(i, last)]!;
      const alpha = i > last ? 0 : sample.alpha * (1 - sample.age / life);
      this.positions.set(sample.base, i * 6);
      this.positions.set(sample.tip, i * 6 + 3);
      this.colors.set([0.8, 0.88, 1, alpha * 0.1, 0.92, 0.96, 1, alpha], i * 8);
    }
  }
}
