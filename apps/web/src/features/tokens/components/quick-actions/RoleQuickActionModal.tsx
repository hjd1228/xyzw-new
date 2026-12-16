import { Alert } from "@/components/ui/Alert";
import { Dialog } from "@/components/ui/Dialog";
import {
  BattleAndClubRouter,
  type BattleActionId,
} from "./BattleAndClubRouter";
import {
  CloudLineupContent,
  MonthlyTaskContent,
  PushStageContent,
  ResourceConsumeContent,
  RoleLogsContent,
  SwitchServerContent,
} from "./CoreQuickActionsContent";
import { H5LaunchModalContent } from "./H5LaunchModalContent";
import type { RoleSummary } from "@xyzw/contracts";

export type RoleQuickActionId =
  | "h5"
  | "lineup"
  | "push"
  | "monthly"
  | "resource-use"
  | "switch-server"
  | "logs"
  | BattleActionId;

const ACTION_META: Record<
  RoleQuickActionId,
  { title: string; subtitle: string; maxWidth: string }
> = {
  h5: {
    title: "H5游戏",
    subtitle: "H5 游戏身份核验与工作台内嵌启动",
    maxWidth: "sm:max-w-[460px]",
  },
  lineup: {
    title: "云端阵容",
    subtitle: "管理当前卡槽快照与已保存阵容模板",
    maxWidth: "sm:max-w-[760px]",
  },
  push: {
    title: "推图",
    subtitle: "主线关卡进度、运行日志、阵容与活动避让",
    maxWidth: "sm:max-w-[740px]",
  },
  monthly: {
    title: "月度任务",
    subtitle: "本月钓鱼 320 / 竞技场 240 补齐进度",
    maxWidth: "sm:max-w-[620px]",
  },
  "club-pvp": {
    title: "切磋 / 竞技场 / 俱乐部",
    subtitle: "指定切磋、竞技场历史战报、好友、榜单与俱乐部成员",
    maxWidth: "sm:max-w-[780px]",
  },
  "salt-report": {
    title: "盐场战报",
    subtitle: "盐场结构化战报与双方成员明细",
    maxWidth: "sm:max-w-[820px]",
  },
  camp: {
    title: "营地挑战",
    subtitle: "营地挑战战报同步与排程联动",
    maxWidth: "sm:max-w-[760px]",
  },
  peach: {
    title: "蟠桃园",
    subtitle: "蟠桃园结构化战报与双方成员明细",
    maxWidth: "sm:max-w-[820px]",
  },
  "weird-tower": {
    title: "怪异塔",
    subtitle: "怪异塔当前章节层数查询与战报",
    maxWidth: "sm:max-w-[740px]",
  },
  apex: {
    title: "逐鹿盐山",
    subtitle: "各阶段已选队伍进度查询与战报记录",
    maxWidth: "sm:max-w-[740px]",
  },
  "resource-use": {
    title: "资源消耗",
    subtitle: "宝箱、钓鱼、招募与竞技场批量消耗面板",
    maxWidth: "sm:max-w-[680px]",
  },
  "switch-server": {
    title: "切换区服",
    subtitle: "同账号下多区服角色安全切换",
    maxWidth: "sm:max-w-[560px]",
  },
  logs: {
    title: "执行日志",
    subtitle: "今日任务状态总览与按批次执行日志",
    maxWidth: "sm:max-w-[720px]",
  },
};

export interface RoleQuickActionModalProps {
  role: RoleSummary | null;
  actionId: RoleQuickActionId | null;
  onClose: () => void;
}

export function RoleQuickActionModal({
  role,
  actionId,
  onClose,
}: RoleQuickActionModalProps) {
  if (!role || !actionId) return null;
  const meta = ACTION_META[actionId];

  return (
    <Dialog
      open={Boolean(role && actionId)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`${meta.title} · ${role.name}`}
      description={`${role.server} · ${meta.subtitle}`}
      maxWidthClassName={meta.maxWidth}
    >
      {actionId !== "logs" && (
        <div className="mb-4">
          <Alert tone="warn" title="实验阶段 · 实服未验收">
            当前游戏协议与快捷操作接口仅通过离线验证，真实游戏服登录及业务响应尚未验收，请谨慎触发写操作。
          </Alert>
        </div>
      )}
      {actionId === "h5" && <H5LaunchModalContent key={role.id} role={role} onClose={onClose} />}
      {actionId === "lineup" && <CloudLineupContent key={role.id} role={role} onClose={onClose} />}
      {actionId === "push" && <PushStageContent role={role} onClose={onClose} />}
      {actionId === "monthly" && (
        <MonthlyTaskContent key={role.id} role={role} onClose={onClose} />
      )}
      {actionId === "resource-use" && (
        <ResourceConsumeContent key={role.id} role={role} onClose={onClose} />
      )}
      {actionId === "switch-server" && (
        <SwitchServerContent key={role.id} role={role} onClose={onClose} />
      )}
      {actionId === "logs" && (
        <RoleLogsContent key={role.id} role={role} onClose={onClose} />
      )}
      {(actionId === "club-pvp" ||
        actionId === "salt-report" ||
        actionId === "camp" ||
        actionId === "peach" ||
        actionId === "weird-tower" ||
        actionId === "apex") && (
        <BattleAndClubRouter actionId={actionId} role={role} onClose={onClose} />
      )}
    </Dialog>
  );
}
