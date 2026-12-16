import { z } from "zod";
import {
  CAMP_DAILY_LIMIT,
  CAMP_ROUND_LIMIT,
  type CampPreview,
  type CampStrategyRecord,
  type RoleSettingValues,
} from "@xyzw/contracts";
import { parseCampPreview } from "@xyzw/protocol";
import { iso } from "../plugins/auth.js";
import { ApiError } from "../plugins/errorHandler.js";
import type { Send } from "../modules/game/actions.js";
import { shanghaiDay } from "../modules/game/reports.js";
import { campWindow, runStrategy } from "./campStrategy.js";

const uint = z.int().nonnegative();
const defender = z.object({
  roleId: uint.positive(),
  defeated: z.boolean().default(false),
  challengeCnt: uint.default(0),
  failCnt: uint.default(0),
});
const camp = z.object({
  siege: z.object({
    attackMap: z.record(z.string(), z.object({ attackCnt: uint })),
  }),
  club: z.object({
    oppoMap: z.record(
      z.string(),
      z.object({
        defenders: z.record(z.string().regex(/^\d+$/), defender).optional(),
      }),
    ),
  }),
});
const progress = z.object({
  taskProgress: z.record(z.string(), uint),
  taskClaimedMap: z.record(z.string(), z.unknown()),
});
const hero = z.union([
  uint,
  z.object({ heroId: uint }),
  z.object({ id: uint }),
]);
function excluded(
  target: Pick<z.infer<typeof defender>, "roleId" | "defeated">,
  visited: ReadonlySet<number>,
) {
  if (target.defeated) return "defeated";
  if (visited.has(target.roleId)) return "duplicate";
  return null;
}

export async function previewCamp(
  roleId: string,
  reserveCount: number,
  readInfo: () => Promise<unknown>,
): Promise<CampPreview> {
  const start = Date.now();
  const weekday = campWindow(start);
  const result: CampPreview = {
    roleId,
    reserveCount,
    windowSource: "estimated",
    date: shanghaiDay(start),
    checkedAt: iso(start),
    used: null,
    remaining: null,
    plannedCount: 0,
    targets: [],
    status: "outside_window",
  };
  if (weekday === null) return result;
  const info = await readInfo();
  const now = Date.now();
  result.checkedAt = iso(now);
  if (shanghaiDay(now) !== result.date || campWindow(now) !== weekday)
    return { ...result, status: "stale" };
  const day = result.date.slice(2).replaceAll("-", "");
  let snapshot: ReturnType<typeof parseCampPreview>;
  try {
    snapshot = parseCampPreview(info, day, weekday);
  } catch (error) {
    if (!(error instanceof z.ZodError)) throw error;
    throw new ApiError(502, "PROTOCOL_ERROR", "营地预览数据格式异常");
  }
  const { used, stale, targets } = snapshot;
  if (stale) return { ...result, status: "stale" };
  if (used === null) return { ...result, status: "incomplete" };
  const remaining = Math.max(0, CAMP_DAILY_LIMIT - used);
  result.used = used;
  result.remaining = remaining;
  const budget = Math.max(0, remaining - reserveCount);
  const seen = new Set<number>();
  for (const target of targets ?? []) {
    let reason: CampPreview["targets"][number]["reason"] =
      excluded(target, seen) ?? "candidate";
    if (reason === "candidate" && result.plannedCount >= budget)
      reason = remaining <= result.plannedCount ? "exhausted" : "reserved";
    if (reason === "candidate" && result.plannedCount >= CAMP_ROUND_LIMIT)
      reason = "limit";
    if (reason === "candidate") {
      seen.add(target.roleId);
      result.plannedCount++;
    }
    result.targets.push({
      nodeId: target.nodeId,
      targetId: target.roleId,
      reason,
    });
  }
  if (remaining === 0) result.status = "exhausted";
  else if (budget === 0) result.status = "reserved";
  else if (!targets) result.status = "incomplete";
  else result.status = result.plannedCount ? "ready" : "no_target";
  return result;
}

