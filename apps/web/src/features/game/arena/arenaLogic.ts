import {
  ARENA_DEFAULT_SKIP_LINEUPS,
  ARENA_LINEUP_PRESET_VALUES,
  ArenaPreferencesPayloadSchema,
  type ArenaManualLineupEntry,
  type ArenaPreferencesPayload,
  type ArenaRankItem,
  type ArenaRecordItem,
  type ArenaTargetCandidate,
  type Ranking,
} from "@xyzw/contracts";
import type { ReportListItem } from "@/features/game/api";

export const ARENA_OPEN_WINDOW_LABEL = "06:00–22:00";

export type ArenaLineupTone =
  | "info"
  | "ok"
  | "danger"
  | "warn"
  | "accent"
  | "neutral";

export interface ArenaBattleLogItem {
  id: string;
  time: string;
  text: string;
}

export interface ArenaLatestRunTracker {
  startedAt: number;
  endedAt: number;
  plannedCount: number;
  previousRecordIds: string[];
}

export interface ArenaWinRateSummary {
  total: number;
  wins: number;
  losses: number;
  rate: string;
}

export interface ArenaOpponentWinRateView {
  name: string;
  wins: number;
  losses: number;
  total: number;
  rate: string;
}

export interface ArenaRecommendedTargetView {
  id: string;
  roleId: string;
  name: string;
  rank: number | null;
  rankLabel: string;
  score: number | null;
  powerText: string;
  avatarUrl: string | null;
  avatarText: string;
  lineupType: string;
  isManualLineup: boolean;
  wins: number;
  losses: number;
  total: number;
  rateText: string;
  isKnownRate: boolean;
  isPreferredRateMatched: boolean;
  isBelowPreferredRate: boolean;
}

export interface ArenaSkippedTargetView {
  id: string;
  roleId: string;
  name: string;
  rank: number | null;
  rankLabel: string;
  lineupType: string;
  avatarText: string;
}

export interface ArenaTargetListView {
  preferredThreshold: number | null;
  recommendedTargets: ArenaRecommendedTargetView[];
  skippedTargets: ArenaSkippedTargetView[];
  skippedTotal: number;
}

export interface ArenaBattleRunResultView {
  hasRunContext: boolean;
  startedAt: number;
  endedAt: number;
  plannedCount: number;
  executedCount: number;
  wins: number;
  losses: number;
  winRateText: string;
  scoreDeltaTotal: number;
  scoreDeltaText: string;
  scoreDeltaTone: "ok" | "danger" | "neutral";
  recentRecords: ArenaRecordItem[];
}

export function getShanghaiTimeParts(now: Date = new Date()): {
  dateKey: string;
  hours: number;
  minutes: number;
} {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(now);
  const pick = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? "00";
  return {
    dateKey: `${pick("year")}-${pick("month")}-${pick("day")}`,
    hours: Number(pick("hour")),
    minutes: Number(pick("minute")),
  };
}

export function isShanghaiArenaOpen(now: Date = new Date()): boolean {
  const { hours } = getShanghaiTimeParts(now);
  return hours >= 6 && hours < 22;
}

export function normalizeArenaLineupKey(value: string | null | undefined): string {
  return String(value ?? "").trim().toLowerCase();
}

export function getArenaLineupTone(lineupType: string | null | undefined): ArenaLineupTone {
  const normalized = String(lineupType ?? "").trim();
  if (!normalized || normalized === "未知") return "neutral";
  if (normalized.includes("俱乐部")) return "accent";
  if (
    normalized.includes("吕") ||
    normalized.includes("赵") ||
    normalized.includes("核爆")
  ) {
    return "info";
  }
  if (
    normalized.includes("姜") ||
    normalized.includes("蜀") ||
    normalized.includes("关") ||
    normalized.includes("诸葛")
  ) {
    return "ok";
  }
  if (
    normalized.includes("吴") ||
    normalized.includes("周") ||
    normalized.includes("孙")
  ) {
    return "danger";
  }
  if (
    normalized.includes("毒") ||
    normalized.includes("典") ||
    normalized.includes("司马") ||
    normalized.includes("肉")
  ) {
    return "warn";
  }
  return "neutral";
}

export function getArenaAvatarFallbackText(name: string | null | undefined): string {
  const trimmed = String(name ?? "").trim();
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : "?";
}

export function formatArenaRankLabel(rank: number | null | undefined): string {
  if (typeof rank === "number" && Number.isInteger(rank) && rank > 0) {
    return `#${rank}`;
  }
  return "—";
}

