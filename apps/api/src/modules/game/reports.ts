import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import * as c from "@xyzw/contracts";
import {
  campTargets,
  parseMatch,
  parseDuel,
  parseSalt,
  parseSaltPair,
  parseClubAnnouncement,
  parseBattlefield,
  parsePeachPair,
  parsePeach,
} from "@xyzw/protocol";
import type { Db } from "../../db/client.js";
import { reports } from "../../db/schema/game.js";
import { guessAlliance, saltPills } from "./warRules.js";
import { iso } from "../../plugins/auth.js";
import { ApiError, conflict } from "../../plugins/errorHandler.js";
import type { Send } from "./actions.js";
import type { EnterBattlefield } from "@xyzw/shared";

function stableId(parts: unknown[]) {
  const raw = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  return [
    raw.slice(0, 8),
    raw.slice(8, 12),
    "4" + raw.slice(13, 16),
    "8" + raw.slice(17, 20),
    raw.slice(20, 32),
  ].join("-");
}
export const shanghaiDay = (now = Date.now()) =>
  iso(now + 8 * 3600000).slice(0, 10);
export function recentDay(weekday: 0 | 6, now = Date.now()) {
  const today = Date.parse(shanghaiDay(now));
  return iso(
    today - ((new Date(today).getUTCDay() + 7 - weekday) % 7) * 86400000,
  ).slice(0, 10);
}
const object = z.record(z.string(), z.unknown());
const entries = z
  .union([
    z.array(object),
    z.record(z.string(), object).transform(Object.values),
  ])
  .pipe(z.array(object).max(1000));
const matchFields = c.MatchReportSchema.omit({
  duel: true,
  id: true,
  roleId: true,
  mode: true,
});
type Target = ReturnType<typeof campTargets>[number];

