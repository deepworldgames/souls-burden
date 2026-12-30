import assert from "node:assert/strict";
import test from "node:test";
import { CombatStateMachine as C, SWORD } from "../src/combat/CombatStateMachine.ts";

const run = (c, seconds, input = {}) => { for (let t = 0; t < seconds - 1e-9; t += 0.01) c.update(0.01, input); };
const press = (c) => c.update(0.01, { attackPressed: true, attackDown: true });
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} != ${b}`);

test("toque rápido: ataque leve, custo único e um acerto por alvo", () => {
  const c = new C(); press(c); c.update(0.01, {});
  assert.equal(c.state, "LightAttack"); near(c.stamina, 100 - SWORD.lightCost);
  assert.equal(c.registerHit("a"), 0);
  run(c, 0.2); assert.equal(c.registerHit("a"), 30); assert.equal(c.registerHit("a"), 0); assert.equal(c.registerHit("b"), 30);
  run(c, 1); assert.equal(c.state, "CombatIdle");
});
test("três níveis de carga, sem disparo automático", () => {
  SWORD.charge.forEach(([seconds, damage, cost], level) => {
    const c = new C(); press(c); run(c, seconds + 0.05, { attackDown: true });
    assert.equal(c.state, "HeavyCharge"); assert.equal(c.chargeLevel, level);
    c.update(0.01, {}); near(c.stamina, 100 - SWORD.heavyCost * cost);
    run(c, 0.2); near(c.registerHit("a"), 30 * damage);
  });
});
test("bloqueio reduz dano e quebra a guarda sem stamina", () => {
  const c = new C(); run(c, 0.3, { blockDown: true }); assert.equal(c.state, "Blocking");
  const hit = { damage: 40, fromFront: true, parryable: true };
  near(c.receiveAttack(hit).damage, 4); near(c.stamina, 82);
  c.stamina = 5; assert.equal(c.receiveAttack(hit).result, "guardBroken");
  run(c, 1.6); assert.equal(c.state, "Exhausted"); press(c); assert.equal(c.state, "Exhausted");
  run(c, 2); assert.equal(c.state, "CombatIdle");
});
test("parry: janela, falha e cooldown", () => {
  const hit = { damage: 20, fromFront: true, parryable: true };
  const ok = new C(); ok.update(0.01, { parryPressed: true }); run(ok, 0.14);
  assert.equal(ok.receiveAttack(hit).result, "parried");
  const early = new C(); early.update(0.01, { parryPressed: true });
  assert.equal(early.receiveAttack(hit).result, "hit");
  const miss = new C(); miss.update(0.01, { parryPressed: true }); run(miss, 0.3);
  assert.equal(miss.state, "ParryFailure"); run(miss, 0.47);
  miss.update(0.01, { parryPressed: true }); assert.equal(miss.state, "CombatIdle");
});
test("regeneração respeita o atraso", () => {
  const c = new C(); press(c); c.update(0.01, {}); run(c, 0.9);
  near(c.stamina, 86); run(c, 1.5); assert.equal(c.stamina, 100);
});
