import { Link, Navigate, useNavigate, useParams } from "react-router";
import { ArrowLeft } from "lucide-react";
import { RoleParamsSchema } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { useRolesQuery } from "@/features/tokens/api";
import { H5LaunchModalContent } from "@/features/tokens/components/quick-actions/H5LaunchModalContent";

export function GamePlayerPage() {
  const params = RoleParamsSchema.safeParse(useParams());
  const roles = useRolesQuery();
  const navigate = useNavigate();

  if (roles.isPending) {
    return (
      <Panel className="p-8 text-center text-[13px] text-[var(--ink-muted)]">
        <p role="status">正在读取角色…</p>
      </Panel>
    );
  }

  const role = params.success
    ? roles.data?.items.find((item) => item.id === params.data.roleId)
    : undefined;
  if (!role) return <Navigate to="/workspace/tokens" replace />;

  return (
    <div className="mx-auto max-w-[560px] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            H5 游戏
          </h2>
          <Badge tone="accent">
            {role.name} · {role.server}
          </Badge>
        </div>
        <Button variant="secondary" size="sm" asChild>
          <Link to="/workspace/tokens" className="no-underline">
            <ArrowLeft className="h-3.5 w-3.5" />
            返回角色列表
          </Link>
        </Button>
      </div>

      <Alert tone="warn" title="实验阶段 · 实服未验收">
        当前 H5 核验与内嵌通信接口仅通过离线与模拟验证，真实游戏服登录及业务响应尚未验收，请谨慎触发写操作。
      </Alert>

      <Panel className="p-5">
        <H5LaunchModalContent
          key={role.id}
          role={role}
          closeOnLaunch={false}
          onClose={() => void navigate("/workspace/tokens", { replace: true })}
        />
      </Panel>
    </div>
  );
}
