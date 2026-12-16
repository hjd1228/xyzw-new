import { Link } from "react-router";
import { Check } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";

const PLANS = [
  {
    name: "标准工作台",
    badge: "基础版",
    price: "免费",
    desc: "适合单角色日常托管与基础阵容记录。",
    features: [
      "托管 1 个游戏角色加密 Token",
      "手动触发日常指令与阵容预设",
      "完整 TOTP 二次验证与安全审计",
    ],
    cta: "立即注册使用",
    to: "/register",
    highlighted: false,
  },
  {
    name: "多号战术版",
    badge: "VIP 激活",
    price: "激活码开通",
    desc: "面向多账号高频作业、全自动 Cron 调度与盐场协同。",
    features: [
      "支持批量导入多区服角色与 BIN 仓库",
      "全天候 Cron 定时调度与防重入队列",
      "实时 WebSocket 日志流与战报深度拆解",
    ],
    cta: "登录核销激活码",
    to: "/login",
    highlighted: true,
  },
];

export function PricingPage() {
  return (
    <div className="mx-auto max-w-[1000px] px-4 py-12 lg:px-6">
      <div className="mb-8 space-y-2">
        <h1 className="text-2xl font-semibold text-[var(--ink-primary)]">
          工作台方案说明
        </h1>
        <p className="text-sm text-[var(--ink-secondary)]">
          所有档位均默认启用 HttpOnly Cookie、CSRF 防护、AES-256-GCM 凭证加密与 TOTP 二次验证。
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        {PLANS.map((plan) => (
          <Panel
            key={plan.name}
            className={`flex flex-col justify-between p-6 gap-6 ${
              plan.highlighted ? "border-[var(--accent-primary)]" : ""
            }`}
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                  {plan.name}
                </h2>
                <Badge tone={plan.highlighted ? "accent" : "neutral"}>
                  {plan.badge}
                </Badge>
              </div>
              <div className="text-2xl font-semibold text-[var(--ink-primary)]">
                {plan.price}
              </div>
              <p className="text-xs leading-5 text-[var(--ink-secondary)]">
                {plan.desc}
              </p>

              <ul className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--ink-primary)]">
                {plan.features.map((feat) => (
                  <li key={feat} className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-[var(--status-ok)]" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <Button
              variant={plan.highlighted ? "primary" : "secondary"}
              asChild
            >
              <Link to={plan.to} className="no-underline">
                {plan.cta}
              </Link>
            </Button>
          </Panel>
        ))}
      </div>
    </div>
  );
}
