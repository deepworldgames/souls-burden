import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { CombatStateMachine as C } from "../src/combat/CombatStateMachine.ts";
import { ENEMY_PROFILES, TrainingEnemy as E } from "../src/combat/TrainingEnemy.ts";
import { ShieldGesture } from "../src/combat/ShieldGesture.ts";
import { TouchInput } from "../src/input/TouchInput.ts";

const step = (c, e, input = {}) => {
  c.update(0.01, { ...input, riposteReady: e.canRiposte(0, 0, 0) });
  e.update(0.01, c, 0, 0, 0);
};
const run = (c, e, seconds, input = {}) => { for (let i = 0; i < Math.round(seconds * 100); i++) step(c, e, input); };
const until = (c, e, done) => {
  for (let i = 0; i < 2000 && !done(); i++) step(c, e);
  assert.ok(done(), "expected training enemy state was not reached");
};
const parry = (c, e) => {
  until(c, e, () => e.state === "Attack" && e.time >= 0.6);
  step(c, e, { parryPressed: true });
  run(c, e, 0.25);
};
const tap = (c, e) => {
  step(c, e, { attackPressed: true, attackDown: true });
  step(c, e);
};

test("parry interrupts an attack and opens a stagger window", () => {
  const c = new C();
  const e = new E(0, 1.8);
  const events = [];
  c.onEvent = (name) => events.push(name);
  parry(c, e);
  assert.equal(e.state, "ParriedStagger");
  assert.equal(e.playerHealth, 100);
  assert.equal(events.filter((name) => name === "ParrySuccess").length, 1);
  run(c, e, 0.5);
  assert.equal(e.state, "CriticalVulnerable");
});

test("a quick light press near a vulnerable enemy becomes one critical riposte", () => {
  const c = new C();
  const e = new E(0, 1.8);
  parry(c, e);
  run(c, e, 0.6);
  assert.equal(e.showIndicator, true);
  tap(c, e);
  assert.equal(c.state, "CriticalRiposte");
  run(c, e, 0.8);
  assert.equal(e.health, 201);
  assert.equal(e.state, "CriticalHitReaction");
  run(c, e, 0.4);
  assert.equal(e.health, 201, "critical damage must only be applied once");
});

test("a distant target uses the normal light attack; holding uses heavy attack", () => {
  for (const [z, hold, expected] of [[2.2, 0, "LightAttack"], [1.8, 0.4, "HeavyAttack"]]) {
    const c = new C();
    const e = new E(0, 1.8);
    parry(c, e);
    run(c, e, 0.6);
    e.z = z;
    step(c, e, { attackPressed: true, attackDown: true });
    run(c, e, hold, { attackDown: true });
    step(c, e);
    assert.equal(c.state, expected);
  }
});

test("the riposte opportunity expires and the enemy recovers", () => {
  const c = new C();
  const e = new E(0, 1.8);
  parry(c, e);
  run(c, e, 2.6);
  assert.equal(e.state, "StaggerRecovery");
  assert.equal(e.canRiposte(0, 0, 0), false);
  until(c, e, () => e.state === "Attack");
});

test("a resistant enemy needs two parries before becoming vulnerable", () => {
  const c = new C();
  const e = new E(0, 1.8, ENEMY_PROFILES.brute);
  parry(c, e);
  assert.equal(e.state, "CombatIdle");
  parry(c, e);
  assert.equal(e.state, "ParriedStagger");
});

test("touch shield: short tap = parry, hold = block, cancel = no parry", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const touch = new TouchInput();
  const log = [];
  const gesture = new ShieldGesture(
    () => {
      touch.pressAction("parry", -99);
      touch.releasePointer(-99);
      log.push("parry");
    },
    (pressed) => {
      touch.setActionState("secondaryAction", pressed);
      log.push(pressed);
    }
  );

  gesture.down(1);
  mock.timers.tick(100);
  gesture.up(1);
  assert.deepEqual([...touch.consumeQueuedPresses()], ["parry"]);
  assert.equal(touch.isActionDown("secondaryAction"), false);

  gesture.down(2);
  mock.timers.tick(250);
  assert.equal(touch.isActionDown("secondaryAction"), true);
  gesture.up(2);
  assert.equal(touch.isActionDown("secondaryAction"), false);

  gesture.down(3);
  mock.timers.tick(100);
  gesture.cancel(3);
  mock.timers.tick(500);
  assert.deepEqual(log, ["parry", true, false]);

  gesture.down(4);
  gesture.cancelAll();
  mock.timers.tick(500);
  assert.deepEqual(log, ["parry", true, false]);
  mock.timers.reset();
});

test("a second finger cannot end the first finger's shield gesture", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const log = [];
  const gesture = new ShieldGesture(() => log.push("parry"), (pressed) => log.push(pressed));
  gesture.down(10);
  gesture.down(11);
  gesture.up(11);
  mock.timers.tick(100);
  gesture.up(10);
  assert.deepEqual(log, ["parry"]);
  mock.timers.reset();
});
