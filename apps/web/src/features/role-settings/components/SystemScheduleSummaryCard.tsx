import { Clock, ShieldAlert } from "lucide-react";
import { describeSystemCron } from "@xyzw/contracts";
import { Badge } from "@/components/ui/Badge";
import { useSystemTaskSchedulesQuery } from "@/lib/system-api";
import { getRequiredModuleForSetting } from "@/features/role-settings/support";

const NO_KICK_ITEMS = [
  { key: "login.noKickSaturdaySalt", label: "周六盐场 19:45–21:10" },
  { key: "login.noKickSundayPeach", label: "周日蟠桃 19:45–20:35" },
  { key: "login.noKickSundayMonthly", label: "周日月赛 19:45–21:35" },
  { key: "login.noKickArenaWindow", label: "竞技场 21:45–22:00" },
] as const;

interface SystemScheduleSummaryCardProps {
  values: Record<string, boolean | string | number | null | undefined>;
  onOpenLogin: () => void;
}

export function SystemSwitchTimeBadge({ taskKey }: { taskKey: string }) {
  const query = useSystemTaskSchedulesQuery(true);
  if (!query.data) return null;
  const rawModule = getRequiredModuleForSetting(taskKey);
  if (rawModule === "global") return null;
  const custom = (query.data.switches ?? []).find((sw) => sw.taskKey === taskKey);
  if (!custom) return null;
  return (
    <Badge tone={custom.enabled ? "accent" : "neutral"}>
      {custom.enabled ? describeSystemCron(custom.cronExpression) : "定时已停"}
    </Badge>
  );
}

export function SystemScheduleSummaryCard({
  values,
  onOpenLogin,
}: SystemScheduleSummaryCardProps) {
  const query = useSystemTaskSchedulesQuery(true);
  const enabledCount = (query.data?.switches ?? []).filter(
    (sw) => sw.enabled,
  ).length;

  return (
    <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3.5 py-2.5 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
        <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
        <span className="font-medium text-[var(--ink-primary)]">
          系统调度（北京时间）
        </span>
        <Badge tone={enabledCount > 0 ? "ok" : "neutral"}>
          {query.isLoading
            ? "读取中..."
            : enabledCount > 0
              ? `已配置 ${enabledCount} 项开关定时`
              : "管理员暂未启用开关定时"}
        </Badge>
        <span className="text-[11px] text-[var(--ink-muted)]">
          开启对应开关后将按各开关设定时间自动触发，无需额外配置。
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--status-warn)]" />
        <button
          type="button"
          onClick={onOpenLogin}
          className="cursor-pointer font-medium text-[var(--ink-primary)] hover:text-[var(--accent-primary)]"
        >
          不顶号时间
        </button>
        {NO_KICK_ITEMS.map((item) => {
          const enabled = Boolean(values[item.key]);
          return (
            <Badge key={item.key} tone={enabled ? "ok" : "neutral"}>
              {item.label}
              {enabled ? "（已开启）" : "（未开启）"}
            </Badge>
          );
        })}
      </div>
    </div>
  );
}
