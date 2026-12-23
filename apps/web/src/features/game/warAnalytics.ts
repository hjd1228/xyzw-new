import {
  MonthlyReportsQuerySchema,
  MonthlyReportsSchema,
  PeachLineupRequestSchema,
  PeachLineupSchema,
  ReportModeSchema,
  ReportSchema,
  ReportsSchema,
  SaltAlliancesRequestSchema,
  SaltAlliancesSchema,
  type AllianceHint,
  type MonthlyReports,
  type PeachLineup,
  type PeachLineupRequest,
  type Report,
  type SaltAlliances,
  type SaltAlliancesRequest,
  type WarDate,
  type WarReportSchema,
} from "@xyzw/contracts";
import type { z } from "zod";
import { ApiClientError } from "@/lib/api-client";
import { isAbortError } from "./campPreview";
import { isTimeoutError } from "./campStrategy";
import { getTodayShanghaiDate } from "./reportCanvasExport";

export type WarReportMode = "club_war" | "peach";
export type BattleReportMode = z.infer<typeof ReportModeSchema>;
export type BattleReportListItem = z.infer<typeof ReportsSchema>["items"][number];
export type WarStandingsReport = z.infer<typeof WarReportSchema>;

export const ALLIANCE_BADGE_CLASS =
  "inline-block max-w-full whitespace-normal break-words [overflow-wrap:anywhere] rounded-[10px] py-0.5 text-left text-[10px] leading-4";

export const ALLIANCE_INFERENCE_DISCLAIMER =
  "联盟归属仅根据同步时读取到的俱乐部公告关键词推测，单字简称可能误判，非官方归属，切勿倒推历史。";

export const ANNOUNCEMENT_SYNC_WARNING =
  "默认关闭。开启后每个已确认俱乐部将额外查询一次公告（可能顶号）。重同步会覆盖同场战报；未勾选时重新同步将清空该场旧公告与联盟推测。";

export function isValidWarMonth(month: string): boolean {
  return MonthlyReportsQuerySchema.shape.month.safeParse(month).success;
}

/* ==================== B3-01: Role & Mode Bound Sync Date ==================== */

export interface SyncDateBinding {
  date: string;
  roleId: string;
  mode: WarReportMode | null;
}

export function createEmptySyncDateBinding(roleId: string): SyncDateBinding {
  return { date: "", roleId, mode: null };
}

export function resolveMonthlySyncDateFill(params: {
  date: string;
  activeRoleId: string;
  activeRoleName: string;
  monthlyRoleId: string;
  monthlyRoleName: string;
  mode: WarReportMode;
}): { ok: true; binding: SyncDateBinding } | { ok: false; error: string } {
  const {
    date,
    activeRoleId,
    activeRoleName,
    monthlyRoleId,
    monthlyRoleName,
    mode,
  } = params;
  if (monthlyRoleId !== activeRoleId) {
    return {
      ok: false,
      error: `已阻止填入日期 ${date}：当前顶部同步目标角色为「${activeRoleName}」，而该月报属于「${monthlyRoleName}」。请先显式切换顶部操作角色后再填入并同步，避免覆盖原角色战报与公告。`,
    };
  }
  return {
    ok: true,
    binding: {
      date,
      roleId: activeRoleId,
      mode,
    },
  };
}

export function validateSyncDateForAction(params: {
  binding: SyncDateBinding;
  activeRoleId: string;
  actionId: "salt" | "peach";
}): { ok: true; date: string | undefined } | { ok: false; error: string } {
  const { binding, activeRoleId, actionId } = params;
  const trimmed = binding.date.trim();
  if (!trimmed) {
    return { ok: true, date: undefined };
  }
  if (binding.roleId !== activeRoleId) {
    return {
      ok: false,
      error:
        "当前已填同步日期与顶部目标角色不一致，已阻止提交同步；请清除日期或重新选择后再试。",
    };
  }
  const expectedMode: WarReportMode =
    actionId === "peach" ? "peach" : "club_war";
  if (binding.mode !== null && binding.mode !== expectedMode) {
    const boundLabel = binding.mode === "peach" ? "蟠桃园" : "盐场军团战";
    const actionLabel = actionId === "peach" ? "蟠桃战报" : "盐场战报";
    return {
      ok: false,
      error: `当前同步日期 ${trimmed} 来自「${boundLabel}」月报，已阻止用于「${actionLabel}」同步；请先清除日期或重新选择后再操作。`,
    };
  }
  return { ok: true, date: trimmed };
}

