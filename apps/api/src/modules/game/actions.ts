import { z } from "zod";
import {
  storeDuel,
  storeMatches,
  syncWar,
  syncCamp,
  liveSalt,
} from "./reports.js";
import {
  challengeTower,
  consumption,
  dream,
  hangup,
  jar,
  points,
  greatRoute,
} from "./helpers.js";
import { setTimeout as delay } from "node:timers/promises";
import * as c from "@xyzw/contracts";
import {
  parseClubRoster,
  parseOpponent,
  type CommandName,
} from "@xyzw/protocol";
import type { Db } from "../../db/client.js";
import { iso } from "../../plugins/auth.js";
import { monthlyStatus, fillMonthly, arena, filteredArena } from "./monthly.js";
import { pushLineupSession, PushStopped } from "./pushLineups.js";
import { recruitWeek } from "./recruitWeek.js";

export type Send = (
  command: CommandName,
  payload?: Record<string, unknown>,
) => Promise<unknown>;
const object = z.record(z.string(), z.unknown());
const number = z.int().nonnegative();
export async function apexProgress(send: Send) {
  const response = z
    .object({
      apexRoleInfo: z.object({
        guessMap: z
          .record(
            z.string().regex(/^\d+$/),
            z.array(z.union([z.string().max(128), number])).max(1024),
          )
          .default({}),
      }),
    })
    .parse(await send("apex_getroleinfo"));
  const rounds = Object.entries(response.apexRoleInfo.guessMap).map(
    ([key, ids]) => ({
      scheduleId: number.parse(Number(key)),
      picks: new Set(ids.map(String)).size,
    }),
  );
  return c.ActionResponseSchema.shape.apex.unwrap().parse({ rounds });
}
const list = z.union([
  z.array(object),
  z.record(z.string(), object).transform((v) => Object.values(v)),
]);
export const gameDate = () =>
  iso(Date.now() + 28800000)
    .slice(0, 10)
    .replaceAll("-", "/");
export async function push(
  send: Send,
  log: (message: string, category: c.PushLogCategory) => void,
  signal: AbortSignal,
  recordLevel: (level: number) => void,
  readLineups: () => c.PushLineupRecord,
) {
  const session = pushLineupSession(send, readLineups, (message) =>
    log(message, "lineup"),
  );
  const start = async () => {
    const data = object.parse(await send("fight_startlevel"));
    return number
      .positive()
      .parse(
        data.battleData ? object.parse(data.battleData).version : data.version,
      );
  };
  const calcTime = async () => {
    const data = object.parse(await send("fight_calcleveltime"));
    return {
      data,
      seconds: z
        .int()
        .min(1)
        .max(600)
        .parse(data.battleTime ?? data.time),
      level: number.parse(data.currLevel ?? data.levelId),
    };
  };
  let battleVersion = await start();
  let previous: number | undefined;
  for (let i = 0; i < 100; i++) {
    session.checkVersion();
    let calc = await calcTime();
    const { level } = calc;
    if (session.enabled && previous !== undefined && level <= previous)
      throw new PushStopped("关卡进度未确认，已停止推图");
    recordLevel(level);
    const plan = session.enabled ? await session.prepare(calc.data) : undefined;
    if (plan?.changed) {
      battleVersion = await start();
      calc = await calcTime();
      plan.verifyStage(calc.data);
    }
    log(`挑战第 ${level} 关，等待 ${calc.seconds} 秒`, "progress");
    await delay(calc.seconds * 1000, undefined, { signal });
    session.checkVersion();
    await plan?.verify();
    session.checkVersion();
    signal.throwIfAborted();
    const fight = object.parse(await send("fight_level", { battleVersion }));
    const won = z.boolean().parse(fight.success ?? fight.isWin);
    if (won) log(`通过第 ${level} 关`, "result");
    const restored = await plan?.restore();
    if (!won) return `第 ${level} 关挑战未通过`;
    previous = level;
    const next = fight.currLevel ?? fight.nextLevel ?? fight.levelId;
    if (next !== undefined) recordLevel(number.parse(next));
    if (restored && i < 99) {
      session.checkVersion();
      battleVersion = await start();
    }
  }
}
export function consumeResourceGroup(
  send: Send,
  input: Exclude<c.ResourceAction, { actionId: "monthly.fill" }>,
  n: number,
) {
  if (input.actionId === "chest")
    return send("item_openbox", { itemId: input.itemId, number: n });
  if (input.actionId === "fish")
    return send("artifact_lottery", {
      type: input.type,
      newFree: true,
      lotteryNumber: n,
    });
  return send("hero_recruit", { recruitType: 1, recruitNumber: n });
}

