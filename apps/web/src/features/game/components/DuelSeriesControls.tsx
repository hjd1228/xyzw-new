import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DuelSeriesLookupSchema,
  DuelSeriesSchema,
  StartDuelSeriesSchema,
  type DuelSeries,
} from "@xyzw/contracts";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Alert } from "@/components/ui/Alert";
import { generateResourceBatchRequestId } from "../resourceBatches";
import { parseSafeDuelTargetId } from "../rankings";
import { exportDuelSeriesPng } from "../reportCanvasExport";

function isRunning(series?: DuelSeries | null) {
  return series?.status === "running" || series?.status === "stopping";
}
export function useDuelSeries(roleId: string) {
  const client = useQueryClient();
  const base =
    "/api/v1/game/roles/" + encodeURIComponent(roleId) + "/duel-series";
  const queryKey = ["game", "duel-series", roleId];
  const [count, setCount] = useState("1");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [unknown, setUnknown] = useState<string | null>(null);
  const operation = useRef(false);
  const query = useQuery({
    queryKey,
    staleTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const { series } = DuelSeriesLookupSchema.parse(
        await apiFetch<unknown>(base, { signal, cache: "no-store" }),
      );
      if (series && series.roleId !== roleId) throw new Error("切磋角色不一致");
      return series;
    },
    refetchInterval: (q) => (isRunning(q.state.data) ? 1300 : false),
  });
  const series = query.data;
  const active = isRunning(series);
  useEffect(() => {
    if (!series || isRunning(series)) return;
    for (const mode of ["duel", undefined] as const)
      void client.invalidateQueries({
        queryKey: queryKeys.gameBattleReports(roleId, mode),
      });
  }, [series?.requestId, series?.status, client, roleId]);
  useEffect(() => {
    setError("");
    setUnknown(null);
    setCount("1");
  }, [roleId]);

  const submit = async (selection?: DuelSeries["selection"]) => {
    if (operation.current || (selection && (active || unknown))) return;
    const id = selection
      ? generateResourceBatchRequestId()
      : (unknown ?? series?.requestId);
    if (!id) return;
    const checking = !selection && Boolean(unknown);
    const input =
      selection &&
      StartDuelSeriesSchema.safeParse({ requestId: id, selection });
    if (input && !input.success) {
      setError("请核对对手 ID 和切磋次数（1–500）。");
      return;
    }
    operation.current = true;
    setSending(true);
    setError("");
    try {
      await client.cancelQueries({ queryKey });
      const url = selection
        ? base
        : base + "/" + id + (checking ? "" : "/stop");
      const result = DuelSeriesSchema.parse(
        await apiFetch<unknown>(
          url,
          checking
            ? { cache: "no-store" }
            : {
                method: "POST",
                body: input?.success ? JSON.stringify(input.data) : undefined,
              },
        ),
      );
      if (result.roleId !== roleId || result.requestId !== id)
        throw new Error("回执角色或请求号不一致");
      setUnknown(null);
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, result);
    } catch (e) {
      if (checking && e instanceof ApiClientError && e.status === 404) {
        setUnknown(null);
        setError("服务端未查到本次请求，请核对最近战报后再开始。");
      } else if (
        selection &&
        (!(e instanceof ApiClientError) || e.status >= 500 || e.status < 400)
      ) {
        setUnknown(id);
        setError("提交结果待核对，请按原请求号查询。");
      } else
        setError(
          e instanceof ApiClientError
            ? e.message
            : "切磋请求失败，请重新查询进度。",
        );
      void query.refetch();
    } finally {
      setSending(false);
      operation.current = false;
    }
  };
  function start(target: string, single: () => void) {
    if (active || sending || unknown || operation.current) return;
    const targetId = parseSafeDuelTargetId(target);
    if (!targetId || !/^[1-9]\d{0,2}$/.test(count) || Number(count) > 500) {
      setError("请输入有效的对手 ID 和 1–500 的整数次数。");
      return;
    }
    setError("");
    if (count === "1") single();
    else void submit({ source: "player", count: Number(count), targetId });
  }
  return {
    count,
    setCount,
    start,
    submit,
    series,
    active,
    busy: active || sending || !!unknown,
    sending,
    unknown,
    error: error || (query.isError ? "读取切磋进度失败，请重查。" : ""),
    refresh: query.refetch,
  };
}

