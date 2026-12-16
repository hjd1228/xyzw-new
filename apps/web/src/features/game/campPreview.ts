import {
  CAMP_DAILY_LIMIT,
  CampPreviewRequestSchema,
  type CampPreview,
  type CampPreviewRequest,
} from "@xyzw/contracts";
import { ApiClientError } from "@/lib/api-client";

export type CampPreviewStatus = CampPreview["status"];
export type CampPreviewTargetReason = CampPreview["targets"][number]["reason"];

export interface CampPreviewStatusMeta {
  label: string;
  alertTone: "info" | "ok" | "warn" | "danger";
  badgeTone: "neutral" | "accent" | "ok" | "warn" | "danger";
  description: string;
}

export const CAMP_PREVIEW_STATUS_META: Readonly<
  Record<CampPreviewStatus, CampPreviewStatusMeta>
> = {
  outside_window: {
    label: "预计未开放，本次未连接游戏",
    alertTone: "info",
    badgeTone: "neutral",
    description:
      "按参考界面估算上海周二至周四 10:00–22:00（不含结束时刻）开放，尚未获实服确认；当前处于预计窗口外，未连接游戏服。",
  },
  incomplete: {
    label: "数据不完整，无法可靠试算",
    alertTone: "warn",
    badgeTone: "warn",
    description:
      "缺少当日挑战次数、对手或防守节点数据，未推断可挑战目标，请稍后再试。",
  },
  stale: {
    label: "数据已过期，无法可靠试算",
    alertTone: "warn",
    badgeTone: "warn",
    description:
      "查询跨日、跨出开放时段或仅有其他日期的次数记录，请重新点击试算核对。",
  },
  reserved: {
    label: "已保留全部余量",
    alertTone: "info",
    badgeTone: "neutral",
    description:
      "当前剩余挑战次数不超过本次试算保留次数，本轮不规划候选目标。",
  },
  exhausted: {
    label: "今日次数已用完",
    alertTone: "info",
    badgeTone: "neutral",
    description: `按每日上限 ${CAMP_DAILY_LIMIT} 次计算，今日挑战次数已耗尽。`,
  },
  no_target: {
    label: "暂无可选目标",
    alertTone: "info",
    badgeTone: "neutral",
    description: "当日没有符合条件的可选防守目标。",
  },
  ready: {
    label: "本轮候选目标（仅试算，未执行）",
    alertTone: "ok",
    badgeTone: "ok",
    description:
      "以上为只读试算结果，ready 不代表已经执行挑战，也不承诺与实服或自动调度选敌一致。",
  },
};

export const CAMP_TARGET_REASON_META: Readonly<
  Record<
    CampPreviewTargetReason,
    { label: string; tone: "neutral" | "accent" | "ok" | "warn" | "danger" }
  >
> = {
  candidate: { label: "候选", tone: "accent" },
  defeated: { label: "已击破", tone: "neutral" },
  duplicate: { label: "重复目标", tone: "neutral" },
  limit: { label: "超出本轮上限", tone: "warn" },
  reserved: { label: "保留次数", tone: "neutral" },
  exhausted: { label: "次数用尽", tone: "danger" },
};

export function formatCampCount(value: number | null): string {
  return value === null ? "未知" : String(value);
}

export function formatCampWindowSource(
  source: CampPreview["windowSource"]
): string {
  if (source === "estimated") {
    return "预计时段（参考估算：上海周二至周四 10:00–22:00）";
  }
  return "预计时段";
}

export function parseCampReserveCountInput(raw: string):
  | { ok: true; request: CampPreviewRequest; reserveCount: number }
  | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { ok: true, request: {}, reserveCount: 0 };
  }
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      error: `保留次数必须是 0 至 ${CAMP_DAILY_LIMIT} 之间的整数。`,
    };
  }
  const num = Number(trimmed);
  const parsed = CampPreviewRequestSchema.safeParse({ reserveCount: num });
  if (!parsed.success) {
    return {
      ok: false,
      error: `保留次数必须是 0 至 ${CAMP_DAILY_LIMIT} 之间的整数。`,
    };
  }
  return {
    ok: true,
    request: num === 0 ? {} : { reserveCount: num },
    reserveCount: num,
  };
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

