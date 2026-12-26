import { z } from "zod";
import {
  boundedRows,
  gameCount,
  gameId,
  gamePower,
  gameText,
  readField,
  sameValue,
} from "./queryFields.js";

const contact = z.object({
  roleId: gameId.nullish(),
  id: gameId.nullish(),
  name: gameText,
  nickname: gameText,
  roleName: gameText,
  serverId: gameId.nullish(),
  serverViewId: gameId.nullish(),
  power: gamePower.nullish(),
  isOnline: z.boolean().nullish(),
  level: gameCount.nullish(),
  lord: z.object({ level: gameCount.nullish() }).nullish(),
  headImg: z.string().max(1024).nullish(),
  headUrl: z.string().max(1024).nullish(),
  avatar: z.string().max(1024).nullish(),
  avatarUrl: z.string().max(1024).nullish(),
  roleInfo: z.object({ headImg: z.string().max(1024).nullish() }).nullish(),
});

export function parseContacts(data: unknown, source: "friends" | "following") {
  const raw = readField(data, [source === "friends" ? "friendList" : "follows"]);
  if (
    raw === undefined &&
    source === "following" &&
    readField(data, ["followCnt"]) === 0
  ) {
    return [];
  }
  const rows = boundedRows(contact, 500).parse(raw);
  const seen = new Set<string>();
  return rows.map((row) => {
    const playerId = gameId.parse(sameValue(row.roleId, row.id));
    if (seen.has(playerId)) throw new Error("Repeated contact");
    seen.add(playerId);
    return {
      playerId,
      name: row.name ?? row.roleName ?? row.nickname,
      power: row.power ?? null,
      serverId: row.serverId ?? null,
      displayServerId: row.serverViewId ?? null,
      level: row.lord?.level ?? row.level ?? null,
      online: row.isOnline ?? null,
      avatarUrl:
        row.headImg ??
        row.headUrl ??
        row.avatarUrl ??
        row.avatar ??
        row.roleInfo?.headImg ??
        null,
    };
  });
}

const slot = z.union([
  gameCount,
  z.object({ heroId: gameCount }).transform((v) => v.heroId),
]);
const team = z.record(z.string().regex(/^[0-4]$/), slot);
const target = z.object({
  roleId: gameId.optional(),
  roleInfo: z.object({
    roleId: gameId.optional(),
    name: gameText,
    power: gamePower.nullish(),
    level: gameCount.nullish(),
    lv: gameCount.nullish(),
    serverName: gameText,
    headImg: z.string().max(1024).nullish(),
    headUrl: z.string().max(1024).nullish(),
    avatar: z.string().max(1024).nullish(),
    avatarUrl: z.string().max(1024).nullish(),
    battleTeam: team.nullish(),
  }),
  legionInfo: z.object({ name: gameText }).nullish(),
});
export function parseContactProfile(data: unknown, targetId: number) {
  const body = target.parse(data);
  const role = body.roleInfo;
  const playerId = sameValue(body.roleId, role.roleId);
  if (playerId !== String(targetId))
    throw new Error("Player identity mismatch");
  const heroes = role.battleTeam
    ? Object.entries(role.battleTeam).flatMap(([pos, heroId]) =>
        heroId ? [{ slot: Number(pos) + 1, heroId }] : [],
      )
    : null;
  if (heroes && new Set(heroes.map((h) => h.heroId)).size !== heroes.length)
    throw new Error("Repeated hero");
  return {
    playerId,
    name: role.name,
    power: role.power ?? null,
    level: role.level ?? role.lv ?? null,
    serverName: role.serverName,
    clubName: body.legionInfo?.name ?? null,
    avatarUrl: role.headImg ?? role.headUrl ?? role.avatarUrl ?? role.avatar ?? null,
    heroes,
  };
}
