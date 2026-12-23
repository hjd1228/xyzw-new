import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import {
  Bell,
  Check,
  Copy,
  KeyRound,
  LogOut,
  RefreshCw,
  Send,
  ShieldCheck,
  User,
} from "lucide-react";
import {
  CreateFeedbackRequestSchema,
  RedeemActivationRequestSchema,
  UpdateProfileSchema,
  type FeedbackTicket,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { Tabs } from "@/components/ui/Tabs";
import { ApiClientError } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth.store";
import { useThemeStore, type ThemePreference } from "@/stores/theme.store";
import { useLogoutAllMutation } from "@/features/auth/api";
import {
  useAccountProfileQuery,
  useConfirmNotificationMutation,
  useCreateFeedbackMutation,
  useMarkNotificationReadMutation,
  useMyFeedbackQuery,
  useNotificationsQuery,
  useRedeemActivationMutation,
  useReferralSummaryQuery,
  useSecurityEventsQuery,
  useUpdateProfileMutation,
} from "@/features/account/api";
import { MfaSettingsPanel } from "@/features/account/components/MfaSettingsPanel";

type AccountTab = "security" | "notifications" | "feedback" | "referral";

const CATEGORY_LABELS: Record<FeedbackTicket["category"], string> = {
  feature: "功能建议",
  bug: "缺陷反馈",
  account: "账号与安全",
  other: "其他问题",
};

const TICKET_STATUS_META: Record<
  FeedbackTicket["status"],
  { label: string; tone: "warn" | "accent" | "ok" }
> = {
  open: { label: "待处理", tone: "warn" },
  in_progress: { label: "处理中", tone: "accent" },
  resolved: { label: "已解决", tone: "ok" },
};

export function AccountPage() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const logoutAllMutation = useLogoutAllMutation();
  const profileQuery = useAccountProfileQuery();
  const updateProfileMutation = useUpdateProfileMutation();
  const securityEventsQuery = useSecurityEventsQuery();
  const notificationsQuery = useNotificationsQuery();
  const markReadMutation = useMarkNotificationReadMutation();
  const confirmNotificationMutation = useConfirmNotificationMutation();
  const [notifError, setNotifError] = useState<string | null>(null);
  const referralQuery = useReferralSummaryQuery();
  const myFeedbackQuery = useMyFeedbackQuery();
  const createFeedbackMutation = useCreateFeedbackMutation();
  const redeemActivationMutation = useRedeemActivationMutation();
  const { preference, setPreference } = useThemeStore();

  const [tab, setTab] = useState<AccountTab>("security");

  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [profileNotice, setProfileNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);

  const [activationCode, setActivationCode] = useState("");
  const [activationNotice, setActivationNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);

  const [category, setCategory] =
    useState<FeedbackTicket["category"]>("feature");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [feedbackNotice, setFeedbackNotice] = useState<{
    tone: "ok" | "danger";
    message: string;
  } | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);

  useEffect(() => {
    if (profileQuery.data) {
      setDisplayName(profileQuery.data.displayName);
      setBio(profileQuery.data.bio);
    }
  }, [profileQuery.data]);

  const myTickets = myFeedbackQuery.data?.items ?? [];
  const notifications = notificationsQuery.data?.items ?? [];
  const unreadCount = notifications.filter((n) => !n.readAt).length;
  const securityEvents = securityEventsQuery.data?.items ?? [];
  const referral = referralQuery.data;

  // BE-16: Real account-level VIP expiry from /account/profile or /auth/me
  const vipUntil = profileQuery.data?.vipUntil ?? user?.vipUntil ?? null;
  const vipMeta = (() => {
    if (!vipUntil) {
      return {
        active: false,
        badgeLabel: "VIP 未开通",
        tone: "neutral" as const,
        detail: "当前账号尚未开通 VIP，可在下方核销管理员发放的激活码。",
      };
    }
    const expiresMs = Date.parse(vipUntil);
    if (!Number.isFinite(expiresMs)) {
      return {
        active: false,
        badgeLabel: "VIP 状态未知",
        tone: "neutral" as const,
        detail: `到期时间：${vipUntil}`,
      };
    }
    const diffMs = expiresMs - Date.now();
    const formattedDate = new Date(expiresMs).toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    if (diffMs > 0) {
      const remainingDays = Math.max(1, Math.ceil(diffMs / 86_400_000));
      return {
        active: true,
        badgeLabel: `VIP 剩余 ${remainingDays} 天`,
        tone: "ok" as const,
        detail: `账号 VIP 有效期至 ${formattedDate}（剩余约 ${remainingDays} 天）。`,
      };
    }
    return {
      active: false,
      badgeLabel: "VIP 已过期",
      tone: "warn" as const,
      detail: `账号 VIP 已于 ${formattedDate} 到期，可核销新激活码续期。`,
    };
  })();

  const referralCode = referral?.referralCode ?? user?.username ?? "";
  const referralLink =
    typeof window !== "undefined" && referralCode
      ? `${window.location.origin}/r/${encodeURIComponent(referralCode)}`
      : "";

  const handleSaveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProfileNotice(null);
    const parsed = UpdateProfileSchema.safeParse({
      displayName: displayName.trim() || undefined,
      bio: bio.trim(),
    });
    if (!parsed.success) {
      setProfileNotice({
        tone: "danger",
        message: parsed.error.issues[0]?.message ?? "请检查个人资料格式",
      });
      return;
    }

    try {
      await updateProfileMutation.mutateAsync(parsed.data);
      setProfileNotice({ tone: "ok", message: "个人资料已保存。" });
    } catch (error) {
      setProfileNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "保存资料失败",
      });
    }
  };

  const handleRedeemCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setActivationNotice(null);

    const parsed = RedeemActivationRequestSchema.safeParse({
      code: activationCode,
    });
    if (!parsed.success) {
      setActivationNotice({
        tone: "danger",
        message: parsed.error.issues[0]?.message ?? "请输入有效的激活码",
      });
      return;
    }

    try {
      const res = await redeemActivationMutation.mutateAsync(parsed.data.code);
      setActivationCode("");
      setActivationNotice({
        tone: "ok",
        message: `VIP 激活成功，权益有效期至 ${new Date(res.expiresAt).toLocaleString()}`,
      });
    } catch (error) {
      setActivationNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError
            ? error.message
            : "核销失败，请检查激活码是否正确或已被使用。",
      });
    }
  };

  const handleFeedbackSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedbackNotice(null);
    const parsed = CreateFeedbackRequestSchema.safeParse({
      category,
      title,
      content,
    });
    if (!parsed.success) {
      setFeedbackNotice({
        tone: "danger",
        message: parsed.error.issues[0]?.message ?? "请完善反馈内容",
      });
      return;
    }

    try {
      await createFeedbackMutation.mutateAsync(parsed.data);
      setTitle("");
      setContent("");
      setFeedbackNotice({
        tone: "ok",
        message: "反馈工单已提交，管理员回复后将在此显示。",
      });
    } catch (error) {
      setFeedbackNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError
            ? error.message
            : "提交反馈失败，请稍后重试。",
      });
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            个人与安全
          </h2>
          <p className="text-[13px] text-[var(--ink-secondary)]">
            管理个人资料、VIP 激活、TOTP 二次验证、系统通知、工单与推广归因。
          </p>
        </div>

        <Tabs
          value={tab}
          onValueChange={setTab}
          items={[
            { value: "security", label: "资料与安全" },
            { value: "notifications", label: "通知", count: unreadCount },
            { value: "feedback", label: "反馈", count: myTickets.length },
            {
              value: "referral",
              label: "推广",
              count: referral?.invitedCount ?? 0,
            },
          ]}
        />
      </div>

      {tab === "security" && (
        <div className="space-y-5">
          {user && (
            <Panel className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-[var(--ink-primary)]">
                  <span>{profileQuery.data?.displayName ?? user.username}</span>
                  <span className="font-mono text-[12px] font-normal text-[var(--ink-muted)]">
                    @{user.username}
                  </span>
                  <Badge tone="accent">{user.role}</Badge>
                  <Badge tone={user.gameAccessEnabled ? "ok" : "neutral"}>
                    {user.gameAccessEnabled ? "托管权益已开通" : "基础权限"}
                  </Badge>
                  <Badge tone={vipMeta.tone} className="tabular-nums">
                    {vipMeta.badgeLabel}
                  </Badge>
                </div>
                <p className="font-mono text-[13px] text-[var(--ink-secondary)]">
                  {user.email ?? "未绑定邮箱"}
                </p>
              </div>
              <Button
                variant="danger"
                size="sm"
                disabled={logoutAllMutation.isPending}
                onClick={() =>
                  logoutAllMutation.mutate(undefined, {
                    onSettled: () => navigate("/login", { replace: true }),
                  })
                }
              >
                <LogOut className="h-3.5 w-3.5" />
                {logoutAllMutation.isPending ? "吊销中..." : "登出全部设备"}
              </Button>
            </Panel>
          )}

          {/* Profile Editor */}
          <Panel className="p-4 space-y-3">
            <div className="flex items-center gap-2 text-[15px] font-medium text-[var(--ink-primary)]">
              <User className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>个人资料</span>
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[var(--ink-primary)]">
                    显示昵称（1–48 字，保留登录用户名不变）
                  </label>
                  <Input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={48}
                    disabled={updateProfileMutation.isPending}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-[var(--ink-primary)]">
                    个人简介（可选，最多 240 字）
                  </label>
                  <Input
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    maxLength={240}
                    placeholder="备注常用区服或联系信息..."
                    disabled={updateProfileMutation.isPending}
                  />
                </div>
              </div>
              {profileNotice && (
                <Alert tone={profileNotice.tone}>{profileNotice.message}</Alert>
              )}
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                disabled={updateProfileMutation.isPending}
              >
                {updateProfileMutation.isPending ? "保存中..." : "保存资料"}
              </Button>
            </form>
          </Panel>

          {/* VIP Activation Code Redemption */}
          <Panel className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[15px] font-medium text-[var(--ink-primary)]">
                <KeyRound className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>VIP 激活码兑换</span>
              </div>
              <Badge tone={vipMeta.tone} className="tabular-nums">
                {vipMeta.badgeLabel}
              </Badge>
            </div>
            <p className="text-[13px] text-[var(--ink-secondary)]">
              {vipMeta.detail}
            </p>
            <form
              onSubmit={handleRedeemCode}
              className="flex flex-col gap-2 sm:flex-row"
            >
              <Input
                value={activationCode}
                onChange={(e) => setActivationCode(e.target.value)}
                placeholder="输入完整激活码"
                className="font-mono uppercase tracking-wider"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                disabled={redeemActivationMutation.isPending}
                required
              />
              <Button
                type="submit"
                size="md"
                className="shrink-0"
                disabled={redeemActivationMutation.isPending}
              >
                {redeemActivationMutation.isPending ? "核销中..." : "立即核销"}
              </Button>
            </form>
            {activationNotice && (
              <Alert tone={activationNotice.tone}>
                {activationNotice.message}
              </Alert>
            )}
          </Panel>

          <Panel className="divide-y divide-[var(--border-subtle)] overflow-hidden">
            <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <div className="text-[15px] font-medium text-[var(--ink-primary)]">
                  外观
                </div>
                <p className="text-[13px] text-[var(--ink-secondary)]">
                  默认自动跟随系统浅色与深色模式，也可按需固定。
                </p>
              </div>
              <Tabs<ThemePreference>
                value={preference}
                onValueChange={setPreference}
                items={[
                  { value: "system", label: "自动" },
                  { value: "light", label: "浅色" },
                  { value: "dark", label: "深色" },
                ]}
              />
            </div>

            <MfaSettingsPanel />
          </Panel>

          {/* Security Audit Events */}
          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--ink-primary)]">
                <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>最近安全事件（认证与会话审计）</span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label="刷新安全事件"
                onClick={() => void securityEventsQuery.refetch()}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${securityEventsQuery.isFetching ? "animate-spin" : ""}`}
                />
              </Button>
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-[var(--border-subtle)] font-mono text-[12px]">
              {securityEventsQuery.isPending ? (
                <div className="p-5 text-center text-[var(--ink-muted)]">
                  正在读取安全审计记录...
                </div>
              ) : securityEvents.length === 0 ? (
                <div className="p-5 text-center text-[var(--ink-muted)]">
                  暂无安全审计事件
                </div>
              ) : (
                securityEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 px-4 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge
                        tone={
                          ev.status >= 200 && ev.status < 300
                            ? "ok"
                            : ev.status >= 400
                              ? "danger"
                              : "neutral"
                        }
                      >
                        {ev.status}
                      </Badge>
                      <span className="truncate text-[var(--ink-primary)]">
                        {ev.action}
                      </span>
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--ink-muted)] tabular-nums">
                      {new Date(ev.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Panel>
        </div>
      )}

      {tab === "notifications" && (
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--ink-primary)]">
              <Bell className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>系统广播与个人通知</span>
              {unreadCount > 0 && (
                <Badge tone="accent">{unreadCount} 条未读</Badge>
              )}
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="刷新通知"
              onClick={() => void notificationsQuery.refetch()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${notificationsQuery.isFetching ? "animate-spin" : ""}`}
              />
            </Button>
          </div>

          {notifError && (
            <div className="px-4 pt-3">
              <Alert tone="danger">{notifError}</Alert>
            </div>
          )}

          {notificationsQuery.isPending ? (
            <div className="p-6 text-center text-[13px] text-[var(--ink-muted)]">
              正在加载通知...
            </div>
          ) : notifications.length === 0 ? (
            <div className="p-6 text-center text-[13px] text-[var(--ink-muted)]">
              暂无系统广播通知。
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {notifications.map((item) => {
                const expectedUpdatedAt = item.updatedAt ?? item.publishedAt;
                return (
                  <div key={item.id} className="px-4 py-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="accent" className="font-mono">
                          {item.version}
                        </Badge>
                        {item.pinned && <Badge tone="accent">置顶</Badge>}
                        <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
                          {item.title}
                        </span>
                        {!item.readAt && <Badge tone="warn">未读</Badge>}
                        {item.confirmationRequired && (
                          <Badge tone={item.confirmedAt ? "ok" : "warn"}>
                            {item.confirmedAt ? "已确认" : "待确认"}
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                          {new Date(expectedUpdatedAt).toLocaleString()}
                        </span>
                        {!item.readAt && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={markReadMutation.isPending}
                            onClick={() => {
                              setNotifError(null);
                              void markReadMutation
                                .mutateAsync(item.id)
                                .catch((err: unknown) =>
                                  setNotifError(
                                    err instanceof ApiClientError
                                      ? err.message
                                      : "标记已读失败"
                                  )
                                );
                            }}
                          >
                            标为已读
                          </Button>
                        )}
                        {item.confirmationRequired && !item.confirmedAt && (
                          <Button
                            size="sm"
                            disabled={confirmNotificationMutation.isPending}
                            onClick={() => {
                              setNotifError(null);
                              void confirmNotificationMutation
                                .mutateAsync({
                                  id: item.id,
                                  expectedUpdatedAt,
                                })
                                .catch((err: unknown) =>
                                  setNotifError(
                                    err instanceof ApiClientError
                                      ? err.status === 409
                                        ? "公告内容已更新（409），请刷新通知列表后重新确认。"
                                        : err.message
                                      : "确认公告失败"
                                  )
                                );
                            }}
                          >
                            我已阅读并确认
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className="text-[13px] text-[var(--ink-secondary)]">
                      {item.summary}
                    </p>
                    {item.highlights.length > 0 && (
                      <ul className="list-disc pl-5 text-[12px] text-[var(--ink-primary)] space-y-0.5">
                        {item.highlights.map((h) => (
                          <li key={h}>{h}</li>
                        ))}
                      </ul>
                    )}
                    {item.confirmedAt && (
                      <p className="text-[11px] text-[var(--status-ok)]">
                        已确认当前版本（{new Date(item.confirmedAt).toLocaleString()}）；单独标记已读不会产生确认记录。
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      )}

      {tab === "feedback" && (
        <div className="space-y-4">
          <Panel className="p-5">
            <form onSubmit={handleFeedbackSubmit} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-medium text-[var(--ink-primary)]">
                    反馈分类
                  </label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(
                        e.target.value as FeedbackTicket["category"]
                      )
                    }
                    disabled={createFeedbackMutation.isPending}
                    className="h-11 w-full rounded-[10px] border border-transparent bg-[var(--surface-fill)] px-3 text-[16px] text-[var(--ink-primary)] sm:h-9 sm:text-[14px]"
                  >
                    <option value="feature">功能建议</option>
                    <option value="bug">缺陷反馈</option>
                    <option value="account">账号与安全</option>
                    <option value="other">其他问题</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[13px] font-medium text-[var(--ink-primary)]">
                    工单标题
                  </label>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="一句话概括问题或建议（至少 2 个字）"
                    disabled={createFeedbackMutation.isPending}
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[13px] font-medium text-[var(--ink-primary)]">
                  详细描述
                </label>
                <textarea
                  rows={4}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="请补充复现步骤、涉及角色区服或期望交互（至少 5 个字）..."
                  disabled={createFeedbackMutation.isPending}
                  required
                  className="w-full rounded-[10px] border border-transparent bg-[var(--surface-fill)] p-3.5 text-[16px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-primary)] focus:bg-[var(--surface-panel)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/20 sm:text-[14px]"
                />
              </div>

              {feedbackNotice && (
                <Alert tone={feedbackNotice.tone}>
                  {feedbackNotice.message}
                </Alert>
              )}

              <Button
                type="submit"
                size="md"
                disabled={createFeedbackMutation.isPending}
              >
                <Send className="h-3.5 w-3.5" />
                {createFeedbackMutation.isPending
                  ? "提交中..."
                  : "提交反馈工单"}
              </Button>
            </form>
          </Panel>

          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
              <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
                我的反馈工单
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="刷新工单列表"
                onClick={() => void myFeedbackQuery.refetch()}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${myFeedbackQuery.isFetching ? "animate-spin" : ""}`}
                />
              </Button>
            </div>

            {myFeedbackQuery.isError ? (
              <div className="p-4">
                <Alert tone="danger">
                  {myFeedbackQuery.error instanceof ApiClientError
                    ? myFeedbackQuery.error.message
                    : "加载反馈列表失败"}
                </Alert>
              </div>
            ) : myFeedbackQuery.isPending ? (
              <div className="p-6 text-center text-[13px] text-[var(--ink-muted)]">
                正在加载反馈记录...
              </div>
            ) : myTickets.length === 0 ? (
              <div className="p-6 text-center text-[13px] text-[var(--ink-muted)]">
                暂无反馈记录，提交后可在此追踪处理状态与管理员回复。
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {myTickets.map((item) => {
                  const statusMeta = TICKET_STATUS_META[item.status];
                  return (
                    <div key={item.id} className="px-4 py-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] font-medium text-[var(--ink-primary)]">
                            {item.title}
                          </span>
                          <Badge tone="neutral">
                            {CATEGORY_LABELS[item.category]}
                          </Badge>
                          <Badge tone={statusMeta.tone}>
                            {statusMeta.label}
                          </Badge>
                        </div>
                        <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                          {new Date(item.updatedAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                        {item.content}
                      </p>
                      {item.adminReply && (
                        <div className="rounded-[10px] bg-[var(--accent-primary-soft)]/55 px-3 py-2 text-[12px] text-[var(--ink-primary)]">
                          <span className="font-semibold text-[var(--accent-primary)]">
                            管理员回复：
                          </span>
                          {item.adminReply}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === "referral" && (
        <div className="space-y-4">
          <Panel className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1">
                <div className="text-[15px] font-semibold text-[var(--ink-primary)]">
                  专属推广邀请链接
                </div>
                <p className="text-[13px] text-[var(--ink-secondary)]">
                  推广码与账号用户名绑定（{referralCode || "—"}），好友通过该链接注册并首次核销 VIP 激活码即记为转化。
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="accent" className="tabular-nums">
                  已邀请 {referral?.invitedCount ?? 0} 人
                </Badge>
                <Badge tone="ok" className="tabular-nums">
                  已转化{" "}
                  {(referral?.items ?? []).filter((i) => i.converted).length} 人
                </Badge>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                readOnly
                value={referralLink}
                className="font-mono text-[13px]"
              />
              <Button
                variant="secondary"
                size="md"
                className="shrink-0"
                disabled={!referralLink}
                onClick={async () => {
                  await navigator.clipboard.writeText(referralLink);
                  setCopiedRef(true);
                  window.setTimeout(() => setCopiedRef(false), 1800);
                }}
              >
                {copiedRef ? (
                  <>
                    <Check className="h-4 w-4 text-[var(--status-ok)]" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    复制链接
                  </>
                )}
              </Button>
            </div>
          </Panel>

          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
              <span className="text-[14px] font-semibold text-[var(--ink-primary)]">
                最近邀请归因记录（匿名保护）
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="刷新推广记录"
                onClick={() => void referralQuery.refetch()}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${referralQuery.isFetching ? "animate-spin" : ""}`}
                />
              </Button>
            </div>
            {referralQuery.isPending ? (
              <div className="p-6 text-center text-[13px] text-[var(--ink-muted)]">
                正在读取推广归因...
              </div>
            ) : (referral?.items.length ?? 0) === 0 ? (
              <div className="p-6 text-center text-[13px] text-[var(--ink-muted)]">
                暂无邀请注册记录，分享上方链接给好友即可开始统计。
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
                {referral!.items.map((row, idx) => (
                  <div
                    key={`${row.registeredAt}-${idx}`}
                    className="flex items-center justify-between px-4 py-2.5"
                  >
                    <span className="font-mono text-[var(--ink-primary)] tabular-nums">
                      注册于 {new Date(row.registeredAt).toLocaleString()}
                    </span>
                    <div className="flex items-center gap-2">
                      <Badge tone={row.converted ? "ok" : "neutral"}>
                        {row.converted ? "已转化 VIP" : "已注册"}
                      </Badge>
                      {row.convertedAt && (
                        <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                          {new Date(row.convertedAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
