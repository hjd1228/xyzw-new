import { RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { ApiClientError } from "@/lib/api-client";
import { useAnnouncementsQuery } from "@/lib/system-api";

interface AnnouncementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AnnouncementDialog({
  open,
  onOpenChange,
}: AnnouncementDialogProps) {
  const announcementsQuery = useAnnouncementsQuery(open);
  const items = announcementsQuery.data?.items ?? [];

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="最新公告通知"
      description="系统升级动态、活动排期与维护提示。"
    >
      <div className="space-y-3">
        {announcementsQuery.isError && (
          <Alert tone="danger">
            {announcementsQuery.error instanceof ApiClientError
              ? announcementsQuery.error.message
              : "加载公告失败，请稍后重试。"}
          </Alert>
        )}

        {announcementsQuery.isPending ? (
          <div className="py-6 text-center text-[13px] text-[var(--ink-muted)]">
            正在加载最新公告...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-[14px] bg-[var(--surface-fill)]/60 p-5 text-center text-[13px] text-[var(--ink-secondary)]">
            暂无已发布的系统公告。
          </div>
        ) : (
          <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-0.5">
            {items.map((item) => (
              <div
                key={item.id}
                className="rounded-[14px] bg-[var(--surface-fill)]/60 p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="accent" className="font-mono">
                    {item.version}
                  </Badge>
                  <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                    {new Date(item.publishedAt).toLocaleString()}
                  </span>
                </div>
                <div className="text-[14px] font-semibold text-[var(--ink-primary)]">
                  {item.title}
                </div>
                <p className="text-[13px] leading-[19px] text-[var(--ink-secondary)]">
                  {item.summary}
                </p>
                {item.highlights.length > 0 && (
                  <ul className="list-disc pl-4 space-y-1 text-[12px] text-[var(--ink-primary)]">
                    {item.highlights.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void announcementsQuery.refetch()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${announcementsQuery.isFetching ? "animate-spin" : ""}`}
            />
            刷新
          </Button>
          <Button size="sm" onClick={() => onOpenChange(false)}>
            我知道了
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