function matches(
  roleId: string,
  mode: c.Report["mode"],
  data: unknown,
  target?: Target,
) {
  const body = object.parse(data);
  const list = entries.parse(
    body.list ??
      body.records ??
      body.battleRecords ??
      body.recordList ??
      (body.battleData || body.result ? [body] : undefined),
  );
  return list.map((entry) => {
    const parsed = entry.foughtAt
      ? { source: null, fields: matchFields.parse(entry) }
      : parseMatch(entry, iso(), target);
    const fields = matchFields.parse(parsed.fields);
    const id = stableId([
      roleId,
      mode,
      parsed.source === null
        ? fields
        : [target?.targetId, parsed.source, fields.foughtAt],
    ]);
    return c.MatchReportSchema.parse({ id, roleId, mode, ...fields });
  });
}
function store(db: Db, rows: c.Report[]) {
  const ids = new Set<string>();
  db.transaction(() => {
    for (const report of rows) {
      const { id, roleId } = report;
      const foughtAt =
        "date" in report
          ? iso(Date.parse(report.date + "T00:00:00+08:00"))
          : report.foughtAt;
      db.insert(reports)
        .values({ id, roleId, foughtAt, report, mode: report.mode })
        .onConflictDoUpdate({
          target: reports.id,
          set: { foughtAt, report, mode: report.mode },
        })
        .run();
      ids.add(id);
    }
  });
  return { count: ids.size, reportId: ids.values().next().value };
}
export function storeDuel(
  db: Db,
  roleId: string,
  targetId: number,
  data: unknown,
) {
  const fields = parseDuel(data, targetId, iso());
  const report = c.MatchReportSchema.parse({
    ...fields,
    id: randomUUID(),
    roleId,
    mode: "duel",
  });
  return store(db, [report]);
}
export function storeMatches(
  db: Db,
  roleId: string,
  mode: c.Report["mode"],
  data: unknown,
) {
  return store(db, matches(roleId, mode, data));
}
async function battlefield(send: Send, date: string) {
  const data = await send("legion_getbattlefieldid", {
    date: date.replaceAll("-", "/"),
  });
  return z.object({ battleFieldId: z.string().max(128).nullish() }).parse(data)
    .battleFieldId;
}
export async function saltMap(send: Send, enter: EnterBattlefield) {
  const { info } = z
    .object({
      info: z
        .object({
          sid: z
            .union([
              z.int().positive(),
              z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
            ])
            .transform(String),
          battlefieldId: z.string().min(1).max(128),
        })
        .nullish(),
    })
    .parse(await send("legion_getbattlefield"));
  if (!info) return { saltMap: null };
  await enter(info);
  const snapshot = await send("war_getbattlefieldinfo", {
    battlefieldId: info.battlefieldId,
  });
  const { buildings, clubs } = parseBattlefield(snapshot);
  return {
    saltMap: c.SaltMapSchema.parse({
      buildings,
      clubs: clubs.map(({ announcement, ...club }) => ({
        ...club,
        alliance: guessAlliance(announcement),
      })),
    }),
  };
}
export async function liveSalt(send: Send) {
  const battlefieldId = await battlefield(send, shanghaiDay());
  if (!battlefieldId) return { standings: [] };
  const { list } = z
    .object({
      list: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(100),
            score: z.int().nonnegative(),
            id: z
              .union([z.int().positive(), z.bigint().positive(), z.string()])
              .transform(String)
              .pipe(z.string().regex(/^[1-9]\d{0,31}$/))
              .optional()
              .catch(undefined),
            level: z.int().nonnegative().optional(),
            serverId: z
              .union([z.int().nonnegative(), z.string().regex(/^\d{1,32}$/)])
              .transform(String)
              .optional(),
          }),
        )
        .max(500),
    })
    .parse(await send("legion_getlegionwarscore", { battlefieldId }));
  return {
    standings: list
      .sort((a, b) => b.score - a.score)
      .map(({ id, ...row }) => ({ ...row, clubId: id })),
  };
}
async function clubInfo(send: Send, legionId: string) {
  try {
    return parseClubAnnouncement(
      await send("legion_getinfobyid", { legionId }),
      legionId,
    );
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return null;
  }
}
export async function liveAlliances(
  send: Send,
  roleId: string,
  { clubIds }: c.SaltAlliancesRequest,
) {
  const date = shanghaiDay();
  const { standings } = await liveSalt(send);
  const selected = clubIds.map((clubId) => {
    const rows = standings.filter((r) => r.clubId === clubId);
    if (rows.length !== 1 || !rows[0]) throw conflict();
    return { clubId, name: rows[0].name };
  });
  const items: c.SaltAlliances["items"] = [];
  for (const club of selected) {
    if (shanghaiDay() !== date) throw conflict();
    const info = await clubInfo(send, club.clubId);
    const announcement = info?.announcement ?? null;
    items.push({
      ...club,
      announcement,
      alliance: guessAlliance(announcement),
    });
  }
  if (shanghaiDay() !== date) throw conflict();
  return { roleId, date, checkedAt: iso(), items };
}
async function saltOpponent(
  send: Send,
  date: string,
  own: ReturnType<typeof parseSalt>,
) {
  if (!own.members.some((member) => member.id)) return null;
  try {
    const bfId = await battlefield(send, date);
    if (!bfId) return null;
    return parseSaltPair(await send("legionwar_getkillrecord", { bfId }), own);
  } catch (error) {
    // Older servers may only provide the original single-club report.
    if (error instanceof ApiError && error.statusCode === 409) throw error;
    return null;
  }
}
type War = z.infer<typeof c.WarReportSchema>;
async function enrichClub(
  send: Send,
  side: War["own"],
  date: string,
  salt: boolean,
  includeAnnouncements: boolean,
) {
  if (salt) {
    for (const member of side.members)
      member.pills = saltPills(date, member.deaths);
    if (side.members.length && side.members.every((m) => m.pills !== undefined))
      side.pills = side.members.reduce((sum, m) => sum + m.pills!, 0);
  }
  side.announcement = null;
  if (includeAnnouncements && side.id) {
    const info = await clubInfo(send, side.id);
    side.name = side.name ?? info?.name ?? null;
    side.announcement = info?.announcement ?? null;
  }
  side.alliance = guessAlliance(side.announcement);
}
export async function syncWar(
  db: Db,
  roleId: string,
  send: Send,
  mode: "club_war" | "peach",
  date = recentDay(mode === "club_war" ? 6 : 0),
  includeAnnouncements = false,
) {
  const id = stableId([roleId, mode, date]);
  let sides: Pick<War, "own" | "opponent" | "outcome">;
  if (mode === "club_war") {
    const data = object.parse(
      await send("legionwar_getdetails", { date: date.replaceAll("-", "/") }),
    );
    if (!Object.hasOwn(data, "roleDetailsList"))
      return storeMatches(db, roleId, mode, data);
    const own = parseSalt(data);
    if (!own.memberCount) return { count: 0 };
    const pair = await saltOpponent(send, date, own);
    sides = {
      own: { ...own, id: pair?.ownId ?? null },
      opponent: pair?.opponent ?? null,
    };
  } else {
    const day = date.slice(2).replaceAll("-", "");
    const pair = parsePeachPair(
      await send("legion_getpayloadtask"),
      await send("legion_getpayloadrecord"),
      day,
    );
    if (!pair) return { count: 0 };
    sides = parsePeach(
      await send("legion_getpayloadkillrecord", { date: day }),
      pair,
    );
    if (!sides.own.memberCount) return { count: 0 };
  }
  for (const side of [sides.own, sides.opponent])
    if (side)
      await enrichClub(
        send,
        side,
        date,
        mode === "club_war",
        includeAnnouncements,
      );
  const prev = db
    .select({ report: reports.report })
    .from(reports)
    .where(eq(reports.id, id))
    .get()?.report;
  const updatedAt = iso(
    Math.max(
      Date.now(),
      prev && "updatedAt" in prev ? Date.parse(prev.updatedAt) + 1 : 0,
    ),
  );
  return store(db, [
    c.WarReportSchema.parse({
      id,
      roleId,
      mode,
      date,
      kind: "standings",
      updatedAt,
      counterSource: "explicit",
      ...sides,
    }),
  ]);
}
export async function syncCamp(
  db: Db,
  roleId: string,
  send: Send,
  info?: unknown,
) {
  const targets = campTargets(info ?? (await send("club_getinfo")));
  const rows: c.Report[] = [];
  for (const target of targets) {
    const { targetId, targetIsMirror } = target;
    const response = await send("club_getdefenserecord", {
      targetId,
      targetIsMirror,
    });
    rows.push(...matches(roleId, "camp", response, target));
    if (rows.length > 5000) throw new Error("Too many camp records");
  }
  return store(db, rows);
}
