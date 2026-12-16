import { useState } from "react";
import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, MessageCircle } from "lucide-react";
import type { z } from "zod";
import type { ContactSchema } from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Panel } from "@/components/ui/Panel";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";

type Contact = z.infer<typeof ContactSchema>;

export function WechatContactPage() {
  const { slug = "" } = useParams();
  const [copied, setCopied] = useState(false);

  const contactQuery = useQuery({
    queryKey: queryKeys.publicWechatContact(slug),
    queryFn: () =>
      apiFetch<Contact>(
        `/api/v1/public/wechat-contacts/${encodeURIComponent(slug)}`
      ),
    enabled: Boolean(slug),
    retry: false,
  });

  const contact = contactQuery.data;

  return (
    <div className="mx-auto max-w-[480px] px-4 py-16">
      <Panel className="p-6 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
          <MessageCircle className="h-6 w-6" />
        </div>

        {contactQuery.isPending ? (
          <div className="text-[13px] text-[var(--ink-muted)]">
            正在加载微信联系信息...
          </div>
        ) : contactQuery.isError || !contact ? (
          <div className="space-y-3">
            <h1 className="text-[17px] font-semibold text-[var(--ink-primary)]">
              联系入口未发布或已关闭
            </h1>
            <Alert tone="warn">
              {contactQuery.error instanceof ApiClientError
                ? contactQuery.error.message
                : "未找到对应的公开微信联系配置。"}
            </Alert>
            <Button variant="secondary" asChild>
              <Link to="/" className="no-underline">
                返回首页
              </Link>
            </Button>
          </div>
        ) : (
          <>
            <div className="space-y-1">
              <h1 className="text-[18px] font-semibold text-[var(--ink-primary)]">
                {contact.label}
              </h1>
              <p className="text-[12px] text-[var(--ink-secondary)]">
                复制下方微信号，打开微信添加好友即可联系
              </p>
            </div>

            <div className="rounded-[12px] bg-[var(--surface-fill)]/70 px-4 py-3 font-mono text-[16px] font-semibold text-[var(--ink-primary)]">
              {contact.wechatId}
            </div>

            <div className="flex justify-center gap-2 pt-1">
              <Button variant="secondary" asChild>
                <Link to="/" className="no-underline">
                  返回首页
                </Link>
              </Button>
              <Button
                onClick={async () => {
                  await navigator.clipboard.writeText(contact.wechatId);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }}
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4" />
                    已复制微信号
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    复制微信号
                  </>
                )}
              </Button>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}