/* ==================== B3-03: Report List & Detail Validation ==================== */

export interface BattleReportDetailExpectation {
  id: string;
  roleId?: string;
  mode?: BattleReportMode;
  date?: string;
  expectedTargetId?: string;
}

export function validateBattleReportsList(
  raw: unknown,
  expected: { roleId?: string; mode?: BattleReportMode }
):
  | { ok: true; data: { items: BattleReportListItem[] } }
  | { ok: false; error: string } {
  const parsed = ReportsSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "服务端返回的战报列表格式异常，已拦截，请稍后刷新重试。",
    };
  }
  for (const item of parsed.data.items) {
    if (expected.roleId && item.roleId !== expected.roleId) {
      return {
        ok: false,
        error: "战报列表响应包含与当前筛选角色不一致的记录，已丢弃错位结果。",
      };
    }
    if (expected.mode && item.mode !== expected.mode) {
      return {
        ok: false,
        error: "战报列表响应包含与当前筛选玩法不一致的记录，已丢弃错位结果。",
      };
    }
  }
  return { ok: true, data: parsed.data };
}

export function validateBattleReportDetail(
  raw: unknown,
  expected: BattleReportDetailExpectation
): { ok: true; data: Report } | { ok: false; error: string } {
  const parsed = ReportSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "服务端返回的战报详情格式异常，已拦截，未渲染详情。",
    };
  }
  const detail = parsed.data;
  if (detail.id !== expected.id) {
    return {
      ok: false,
      error: "战报详情编号与所选战报不一致，已拦截错位结果，禁止后续操作。",
    };
  }
  if (expected.roleId && detail.roleId !== expected.roleId) {
    return {
      ok: false,
      error: "战报详情所属角色与当前预期角色不一致，已拦截错位结果，禁止后续操作。",
    };
  }
  if (expected.mode && detail.mode !== expected.mode) {
    return {
      ok: false,
      error: "战报详情玩法与所选战报不一致，已拦截错位结果，禁止后续操作。",
    };
  }
  if (expected.date) {
    if (!("kind" in detail) || detail.date !== expected.date) {
      return {
        ok: false,
        error: "战报详情日期与所选战报不一致，已拦截错位结果，禁止后续操作。",
      };
    }
  }
  if (expected.expectedTargetId !== undefined) {
    if ("kind" in detail || detail.mode !== "duel") {
      return {
        ok: false,
        error: "战报详情不是有效的单场切磋记录，已拦截错位结果，禁止展示与下载。",
      };
    }
    if (!detail.duel) {
      return {
        ok: false,
        error: "切磋战报详情缺少预期的目标核对信息，已拦截异常结果，禁止展示与下载。",
      };
    }
    if (detail.duel.targetId !== expected.expectedTargetId) {
      return {
        ok: false,
        error: "切磋战报中的目标角色 ID 与预期目标不一致，已拦截错位结果，禁止展示与下载。",
      };
    }
  }
  return { ok: true, data: detail };
}

/* ==================== B3-04: Honest Announcement Sync Feedback ==================== */

export function formatWarSyncNotice(params: {
  label: string;
  count: number;
  includeAnnouncements: boolean;
  roleName?: string;
}): string {
  const { label, count, includeAnnouncements, roleName } = params;
  if (count === 0) {
    return roleName
      ? `已为「${roleName}」执行${label}同步：暂无新战报记录（更新 0 条，未虚构战报）。`
      : `${label}同步完成：该日无新战报记录（更新 0 条，未虚构战报）。`;
  }
  const announcementSuffix = includeAnnouncements
    ? "，已启用公告查询，结果见详情"
    : "";
  return roleName
    ? `已为「${roleName}」同步${label}（更新 ${count} 条${announcementSuffix}）。`
    : `${label}同步完成（更新 ${count} 条${announcementSuffix}）。`;
}

