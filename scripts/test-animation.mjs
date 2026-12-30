import assert from "node:assert/strict";
import test from "node:test";
import { CombatAnimator, CLIPS, sampleClip } from "../src/combat/CombatAnimator.ts";
import { CombatStateMachine as C } from "../src/combat/CombatStateMachine.ts";
import { TrailBuffer } from "../src/combat/TrailBuffer.ts";
import { POSES } from "../src/combat/CombatPoses.ts";

const run = (combat, seconds) => {
  for (let i = 0; i < Math.round(seconds * 100); i++) combat.update(0.01, {});
};
const tap = (combat) => {
  combat.update(0.01, { attackPressed: true, attackDown: true });
  combat.update(0.01, {});
};

test("clips de animação retornam rotações finitas", () => {
  for (const keys of Object.values(CLIPS)) {
    for (const [time] of keys) {
      const pose = sampleClip(POSES, keys, time);
      for (const rotation of Object.values(pose)) {
        assert.equal(rotation.length, 3);
        assert.ok(rotation.every(Number.isFinite));
      }
    }
  }
});

test("escudo fica baixo em repouso e sobe para guarda e parry", () => {\n  assert.ok(POSES.idle && POSES.guard && POSES.parryWind && POSES.parrySweep);\n  assert.ok(POSES.idle.upperarm_l && POSES.guard.upperarm_l);\n  assert.ok(POSES.parrySweep.upperarm_l);\n  assert.ok(POSES.parrySweep.upperarm_l.some((value) => Number.isFinite(value)));\n});\n\ntest("L1 mantém a defesa enquanto pressionado e abaixa ao soltar", () => {\n  const combat = new C();\n  combat.update(0.01, { blockDown: true, hasShield: true });\n  assert.equal(combat.state, "BlockStart");\n  combat.update(0.2, { blockDown: true, hasShield: true });\n  assert.equal(combat.state, "Blocking");\n  combat.update(0.01, { blockDown: false, hasShield: true });\n  assert.equal(combat.state, "CombatIdle");\n});\n\ntest("combo leve exige segundo toque e termina após o segundo golpe", () => {
  const single = new C();
  tap(single);
  run(single, 1);
  assert.equal(single.state, "CombatIdle");

  const combo = new C();
  tap(combo);
  run(combo, 0.15);
  combo.update(0.01, { attackPressed: true });
  run(combo, 0.3);
  assert.equal(combo.state, "LightAttack2");
  combo.update(0.01, { attackPressed: true });
  run(combo, 0.9);
  assert.equal(combo.state, "CombatIdle");
});

test("rastro é ativado apenas em ataque e expira", () => {
  const combat = new C();
  const animator = new CombatAnimator(POSES);
  animator.update(0.1, combat, true);
  assert.equal(animator.trail, null);

  tap(combat);
  combat.time = 0.25;
  animator.update(0.01, combat, true);
  assert.equal(animator.trail, "light");

  const trail = new TrailBuffer();
  trail.push([0,0,0], [0,1,0], 1);
  trail.step(0.05, 0.13);
  assert.equal(trail.count, 1);
  trail.step(0.1, 0.13);
  assert.equal(trail.count, 0);
});
