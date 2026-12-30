import { test } from "node:test";
import assert from "node:assert/strict";
import { automationFixture } from "../test/automation.js";
import { readAutomation } from "../modules/roles/automationApproval.js";
import { daily } from "./daily.js";
import { GameFailure } from "./gameFailure.js";
import type { AutomationOptions } from "@xyzw/contracts";
import { dailyOutcomes, dailySnapshots } from "../db/schema/game.js";
import type { PaceWait } from "../modules/game/battles.js";
import { readDailyPolicyBalances } from "./daily/dailyPriorityChests.js";

function run(f: ReturnType<typeof automationFixture>, options: AutomationOptions, wait: PaceWait = async () => {}) {
  Object.assign(f.actor, { gold: 0 });
  return daily(f.db, f.role.id, () => readAutomation(f.db, f.role).values,
    f.send, m => f.logs.push(m), undefined, async () => f.rules,
    () => options, wait);
}
function boxes(f: ReturnType<typeof automationFixture>, diamond: number, wood: number) {
  f.settings({ "daily.openBoxes3": true, "daily.openBoxType": "diamond" });
  f.actor.items[2005] = diamond; f.actor.items[2001] = wood;
  f.actor.dailyTask.complete[7] = 0;
  f.handlers.item_openbox = ({ itemId, number }) => {
    const id = Number(itemId), count = Number(number);
    f.actor.items[id] = (f.actor.items[id] ?? 0) - count;
    f.actor.dailyTask.complete[7] = (f.actor.dailyTask.complete[7] ?? 0) + count;
    return { success: true };
  };
}
for (const [diamond, wood, expected] of [
  [0, 20, [{ itemId: 2001, number: 10 }]],
  [1, 20, [{ itemId: 2005, number: 1 }, { itemId: 2001, number: 10 }]],
  [2, 20, [{ itemId: 2005, number: 1 }, { itemId: 2005, number: 1 }, { itemId: 2001, number: 10 }]],
  [5, 20, [{ itemId: 2005, number: 1 }, { itemId: 2005, number: 1 }, { itemId: 2005, number: 1 }]],
] as const) {
  test(`diamond priority uses bounded stock then one wooden batch (diamond=${diamond})`, async (t) => {
    const f = automationFixture(t, "2026-12-30T11:00:00+08:00");
    boxes(f, diamond, wood);
    await run(f, { "daily.preferDiamondChest": true });
    assert.deepEqual(f.actions.filter(a => a.command === "item_openbox").map(a => a.payload), expected);
    assert.ok((f.actor.dailyTask.complete[7] ?? 0) >= 3);
  });
}

test("diamond priority treats an omitted zero-stock entry as empty, not missing inventory", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00");
  boxes(f, 0, 20); delete f.actor.items[2005];
  await run(f, { "daily.preferDiamondChest": true });
  assert.deepEqual(f.actions.filter(a => a.command === "item_openbox").map(a => a.payload), [{ itemId: 2001, number: 10 }]);
});

test("diamond priority never spends after the daily goal is already complete", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00");
  boxes(f, 5, 20); f.actor.dailyTask.complete[7] = -1;
  await run(f, { "daily.preferDiamondChest": true });
  assert.ok(!f.actions.some(a => a.command === "item_openbox"));
});

test("diamond priority keeps an uncertain write reserved without replay", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00");
  boxes(f, 1, 20);
  f.handlers.item_openbox = () => { throw new GameFailure("指令超时"); };
  await assert.rejects(run(f, { "daily.preferDiamondChest": true }), /指令超时/);
  await run(f, { "daily.preferDiamondChest": true });
  assert.equal(f.actions.filter(a => a.command === "item_openbox").length, 1);
});

test("diamond priority reports partial progress when wooden stock cannot complete it", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00");
  boxes(f, 1, 5);
  assert.equal(await run(f, { "daily.preferDiamondChest": true }),
    "本轮部分失败 · 钻石箱不足，木箱不足10个或本轮已开过一批，日常目标未完成");
  assert.deepEqual(f.actions.filter(a => a.command === "item_openbox").map(a => a.payload), [{ itemId: 2005, number: 1 }]);
});

test("priority chest spending requires a real bag and agrees across inventory sources", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); boxes(f, 1, 20);
  f.handlers.role_getroleinfo = () => ({ role: { ...f.actor, items: undefined } });
  await assert.rejects(run(f, { "daily.preferDiamondChest": true }), { message: "Missing bag" });
  f.handlers.role_getroleinfo = () => ({ role: { ...f.actor, itemList: { 2005: 2, 2001: 20 } } });
  await assert.rejects(run(f, { "daily.preferDiamondChest": true }), { message: "Missing or conflicting daily inventory" });
  assert.ok(!f.actions.some(a => a.command === "item_openbox"));
});