export function formatWarAnnouncementSummary(report: WarStandingsReport): {
  coverage: "both" | "own_only" | "opponent_only" | "none";
  tone: "ok" | "warn" | "neutral";
  label: string;
} {
  const ownQueried = typeof report.own.announcement === "string";
  const oppQueried =
    report.opponent !== null &&
    typeof report.opponent.announcement === "string";
  if (ownQueried && oppQueried) {
    return { coverage: "both", tone: "ok", label: "公告：双方已获取" };
  }
  if (ownQueried) {
    return { coverage: "own_only", tone: "warn", label: "公告：仅本方已获取" };
  }
  if (oppQueried) {
    return {
      coverage: "opponent_only",
      tone: "warn",
      label: "公告：仅对手已获取",
    };
  }
  return { coverage: "none", tone: "neutral", label: "公告：未获取" };
}

export interface AllianceDisplayMeta {
  status: "inferred" | "ambiguous" | "unknown";
  tone: "accent" | "warn" | "neutral";
  label: string;
  shortLabel: string;
  detail: string | null;
}

/**
 * Formats backend-provided `AllianceHint` cleanly without ever guessing from
 * club names or duplicating keyword dictionaries on the client.
 */
export function formatAllianceHint(
  hint: AllianceHint | null | undefined
): AllianceDisplayMeta {
  if (!hint || hint.status === "unknown") {
    return {
      status: "unknown",
      tone: "neutral",
      label: "未知",
      shortLabel: "未知",
      detail: null,
    };
  }
  if (hint.status === "inferred") {
    const hit = hint.hits[0];
    if (!hit) {
      return {
        status: "unknown",
        tone: "neutral",
        label: "未知",
        shortLabel: "未知",
        detail: null,
      };
    }
    return {
      status: "inferred",
      tone: "accent",
      label: `公告推测 · ${hit.name}（命中 ${hit.keyword}）`,
      shortLabel: `公告推测 · ${hit.name}`,
      detail: `命中 ${hit.keyword}`,
    };
  }
  const candidates = hint.hits
    .map((h) => `${h.name}（${h.keyword}）`)
    .join("、");
  return {
    status: "ambiguous",
    tone: "warn",
    label: `待确认（${candidates}）`,
    shortLabel: "待确认",
    detail: candidates,
  };
}

/** Formats nullable/optional counter without masking unknown values as 0. */
export function formatNullableCount(value: number | null | undefined): string {
  if (value === null || value === undefined) return "未知";
  return String(value);
}

export function formatKillDeathRatio(value: number | null | undefined): string {
  return value == null ? "未知" : value.toFixed(2);
}

/** Formats lossless decimal power string without converting to JS Number. */
export function formatLosslessPower(value: string | null | undefined): string {
  if (value === null || value === undefined) return "未知";
  return value;
}

export function formatWarOutcome(outcome: "win" | "loss" | null | undefined): {
  label: string;
  tone: "ok" | "danger" | "neutral";
} {
  if (outcome === "win") return { label: "胜", tone: "ok" };
  if (outcome === "loss") return { label: "负", tone: "danger" };
  return { label: "未知", tone: "neutral" };
}

export function formatWarDateStatus(status: WarDate["status"]): {
  label: string;
  tone: "ok" | "warn" | "neutral";
} {
  if (status === "synced") return { label: "已同步", tone: "ok" };
  if (status === "missing") return { label: "未同步", tone: "warn" };
  return { label: "未到日期", tone: "neutral" };
}

export function formatWarDateSource(source: WarDate["source"]): string {
  if (source === "salt_reference" || source === "peach_reference") {
    return "参考赛程";
  }
  return "参考外已同步";
}

export function formatSaltMatchType(type: WarDate["type"]): string | null {
  if (type === 1) return "常规赛";
  if (type === 2) return "周日赛";
  if (type === 6) return "争霸/延长赛";
  return null;
}