export async function action(
  db: Db,
  roleId: string,
  input: c.RoleAction,
  send: Send,
) {
  const actionId = input.actionId;
  switch (input.actionId) {
    case "salt.live":
      return liveSalt(send);
    case "rank.greatRoute":
      return greatRoute(send);
    case "recruit.week":
      return recruitWeek(send);
    case "recruit.claim":
      return recruitWeek(send, input);
    case "hangup.status":
    case "hangup.extend":
    case "hangup.claim":
      return hangup(send, input.actionId);
    case "jar.status":
    case "jar.reset":
      return jar(send, input.actionId === "jar.reset");
    case "chest.points":
    case "chest.claim":
      return points(send, input.actionId === "chest.claim");
    case "consumption":
      return consumption(send);
    case "tower.challenge":
    case "boss.challenge":
      return challengeTower(send, input.actionId === "boss.challenge");
    case "dream.challenge":
      return dream(send, input.heroId);
    case "monthly":
      return monthlyStatus(send);
    case "monthly.fill":
      return fillMonthly(send, input);
    case "chest":
    case "fish":
    case "recruit":
    case "arena": {
      for (let left = input.count; left > 0; ) {
        const n = Math.min(left, input.actionId === "arena" ? 1 : 10);
        if (input.actionId !== "arena")
          await consumeResourceGroup(send, input, n);
        else if (input.avoid) {
          if (!(await filteredArena(send, input.avoid)))
            return {
              count: input.count - left,
              arenaStopped: "no_eligible_target" as const,
            };
        } else await arena(send);
        left -= n;
      }
      return { count: input.count };
    }
    case "level":
    case "tower": {
      const body = object.parse(
        await send(
          actionId === "level" ? "role_getroleinfo" : "evotower_getinfo",
        ),
      );
      const v = object.parse(body.role ?? body.evoTower ?? body);
      if (actionId === "tower" && v.towerId !== undefined) {
        const towerId = number.parse(v.towerId);
        return {
          level: towerId,
          tower: {
            towerId,
            chapter: Math.floor(towerId / 10) + 1,
            floor: (towerId % 10) + 1,
          },
        };
      }
      return {
        level: number.parse(v.currLevel ?? v.levelId ?? v.level ?? v.floor),
      };
    }
    case "duel":
      return storeDuel(
        db,
        roleId,
        input.targetId,
        await send("fight_startpvp", { targetId: input.targetId }),
      );
    case "salt":
      return syncWar(
        db,
        roleId,
        send,
        "club_war",
        input.date,
        input.includeAnnouncements,
      );
    case "peach":
      return syncWar(
        db,
        roleId,
        send,
        "peach",
        input.date,
        input.includeAnnouncements,
      );
    case "camp":
      return syncCamp(db, roleId, send);
    case "arena.records":
      return storeMatches(
        db,
        roleId,
        "arena",
        await send("arena_getbattlerecord"),
      );
    case "apex":
      return { apex: await apexProgress(send) };
    case "club": {
      const roster = parseClubRoster(await send("legion_getinfo"));
      return {
        items: roster.items.map(({ playerId, name, power, serverId }) => ({
          id: z.int().positive().parse(Number(playerId)),
          name: name ?? "ID " + playerId,
          power: power ?? undefined,
          server: serverId ?? undefined,
        })),
      };
    }
    case "opponent": {
      const { targetId } = input;
      const { heroes, verified } = parseOpponent(
        await send("role_gettargetteam", { targetId }),
        targetId,
      );
      return { heroes, opponentTarget: { roleId, targetId, verified } };
    }
    case "friends":
    case "rank": {
      const res = object.parse(
        input.actionId === "friends"
          ? await send("friend_batch", { listType: 0 })
          : await send("rank_getserverrank"),
      );
      const rows = list.parse(
        res.friendList ??
          res.rankList ??
          res.list ?? [res.role ?? res.info ?? res],
      );
      if (actionId === "rank")
        rows.sort(
          (a, b) =>
            (number.optional().parse(a.rank) ?? Infinity) -
            (number.optional().parse(b.rank) ?? Infinity),
        );
      return {
        items: rows.slice(0, 500).map((row) => ({
          id: number.parse(row.roleId ?? row.id),
          rank: number.optional().parse(row.rank),
          score: z.int().optional().parse(row.score),
          name: z
            .string()
            .max(100)
            .parse(row.name ?? row.roleName),
          power: z
            .union([number, z.string().max(40)])
            .transform(String)
            .optional()
            .parse(row.power),
          server: z
            .union([number, z.string().max(64)])
            .transform(String)
            .optional()
            .parse(row.server ?? row.serverId),
        })),
      };
    }
    default:
      throw new Error("Unsupported action");
  }
}