test("priority chest spending stops when its main task switch is revoked", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); boxes(f, 1, 20);
  const options: AutomationOptions = { "daily.preferDiamondChest": true };
  let reads = 0;
  f.handlers.role_getroleinfo = () => {
    if (++reads > 1) f.settings({ "daily.openBoxes3": false });
    return { role: f.actor };
  };
  await assert.rejects(run(f, options), { message: "Chest plan changed" });
  assert.ok(!f.actions.some(a => a.command === "item_openbox"));
});

function arena(f: ReturnType<typeof automationFixture>, tickets = 2, freeKnown = false) {
  f.settings({ "daily.arena": true, "daily.arenaFormation": "1" });
  f.actor.items[1007] = tickets; f.actor.dailyTask.complete[13] = 0;
  f.actor.statistics["area:arena:last"] = 0;
  if (freeKnown) f.actor.statisticsTime["area:arena:last"] = Date.now() / 1000 - 86400;
  let count = 0;
  f.handlers.presetteam_getinfo = () => ({ presetTeamInfo: { useTeamId: 1 } });
  f.handlers.fight_startlevel = () => ({ version: 7 });
  f.handlers.arena_startarea = () => ({ areaArena: { phase: 1 } });
  f.handlers.arena_getareatarget = () => ({ roleList: [{ roleId: 8001 }] });
  f.handlers.fight_startareaarena = () => {
    count++;
    if (!freeKnown) f.actor.items[1007] = (f.actor.items[1007] ?? 0) - 1;
    f.actor.statistics["area:arena:last"] = count;
    f.actor.statisticsTime["area:arena:last"] = Date.now() / 1000;
    f.actor.dailyTask.complete[13] = 1;
    return { success: true, battleId: 9000 + count, targetId: 8001 };
  };
}

test("one-ticket daily policy handles incomplete free fields and stops after the goal", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); arena(f);
  await run(f, { "daily.arenaTicketFallback": 1 });
  assert.equal(f.actions.filter(a => a.command === "fight_startareaarena").length, 1);
  assert.equal(f.actor.items[1007], 1);
});

test("one-ticket daily policy prefers verified free attempts and never performs three extra fights", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); arena(f, 0, true);
  await run(f, { "daily.arenaTicketFallback": 1 });
  assert.equal(f.actions.filter(a => a.command === "fight_startareaarena").length, 1);
  assert.equal(f.actor.items[1007], 0);
});

test("verified free arena can use an omitted zero-ticket inventory entry", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); arena(f, 0, true);
  delete f.actor.items[1007];
  await run(f, { "daily.arenaTicketFallback": 1 });
  assert.equal(f.actions.filter(a => a.command === "fight_startareaarena").length, 1);
});

test("one-ticket daily policy cannot fight with unknown allowance and no ticket", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); arena(f, 0);
  await run(f, { "daily.arenaTicketFallback": 1 });
  assert.ok(!f.actions.some(a => a.command === "fight_startareaarena"));
});

test("one-ticket daily policy skips an already claimed daily goal", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); arena(f);
  f.actor.dailyTask.complete[13] = -1;
  await run(f, { "daily.arenaTicketFallback": 1 });
  assert.ok(!f.actions.some(a => a.command === "fight_startareaarena"));
});

test("one-ticket daily policy rejects a deduction above the approved cap", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); arena(f);
  f.handlers.fight_startareaarena = () => {
    f.actor.items[1007] = (f.actor.items[1007] ?? 0) - 2; f.actor.dailyTask.complete[13] = 1;
    return { success: true, battleId: 9001, targetId: 8001 };
  };
  await assert.rejects(run(f, { "daily.arenaTicketFallback": 1 }), /门票/);
  assert.equal(f.actions.filter(a => a.command === "fight_startareaarena").length, 1);
});

test("one-ticket daily policy does not accept a different role after combat", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); arena(f);
  f.handlers.fight_startareaarena = () => {
    f.actor.roleId = 8002; f.actor.dailyTask.complete[13] = 1;
    return { success: true, battleId: 9001, targetId: 8001 };
  };
  await assert.rejects(run(f, { "daily.arenaTicketFallback": 1 }), /身份/);
});