export function formatShanghaiDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
}

export function getShanghaiDateFromIso(iso: string | null | undefined): string {
  if (!iso) return getTodayShanghaiDate();
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return getTodayShanghaiDate();
  return getTodayShanghaiDate(parsed);
}

export const SALT_SCORE_PART_FIELDS = [
  { key: "blessing", label: "四圣" },
  { key: "core", label: "核心" },
  { key: "goldJar", label: "金罐" },
  { key: "silverJar", label: "银罐" },
  { key: "headquarters", label: "大本营" },
  { key: "smallPoint", label: "小点" },
  { key: "other", label: "其他" },
] as const;

export const GAME_CLUB_ID_REGEX = /^[1-9]\d{0,31}$/;

export function isSelectableSaltClubId(
  clubId: string | null | undefined
): clubId is string {
  return typeof clubId === "string" && GAME_CLUB_ID_REGEX.test(clubId);
}

export function isValidPeachOpponentMemberId(
  memberId: string | null | undefined
): memberId is string {
  if (typeof memberId !== "string") return false;
  return PeachLineupRequestSchema.shape.memberId.safeParse(memberId).success;
}

function isZodSchemaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    name?: unknown;
    issues?: unknown;
    message?: unknown;
  };
  if (candidate.name === "ZodError" || Array.isArray(candidate.issues)) {
    return true;
  }
  if (typeof candidate.message === "string") {
    const trimmed = candidate.message.trim();
    if (
      trimmed.startsWith("[") &&
      trimmed.includes('"code"') &&
      trimmed.includes('"path"')
    ) {
      return true;
    }
  }
  return false;
}