type Controls = ReturnType<typeof useDuelSeries>;
export function DuelSeriesControls({
  control,
  disabled,
  peach = false,
}: {
  control: Controls;
  disabled?: boolean;
  peach?: boolean;
}) {
  const { series, active, busy, count, setCount } = control;
  const rounds = series?.rounds ?? [];
  const selection = series?.selection;
  const wins = rounds.filter((r) => r.outcome === "win").length;
  const losses = rounds.filter((r) => r.outcome === "loss").length;
  const total =
    selection?.source === "player"
      ? selection.count
      : selection?.targetIds.length;
  return (
    <div className="min-w-0 space-y-2 text-[13px]">
      {!peach && (
        <label className="flex items-center gap-3">
          <span className="shrink-0">切磋次数</span>
          <input
            type="range"
            className="min-w-0 flex-1 accent-[var(--accent-primary)]"
            min={1}
            max={500}
            aria-label="调整切磋次数"
            value={Number(count) || 1}
            disabled={busy || disabled}
            onChange={(e) => setCount(e.target.value)}
          />
          <Input
            className="h-9 w-20"
            aria-label="切磋次数"
            type="number"
            inputMode="numeric"
            min={1}
            max={500}
            step={1}
            value={count}
            disabled={busy || disabled}
            onChange={(e) => setCount(e.target.value)}
          />
        </label>
      )}
      {control.error && (
        <Alert tone="warn">
          {control.error}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={control.sending}
            onClick={() =>
              void (control.unknown ? control.submit() : control.refresh())
            }
          >
            重查进度
          </Button>
        </Alert>
      )}
      {series && (active || peach === (selection?.source === "peach")) && (
        <section className="space-y-2 rounded-[12px] border border-[var(--border-subtle)] p-3">
          <div
            className="flex flex-wrap items-center justify-between gap-2"
            aria-live="polite"
          >
            <strong>
              {selection?.source === "player"
                ? "对手 " + selection.targetId
                : "蟠桃园"}{" "}
              · {rounds.length}/{total} 场
            </strong>
            <span>
              {wins} 胜 · {losses} 负
              {rounds.length > wins + losses
                ? " · 待核对 " + (rounds.length - wins - losses)
                : ""}
            </span>
          </div>
          <progress
            className="block h-1 w-full accent-[var(--accent-primary)]"
            aria-label="切磋进度"
            value={rounds.length}
            max={total}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {
                {
                  running: "切磋中",
                  stopping: "当前场结束后停止",
                  completed: "切磋完成",
                  stopped: "已停止",
                  interrupted: "切磋中断",
                }[series.status]
              }
            </span>
            {!active && rounds.length > 0 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => exportDuelSeriesPng(series)}
              >
                下载战果图片
              </Button>
            )}
            {active && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={series.status === "stopping" || control.sending}
                onClick={() => void control.submit()}
              >
                {series.status === "stopping" ? "正在停止…" : "停止切磋"}
              </Button>
            )}
          </div>
          {series.message && (
            <Alert tone="warn">
              {series.message}
              {series.inFlight ? " · 对手 " + series.inFlight : ""}
            </Alert>
          )}
          {rounds.length > 0 && (
            <details open={active}>
              <summary className="cursor-pointer">
                战斗日志 · {rounds.length} 条
              </summary>
              <ol className="max-h-40 overflow-y-auto text-[12px] tabular-nums">
                {rounds
                  .slice()
                  .reverse()
                  .map((r, i) => (
                    <li
                      className="flex justify-between gap-2 py-1"
                      key={r.reportId}
                    >
                      <span>
                        第 {rounds.length - i} 场 · {r.targetId}
                      </span>
                      <span>
                        掉将 {r.selfDefeated ?? "—"} /{" "}
                        {r.opponentDefeated ?? "—"}
                      </span>
                      <span>
                        {r.outcome === "win"
                          ? "胜利"
                          : r.outcome === "loss"
                            ? "失败"
                            : "结果未知"}
                      </span>
                    </li>
                  ))}
              </ol>
            </details>
          )}
        </section>
      )}
    </div>
  );
}

export function PeachDuelSeries({
  roleId,
  opponent,
  date,
  reportId,
}: {
  roleId: string;
  opponent: { id?: string | null; members: Array<{ id?: string | null }> };
  date: string;
  reportId?: string;
}) {
  const control = useDuelSeries(roleId);
  const ids = [
    ...new Set(
      opponent.members.flatMap((m) => {
        const id = parseSafeDuelTargetId(m.id ?? "");
        return id === null ? [] : [id];
      }),
    ),
  ];
  const club = opponent.id;
  return (
    <div className="space-y-2">
      <DuelSeriesControls control={control} peach />
      {!control.active && (
        <Button
          type="button"
          size="sm"
          disabled={!club || !ids.length || control.busy}
          onClick={() =>
            club &&
            void control.submit({
              source: "peach",
              date,
              reportId,
              opponentClubId: club,
              targetIds: ids,
            })
          }
        >
          切磋全部（{ids.length} 场）
        </Button>
      )}
    </div>
  );
}
