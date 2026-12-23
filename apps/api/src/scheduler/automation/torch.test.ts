import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { bon } from "@xyzw/protocol";
import { defaultPushLineups, type PushTorch } from "@xyzw/contracts";
import { dailyActions } from "../../db/schema/game.js";
import { push } from "../../modules/game/actions.js";
import { automationFixture } from "../../test/automation.js";
import { previewTorch, torchSession } from "./torch.js";

function setup(t: TestContext) {
  const f = automationFixture(t);
  const state = { autoClickTime: 0, autoClickType: 0 };
  f.handlers.role_getroleinfo = () => ({ role: { ...f.actor, ...state } });
  f.handlers.item_consume = ({ itemId }) => {
    const id = Number(itemId);
    f.actor.items[id] = f.actor.items[id]! - 1;
    state.autoClickType = id;
    state.autoClickTime = (id - 1007) * 600;
  };
  const set = (itemId: PushTorch["itemId"]) =>
    f.approve([], { "push.torch": { itemId, maxPerDay: 1 } });
  const session = () =>
    torchSession(
      f.db,
      f.role,
      f.send,
      async () => f.rules,
      (msg) => f.logs.push(msg),
    );
  const run = (level = f.actor.levelId) => session()!(level, () => {});
  const preview = (id: PushTorch["itemId"]) =>
    previewTorch(f.db, f.role, f.send, async () => f.rules, id);
  return { ...f, state, set, session, run, preview };
}
test("torch preview accepts BON creation dates without coercing invalid fields or spending", async (t) => {
  const f = setup(t);
  f.actor.items[1008] = 5;
  const snapshot = (createAt: unknown) => ({
    role: { ...f.actor, ...f.state, createAt },
  });
  const wire = bon.encode(snapshot(new Date(f.actor.createAt)));
  f.handlers.role_getroleinfo = () => bon.decode(wire);
  const result = await f.preview(1008);
  assert.equal(result.status, "ready");
  assert.equal(result.stock, 5);
  for (const invalid of [new Date(NaN), new Date(-1), null, "123", {}]) {
    f.handlers.role_getroleinfo = () => snapshot(invalid);
    await assert.rejects(f.preview(1008), { name: "ZodError" });
  }
  assert.deepEqual(f.actions, []);
  assert.equal(f.db.select().from(dailyActions).all().length, 0);
});
test("push torches are off by default, with explicit inventory and no fallback to a different type", async (t) => {
  const f = setup(t);
  assert.equal(f.session(), undefined);
  f.set(1009);
  f.actor.items[1008] = 10;
  assert.equal((await f.preview(1009)).status, "incomplete");
  assert.equal(await f.run(), false);
  f.actor.items[1009] = 0;
  assert.equal((await f.preview(1009)).status, "empty");
  f.actor.items[1009] = 5;
  f.state.autoClickTime = 1;
  f.state.autoClickType = 1010;
  assert.equal(await f.run(), false);
  f.state.autoClickTime = 0;
  f.actor.levelId = 49;
  assert.equal((await f.preview(1009)).status, "locked");
  assert.equal(await f.run(), false);
  f.actor.levelId = 50;
  f.rules.COMMIT_ID = "other";
  assert.equal(await f.run(), false);
  assert.equal(f.actions.length, 0);
  assert.equal(f.db.select().from(dailyActions).all().length, 0);
});
for (const id of [1008, 1009, 1010] as const)
  test("one confirmed torch per day across item changes " + id, async (t) => {
    const f = setup(t);
    f.set(id);
    f.actor.items[id] = 2;
    assert.equal((await f.preview(id)).status, "ready");
    assert.equal(f.actions.length, 0);
    assert.equal(await f.run(), true);
    f.state.autoClickTime = 0;
    const other = id === 1009 ? 1010 : 1009;
    f.set(other);
    f.actor.items[other] = 100;
    assert.equal((await f.preview(other)).status, "attempted");
    assert.equal(await f.run(), false);
    assert.deepEqual(f.actions, [
      { command: "item_consume", payload: { itemId: id, quantity: 1 } },
    ]);
  });
test("on lost acknowledgement, torch reads once and stops even if the game confirms success", async (t) => {
  const f = setup(t);
  f.set(1009);
  f.actor.items[1009] = 2;
  const apply = f.handlers.item_consume!;
  f.handlers.item_consume = (p) => {
    apply(p);
    throw Error("timeout");
  };
  await assert.rejects(f.run(), /回执丢失/);
  assert.equal(f.reads.filter((n) => n === "role_getroleinfo").length, 2);
  await f.run();
  assert.equal(f.actions.length, 1);
});
test("stale authorization and wrong level cannot spend, and a missing timer after consumption stops the push", async (t) => {
  const f = setup(t);
  f.set(1008);
  f.actor.items[1008] = 2;
  const old = f.session()!;
  f.approve([]);
  await assert.rejects(
    old(5001, () => {}),
    /设置/,
  );
  f.set(1008);
  await assert.rejects(f.run(1234), /关卡/);
  assert.equal(f.actions.length, 0);
  f.handlers.item_consume = () => {
    f.actor.items[1008] = 1;
  };
  await assert.rejects(f.run(), /未确认/);
  assert.equal(await f.run(), false);
});
test("push recalculates stage and never fights a changed level after a torch", async (t) => {
  const f = setup(t);
  f.set(1010);
  f.actor.items[1010] = 1;
  const controller = new AbortController();
  let starts = 0;
  f.handlers.fight_startlevel = () => ({ version: ++starts });
  f.handlers.fight_calcleveltime = () => ({
    currLevel: 5000 + starts,
    battleTime: 1,
  });
  await assert.rejects(
    push(
      f.send,
      () => {},
      controller.signal,
      () => {},
      () => ({
        roleId: f.role.id,
        lineups: defaultPushLineups(),
        updatedAt: f.role.createdAt,
      }),
      f.session(),
    ),
    /关卡已变化/,
  );
  assert.equal(starts, 2);
  assert.ok(!f.actions.some((a) => a.command === "fight_level"));
});
