import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  FullLineupPreviewSchema,
  FullLineupReceiptSchema,
  fullLineupStageLabels,
  type CloudLineup,
  type FullLineupPreview,
  type FullLineupReceipt,
} from "@xyzw/contracts";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { Button } from "@/components/ui/Button";
import { Alert } from "@/components/ui/Alert";
import { generateResourceBatchRequestId } from "../resourceBatches";

export function useFullLineupRestore(roleId: string) {
  const client = useQueryClient();
  const panel = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<FullLineupPreview | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const lock = useRef(false);
  const base = "/api/v1/game/roles/" + encodeURIComponent(roleId) + "/lineups";
  const key = "xyzw.full-lineup." + roleId;
  const [requestId, setRequestId] = useState<string | null>(null);
  useEffect(() => {
    setPreview(null);
    setError("");
    setName("");
    try {
      setRequestId(sessionStorage.getItem(key));
    } catch {
      setRequestId(null);
    }
  }, [key]);
  const queryKey = ["game", "restore", roleId, requestId];
  const query = useQuery({
    queryKey,
    enabled: Boolean(requestId),
    retry: false,
    queryFn: async ({ signal }) => {
      const receipt = FullLineupReceiptSchema.parse(
        await apiFetch<unknown>(
          base + "/restores/" + encodeURIComponent(requestId!),
          { signal, cache: "no-store" },
        ),
      );
      if (receipt.roleId !== roleId || receipt.requestId !== requestId)
        throw new Error("阵容回执范围不匹配");
      return receipt;
    },
    refetchInterval: (q) => (q.state.data?.status === "running" ? 1200 : false),
  });
  const receipt = query.data;
  const active = !!requestId && (!receipt || receipt.status === "running");
  useEffect(() => {
    if (receipt && receipt.status !== "running") {
      void client.invalidateQueries({
        queryKey: queryKeys.gameCurrentLineups(roleId),
      });
    }
  }, [receipt?.status, receipt?.requestId, client, roleId]);

  function remember(id: string | null) {
    setRequestId(id);
    try {
      if (id) sessionStorage.setItem(key, id);
      else sessionStorage.removeItem(key);
    } catch {
      /* The in-memory receipt remains available in this tab. */
    }
  }
  const prepare = async (item: CloudLineup) => {
    if (lock.current || active) return;
    lock.current = true;
    setName(item.name);
    setLoading(true);
    setError("");
    setPreview(null);
    remember(null);
    requestAnimationFrame(() =>
      panel.current?.scrollIntoView({ block: "nearest" }),
    );
    try {
      const data = FullLineupPreviewSchema.parse(
        await apiFetch<unknown>(base + "/" + item.id + "/restore/preview", {
          method: "POST",
          body: JSON.stringify({ expectedUpdatedAt: item.updatedAt }),
        }),
      );
      if (
        data.lineupId !== item.id ||
        data.roleId !== roleId ||
        data.updatedAt !== item.updatedAt
      )
        throw new Error();
      setPreview(data);
      requestAnimationFrame(() =>
        panel.current?.scrollIntoView({ block: "center" }),
      );
    } catch (e) {
      setError(
        e instanceof ApiClientError
          ? e.message
          : "完整阵容预览失败，请重新同步。",
      );
    } finally {
      lock.current = false;
      setLoading(false);
    }
  };
  const confirm = async () => {
    if (!preview || lock.current || active) return;
    lock.current = true;
    const id = generateResourceBatchRequestId();
    setError("");
    setLoading(true);
    setPreview(null);
    try {
      try {
        sessionStorage.setItem(key, id);
      } catch {
        /* Continue with the local request id. */
      }
      const result = FullLineupReceiptSchema.parse(
        await apiFetch<unknown>(base + "/" + preview.lineupId + "/restore", {
          method: "POST",
          body: JSON.stringify({
            requestId: id,
            updatedAt: preview.updatedAt,
            previewHash: preview.previewHash,
          }),
        }),
      );
      if (
        result.roleId !== roleId ||
        result.requestId !== id ||
        result.lineupId !== preview.lineupId
      )
        throw new Error();
      client.setQueryData(["game", "restore", roleId, id], result);
      remember(id);
    } catch (e) {
      if (e instanceof ApiClientError && e.status >= 400 && e.status < 500) {
        remember(null);
        setError(e.message);
      } else {
        remember(id);
        setError("提交结果待核对，正在按原请求号查询。");
      }
    } finally {
      lock.current = false;
      setLoading(false);
    }
  };
  return {
    preview,
    name,
    error,
    loading,
    receipt,
    busy: active || loading,
    prepare,
    confirm,
    panel,
    dismiss: () => {
      remember(null);
      setPreview(null);
      setError("");
    },
    refresh: query.refetch,
    failed: query.isError,
    missing:
      query.error instanceof ApiClientError && query.error.status === 404,
  };
}

