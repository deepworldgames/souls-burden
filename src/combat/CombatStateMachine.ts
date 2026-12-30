// Lógica pura de combate (sem Babylon nem DOM), testável com node --test.
export const SWORD = {
  damage: 30, lightCost: 14, heavyCost: 24, cancelCost: 6,
  light: { duration: 0.5, hit: [0.18, 0.34], recovery: 0.3, comboAt: 0.4 },
  heavy: { duration: 0.55, hit: [0.14, 0.32], recovery: 0.45 },
  /** [segundos segurando, multiplicador de dano, multiplicador de stamina] */
  charge: [[0.3, 1.25, 1], [0.85, 1.55, 1.2], [1.45, 1.9, 1.45]] as const,
};
export const SHIELD = {
  physicalBlock: 0.9, stability: 55, raise: 0.15, impact: 0.25, guardBroken: 1.5,
  parry: { cost: 12, startup: 0.12, active: 0.16, success: 0.5, failure: 0.45, cooldown: 0.4 },
};
export const RIPOSTE = { duration: 1.3, hitAt: 0.6, multiplier: 3 };
// Placeholder until the RPG attribute system exposes character strength.
export const ATTRIBUTES = { strength: 10 };
export const STAMINA = { max: 100, regen: 35, delay: 0.8, blockingRate: 0.3, recovered: 25 };

export type CombatState =
  | "CombatIdle" | "AttackPress" | "LightAttack" | "LightAttack2" | "HeavyCharge" | "HeavyAttack" | "Recovery"
  | "BlockStart" | "Blocking" | "BlockImpact" | "ParryStart" | "ParryActive" | "ParrySuccess"
  | "ParryFailure" | "GuardBroken" | "Exhausted" | "CriticalRiposte";

export interface CombatInput {
  attackPressed?: boolean; attackDown?: boolean; blockDown?: boolean; parryPressed?: boolean;
  cancelPressed?: boolean; riposteReady?: boolean; canAct?: boolean; hasWeapon?: boolean; hasShield?: boolean;
}
export interface IncomingAttack { damage: number; fromFront: boolean; parryable: boolean }
export interface AttackOutcome { result: "parried" | "blocked" | "guardBroken" | "hit" | "immune"; damage: number }

const FREE: readonly CombatState[] = ["CombatIdle", "BlockStart", "Blocking", "Exhausted"];

export class CombatStateMachine {
  state: CombatState = "CombatIdle";
  time = 0;
  stamina = STAMINA.max;
  chargeLevel = 0;
  onEvent: ((event: string) => void) | null = null;
  private held = 0;
  private regenWait = 0;
  private cooldown = 0;
  private recoveryTime = 0;
  private hitbox = false;
  private criticalDone = false;
  private queued = false;
  private comboOpen = false;
  private readonly hits = new Set<string>();

  get busy(): boolean { return !FREE.includes(this.state); }

  get moveScale(): number {
    if (this.state === "CombatIdle") return 1;
    if (["ParryStart", "ParryActive", "ParrySuccess", "CriticalRiposte"].includes(this.state)) return 0;
    return ["HeavyCharge", "BlockStart", "Blocking", "BlockImpact", "Exhausted"].includes(this.state) ? 0.4 : 0.1;
  }

  get hitboxActive(): boolean {
    const window = this.state === "LightAttack" || this.state === "LightAttack2" ? SWORD.light.hit : this.state === "HeavyAttack" ? SWORD.heavy.hit : null;
    return window !== null && this.time >= window[0]! && this.time <= window[1]!;
  }

  update(dt: number, input: CombatInput): void {
    this.time += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.step(dt, input);
    if (this.hitbox !== this.hitboxActive) {
      this.hitbox = !this.hitbox;
      this.onEvent?.(this.hitbox ? "hitboxOpen" : "hitboxClose");
    }
    if (this.busy) return;
    if (this.regenWait > 0) { this.regenWait -= dt; return; }
    const rate = this.state === "Blocking" ? STAMINA.blockingRate : 1;
    this.stamina = Math.min(STAMINA.max, this.stamina + STAMINA.regen * rate * dt);
  }

  receiveAttack(attack: IncomingAttack): AttackOutcome {
    if (this.state === "CriticalRiposte") return { result: "immune", damage: 0 };
    if (attack.fromFront && attack.parryable && this.state === "ParryActive") {
      this.enter("ParrySuccess");
      return { result: "parried", damage: 0 };
    }
    if (attack.fromFront && (this.state === "Blocking" || this.state === "BlockImpact")) {
      this.spend(attack.damage * (1 - SHIELD.stability / 100));
      const broken = this.stamina <= 0;
      this.enter(broken ? "GuardBroken" : "BlockImpact");
      return { result: broken ? "guardBroken" : "blocked", damage: attack.damage * (1 - SHIELD.physicalBlock) };
    }
    this.comboOpen = false;
    this.queued = false;
    this.recover(0.4);
    return { result: "hit", damage: attack.damage };
  }

  registerHit(targetId: string): number {
    if (!this.hitboxActive || this.hits.has(targetId)) return 0;
    this.hits.add(targetId);
    return SWORD.damage * (this.state === "HeavyAttack" ? SWORD.charge[this.chargeLevel]![1] : 1);
  }