export function formatWarError(
  error: unknown,
  action: "monthly" | "saltAlliances" | "peachLineup" | "sync"
): string {
  const actionLabel =
    action === "monthly"
      ? "查询月报统计"
      : action === "saltAlliances"
        ? "查询实时盐场公告"
        : action === "peachLineup"
          ? "查询对手当前阵容"
          : "同步战报";

  if (isTimeoutError(error)) {
    return `${actionLabel}请求超时，未自动重试，请稍后手动重试。`;
  }

  if (isZodSchemaError(error)) {
    if (action === "monthly") {
      return "服务端返回的月报数据格式异常，已拦截，请稍后刷新重试。";
    }
    if (action === "saltAlliances") {
      return "服务端返回的实时盐场公告结果格式异常，已清空旧结果，请稍后重试。";
    }
    if (action === "peachLineup") {
      return "服务端返回的当前阵容格式异常，已清空旧结果，请稍后重试。";
    }
    return "服务端返回的战报同步结果格式异常，请稍后重试。";
  }

  if (error instanceof ApiClientError) {
    const detail = error.message.trim();
    if (error.status === 400) {
      return detail
        ? `参数校验未通过（400）：${detail}`
        : `${actionLabel}参数不符合契约要求（400），请检查后重试。`;
    }
    if (error.status === 401 || error.status === 403) {
      return detail
        ? `鉴权或 CSRF 校验失败（${error.status}）：${detail}`
        : `${actionLabel}未登录或 CSRF 校验失败（${error.status}），请刷新页面后重试。`;
    }
    if (error.status === 404) {
      if (action === "peachLineup") {
        return detail
          ? `未找到目标战报或对手成员（404）：${detail}`
          : "未找到该蟠桃战报或该成员不属于本场对手（404）。";
      }
      return detail || "未找到对应角色或战报记录（404）。";
    }
    if (error.status === 409) {
      if (action === "saltAlliances") {
        return "当日实时积分榜已变化或所选俱乐部不在当前榜单中（409），请先点击「查实时积分」刷新榜单后再重新勾选，未自动重试。";
      }
      if (action === "peachLineup") {
        return "该战报已有新版本或角色当前被占用（409），请先重新读取战报详情后再查询，未自动重试。";
      }
      return detail
        ? `当前状态冲突（409）：${detail}`
        : "角色当前占用、暂停或数据版本已变化（409），请刷新后重试。";
    }
    if (error.status === 429) {
      return detail
        ? `请求过于频繁（429）：${detail}，请稍后再手动重试。`
        : `${actionLabel}触发频率限制（429），请稍后再手动重试。`;
    }
    if (error.status === 502) {
      return detail
        ? `游戏服连接或回包异常（502）：${detail}`
        : "游戏服连接失败或返回异常（502），请稍后手动重试。";
    }
    if (error.status === 503) {
      return detail
        ? `服务暂不可用（503）：${detail}`
        : "游戏协议未配置或系统维护中（503），请稍后再试。";
    }
    return detail || `${actionLabel}失败，请稍后重试。`;
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return `${actionLabel}失败，请稍后重试。`;
}

/* ==================== Monthly Report CSV Export ==================== */

export function canExportMonthlyCsv(params: {
  loading: boolean;
  error: unknown;
  data: MonthlyReports | null | undefined;
  expectedRoleId: string;
  expectedMode: "club_war" | "peach";
  expectedMonth: string;
}): boolean {
  const { loading, error, data, expectedRoleId, expectedMode, expectedMonth } =
    params;
  if (loading || Boolean(error) || !data || !isValidWarMonth(expectedMonth)) {
    return false;
  }
  if (
    data.roleId !== expectedRoleId ||
    data.mode !== expectedMode ||
    data.month !== expectedMonth
  ) {
    return false;
  }
  return (
    data.matchCount > 0 &&
    typeof data.csv === "string" &&
    data.csv.length > 0
  );
}

export function buildMonthlyCsvFilename(
  mode: "club_war" | "peach",
  month: string,
  roleName: string | undefined,
  roleId: string
): string {
  const modeSlug = mode === "peach" ? "peach" : "salt";
  const rawIdent = (roleName?.trim() || roleId.slice(0, 8) || "role")
    .replace(/[/\\:*?"<>|\s]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
  const safeIdent = rawIdent || roleId.slice(0, 8) || "role";
  return `xyzw-${modeSlug}-monthly-${safeIdent}-${month}.csv`;
}

/**
 * Downloads backend-provided monthly CSV text directly without prepending a
 * duplicate UTF-8 BOM, and revokes the created object URL promptly.
 */
export function downloadMonthlyCsv(csv: string, filename: string): boolean {
  if (!csv || typeof document === "undefined" || typeof URL === "undefined") {
    return false;
  }
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 0);
  }
  return true;
}

export function validateMonthlyReportIdentity(
  raw: unknown,
  expected: { roleId: string; mode: "club_war" | "peach"; month: string }
): { ok: true; data: MonthlyReports } | { ok: false; error: string } {
  const parsed = MonthlyReportsSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "服务端返回的月报数据格式异常，已拦截，请稍后刷新重试。",
    };
  }
  if (
    parsed.data.roleId !== expected.roleId ||
    parsed.data.mode !== expected.mode ||
    parsed.data.month !== expected.month
  ) {
    return {
      ok: false,
      error: "月报响应与当前选择的角色、玩法或月份不一致，已丢弃过期结果。",
    };
  }
  return { ok: true, data: parsed.data };
}