async function formation(send: Send, slot: string) {
  const teams = z
    .object({
      presetTeamInfo: z.object({
        presetTeamInfo: z.record(z.string(), z.unknown()),
      }),
    })
    .parse(await send("presetteam_getinfo")).presetTeamInfo.presetTeamInfo;
  const { teamInfo } = z
    .object({ teamInfo: z.record(z.string().regex(/^[0-4]$/), hero) })
    .parse(teams[slot]);
  const battleTeam: Record<string, number> = {};
  for (const [pos, item] of Object.entries(teamInfo)) {
    const id =
      typeof item === "number"
        ? item
        : "heroId" in item
          ? item.heroId
          : item.id;
    if (id) battleTeam[pos] = id;
  }
  if (!Object.keys(battleTeam).length) throw new Error("Empty camp formation");
  const { role } = z
    .object({ role: z.object({ lordWeaponId: uint.default(0) }) })
    .parse(await send("role_getroleinfo"));
  return { battleTeam, petUId: "", lordWeaponId: role.lordWeaponId };
}
export async function runCamp(
  send: Send,
  settings: () => RoleSettingValues,
  readStrategy?: () => CampStrategyRecord,
  log: (message: string) => void = () => {},
) {
  const start = Date.now(),
    initial = readStrategy?.();
  const date = shanghaiDay(start),
    day = date.slice(2).replaceAll("-", "");
  let info = await send("club_getinfo");
  const formationId = settings()["club.campFormation"];
  const unchanged = () =>
    !initial || readStrategy?.().updatedAt === initial.updatedAt;
  if (settings()["club.campAutoChallenge"] && initial?.strategy.enabled) {
    info = await runStrategy({
      roleId: initial.roleId,
      strategy: initial.strategy,
      info,
      start,
      send,
      log,
      active: () => {
        const value = settings();
        return (
          unchanged() &&
          value["club.campAutoChallenge"] &&
          value["club.campFormation"] === formationId
        );
      },
      formation: () => formation(send, formationId),
    });
  } else if (settings()["club.campAutoChallenge"] && unchanged()) {
    const used = (state: z.infer<typeof camp>) =>
      state.siege.attackMap[day]?.attackCnt ?? 0;
    const visited = new Set<number>();
    let team: Awaited<ReturnType<typeof formation>> | undefined;
    for (let i = 0; i < CAMP_ROUND_LIMIT; i++) {
      const state = camp.parse(info);
      if (
        used(state) >= CAMP_DAILY_LIMIT ||
        !settings()["club.campAutoChallenge"]
      )
        break;
      const target = Object.values(state.club.oppoMap)
        .flatMap((o) => Object.entries(o.defenders ?? {}))
        .find(([, d]) => !excluded(d, visited));
      if (!target) break;
      const [node, d] = target;
      team ??= await formation(send, formationId);
      await send("club_gettargetteam", { targetId: d.roleId });
      const v = settings();
      if (
        !unchanged() ||
        !v["club.campAutoChallenge"] ||
        v["club.campFormation"] !== formationId ||
        shanghaiDay() !== date
      )
        break;
      await send("club_attack", {
        nodeId: Number(node),
        targetId: d.roleId,
        challengeCnt: d.challengeCnt,
        failCnt: d.failCnt,
        useItem: false,
        teamSetParams: team,
      });
      visited.add(d.roleId);
      info = await send("club_getinfo");
      if (used(camp.parse(info)) <= used(state))
        throw new Error("Camp progress did not increase");
    }
  }
  if (settings()["club.campClaimTasks"]) {
    const { role } = z
      .object({ role: z.object({ siege: progress.optional() }) })
      .parse(await send("role_getroleinfo"));
    const { taskProgress, taskClaimedMap } =
      role.siege ?? z.object({ siege: progress }).parse(info).siege;
    for (const confId of [1, 2, 3, 4]) {
      if (!settings()["club.campClaimTasks"] || shanghaiDay() !== date) break;
      if (
        (taskProgress[confId] ?? 0) >= (confId === 4 ? 3 : 1) &&
        !Object.hasOwn(taskClaimedMap, confId)
      )
        await send("club_taskclaim", { confId });
    }
  }
  return info;
}
