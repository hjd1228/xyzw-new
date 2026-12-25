import { useMemo, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { ApiClientError } from "@/lib/api-client";
import { useWorkspaceStore } from "@/stores/workspace.store";
import {
  useRoleServersQuery,
  useSwitchRoleServerMutation,
} from "@/features/game/api";
import type { QuickActionProps } from "./quickActionShared";

export function SwitchServerContent({ role, onClose }: QuickActionProps) {
  const setActiveRole = useWorkspaceStore((s) => s.setActiveRole);
  const serversQuery = useRoleServersQuery(role.id, true);
  const switchMutation = useSwitchRoleServerMutation(role.id);
  const [selectedTarget, setSelectedTarget] = useState<{
    id: string;
    serverId?: number;
  } | null>(null);
  const [serverKeyword, setServerKeyword] = useState("");
  const [notice, setNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);

  const items = serversQuery.data?.items ?? [];
  const targetCurrent =
    selectedTarget !== null &&
    items.some(
      (item) =>
        item.id === selectedTarget.id && item.serverId === selectedTarget.serverId
    );
  const filteredItems = useMemo(() => {
    const q = serverKeyword.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (srv) =>
        srv.name.toLowerCase().includes(q) ||
        srv.server.toLowerCase().includes(q) ||
        String(srv.serverId ?? "").includes(q) ||
        srv.id.toLowerCase().includes(q)
    );
  }, [items, serverKeyword]);

  const handleSwitch = async () => {
    if (!selectedTarget || !targetCurrent) return;
    setNotice(null);
    try {
      const switched = await switchMutation.mutateAsync(selectedTarget);
      setActiveRole({
        id: switched.id,
        name: switched.name,
        server: switched.server,
        connectionState: switched.connectionState,
      });
      setNotice({
        tone: "ok",
        message: `已切换至「${switched.name} · ${switched.server}」，原角色与设置已保留。`,
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "切换区服失败",
      });
    }
  };

  return (
    <div className="space-y-4">
      {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}
      {serversQuery.isError && (
        <Alert tone="danger">
          {serversQuery.error instanceof ApiClientError
            ? serversQuery.error.message
            : "查询区服列表失败，请确认该角色已绑定授权账号且外部授权服务已配置。"}
        </Alert>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-[var(--ink-secondary)]">
          当前区服：
          <strong className="font-mono text-[var(--ink-primary)]">
            {role.server}
          </strong>
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={serversQuery.isFetching}
          onClick={() => void serversQuery.refetch()}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${serversQuery.isFetching ? "animate-spin" : ""}`}
          />
          拉取同账号区服
        </Button>
      </div>

      <Alert tone="info">
        支持外部授权角色及同账号已核验的微信直连扫码角色直接切换；若目标为尚未导入的新区服，请先在同一登录会话中重新微信扫码授权后再拉取区服列表。切区保留原角色与现有配置，无扣费、无重置。
      </Alert>

      {serversQuery.isFetching && items.length === 0 && (
        <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 text-center text-[12px] text-[var(--ink-muted)]">
          正在拉取同账号区服列表...
        </div>
      )}

      {items.length > 0 && (
        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <Input
              value={serverKeyword}
              onChange={(e) => setServerKeyword(e.target.value)}
              placeholder="搜索目标区服或角色名..."
              className="h-8 pl-8 text-[12px]"
            />
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-[var(--border-subtle)] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]">
            {filteredItems.map((srv) => (
              <label
                key={srv.id}
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-[13px] cursor-pointer hover:bg-[var(--surface-fill)]/50"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="target-server"
                    checked={
                      selectedTarget?.id === srv.id &&
                      selectedTarget.serverId === srv.serverId
                    }
                    onChange={() =>
                      setSelectedTarget({ id: srv.id, serverId: srv.serverId })
                    }
                    className="accent-[var(--accent-primary)]"
                  />
                  <span className="font-medium text-[var(--ink-primary)]">
                    {srv.name}
                  </span>
                </div>
                <Badge
                  tone="neutral"
                  className="font-mono"
                  title={srv.serverId?.toString()}
                >
                  {srv.server}
                  {srv.slot ? ` · 分号 ${srv.slot}` : ""}
                </Badge>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
        <Button
          disabled={!targetCurrent || switchMutation.isPending}
          onClick={() => void handleSwitch()}
        >
          {switchMutation.isPending ? "切换中..." : "确认切区"}
        </Button>
      </div>
    </div>
  );
}
