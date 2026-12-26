import { ShieldCheck } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Panel } from "@/components/ui/Panel";
import { Switch } from "@/components/ui/Switch";
import { ApiClientError } from "@/lib/api-client";
import {
  useAdminAccessPolicyQuery,
  useUpdateAccessPolicyMutation,
} from "@/features/admin/api";

export function AccessPolicyPanel({
  enabled,
  onNotice,
}: {
  enabled: boolean;
  onNotice: (notice: { tone: "ok" | "danger"; message: string }) => void;
}) {
  const policyQuery = useAdminAccessPolicyQuery(enabled);
  const updateMutation = useUpdateAccessPolicyMutation();
  const policy = policyQuery.data;

  const toggle = async (
    field: "inviteCodeRequired" | "activationRequired",
    nextValue: boolean
  ) => {
    try {
      await updateMutation.mutateAsync({ [field]: nextValue });
      onNotice({
        tone: "ok",
        message:
          field === "inviteCodeRequired"
            ? nextValue
              ? "已开启注册邀请码校验。"
              : "已关闭注册邀请码校验，用户注册无需再填写邀请码。"
            : nextValue
              ? "已开启按角色卡密激活要求。"
              : "已关闭卡密激活要求，角色无需卡密即可直接使用。",
      });
    } catch (error) {
      onNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "更新开关失败",
      });
    }
  };

  return (
    <Panel className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)]" />
        <span className="text-sm font-semibold text-[var(--ink-primary)]">
          注册与卡密激活开关
        </span>
      </div>

      {policyQuery.error && (
        <Alert tone="danger">
          {policyQuery.error instanceof ApiClientError
            ? policyQuery.error.message
            : "加载开关配置失败"}
        </Alert>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/35 px-3.5 py-2.5">
          <div className="space-y-0.5">
            <div className="text-[13px] font-medium text-[var(--ink-primary)]">
              注册需要邀请码
            </div>
            <div className="text-[11px] text-[var(--ink-secondary)]">
              关闭后，新用户注册页不再要求填写邀请码
            </div>
          </div>
          <Switch
            aria-label="注册需要邀请码"
            checked={policy?.inviteCodeRequired ?? true}
            disabled={policyQuery.isPending || updateMutation.isPending}
            onCheckedChange={(checked) =>
              void toggle("inviteCodeRequired", checked)
            }
          />
        </div>

        <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-fill)]/35 px-3.5 py-2.5">
          <div className="space-y-0.5">
            <div className="text-[13px] font-medium text-[var(--ink-primary)]">
              角色启用需卡密激活
            </div>
            <div className="text-[11px] text-[var(--ink-secondary)]">
              关闭后，托管角色无需兑换卡密即可直接使用
            </div>
          </div>
          <Switch
            aria-label="角色启用需卡密激活"
            checked={policy?.activationRequired ?? true}
            disabled={policyQuery.isPending || updateMutation.isPending}
            onCheckedChange={(checked) =>
              void toggle("activationRequired", checked)
            }
          />
        </div>
      </div>
    </Panel>
  );
}