export function formatArenaScoreDelta(
  delta: number | null | undefined,
  emptyFallback = "—"
): string {
  if (typeof delta !== "number" || !Number.isFinite(delta)) {
    return emptyFallback;
  }
  const truncated = Math.trunc(delta);
  if (truncated > 0) return `+${truncated}`;
  return String(truncated);
}

export function getArenaScoreDeltaTone(
  delta: number | null | undefined
): "ok" | "danger" | "neutral" {
  if (typeof delta !== "number" || !Number.isFinite(delta) || delta === 0) {
    return "neutral";
  }
  return delta > 0 ? "ok" : "danger";
}

export function formatArenaPower(power: string | number | null | undefined): string {
  if (power === null || power === undefined || power === "") return "—";
  const value = Number(power);
  if (!Number.isFinite(value) || value < 0) return String(power);
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(2)}亿`;
  if (value >= 10_000) return `${(value / 10_000).toFixed(2)}万`;
  return String(Math.trunc(value));
}

export function buildManualLineupLookup(
  entries: readonly ArenaManualLineupEntry[]
): Map<string, string> {
  const map = new Map<string, string>();
  for (const item of entries) {
    if (item.key && item.lineupType) {
      map.set(item.key, item.lineupType);
    }
  }
  return map;
}

export function resolveManualLineupType(
  manualLookup: ReadonlyMap<string, string>,
  roleId: string | null | undefined,
  name: string | null | undefined
): string | null {
  const rid = String(roleId ?? "").trim();
  if (rid && manualLookup.has(rid)) {
    return manualLookup.get(rid) ?? null;
  }
  const cleanName = String(name ?? "").trim();
  if (cleanName && manualLookup.has(`name:${cleanName}`)) {
    return manualLookup.get(`name:${cleanName}`) ?? null;
  }
  return null;
}

export function resolveEffectiveLineupType(
  detectedLineup: string | null | undefined,
  manualLookup: ReadonlyMap<string, string>,
  roleId: string | null | undefined,
  name: string | null | undefined
): { lineupType: string; isManual: boolean } {
  const manual = resolveManualLineupType(manualLookup, roleId, name);
  if (manual) {
    return { lineupType: manual, isManual: true };
  }
  const detected = String(detectedLineup ?? "").trim();
  return { lineupType: detected || "未知", isManual: false };
}

export function resolveCorrectedRecordLineupType(
  record: ArenaRecordItem,
  manualLookup: ReadonlyMap<string, string>
): string | null {
  const manual = resolveManualLineupType(
    manualLookup,
    record.opponentRoleId,
    record.opponentName
  );
  if (!manual) return null;
  const detected = String(record.detectedLineupType ?? "未知").trim() || "未知";
  if (normalizeArenaLineupKey(manual) === normalizeArenaLineupKey(detected)) {
    return null;
  }
  return manual;
}

export function isSkippedLineupType(
  lineupType: string | null | undefined,
  skipLineups: readonly string[]
): boolean {
  const normalizedTarget = normalizeArenaLineupKey(lineupType);
  if (!normalizedTarget) return false;
  return skipLineups.some(
    (rule) => normalizeArenaLineupKey(rule) === normalizedTarget
  );
}

export function inferArenaRecordWinState(record: ArenaRecordItem): boolean | null {
  if (typeof record.isWin === "boolean") return record.isWin;
  if (typeof record.scoreDelta === "number" && record.scoreDelta !== 0) {
    return record.scoreDelta > 0;
  }
  return null;
}

export function computeTodayArenaScoreDelta(
  records: readonly ArenaRecordItem[],
  now: Date = new Date()
): number | null {
  const todayKey = getShanghaiTimeParts(now).dateKey;
  let sum = 0;
  let hasDelta = false;
  for (const item of records) {
    const foughtDate = new Date(item.foughtAt);
    if (Number.isNaN(foughtDate.getTime())) continue;
    if (getShanghaiTimeParts(foughtDate).dateKey !== todayKey) continue;
    if (typeof item.scoreDelta === "number" && Number.isFinite(item.scoreDelta)) {
      sum += Math.trunc(item.scoreDelta);
      hasDelta = true;
    }
  }
  return hasDelta ? sum : null;
}

export function buildArenaRecordWinRateSummary(
  records: readonly ArenaRecordItem[]
): ArenaWinRateSummary {
  let wins = 0;
  let losses = 0;
  for (const item of records) {
    const winState = inferArenaRecordWinState(item);
    if (winState === true) wins += 1;
    else if (winState === false) losses += 1;
  }
  const total = wins + losses;
  const rate = total > 0 ? ((wins / total) * 100).toFixed(1) : "0.0";
  return { total, wins, losses, rate };
}

export function buildArenaRecordOpponentRateViews(
  records: readonly ArenaRecordItem[],
  limit = 8
): ArenaOpponentWinRateView[] {
  const grouped = new Map<string, { wins: number; losses: number; total: number }>();
  for (const item of records) {
    const winState = inferArenaRecordWinState(item);
    if (winState === null) continue;
    const name = String(item.opponentName ?? "").trim() || "未知玩家";
    const prev = grouped.get(name) ?? { wins: 0, losses: 0, total: 0 };
    prev.total += 1;
    if (winState) prev.wins += 1;
    else prev.losses += 1;
    grouped.set(name, prev);
  }
  return [...grouped.entries()]
    .map(([name, stats]) => ({
      name,
      wins: stats.wins,
      losses: stats.losses,
      total: stats.total,
      rate: stats.total > 0 ? ((stats.wins / stats.total) * 100).toFixed(0) : "0",
    }))
    .sort((a, b) => b.total - a.total || Number(b.rate) - Number(a.rate))
    .slice(0, limit);
}

interface TargetRateStats {
  known: boolean;
  wins: number;
  losses: number;
  total: number;
  rateValue: number;
}

function buildRecordStatsLookups(records: readonly ArenaRecordItem[]) {
  const byRoleId = new Map<string, { wins: number; losses: number; total: number }>();
  const byName = new Map<string, { wins: number; losses: number; total: number }>();

  const append = (
    map: Map<string, { wins: number; losses: number; total: number }>,
    key: string | null | undefined,
    isWin: boolean
  ) => {
    const normalized = String(key ?? "").trim();
    if (!normalized) return;
    const prev = map.get(normalized) ?? { wins: 0, losses: 0, total: 0 };
    prev.total += 1;
    if (isWin) prev.wins += 1;
    else prev.losses += 1;
    map.set(normalized, prev);
  };

  for (const record of records) {
    const winState = inferArenaRecordWinState(record);
    if (winState === null) continue;
    append(byRoleId, record.opponentRoleId, winState);
    append(byName, record.opponentName, winState);
  }
  return { byRoleId, byName };
}

function resolveTargetStats(
  roleId: string,
  name: string,
  lookups: ReturnType<typeof buildRecordStatsLookups>
): TargetRateStats {
  const stats =
    lookups.byRoleId.get(roleId.trim()) ??
    lookups.byName.get(name.trim()) ??
    null;
  if (!stats || stats.total <= 0) {
    return { known: false, wins: 0, losses: 0, total: 0, rateValue: -1 };
  }
  return {
    known: true,
    wins: stats.wins,
    losses: stats.losses,
    total: stats.total,
    rateValue: (stats.wins / stats.total) * 100,
  };
}

/**
 * 与旧项目 `sortArenaTargetsByWinRatePreference` 对齐的目标优先级排序：
 * - 设置优先胜率阈值时：达标已知(组0，按胜率降序→场次降序) > 未知胜率(组1) > 未达标已知(组2)
 * - 未设置阈值时：已知胜率(组0，按胜率降序→场次降序) > 未知胜率(组1)
 */
export function sortArenaTargetsByWinRatePreference<
  T extends { roleId: string; name: string }
>(
  targets: readonly T[],
  preferredWinRate: number | null,
  records: readonly ArenaRecordItem[]
): T[] {
  const hasThreshold =
    typeof preferredWinRate === "number" &&
    Number.isFinite(preferredWinRate) &&
    preferredWinRate >= 0 &&
    preferredWinRate <= 100;
  const lookups = buildRecordStatsLookups(records);
  const originalOrder = new Map(
    targets.map((item, idx) => [item.roleId, idx])
  );

  const metaOf = (item: T) => {
    const stats = resolveTargetStats(item.roleId, item.name, lookups);
    const meetsThreshold =
      hasThreshold && stats.known && stats.rateValue >= preferredWinRate;
    const group = hasThreshold
      ? meetsThreshold
        ? 0
        : stats.known
          ? 2
          : 1
      : stats.known
        ? 0
        : 1;
    return {
      ...stats,
      group,
      fallbackIndex: originalOrder.get(item.roleId) ?? Number.MAX_SAFE_INTEGER,
    };
  };

  return [...targets].sort((a, b) => {
    const ma = metaOf(a);
    const mb = metaOf(b);
    if (ma.group !== mb.group) return ma.group - mb.group;
    if (ma.group === 0 && ma.known && mb.known) {
      if (ma.rateValue !== mb.rateValue) return mb.rateValue - ma.rateValue;
      if (ma.total !== mb.total) return mb.total - ma.total;
    }
    return ma.fallbackIndex - mb.fallbackIndex;
  });
}

export function buildArenaTargetListView(params: {
  sourceTargets: readonly (ArenaRankItem | ArenaTargetCandidate)[];
  myRoleId: string | null;
  skipLineups: readonly string[];
  manualLookup: ReadonlyMap<string, string>;
  preferredWinRate: number | null;
  records: readonly ArenaRecordItem[];
  limit?: number;
}): ArenaTargetListView {
  const {
    sourceTargets,
    myRoleId,
    skipLineups,
    manualLookup,
    preferredWinRate,
    records,
    limit = 6,
  } = params;
  const preferredThreshold =
    typeof preferredWinRate === "number" &&
    Number.isFinite(preferredWinRate) &&
    preferredWinRate >= 0 &&
    preferredWinRate <= 100
      ? Math.trunc(preferredWinRate)
      : null;

  const lookups = buildRecordStatsLookups(records);
  const skippedTargets: ArenaSkippedTargetView[] = [];
  const available: Array<{
    roleId: string;
    name: string;
    rank: number | null;
    score: number | null;
    power: string | null;
    avatarUrl: string | null;
    lineupType: string;
    isManualLineup: boolean;
  }> = [];

  const selfId = String(myRoleId ?? "").trim();
  const seen = new Set<string>();

  for (const item of sourceTargets) {
    const rid = String(item.roleId).trim();
    if (!rid || rid === selfId || seen.has(rid)) continue;
    seen.add(rid);
    const name = item.name ?? `ID ${rid}`;
    const resolved = resolveEffectiveLineupType(
      item.lineupType,
      manualLookup,
      rid,
      name
    );
    if (isSkippedLineupType(resolved.lineupType, skipLineups)) {
      skippedTargets.push({
        id: rid,
        roleId: rid,
        name,
        rank: item.rank,
        rankLabel: formatArenaRankLabel(item.rank),
        lineupType: resolved.lineupType,
        avatarText: getArenaAvatarFallbackText(name),
      });
      continue;
    }
    available.push({
      roleId: rid,
      name,
      rank: item.rank,
      score: item.score,
      power: item.power,
      avatarUrl: item.avatarUrl,
      lineupType: resolved.lineupType,
      isManualLineup: resolved.isManual,
    });
  }

  const sorted = sortArenaTargetsByWinRatePreference(
    available,
    preferredThreshold,
    records
  );

  const recommendedTargets: ArenaRecommendedTargetView[] = sorted
    .slice(0, limit)
    .map((item) => {
      const stats = resolveTargetStats(item.roleId, item.name, lookups);
      return {
        id: item.roleId,
        roleId: item.roleId,
        name: item.name,
        rank: item.rank,
        rankLabel: formatArenaRankLabel(item.rank),
        score: item.score,
        powerText: formatArenaPower(item.power),
        avatarUrl: item.avatarUrl,
        avatarText: getArenaAvatarFallbackText(item.name),
        lineupType: item.lineupType,
        isManualLineup: item.isManualLineup,
        wins: stats.wins,
        losses: stats.losses,
        total: stats.total,
        rateText: stats.known ? stats.rateValue.toFixed(0) : "—",
        isKnownRate: stats.known,
        isPreferredRateMatched:
          preferredThreshold === null ||
          !stats.known ||
          stats.rateValue >= preferredThreshold,
        isBelowPreferredRate:
          preferredThreshold !== null &&
          stats.known &&
          stats.rateValue < preferredThreshold,
      };
    });

  return {
    preferredThreshold,
    recommendedTargets,
    skippedTargets: skippedTargets.slice(0, limit),
    skippedTotal: skippedTargets.length,
  };
}

export function buildArenaBattleRunResultView(
  records: readonly ArenaRecordItem[],
  tracker: ArenaLatestRunTracker,
  maxRecords = 8
): ArenaBattleRunResultView {
  const hasRunContext = tracker.startedAt > 0;
  const previousIds = new Set(tracker.previousRecordIds);
  const windowStart = tracker.startedAt - 1000;
  const windowEnd =
    tracker.endedAt > 0 ? tracker.endedAt + 5000 : Number.MAX_SAFE_INTEGER;

  const recentRecords = hasRunContext
    ? [...records]
        .filter((record) => {
          const ts = Date.parse(record.foughtAt);
          if (!Number.isFinite(ts) || ts < windowStart || ts > windowEnd) {
            return false;
          }
          if (previousIds.size > 0 && previousIds.has(record.id)) {
            return false;
          }
          return true;
        })
        .sort((a, b) => Date.parse(b.foughtAt) - Date.parse(a.foughtAt))
    : [];

  let wins = 0;
  let losses = 0;
  let scoreDeltaTotal = 0;
  for (const item of recentRecords) {
    const winState = inferArenaRecordWinState(item);
    if (winState === true) wins += 1;
    else if (winState === false) losses += 1;
    if (typeof item.scoreDelta === "number" && Number.isFinite(item.scoreDelta)) {
      scoreDeltaTotal += Math.trunc(item.scoreDelta);
    }
  }
  const executedCount = recentRecords.length;
  const winRateText =
    executedCount > 0 ? ((wins / executedCount) * 100).toFixed(1) : "0.0";

  return {
    hasRunContext,
    startedAt: tracker.startedAt,
    endedAt: tracker.endedAt,
    plannedCount: Math.max(0, tracker.plannedCount),
    executedCount,
    wins,
    losses,
    winRateText,
    scoreDeltaTotal,
    scoreDeltaText: formatArenaScoreDelta(scoreDeltaTotal, "0"),
    scoreDeltaTone: getArenaScoreDeltaTone(scoreDeltaTotal),
    recentRecords: recentRecords.slice(0, maxRecords),
  };
}

export function mapLegacyReportsToArenaRecords(
  items: readonly ReportListItem[],
  roleId: string
): ArenaRecordItem[] {
  const result: ArenaRecordItem[] = [];
  for (const item of items) {
    if ("kind" in item && item.kind === "standings") continue;
    if (item.mode !== "arena") continue;
    result.push({
      id: item.id,
      roleId,
      foughtAt: item.foughtAt,
      direction: item.direction ?? "unknown",
      opponentRoleId: null,
      opponentName: item.opponentName,
      opponentAvatarUrl: null,
      detectedLineupType: null,
      isWin: item.result === "win" ? true : item.result === "loss" ? false : null,
      scoreDelta: null,
      source: "game",
    });
  }
  return result.sort((a, b) => Date.parse(b.foughtAt) - Date.parse(a.foughtAt));
}

export function mapPeakRankingToArenaRankList(
  ranking: Ranking,
  selfGameRoleId: string | null
): ArenaRankItem[] {
  if (ranking.board !== "peak" && ranking.board !== "server") return [];
  const selfId = String(selfGameRoleId ?? "").trim();
  return ranking.items.slice(0, 50).map((item) => ({
    rank: item.rank,
    roleId: item.playerId,
    name: item.name,
    serverId: item.serverId,
    score:
      typeof item.score === "number" && item.score >= 0 ? item.score : null,
    power: item.power,
    avatarUrl: item.avatarUrl ?? null,
    lineupType: null,
    isSelf: Boolean(selfId && item.playerId === selfId),
  }));
}

export function createDefaultArenaPreferences(): ArenaPreferencesPayload {
  return {
    formationId: 1,
    fightCount: 3,
    preferredWinRate: null,
    skipLineups: [...ARENA_DEFAULT_SKIP_LINEUPS],
    avoidRoleIds: [],
    avoidHeroIds: [],
    manualLineups: [],
  };
}

const STORAGE_PREFIX = "xyzw.arena.prefs.v1.";

export function loadLocalArenaPreferences(roleId: string): ArenaPreferencesPayload {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${roleId}`);
    if (!raw) return createDefaultArenaPreferences();
    const parsed = ArenaPreferencesPayloadSchema.safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data;
  } catch {
    // Ignore storage read errors
  }
  return createDefaultArenaPreferences();
}

export function saveLocalArenaPreferences(
  roleId: string,
  prefs: ArenaPreferencesPayload
): void {
  try {
    window.localStorage.setItem(
      `${STORAGE_PREFIX}${roleId}`,
      JSON.stringify(prefs)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getAllSkipLineupOptions(
  manualLineups: readonly ArenaManualLineupEntry[],
  skipLineups: readonly string[]
): string[] {
  const merged = [
    ...ARENA_LINEUP_PRESET_VALUES,
    ...manualLineups.map((item) => item.lineupType),
    ...skipLineups,
  ];
  return Array.from(
    new Set(merged.map((value) => value.trim()).filter(Boolean))
  );
}
