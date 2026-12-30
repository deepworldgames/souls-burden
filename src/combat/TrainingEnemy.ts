import type { CombatStateMachine } from "./CombatStateMachine";

export interface EnemyProfile {
  health: number;
  damage: number;
  parriesToStagger: number;
  staggerSeconds: number;
  vulnerableSeconds: number;
  recoverySeconds: number;
  immunitySeconds: number;
  criticalResistance: number;
  riposteRange: number;
}

export const ENEMY_PROFILES = {
  soldier: {
    health: 300, damage: 18, parriesToStagger: 1, staggerSeconds: 0.45,
    vulnerableSeconds: 2.2, recoverySeconds: 0.7, immunitySeconds: 1,
    criticalResistance: 0, riposteRange: 2,
  },
  brute: {
    health: 600, damage: 34, parriesToStagger: 2, staggerSeconds: 0.35,
    vulnerableSeconds: 1.4, recoverySeconds: 0.6, immunitySeconds: 3,
    criticalResistance: 0.3, riposteRange: 2,
  },
} satisfies Record<string, EnemyProfile>;

export type EnemyState =
  | "CombatIdle" | "Attack" | "ParriedStagger" | "CriticalVulnerable"
  | "CriticalHitReaction" | "StaggerRecovery";

export const ENEMY_ATTACK = { interval: 2, hitAt: 0.8, duration: 1.4, reach: 2.3 };

/**
 * Lightweight Arena training target used to validate parry/riposte before a
 * production enemy/AI + Rapier hitbox system exists. Its attack is resolved by
 * deterministic range/facing checks, not a physical collider.
 */
export class TrainingEnemy {
  state: EnemyState = "CombatIdle";
  time = 0;
  yaw = Math.PI;
  health: number;
  playerHealth = 100;
  showIndicator = false;
  impact = 0;
  hurtFlash = 0;
  x: number;
  z: number;
  readonly profile: EnemyProfile;
  private struck = false;
  private parries = 0;
  private immunity = 0;

  constructor(x: number, z: number, profile: EnemyProfile = ENEMY_PROFILES.soldier) {
    this.x = x;
    this.z = z;
    this.profile = profile;
    this.health = profile.health;
  }

  canRiposte(px: number, pz: number, playerYaw: number): boolean {
    if (this.state !== "CriticalVulnerable") return false;
    const dx = this.x - px;
    const dz = this.z - pz;
    const distance = Math.hypot(dx, dz);
    if (distance > this.profile.riposteRange || distance < 1e-4) return false;
    const playerFacing = (Math.sin(playerYaw) * dx + Math.cos(playerYaw) * dz) / distance;
    const enemyFacing = -(Math.sin(this.yaw) * dx + Math.cos(this.yaw) * dz) / distance;
    return playerFacing > 0.5 && enemyFacing > 0.3;
  }

  /** Returns the player yaw lock while parrying/riposting, otherwise null. */
  update(
    dt: number,
    combat: CombatStateMachine,
    px: number,
    pz: number,
    playerYaw: number
  ): number | null {
    this.time += dt;
    this.immunity = Math.max(0, this.immunity - dt);
    this.impact = Math.max(0, this.impact - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);

    const dx = px - this.x;
    const dz = pz - this.z;
    const distance = Math.hypot(dx, dz);
    const toPlayer = Math.atan2(dx, dz);
    const toEnemy = Math.atan2(-dx, -dz);
    const playerFaces = Math.cos(playerYaw - toEnemy) > 0.3;
    const riposting = combat.state === "CriticalRiposte";

    if (combat.hitboxActive && !riposting && distance <= 2.4 && playerFaces) {
      this.hurt(combat.registerHit("training-target"));
    }

    if (riposting && this.state === "CriticalVulnerable") {
      // Small cinematic alignment of the training target; production enemies
      // should use their own root motion/positioning and collision controller.
      const k = Math.min(1, dt * 10);
      this.x += (px + Math.sin(playerYaw) * 1.15 - this.x) * k;
      this.z += (pz + Math.cos(playerYaw) * 1.15 - this.z) * k;

      const criticalDamage = combat.takeCritical();
      if (criticalDamage > 0) {
        this.hurt(criticalDamage * (1 - this.profile.criticalResistance));
        this.enter("CriticalHitReaction");
      }
    }

    const p = this.profile;
    switch (this.state) {
      case "CombatIdle":
        this.yaw = toPlayer;
        if (this.time >= ENEMY_ATTACK.interval && distance < 6) {
          this.struck = false;
          this.enter("Attack");
        }
        break;
      case "Attack":
        if (!this.struck && this.time >= ENEMY_ATTACK.hitAt) {
          this.struck = true;
          if (distance <= ENEMY_ATTACK.reach && Math.cos(toPlayer - this.yaw) > 0.5) {
            this.strike(combat, playerFaces);
          }
        }
        if (this.state === "Attack" && this.time >= ENEMY_ATTACK.duration) this.enter("CombatIdle");
        break;
      case "ParriedStagger":
        if (this.time >= p.staggerSeconds) this.enter("CriticalVulnerable");
        break;
      case "CriticalVulnerable":
        if (this.time >= p.vulnerableSeconds && !riposting) this.enter("StaggerRecovery");
        break;
      case "CriticalHitReaction":
        if (this.time >= 0.9) this.enter("StaggerRecovery");
        break;
      case "StaggerRecovery":
        if (this.time >= p.recoverySeconds) {
          this.immunity = p.immunitySeconds;
          this.enter("CombatIdle");
        }
        break;
    }

    this.showIndicator = !riposting && this.canRiposte(px, pz, playerYaw);
    return riposting || combat.state === "ParrySuccess" ? toEnemy : null;
  }

  private strike(combat: CombatStateMachine, fromFront: boolean): void {
    const outcome = combat.receiveAttack({ damage: this.profile.damage, fromFront, parryable: true });
    this.playerHealth = Math.max(0, this.playerHealth - outcome.damage);
    if (outcome.result !== "hit") this.impact = 0.18;
    if (outcome.result !== "parried") return;

    if (this.immunity <= 0 && ++this.parries >= this.profile.parriesToStagger) {
      this.parries = 0;
      this.enter("ParriedStagger");
    } else {
      this.enter("CombatIdle");
    }
  }

  private hurt(damage: number): void {
    if (damage <= 0) return;
    this.health = Math.max(0, this.health - damage);
    this.hurtFlash = 0.2;
  }

  private enter(state: EnemyState): void {
    this.state = state;
    this.time = 0;
  }
}