function createAbortWithTimeout(timeoutMs: number | undefined): {
  controller: AbortController;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (timeoutMs !== undefined && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }
  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

/* ==================== On-Demand Salt Live Alliances Controller ==================== */

export interface SaltAlliancesState {
  roleId: string;
  loading: boolean;
  data: SaltAlliances | null;
  error: string | null;
  staleBoard: boolean;
}

export interface SaltAlliancesController {
  getState: () => SaltAlliancesState;
  setRole: (nextRoleId: string) => void;
  clear: () => void;
  query: (
    clubIds: string[],
    options?: { expectedDate?: string }
  ) => Promise<boolean>;
  dispose: () => void;
}

function createEmptySaltAlliancesState(roleId: string): SaltAlliancesState {
  return {
    roleId,
    loading: false,
    data: null,
    error: null,
    staleBoard: false,
  };
}

/**
 * Coordinates on-demand `POST /salt/alliances` queries (1-5 distinct club IDs).
 * - Only runs on explicit click; deduplicates in-flight clicks; never auto-retries.
 * - Verifies roleId, Shanghai date, and exact requested clubIds order.
 * - Clears old results and aborts in-flight requests on role switch, selection/tab change, error, or dispose.
 */
export function createSaltAlliancesController(options: {
  initialRoleId: string;
  fetchAlliances: (
    roleId: string,
    request: SaltAlliancesRequest,
    signal: AbortSignal
  ) => Promise<SaltAlliances>;
  onStateChange: (state: SaltAlliancesState) => void;
  timeoutMs?: number;
}): SaltAlliancesController {
  let activeRoleId = options.initialRoleId;
  let disposed = false;
  let seq = 0;
  let abortController: AbortController | null = null;
  let state: SaltAlliancesState = createEmptySaltAlliancesState(activeRoleId);

  const emit = (next: SaltAlliancesState) => {
    state = next;
    if (!disposed) {
      options.onStateChange(next);
    }
  };

  const abortInFlight = () => {
    seq += 1;
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
  };

  const setRole = (nextRoleId: string) => {
    if (nextRoleId === activeRoleId) return;
    activeRoleId = nextRoleId;
    abortInFlight();
    emit(createEmptySaltAlliancesState(nextRoleId));
  };

  const clear = () => {
    if (disposed) return;
    abortInFlight();
    emit(createEmptySaltAlliancesState(activeRoleId));
  };

  const dispose = () => {
    disposed = true;
    abortInFlight();
    state = createEmptySaltAlliancesState(activeRoleId);
  };

  const query = async (
    clubIds: string[],
    queryOptions?: { expectedDate?: string }
  ): Promise<boolean> => {
    if (disposed || !activeRoleId || state.loading) return false;

    const reqParsed = SaltAlliancesRequestSchema.safeParse({ clubIds });
    if (!reqParsed.success) {
      emit({
        ...createEmptySaltAlliancesState(activeRoleId),
        error: "请勾选 1 至 5 个不重复的有效俱乐部（需含数字俱乐部 ID）后再查询公告。",
      });
      return false;
    }

    const reqRoleId = activeRoleId;
    const reqClubIds = reqParsed.data.clubIds;
    const expectedDate = queryOptions?.expectedDate;
    const reqSeq = ++seq;
    const { controller, didTimeout, cleanup } = createAbortWithTimeout(
      options.timeoutMs ?? 45_000
    );
    abortController = controller;

    emit({
      ...createEmptySaltAlliancesState(reqRoleId),
      loading: true,
    });

    try {
      const result = await options.fetchAlliances(
        reqRoleId,
        reqParsed.data,
        controller.signal
      );
      cleanup();
      if (
        disposed ||
        controller.signal.aborted ||
        seq !== reqSeq ||
        activeRoleId !== reqRoleId
      ) {
        return false;
      }
      const checked = SaltAlliancesSchema.safeParse(result);
      if (!checked.success) {
        abortController = null;
        emit({
          ...createEmptySaltAlliancesState(reqRoleId),
          error: "服务端返回的实时盐场公告结果格式异常，已清空旧结果。",
        });
        return false;
      }
      const validIdentity =
        checked.data.roleId === reqRoleId &&
        (!expectedDate || checked.data.date === expectedDate) &&
        checked.data.items.length === reqClubIds.length &&
        checked.data.items.every((item, idx) => item.clubId === reqClubIds[idx]);
      if (!validIdentity) {
        abortController = null;
        emit({
          ...createEmptySaltAlliancesState(reqRoleId),
          error:
            "实时盐场公告响应与当前角色、日期或所选俱乐部顺序不一致，已丢弃过期结果。",
        });
        return false;
      }
      abortController = null;
      emit({
        roleId: reqRoleId,
        loading: false,
        data: checked.data,
        error: null,
        staleBoard: false,
      });
      return true;
    } catch (error) {
      cleanup();
      if (disposed || seq !== reqSeq || activeRoleId !== reqRoleId) {
        return false;
      }
      if (!didTimeout() && (controller.signal.aborted || isAbortError(error))) {
        return false;
      }
      abortController = null;
      const errForFormat = didTimeout()
        ? new DOMException("Request timed out", "TimeoutError")
        : error;
      const isStale =
        !didTimeout() &&
        error instanceof ApiClientError &&
        error.status === 409;
      emit({
        ...createEmptySaltAlliancesState(reqRoleId),
        error: formatWarError(errForFormat, "saltAlliances"),
        staleBoard: isStale,
      });
      return false;
    }
  };

  return {
    getState: () => state,
    setRole,
    clear,
    query,
    dispose,
  };
}

/* ==================== On-Demand Peach Opponent Lineup Controller ==================== */

export interface PeachLineupState {
  roleId: string;
  reportId: string;
  reportUpdatedAt: string;
  activeMemberId: string | null;
  loading: boolean;
  data: PeachLineup | null;
  error: string | null;
  staleReport: boolean;
}

export interface PeachLineupController {
  getState: () => PeachLineupState;
  setContext: (
    nextRoleId: string,
    nextReportId: string,
    nextReportUpdatedAt?: string
  ) => void;
  clear: () => void;
  query: (request: PeachLineupRequest) => Promise<boolean>;
  dispose: () => void;
}

export function createEmptyPeachLineupState(
  roleId: string,
  reportId: string,
  reportUpdatedAt = ""
): PeachLineupState {
  return {
    roleId,
    reportId,
    reportUpdatedAt,
    activeMemberId: null,
    loading: false,
    data: null,
    error: null,
    staleReport: false,
  };
}

export function isLineupStateForReport(
  state: PeachLineupState,
  report: { roleId: string; id: string; updatedAt: string }
): boolean {
  return (
    state.roleId === report.roleId &&
    state.reportId === report.id &&
    state.reportUpdatedAt === report.updatedAt
  );
}

/**
 * Coordinates on-demand `POST /peach/lineup` queries for a single opponent member.
 * - Only runs on explicit click; deduplicates concurrent clicks; never auto-retries.
 * - Verifies all three identities (roleId, reportId, memberId) plus report version (`reportUpdatedAt`).
 * - Clears old results and aborts in-flight requests on role/report/version/tab switch, close, mismatch, or error.
 */
export function createPeachLineupController(options: {
  initialRoleId: string;
  initialReportId: string;
  initialReportUpdatedAt?: string;
  fetchLineup: (
    roleId: string,
    request: PeachLineupRequest,
    signal: AbortSignal
  ) => Promise<PeachLineup>;
  onStateChange: (state: PeachLineupState) => void;
  timeoutMs?: number;
}): PeachLineupController {
  let activeRoleId = options.initialRoleId;
  let activeReportId = options.initialReportId;
  let activeReportUpdatedAt = options.initialReportUpdatedAt ?? "";
  let disposed = false;
  let seq = 0;
  let abortController: AbortController | null = null;
  let state: PeachLineupState = createEmptyPeachLineupState(
    activeRoleId,
    activeReportId,
    activeReportUpdatedAt
  );

  const emit = (next: PeachLineupState) => {
    state = next;
    if (!disposed) {
      options.onStateChange(next);
    }
  };

  const abortInFlight = () => {
    seq += 1;
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
  };

  const setContext = (
    nextRoleId: string,
    nextReportId: string,
    nextReportUpdatedAt = ""
  ) => {
    if (
      nextRoleId === activeRoleId &&
      nextReportId === activeReportId &&
      nextReportUpdatedAt === activeReportUpdatedAt
    ) {
      return;
    }
    activeRoleId = nextRoleId;
    activeReportId = nextReportId;
    activeReportUpdatedAt = nextReportUpdatedAt;
    abortInFlight();
    emit(
      createEmptyPeachLineupState(
        nextRoleId,
        nextReportId,
        nextReportUpdatedAt
      )
    );
  };

  const clear = () => {
    if (disposed) return;
    abortInFlight();
    emit(
      createEmptyPeachLineupState(
        activeRoleId,
        activeReportId,
        activeReportUpdatedAt
      )
    );
  };

  const dispose = () => {
    disposed = true;
    abortInFlight();
    state = createEmptyPeachLineupState(
      activeRoleId,
      activeReportId,
      activeReportUpdatedAt
    );
  };

  const query = async (request: PeachLineupRequest): Promise<boolean> => {
    if (disposed || !activeRoleId || !activeReportId || state.loading) {
      return false;
    }

    const reqParsed = PeachLineupRequestSchema.safeParse(request);
    if (
      !reqParsed.success ||
      reqParsed.data.reportId !== activeReportId ||
      (activeReportUpdatedAt &&
        reqParsed.data.expectedUpdatedAt !== activeReportUpdatedAt)
    ) {
      emit({
        ...createEmptyPeachLineupState(
          activeRoleId,
          activeReportId,
          activeReportUpdatedAt
        ),
        error: "对手成员编号或战报参数不符合契约要求，无法查询当前阵容。",
      });
      return false;
    }

    const reqRoleId = activeRoleId;
    const reqReportId = activeReportId;
    const reqReportUpdatedAt = activeReportUpdatedAt;
    const reqMemberId = reqParsed.data.memberId;
    const reqSeq = ++seq;
    const { controller, didTimeout, cleanup } = createAbortWithTimeout(
      options.timeoutMs ?? 45_000
    );
    abortController = controller;

    emit({
      roleId: reqRoleId,
      reportId: reqReportId,
      reportUpdatedAt: reqReportUpdatedAt,
      activeMemberId: reqMemberId,
      loading: true,
      data: null,
      error: null,
      staleReport: false,
    });

    try {
      const result = await options.fetchLineup(
        reqRoleId,
        reqParsed.data,
        controller.signal
      );
      cleanup();
      if (
        disposed ||
        controller.signal.aborted ||
        seq !== reqSeq ||
        activeRoleId !== reqRoleId ||
        activeReportId !== reqReportId ||
        activeReportUpdatedAt !== reqReportUpdatedAt
      ) {
        return false;
      }
      const checked = PeachLineupSchema.safeParse(result);
      if (
        !checked.success ||
        checked.data.roleId !== reqRoleId ||
        checked.data.reportId !== reqReportId ||
        checked.data.memberId !== reqMemberId
      ) {
        abortController = null;
        emit({
          ...createEmptyPeachLineupState(
            reqRoleId,
            reqReportId,
            reqReportUpdatedAt
          ),
          activeMemberId: reqMemberId,
          error:
            "当前阵容响应与目标角色、战报或对手成员不一致，已丢弃过期结果。",
        });
        return false;
      }
      abortController = null;
      emit({
        roleId: reqRoleId,
        reportId: reqReportId,
        reportUpdatedAt: reqReportUpdatedAt,
        activeMemberId: reqMemberId,
        loading: false,
        data: checked.data,
        error: null,
        staleReport: false,
      });
      return true;
    } catch (error) {
      cleanup();
      if (
        disposed ||
        seq !== reqSeq ||
        activeRoleId !== reqRoleId ||
        activeReportId !== reqReportId ||
        activeReportUpdatedAt !== reqReportUpdatedAt
      ) {
        return false;
      }
      if (!didTimeout() && (controller.signal.aborted || isAbortError(error))) {
        return false;
      }
      abortController = null;
      const errForFormat = didTimeout()
        ? new DOMException("Request timed out", "TimeoutError")
        : error;
      const isStale =
        !didTimeout() &&
        error instanceof ApiClientError &&
        error.status === 409;
      emit({
        ...createEmptyPeachLineupState(
          reqRoleId,
          reqReportId,
          reqReportUpdatedAt
        ),
        activeMemberId: reqMemberId,
        error: formatWarError(errForFormat, "peachLineup"),
        staleReport: isStale,
      });
      return false;
    }
  };

  return {
    getState: () => state,
    setContext,
    clear,
    query,
    dispose,
  };
}
