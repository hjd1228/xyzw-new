import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import {
  ArrowUpRight,
  Check,
  KeyRound,
  Moon,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Sun,
  Monitor,
  Ticket,
  X,
} from "lucide-react";
import {
  RedeemActivationRequestSchema,
  UpdateProfileSchema,
} from "@xyzw/contracts";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { ApiClientError } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth.store";
import { useThemeStore, type ThemePreference } from "@/stores/theme.store";
import {
  useAccountProfileQuery,
  useRedeemActivationMutation,
  useUpdateProfileMutation,
} from "@/features/account/api";
import { MfaSettingsPanel } from "@/features/account/components/MfaSettingsPanel";

interface ProfileSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type ModalSection = "profile" | "security" | "vip";

export function ProfileSettingsModal({
  open,
  onOpenChange,
}: ProfileSettingsModalProps) {
  const user = useAuthStore((state) => state.user);
  const profileQuery = useAccountProfileQuery(open);
  const updateProfileMutation = useUpdateProfileMutation();
  const redeemActivationMutation = useRedeemActivationMutation();
  const { preference, setPreference } = useThemeStore();

  const [section, setSection] = useState<ModalSection>("profile");
  const [editingName, setEditingName] = useState(false);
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
  const [clearingCache, setClearingCache] = useState(false);

  useEffect(() => {
    if (profileQuery.data) {
      setDisplayName(profileQuery.data.displayName);
      setBio(profileQuery.data.bio);
    }
  }, [profileQuery.data]);

  useEffect(() => {
    if (!open) {
      setEditingName(false);
      setProfileNotice(null);
      setActivationNotice(null);
    }
  }, [open]);

  const vipUntil = profileQuery.data?.vipUntil ?? user?.vipUntil ?? null;
  const vipBadge = (() => {
    if (!vipUntil) return { label: "未开通 VIP", tone: "neutral" as const };
    const expiresMs = Date.parse(vipUntil);
    if (!Number.isFinite(expiresMs)) {
      return { label: "VIP 状态未知", tone: "neutral" as const };
    }
    const diffMs = expiresMs - Date.now();
    if (diffMs > 0) {
      const days = Math.max(1, Math.ceil(diffMs / 86_400_000));
      return { label: `VIP 剩余 ${days} 天`, tone: "ok" as const };
    }
    return { label: "VIP 已过期", tone: "warn" as const };
  })();

  const handleSaveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setProfileNotice(null);
    const parsed = UpdateProfileSchema.safeParse({
      displayName: displayName.trim(),
      bio: bio.trim(),
    });
    if (!parsed.success) {
      setProfileNotice({
        tone: "danger",
        message: parsed.error.issues[0]?.message ?? "资料格式不正确",
      });
      return;
    }
    try {
      await updateProfileMutation.mutateAsync(parsed.data);
      setEditingName(false);
      setProfileNotice({ tone: "ok", message: "个人资料已更新。" });
    } catch (error) {
      setProfileNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "保存资料失败",
      });
    }
  };

  const handleRedeem = async (event: FormEvent) => {
    event.preventDefault();
    setActivationNotice(null);
    const parsed = RedeemActivationRequestSchema.safeParse({
      code: activationCode.trim(),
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
      const expiresText = Number.isFinite(Date.parse(res.expiresAt))
        ? new Date(res.expiresAt).toLocaleString("zh-CN")
        : res.expiresAt;
      setActivationNotice({
        tone: "ok",
        message: `激活码核销成功，VIP 有效期已更新至 ${expiresText}。`,
      });
    } catch (error) {
      setActivationNotice({
        tone: "danger",
        message:
          error instanceof ApiClientError ? error.message : "核销激活码失败",
      });
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      if ("caches" in window) {
        const names = await window.caches.keys();
        await Promise.all(names.map((name) => window.caches.delete(name)));
      }
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.race([
          Promise.all(regs.map((r) => r.unregister())),
          new Promise((resolve) => window.setTimeout(resolve, 2000)),
        ]);
      }
    } catch {
      // Ignore cache cleanup errors and reload gracefully
    } finally {
      window.location.reload();
    }
  };

  const avatarChar = (
    profileQuery.data?.displayName ||
    user?.username ||
    "U"
  )
    .trim()
    .slice(0, 1)
    .toUpperCase();

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="个人设置"
      description="查看账户状态、管理安全验证与主题偏好。"
      maxWidthClassName="sm:max-w-[680px]"
    >
      <div className="space-y-5">
        {/* Monster Identity Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)]/70 p-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[20px] font-bold text-white shadow-xs">
              {avatarChar}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-[17px] font-bold text-[var(--ink-primary)]">
                  {profileQuery.data?.displayName || user?.username || "未登录"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSection("profile");
                    setEditingName((v) => !v);
                  }}
                  aria-label="编辑昵称与简介"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-fill)] hover:text-[var(--accent-primary)] cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="accent">
                  {user?.role === "admin" ? "管理员" : "普通用户"}
                </Badge>
                <Badge tone={vipBadge.tone}>{vipBadge.label}</Badge>
                <Badge tone={user?.mfaEnabled ? "ok" : "neutral"}>
                  {user?.mfaEnabled ? "MFA 已开启" : "MFA 未开启"}
                </Badge>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={clearingCache}
              onClick={() => void handleClearCache()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${clearingCache ? "animate-spin" : ""}`}
              />
              {clearingCache ? "清理中..." : "清理缓存"}
            </Button>
            <Button variant="ghost" size="sm" asChild>
              <Link
                to="/workspace/account"
                onClick={() => onOpenChange(false)}
                className="no-underline"
              >
                完整个人中心
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>

        {/* Section Tabs */}
        <div
          role="tablist"
          aria-label="个人设置分组"
          className="grid grid-cols-3 gap-1 rounded-[12px] bg-[var(--surface-fill)] p-1 text-[13px]"
        >
          {(
            [
              { id: "profile", label: "账号与外观", icon: KeyRound },
              { id: "security", label: "安全与 MFA", icon: ShieldCheck },
              { id: "vip", label: "VIP 激活码", icon: Ticket },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSection(item.id)}
                className={`flex h-9 items-center justify-center gap-1.5 rounded-[9px] font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-[var(--surface-panel)] text-[var(--accent-primary)] shadow-2xs"
                    : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Profile & Theme Section */}
        {section === "profile" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 text-[13px] sm:grid-cols-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--ink-muted)]">登录账号</span>
                <span className="font-mono font-medium text-[var(--ink-primary)]">
                  {user?.username ?? "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--ink-muted)]">绑定邮箱</span>
                <span className="truncate font-mono text-[var(--ink-primary)]">
                  {user?.email ?? "未设置"}
                </span>
              </div>
            </div>

            {editingName ? (
              <form
                onSubmit={handleSaveProfile}
                className="space-y-3 rounded-[12px] border border-[var(--border-subtle)] p-4"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                    修改显示名称与简介
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                    aria-label="取消编辑"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="modal-profile-name"
                      className="text-[12px] text-[var(--ink-secondary)]"
                    >
                      显示名称
                    </label>
                    <Input
                      id="modal-profile-name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="输入显示昵称"
                      maxLength={40}
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="modal-profile-bio"
                      className="text-[12px] text-[var(--ink-secondary)]"
                    >
                      个人备注
                    </label>
                    <Input
                      id="modal-profile-bio"
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder="可选简介或备注"
                      maxLength={120}
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setEditingName(false)}
                  >
                    取消
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={updateProfileMutation.isPending}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {updateProfileMutation.isPending ? "保存中..." : "保存修改"}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex items-center justify-between rounded-[12px] border border-[var(--border-subtle)] p-4">
                <div className="space-y-0.5">
                  <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                    显示资料
                  </div>
                  <div className="text-[12px] text-[var(--ink-secondary)]">
                    {profileQuery.data?.bio || "尚未填写个人简介"}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setEditingName(true)}
                >
                  编辑资料
                </Button>
              </div>
            )}

            {profileNotice && (
              <Alert tone={profileNotice.tone}>{profileNotice.message}</Alert>
            )}

            {/* Theme Preference */}
            <div className="space-y-2 rounded-[12px] border border-[var(--border-subtle)] p-4">
              <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                界面外观
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "light", label: "浅色模式", icon: Sun },
                    { id: "dark", label: "深色模式", icon: Moon },
                    { id: "system", label: "跟随系统", icon: Monitor },
                  ] as const satisfies readonly {
                    id: ThemePreference;
                    label: string;
                    icon: typeof Sun;
                  }[]
                ).map((item) => {
                  const Icon = item.icon;
                  const active = preference === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPreference(item.id)}
                      className={`flex h-10 items-center justify-center gap-1.5 rounded-[10px] border text-[13px] font-medium transition-colors cursor-pointer ${
                        active
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Security & MFA Section */}
        {section === "security" && (
          <div className="space-y-3">
            <MfaSettingsPanel />
          </div>
        )}

        {/* VIP Activation Code Section */}
        {section === "vip" && (
          <form
            onSubmit={handleRedeem}
            className="space-y-4 rounded-[12px] border border-[var(--border-subtle)] p-4"
          >
            <div className="space-y-1">
              <div className="text-[14px] font-semibold text-[var(--ink-primary)]">
                核销账号激活码
              </div>
              <p className="text-[12px] text-[var(--ink-secondary)]">
                输入管理员发放的账号 VIP 激活码以开通或延长有效期；角色卡密请在角色工作台点击「使用卡密」。
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={activationCode}
                onChange={(e) => setActivationCode(e.target.value)}
                placeholder="请输入激活码"
                className="flex-1 font-mono"
                disabled={redeemActivationMutation.isPending}
              />
              <Button
                type="submit"
                disabled={
                  redeemActivationMutation.isPending || !activationCode.trim()
                }
              >
                {redeemActivationMutation.isPending ? "核销中..." : "立即核销"}
              </Button>
            </div>
            {activationNotice && (
              <Alert tone={activationNotice.tone}>
                {activationNotice.message}
              </Alert>
            )}
          </form>
        )}
      </div>
    </Dialog>
  );
}
