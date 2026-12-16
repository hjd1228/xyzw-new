import { z } from "zod";
import type { RoleSettingValues } from "@xyzw/contracts";
import type { Send } from "../modules/game/actions.js";
import { shanghaiDay } from "../modules/game/reports.js";

const gold = "dungeon.dreamBuyGoldItems";
const order = z.object({
  warOrderActivityInfo: z.record(z.string(), z.unknown()),
});
const rewards = z.object({
  evoTower: z.object({ orderPassReward: z.record(z.string(), z.unknown()) }),
});
export async function claimTowerPass(
  send: Send,
  settings: Settings,
  reserve: () => boolean,
) {
  const day = shanghaiDay();
  const date = day.slice(2).replaceAll("-", "");
  const data = z
    .record(z.string(), z.unknown())
    .parse(await send("activity_get"));
  const pass = order.parse(data.activity ?? data).warOrderActivityInfo["1003"];
  if (
    !pass ||
    !z.object({ purchased: z.boolean().optional() }).parse(pass).purchased
  )
    return;
  const read = async () =>
    rewards.parse(await send("evotower_getinfo")).evoTower.orderPassReward;
  if (Object.hasOwn(await read(), date)) return;
  const current = settings();
  if (
    !current["dungeon.weirdTowerEnable"] ||
    !current["dungeon.weirdTowerPass"] ||
    day !== shanghaiDay() ||
    !reserve()
  )
    return;
  await send("evotower_claimorderpassdailyreward");
  if (!Object.hasOwn(await read(), date))
    throw new Error("Tower pass claim unconfirmed");
}
const stock = {
  1: [
    "dungeon.dream.j.stone",
    "dungeon.dream.j.iron",
    "dungeon.dream.j.woodBox",
    "dungeon.dream.j.bronzeBox",
    "dungeon.dream.j.rod",
    gold,
    gold,
  ],
  2: [
    "dungeon.dream.m.nightmare",
    "dungeon.dream.m.stone",
    "dungeon.dream.m.iron",
    "dungeon.dream.m.goldBox",
    "dungeon.dream.m.goldRod",
    "dungeon.dream.m.recruit",
    gold,
    gold,
  ],
  3: [
    "dungeon.dream.s.nightmare",
    "dungeon.dream.s.platBox",
    "dungeon.dream.s.goldRod",
    "dungeon.dream.s.recruit",
    "dungeon.dream.s.redShard",
    gold,
    gold,
    gold,
  ],
} as const satisfies Record<number, readonly (keyof RoleSettingValues)[]>;
export const dreamOptions = new Set(Object.values(stock).flat());
const shop = z.object({
  role: z.object({
    levelId: z.int().nonnegative(),
    dungeon: z
      .object({
        merchant: z.record(z.string(), z.array(z.int().min(0).max(7)).max(32)),
      })
      .optional(),
  }),
});
type Settings = () => RoleSettingValues;
export async function buyDreamItems(
  send: Send,
  settings: Settings,
  reserve: () => boolean,
) {
  const day = shanghaiDay();
  if (![0, 1, 3, 4].includes(new Date(day).getUTCDay())) return;
  const active = () =>
    settings()["dungeon.dreamEnable"] && shanghaiDay() === day;
  if (!active() || ![...dreamOptions].some((k) => settings()[k])) return;
  const read = async () => shop.parse(await send("role_getroleinfo")).role;
  let role = await read();
  if (role.levelId < 4000 || !role.dungeon) return;
  let reserved = false;
  for (const id of [1, 2, 3] as const) {
    const initial = role.dungeon?.merchant[id] ?? [];
    for (let pos = initial.length - 1; pos >= 0; pos--) {
      const index = initial[pos]!;
      const key = stock[id][index];
      if (!key || !settings()[key]) continue;
      if (!active()) return;
      const items = role.dungeon?.merchant[id];
      if (items?.[pos] !== index) throw new Error("Merchant stock changed");
      if (!reserved) {
        if (!reserve()) return;
        reserved = true;
      }
      await send("dungeon_buymerchant", { id, index, pos });
      role = await read();
      const after = role.dungeon?.merchant[id];
      const expected = items.filter((_, i) => i !== pos);
      if (
        !after ||
        after.length !== expected.length ||
        after.some((item, i) => item !== expected[i])
      )
        throw new Error("Merchant purchase not confirmed");
    }
  }
}

const tower = z.object({
  evoTower: z.object({
    towerId: z.int().nonnegative(),
    energy: z.int().nonnegative().optional(),
    rewardTowerId: z.int().nonnegative().optional(),
  }),
});
type Formation = (
  send: Send,
  slot: string,
  work: () => Promise<unknown>,
) => Promise<unknown>;
export async function weirdTower(
  send: Send,
  settings: Settings,
  formation: Formation,
) {
  const day = shanghaiDay();
  const active = () =>
    settings()["dungeon.weirdTowerEnable"] && shanghaiDay() === day;
  if (!active()) return;
  const read = async () => tower.parse(await send("evotower_getinfo")).evoTower;
  let current = await read();
  const collect = async () => {
    if (!active() || !settings()["dungeon.weirdTowerBox"]) return;
    const cleared = Math.floor(current.towerId / 10);
    const claimed = current.rewardTowerId;
    if (claimed === undefined || claimed >= cleared) return;
    await send("evotower_claimreward");
    current = await read();
    if ((current.rewardTowerId ?? 0) <= claimed)
      throw new Error("Tower reward not confirmed");
  };
  await collect();
  const slot = settings()["dungeon.weirdTowerFormation"];
  const canClimb = () =>
    active() &&
    settings()["dungeon.weirdTowerClimb"] &&
    settings()["dungeon.weirdTowerFormation"] === slot &&
    (current.energy ?? 0) > 0;
  if (!canClimb()) return;
  await formation(send, slot, async () => {
    for (let n = 0; n < 100 && canClimb(); n++) {
      const before = current;
      await send("evotower_readyfight");
      if (!canClimb()) return;
      await send("evotower_fight", { battleNum: 1, winNum: 1 });
      current = await read();
      if (before.energy === undefined || current.energy !== before.energy - 1)
        throw new Error("Tower energy not confirmed");
      if (current.towerId === before.towerId) return;
      if (current.towerId !== before.towerId + 1)
        throw new Error("Tower progress not confirmed");
      await collect();
    }
  });
}