  /** Critical impact marker: returns damage once per riposte. */
  takeCritical(): number {
    if (this.state !== "CriticalRiposte" || this.criticalDone || this.time < RIPOSTE.hitAt) return 0;
    this.criticalDone = true;
    return SWORD.damage * RIPOSTE.multiplier * (1 + ATTRIBUTES.strength / 100);
  }

  private step(_dt: number, input: CombatInput): void {
    const { attackDown = false, blockDown = false, canAct = true, hasWeapon = true, hasShield = true } = input;
    const parry = SHIELD.parry;
    switch (this.state) {
      case "CombatIdle":
      case "BlockStart":
      case "Blocking":
        if (this.state !== "CombatIdle" && (!blockDown || !hasShield)) return this.enter("CombatIdle");
        if (this.state === "BlockStart" && this.time >= SHIELD.raise) this.enter("Blocking");
        if (!canAct) return;
        if (input.parryPressed && hasShield && this.cooldown <= 0 && this.stamina >= parry.cost) {
          this.spend(parry.cost);
          return this.enter("ParryStart");
        }
        if (input.attackPressed && hasWeapon && this.stamina >= SWORD.lightCost) {
          this.held = 0;
          return this.enter("AttackPress");
        }
        if (this.state === "CombatIdle" && blockDown && hasShield) this.enter("BlockStart");
        return;
      case "AttackPress":
        if (!attackDown) {
          this.spend(SWORD.lightCost);
          return this.swing(input.riposteReady ? "CriticalRiposte" : "LightAttack");
        }
        this.held += _dt;
        if (this.held + 1e-9 >= SWORD.charge[0][0] && this.stamina >= SWORD.heavyCost) {
          this.chargeLevel = 0;
          this.enter("HeavyCharge");
        }
        return;
      case "HeavyCharge":
        if (input.cancelPressed || blockDown) {
          this.spend(SWORD.cancelCost);
          return this.enter("CombatIdle");
        }
        if (!attackDown) {
          this.spend(SWORD.heavyCost * SWORD.charge[this.chargeLevel]![2]);
          return this.swing("HeavyAttack");
        }
        this.held += _dt;
        this.chargeLevel = SWORD.charge.filter(([seconds]) => this.held + 1e-9 >= seconds).length - 1;
        return;
      case "CriticalRiposte":
        if (this.time >= RIPOSTE.duration) this.finish();
        return;
      case "LightAttack":
        if (input.attackPressed && canAct && hasWeapon) this.queued = true;
        if (this.queued && this.time >= SWORD.light.comboAt && this.stamina >= SWORD.lightCost) {
          this.spend(SWORD.lightCost);
          return this.swing("LightAttack2");
        }
        if (this.time >= SWORD.light.duration) {
          this.comboOpen = true;
          this.recover(SWORD.light.recovery);
        }
        return;
      case "LightAttack2":
        if (this.time >= SWORD.light.duration) this.recover(SWORD.light.recovery);
        return;
      case "HeavyAttack":
        if (this.time >= SWORD.heavy.duration) this.recover(SWORD.heavy.recovery);
        return;
      case "Recovery":
        if (this.comboOpen && input.attackPressed && canAct && hasWeapon && this.stamina >= SWORD.lightCost) {
          this.spend(SWORD.lightCost);
          return this.swing("LightAttack2");
        }
        if (this.time >= this.recoveryTime) this.finish();
        return;
      case "BlockImpact":
        if (this.time >= SHIELD.impact) this.enter(blockDown ? "Blocking" : "CombatIdle");
        return;
      case "ParryStart":
        if (this.time >= parry.startup) this.enter("ParryActive");
        return;
      case "ParryActive":
        if (this.time >= parry.active) this.enter("ParryFailure");
        return;
      case "ParrySuccess":
      case "ParryFailure":
        if (this.time >= (this.state === "ParrySuccess" ? parry.success : parry.failure)) {
          this.cooldown = parry.cooldown;
          this.finish();
        }
        return;
      case "GuardBroken":
        if (this.time >= SHIELD.guardBroken) this.finish();
        return;
      case "Exhausted":
        if (this.stamina >= STAMINA.recovered) this.enter("CombatIdle");
    }
  }

  private enter(state: CombatState): void {
    this.state = state;
    this.time = 0;
    this.onEvent?.(state);
  }
  private swing(state: "LightAttack2" | "LightAttack" | "HeavyAttack" | "CriticalRiposte"): void {
    this.criticalDone = false;
    this.queued = this.comboOpen = false;
    this.hits.clear();
    this.enter(state);
  }
  private recover(seconds: number): void {
    this.recoveryTime = seconds;
    this.enter("Recovery");
  }
  private finish(): void {
    this.queued = this.comboOpen = false;
    this.enter(this.stamina <= 0 ? "Exhausted" : "CombatIdle");
  }
  private spend(cost: number): void {
    this.stamina = Math.max(0, this.stamina - cost);
    this.regenWait = STAMINA.delay;
  }
}
