import { z } from "zod";
import { formation } from "../modules/game/formation.js";
import { gameDate, type Send } from "../modules/game/actions.js";
import type { Settings } from "./shops.js";
const tower = z.object({
  actId: z.int().positive(),
  todayUseTickCnt: z.int().min(0).max(11),
  useTickCnt: z.int().min(0).max(60),
  levelRewardMap: z
    .record(z.string(), z.union([z.boolean(), z.int().nonnegative()]))
    .nullish()
    .transform((v) => v ?? {}),
  towerData: z.record(z.string(), z.object({ fighting: z.boolean() })),
});
const info = z.union([
  tower,
  z.object({ towerData: tower }).transform((t) => t.towerData),
]);
const result = z.object({
  battleData: z.object({
    result: z.object({
      accept: z.object({ ext: z.object({ curHP: z.number().nonnegative() }) }),
    }),
  }),
});
export async function runSkin(
  send: Send,
  settings: Settings,
  reserve: () => boolean,
) {
  const day = gameDate(),
    now = new Date(Date.now() + 28800000);
  const offset = (now.getUTCDay() + 2) % 7;
  if (offset === 0 && now.getUTCHours() < 12) return;
  now.setUTCDate(now.getUTCDate() - offset);
  const actId = Number(
    now.toISOString().slice(2, 10).replaceAll("-", "") + "1",
  );
  const slot = settings()["event.skinFormation"];
  const active = () =>
    settings()["event.skinEnable"] &&
    slot === settings()["event.skinFormation"] &&
    day === gameDate();
  const read = async () => {
    const t = info.parse(await send("towers_getinfo", { actId }));
    if (t.actId !== actId) throw new Error("Skin event changed");
    return t;
  };
  let current = await read();
  const targets = offset === 6 ? [1, 2, 3, 4, 5, 6] : [offset + 1];
  const cleared = (id: number) => Boolean(current.levelRewardMap[id]);
  const towerType = targets.find((n) => !cleared(n * 1000 + 8));
  if (!towerType || Object.values(current.towerData).some((t) => t.fighting))
    return;
  const canStart = () => {
    const free = current.todayUseTickCnt === 0;
    const left = free
      ? 1
      : Math.min(60 - current.useTickCnt, 11 - current.todayUseTickCnt);
    const v = settings();
    return (
      active() &&
      (free || v["event.skinUseItems"]) &&
      left > Number(v["event.skinKeepTimes"])
    );
  };
  if (!canStart()) return;
  await formation(send, slot, async () => {
    if (!canStart() || !reserve()) return;
    const before = current.todayUseTickCnt;
    await send("towers_start", { actId, towerType });
    current = await read();
    if (
      current.todayUseTickCnt !== before + 1 ||
      !current.towerData[towerType]?.fighting
    )
      throw new Error("Skin start not confirmed");
    for (let level = 1; level <= 8 && active(); level++) {
      const id = towerType * 1000 + level;
      if (cleared(id)) continue;
      if (!current.towerData[towerType]?.fighting) return;
      const fight = result.parse(
        await send("towers_fight", { actId, towerType }),
      );
      if (fight.battleData.result.accept.ext.curHP !== 0) return;
      current = await read();
      if (!cleared(id)) throw new Error("Skin level not confirmed");
    }
  });
}
