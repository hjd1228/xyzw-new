import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { apiFetch } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

export function ReferralLandingPage() {
  const { code = "" } = useParams();
  const checkQuery = useQuery({
    queryKey: queryKeys.publicReferral(code),
    queryFn: () =>
      apiFetch<{ valid: boolean }>(
        `/api/v1/public/referrals/${encodeURIComponent(code)}`
      ),
    enabled: Boolean(code),
    retry: false,
  });

  const valid = checkQuery.data?.valid === true;

  return (
    <div className="mx-auto max-w-[520px] px-4 py-16">
      <Panel className="p-6 text-center space-y-4">
        <div
          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-[14px] ${
            valid
              ? "bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
              : "bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
          }`}
        >
          {valid ? (
            <CheckCircle2 className="h-6 w-6" />
          ) : (
            <ShieldAlert className="h-6 w-6" />
          )}
        </div>

        <div className="space-y-1.5">
          <h1 className="text-[18px] font-semibold text-[var(--ink-primary)]">
            {checkQuery.isPending
              ? "正在核验专属推广码..."
              : valid
                ? `欢迎通过 @${code} 的邀请加入 XYZW`
                : "推广码无效或已停用"}
          </h1>
          <p className="text-[13px] leading-5 text-[var(--ink-secondary)]">
            {checkQuery.isPending
              ? "请稍候，正在向服务端校验推广归因。"
              : valid
                ? "点击下方按钮前往注册页，系统将自动填入推广码并完成归因绑定。"
                : "该推广链接对应账号不存在或已停用，你仍可直接注册账号。"}
          </p>
        </div>

        <div className="flex justify-center gap-2 pt-1">
          <Button variant="secondary" asChild>
            <Link to="/" className="no-underline">
              返回首页
            </Link>
          </Button>
          <Button asChild>
            <Link
              to={valid ? `/register?ref=${encodeURIComponent(code)}` : "/register"}
              className="no-underline"
            >
              前往注册
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      </Panel>
    </div>
  );
}