export function formatCampPreviewError(error: unknown): string {
  if (error instanceof ApiClientError) {
    const detail = error.message.trim();
    if (error.status === 409) {
      return detail
        ? `角色当前占用或暂停（409）：${detail}`
        : "角色当前处于占用、暂停或冷却状态（409），请稍后再试。";
    }
    if (error.status === 429) {
      return detail
        ? `请求过于频繁（429）：${detail}，请稍后再试。`
        : "营地试算请求过于频繁，请稍后再试。";
    }
    if (error.status === 502) {
      return detail
        ? `服务端连接或回包异常（502）：${detail}`
        : "游戏服连接失败或返回数据异常（502），请稍后重试。";
    }
    if (error.status === 503) {
      return detail
        ? `服务端暂不可用（503）：${detail}`
        : "游戏协议未配置或系统维护中（503），请稍后再试。";
    }
    if (error.status === 400) {
      return detail || `试算参数无效，保留次数须为 0 至 ${CAMP_DAILY_LIMIT} 的整数。`;
    }
    if (error.status === 404) {
      return detail || "未找到该角色或无权访问。";
    }
    return detail || "营地只读预览请求失败，请稍后重试。";
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return "营地只读预览请求失败，请稍后重试。";
}

export interface CampPreviewState {
  loading: boolean;
  data: CampPreview | null;
  error: string | null;
}

export interface CampPreviewController {
  getState: () => CampPreviewState;
  getRoleId: () => string;
  setRole: (nextRoleId: string) => void;
  clearResult: () => void;
  cancelAndClear: () => void;
  dispose: () => void;
  run: (request?: CampPreviewRequest) => Promise<boolean>;
}

/**
 * Coordinates user-initiated camp preview requests with strict isolation:
 * - Never auto-runs or auto-retries.
 * - Deduplicates concurrent duplicate clicks while in flight.
 * - Aborts in-flight requests and clears state on role switch or dialog close.
 * - Rejects late or mismatched roleId responses so stale data can never overwrite the active role.
 */
export function createCampPreviewController(options: {
  initialRoleId: string;
  fetcher: (
    roleId: string,
    request: CampPreviewRequest,
    signal: AbortSignal
  ) => Promise<CampPreview>;
  onStateChange: (state: CampPreviewState) => void;
}): CampPreviewController {
  let activeRoleId = options.initialRoleId;
  let seq = 0;
  let abortController: AbortController | null = null;
  let state: CampPreviewState = {
    loading: false,
    data: null,
    error: null,
  };

  const emit = (next: CampPreviewState) => {
    state = next;
    options.onStateChange(next);
  };

  const abortInFlight = () => {
    seq += 1;
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
  };

  const clearResult = () => {
    if (state.loading) return;
    if (state.data === null && state.error === null) return;
    emit({ loading: false, data: null, error: null });
  };

  const cancelAndClear = () => {
    abortInFlight();
    emit({ loading: false, data: null, error: null });
  };

  const dispose = () => {
    abortInFlight();
    state = { loading: false, data: null, error: null };
  };

  const setRole = (nextRoleId: string) => {
    if (nextRoleId === activeRoleId) return;
    activeRoleId = nextRoleId;
    cancelAndClear();
  };

  const run = async (request: CampPreviewRequest = {}): Promise<boolean> => {
    if (state.loading || !activeRoleId) {
      return false;
    }
    const reqRoleId = activeRoleId;
    const reqSeq = ++seq;
    const controller = new AbortController();
    abortController = controller;

    emit({ loading: true, data: null, error: null });

    try {
      const result = await options.fetcher(reqRoleId, request, controller.signal);
      if (
        controller.signal.aborted ||
        seq !== reqSeq ||
        activeRoleId !== reqRoleId
      ) {
        return false;
      }
      if (result.roleId !== reqRoleId) {
        abortController = null;
        emit({
          loading: false,
          data: null,
          error: "营地预览响应与当前角色不匹配，已丢弃过期结果。",
        });
        return false;
      }
      abortController = null;
      emit({ loading: false, data: result, error: null });
      return true;
    } catch (error) {
      if (
        controller.signal.aborted ||
        isAbortError(error) ||
        seq !== reqSeq ||
        activeRoleId !== reqRoleId
      ) {
        return false;
      }
      abortController = null;
      emit({
        loading: false,
        data: null,
        error: formatCampPreviewError(error),
      });
      return false;
    }
  };

  return {
    getState: () => state,
    getRoleId: () => activeRoleId,
    setRole,
    clearResult,
    cancelAndClear,
    dispose,
    run,
  };
}