const receiptLabels: Record<FullLineupReceipt["status"], string> = {
  running: "正在应用阵容",
  applied: "阵容已核对",
  interrupted: "应用中断，请核对已完成步骤",
  rejected: "本次未开始恢复",
};
export function FullLineupRestore({
  state,
}: {
  state: ReturnType<typeof useFullLineupRestore>;
}) {
  const { preview, name, receipt, error, failed, loading } = state;
  if (!preview && !receipt && !failed && !loading && !error) return null;
  return (
    <div
      className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 text-[13px]"
      ref={state.panel}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>
          {receipt
            ? receiptLabels[receipt.status]
            : loading
              ? "正在核对完整阵容…"
              : "整套应用"}
          {name && " · " + name}
        </strong>
        {(!state.busy || state.missing) && (
          <Button size="sm" variant="secondary" onClick={state.dismiss}>
            {preview ? "取消" : "关闭"}
          </Button>
        )}
      </div>
      {error && !receipt && <Alert tone="warn">{error}</Alert>}
      {failed && (
        <Alert tone="warn">
          暂未取得这次应用的回执。
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void state.refresh()}
          >
            重查回执
          </Button>
        </Alert>
      )}
      {preview && (
        <>
          <Alert tone="warn">
            请在 2
            分钟内确认。互换、重生、科技重置和装配可能影响其他阵容并消耗游戏资源。中断后已完成的操作仍然生效。
          </Alert>
          {preview.notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
          {preview.stages.map(({ stage, targets }) => (
            <details
              key={stage}
              open={
                stage === "team" ||
                stage === "battle" ||
                stage === "growth" ||
                stage === "research"
              }
            >
              <summary className="cursor-pointer font-medium">
                {fullLineupStageLabels[stage]} · {targets.length}
              </summary>
              <ul className="max-h-36 space-y-1 overflow-y-auto py-1 pl-4 text-[12px] text-[var(--ink-secondary)]">
                {targets.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </details>
          ))}
          <Button
            className="w-full"
            disabled={state.busy}
            onClick={() => void state.confirm()}
          >
            确认应用整套阵容
          </Button>
        </>
      )}
      {receipt && (
        <div className="space-y-1.5" aria-live="polite">
          {receipt.stages.map((s) => (
            <div key={s.stage} className="flex justify-between gap-3">
              <span>{fullLineupStageLabels[s.stage]}</span>
              <span>
                {s.status === "verified"
                  ? "已核对"
                  : s.status === "waiting"
                    ? "待执行"
                    : receipt.status === "running"
                      ? "执行中"
                      : "待核对"}{" "}
                · {s.writes} 步
              </span>
            </div>
          ))}
          {receipt.pending && <p>当前步骤 · {receipt.pending}</p>}
          {receipt.message && <Alert tone="warn">{receipt.message}</Alert>}
        </div>
      )}
    </div>
  );
}
