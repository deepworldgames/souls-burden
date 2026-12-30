import assert from "node:assert/strict";
import test from "node:test";
import { CombatAnimator, CLIPS, sampleClip } from "../src/combat/CombatAnimator.ts";
import { CombatStateMachine as C } from "../src/combat/CombatStateMachine.ts";
import { TrailBuffer } from "../src/combat/TrailBuffer.ts";
import { POSES, POSE_GENERATOR_REVISION } from "../src/combat/CombatPoses.ts";

const run = (combat, seconds) => {
  for (let i = 0; i < Math.round(seconds * 100); i++) combat.update(0.01, {});
};
const tap = (combat) => {
  combat.update(0.01, { attackPressed: true, attackDown: true });
  combat.update(0.01, {});
};

test("poses geradas cobrem o conjunto completo de combate e mantêm rotações finitas", () => {
  assert.equal(POSE_GENERATOR_REVISION, 3);
  assert.ok(Object.keys(POSES).length >= 20);
  for (const [name, pose] of Object.entries(POSES)) {
    assert.ok(Object.keys(pose).length > 0, `pose vazia: ${name}`);
    for (const [bone, rotation] of Object.entries(pose)) {
      assert.equal(rotation.length, 3, `${name}.${bone} deve ter 3 eixos`);
      assert.ok(rotation.every(Number.isFinite), `${name}.${bone} contém rotação inválida`);
    }
  }
});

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

test("corrida equipada usa o balanço procedural dos braços e devolve autoridade ao combate", () => {
  const combat = new C();
  const animator = new CombatAnimator(POSES);
  const gait = {
    walk: 0,
    run: 1,
    sprint: 0,
    phase: 0,
    speed: 4.75,
    lookYaw: 0,
  };
  const armBones = [
    "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l",
    "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r",
  ];

  // Com arma/escudo equipados, CombatIdle não pode deixar a pose absoluta "carry"
  // congelar ou substituir os braços durante a corrida.
  for (let i = 0; i < 30; i++) {
    animator.update(0.016, combat, true, { ...gait, phase: (i / 30) % 1 });
  }
  for (const bone of armBones) {
    assert.ok(
      (animator.overlay[bone]?.[3] ?? 0) < 0.01,
      `${bone}: overlay de carry ainda está substituindo a locomoção`
    );
  }
  assert.ok(animator.overlay.spine_03?.[3] > 0.95, "o overlay secundário do tronco deve continuar ativo");

  // Durante um ataque, o combate volta a controlar os braços.
  tap(combat);
  for (let i = 0; i < 12; i++) animator.update(0.016, combat, true, gait);
  assert.ok((animator.overlay.upperarm_r?.[3] ?? 0) > 0.95);
  assert.ok((animator.overlay.upperarm_l?.[3] ?? 0) > 0.95);

  // Depois da recuperação, a autoridade retorna suavemente à locomoção.
  run(combat, 1.0);
  for (let i = 0; i < 30; i++) animator.update(0.016, combat, true, gait);
  for (const bone of armBones) {
    assert.ok(
      (animator.overlay[bone]?.[3] ?? 0) < 0.01,
      `${bone}: overlay de combate não devolveu a autoridade à locomoção`
    );
  }
});

test("o tronco recua na guarda e avança progressivamente durante o ataque", () => {
  assert.ok(POSES.carry.spine_01[0] < 0.04);
  assert.ok(POSES.guard.spine_01[0] < 0);
  assert.ok(POSES.parryWind.spine_01[0] < 0);
  assert.ok(POSES.l1Mid.spine_01[0] > 0);
  assert.ok(POSES.l1Hit.spine_01[0] > POSES.l1Mid.spine_01[0]);
  assert.ok(POSES.heavyHit.spine_01[0] > POSES.heavyHigh.spine_01[0]);
});

test("escudo fica baixo em repouso e sobe para guarda e parry", () => {
  assert.ok(POSES.idle && POSES.guard && POSES.parryWind && POSES.parrySweep);
  assert.ok(POSES.idle.upperarm_l && POSES.guard.upperarm_l);
  assert.ok(POSES.parrySweep.upperarm_l);
  assert.ok(POSES.parrySweep.upperarm_l.some((value) => Number.isFinite(value)));
});

test("L1 mantém a defesa enquanto pressionado e abaixa ao soltar", () => {
  const combat = new C();
  combat.update(0.01, { blockDown: true, hasShield: true });
  assert.equal(combat.state, "BlockStart");
  combat.update(0.2, { blockDown: true, hasShield: true });
  assert.equal(combat.state, "Blocking");
  combat.update(0.01, { blockDown: false, hasShield: true });
  assert.equal(combat.state, "CombatIdle");
});

test("guarda em movimento preserva o escudo e mantém movimento secundário do tronco", () => {
  const combat = new C();
  combat.update(0.01, { blockDown: true, hasShield: true });
  combat.update(0.2, { blockDown: true, hasShield: true });
  assert.equal(combat.state, "Blocking");

  const animator = new CombatAnimator(POSES);
  for (let i = 0; i < 90; i++) {
    animator.update(0.016, combat, true, {
      walk: 1,
      run: 0,
      sprint: 0,
      phase: (i / 90) % 1,
      speed: 1,
      lookYaw: 0,
    });
  }

  assert.ok(animator.overlay.spine_03);
  assert.ok(animator.overlay.spine_03.slice(0, 3).every(Number.isFinite));
  assert.ok(animator.overlay.spine_03[3] > 0.95);
  assert.ok(!animator.overlay.thigh_l || animator.overlay.thigh_l[3] < 0.01);
});

test("combo leve exige segundo toque e termina após o segundo golpe", () => {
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
  trail.push([0, 0, 0], [0, 1, 0], 1);
  trail.step(0.05, 0.13);
  assert.equal(trail.count, 1);
  trail.step(0.1, 0.13);
  assert.equal(trail.count, 0);
});