for (const [name, items] of [
  ["quantity aliases", { 2005: { num: 1, count: 0 }, 2001: 20 }],
  ["map identity", { 2005: { itemId: 2001, quantity: 1 }, 2001: 20 }],
  ["object identities", { 2005: { itemId: 2005, id: 2001, quantity: 1 }, 2001: 20 }],
  ["repeated identities", [{ itemId: 2005, quantity: 1 }, { itemId: 2005, quantity: 1 }, { itemId: 2001, quantity: 20 }]],
] as const) {
  test(`daily policy balances reject conflicting ${name}`, () => {
    assert.throws(() => readDailyPolicyBalances({ role: { diamond: 0, gold: 0, items } },
      ["diamond-chest", "wooden-chest"]));
  });
}

test("conflicting ticket aliases never authorize a battle", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); arena(f);
  f.handlers.role_getroleinfo = () => ({ role: { ...f.actor,
    items: { ...f.actor.items, 1007: { num: 1, quantity: 0 } },
  } });
  await assert.rejects(run(f, { "daily.arenaTicketFallback": 1 }));
  assert.ok(!f.actions.some(a => a.command === "fight_startareaarena"));
});

for (const diamond of [1, 3]) {
  test(`chest wait rechecks a completed daily goal before another spend (diamond=${diamond})`, async (t) => {
    const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); boxes(f, diamond, 20);
    await run(f, { "daily.preferDiamondChest": true }, async () => {
      // Another source finishes the task while this job voluntarily waits.
      // Neither of this strategy's remaining inventory balances changes.
      f.actor.dailyTask.complete[7] = 3;
    });
    assert.deepEqual(f.actions.filter(a => a.command === "item_openbox").map(a => a.payload),
      [{ itemId: 2005, number: 1 }]);
  });
}

for (const aliases of ["id-only", "equivalent-switch"] as const) {
  test(`daily arena accepts existing profile identity contract (${aliases})`, async (t) => {
    const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); arena(f);
    let reads = 0;
    f.handlers.role_getroleinfo = () => {
      if (aliases === "equivalent-switch" && ++reads === 1) return { role: f.actor };
      const { roleId, ...profile } = f.actor;
      return { role: { ...profile, id: roleId } };
    };
    await run(f, { "daily.arenaTicketFallback": 1 });
    assert.equal(f.actions.filter(a => a.command === "fight_startareaarena").length, 1);
    assert.equal(f.actor.items[1007], 1);
  });
}

test("daily arena profile identity aliases must agree before spending", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); arena(f);
  f.handlers.role_getroleinfo = () => ({ role: { ...f.actor, id: 8002 } });
  await assert.rejects(run(f, { "daily.arenaTicketFallback": 1 }));
  assert.ok(!f.actions.some(a => a.command === "fight_startareaarena"));
});

for (const options of [{}, { "daily.woodenChestBatchSize": 3 }] as const) {
  test(`all enabled roles use diamond priority without opt-in (${JSON.stringify(options)})`, async (t) => {
    const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); boxes(f, 1, 20);
    await run(f, options);
    assert.deepEqual(f.actions.filter(a => a.command === "item_openbox").map(a => a.payload),
      [{ itemId: 2005, number: 1 }, { itemId: 2001, number: 10 }]);
  });
}

test("all enabled roles use one-ticket daily arena without opt-in", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); arena(f);
  await run(f, {});
  assert.equal(f.actions.filter(a => a.command === "fight_startareaarena").length, 1);
  assert.equal(f.actor.items[1007], 1);
});

test("uniform daily policies never enable disabled main tasks", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); boxes(f, 3, 20); arena(f);
  f.settings({ "daily.openBoxes3": false, "daily.arena": false });
  await run(f, {});
  assert.ok(!f.actions.some(a => a.command === "item_openbox" || a.command === "fight_startareaarena"));
});

test("uniform chest shortage stores its actual incomplete reason instead of a generic message", async (t) => {
  const f = automationFixture(t, "2026-12-30T11:00:00+08:00"); boxes(f, 0, 5);
  f.db.insert(dailySnapshots).values({ roleId: f.role.id, day: "2026-12-30",
    progress: {}, updatedAt: new Date().toISOString(), verification: null }).run();
  assert.equal(await run(f, {}),
    "本轮部分失败 · 钻石箱不足，木箱不足10个或本轮已开过一批，日常目标未完成");
  const row = f.db.select().from(dailyOutcomes).get();
  assert.equal(row?.status, "failed");
  assert.equal(row?.detail, "钻石箱不足，木箱不足10个或本轮已开过一批，日常目标未完成");
});
