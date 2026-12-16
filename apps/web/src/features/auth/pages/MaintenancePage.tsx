import { Link } from "react-router";
import { CheckCircle2, RefreshCw, Wrench } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { useMaintenanceQuery } from "@/lib/system-api";

export function MaintenancePage() {
  const maintenanceQuery = useMaintenanceQuery();
  const config = maintenanceQuery.data;
  const isMaintenanceActive = config?.enabled ?? true;

  return (
    <Panel className="w-full max-w-[440px] p-6 space-y-4 text-center">
      <div
        className={`mx-auto flex h-11 w-11 items-center justify-center rounded-[12px] ${
          isMaintenanceActive
            ? "bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
            : "bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
        }`}
      >
        {isMaintenanceActive ? (
          <Wrench className="h-5 w-5" />
        ) : (
          <CheckCircle2 className="h-5 w-5" />
        )}
      </div>

      <div className="space-y-1.5">
        <h1 className="text-[17px] font-semibold text-[var(--ink-primary)]">
          {maintenanceQuery.isPending
            ? "正在检查系统状态..."
            : isMaintenanceActive
              ? (config?.title ?? "系统正在例行维护")
              : "维护已结束，服务已恢复"}
        </h1>
        <p className="text-[13px] leading-5 text-[var(--ink-secondary)]">
          {isMaintenanceActive
            ? (config?.message ??
              "管理员已开启全局维护模式，普通账号访问暂时暂停，请稍后刷新重试。")
            : "当前全局维护模式已关闭，你可以立即返回工作台继续使用。"}
        </p>
        {isMaintenanceActive && config?.estimatedEndAt && (
          <p className="pt-1 font-mono text-[12px] text-[var(--ink-muted)] tabular-nums">
            预计恢复时间：{new Date(config.estimatedEndAt).toLocaleString()}
          </p>
        )}
      </div>

      {maintenanceQuery.isError && (
        <Alert tone="danger">无法获取最新维护状态，请稍后再试。</Alert>
      )}

      <div className="flex flex-wrap justify-center gap-2 pt-1">
        <Button
          variant="secondary"
          size="sm"
          disabled={maintenanceQuery.isFetching}
          onClick={() => void maintenanceQuery.refetch()}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${maintenanceQuery.isFetching ? "animate-spin" : ""}`}
          />
          重新检查
        </Button>

        {isMaintenanceActive ? (
          <>
            <Button variant="secondary" size="sm" asChild>
              <Link to="/" className="no-underline">
                返回首页
              </Link>
            </Button>
            <Button size="sm" asChild>
              <Link to="/login" className="no-underline">
                管理员登录
              </Link>
            </Button>
          </>
        ) : (
          <Button size="sm" asChild>
            <Link to="/workspace/tokens" className="no-underline">
              返回工作台
            </Link>
          </Button>
        )}
      </div>
    </Panel>
  );
}
