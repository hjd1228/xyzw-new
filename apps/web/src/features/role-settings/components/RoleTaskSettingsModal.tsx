import type { RoleSummary } from "@xyzw/contracts";
import { Dialog } from "@/components/ui/Dialog";
import { RoleSettingsPage } from "@/features/role-settings/pages/RoleSettingsPage";
import { resolveGameRoleId } from "@/features/tokens/roleResourceCache";

export interface RoleTaskSettingsModalProps {
  role: RoleSummary | null;
  onClose: () => void;
}

/**
 * Monster-style Desktop Task Settings Modal (03-任务设置-全部任务.png):
 * Centered wide dialog allowing immediate switching between roles on the
 * Role Management split workbench without leaving the page.
 */
export function RoleTaskSettingsModal({
  role,
  onClose,
}: RoleTaskSettingsModalProps) {
  if (!role) return null;
  const gameRoleId = resolveGameRoleId(role);
  const subtitleParts = [
    role.name,
    gameRoleId ? `ID ${gameRoleId}` : null,
    role.server,
  ].filter(Boolean);

  return (
    <Dialog
      open={Boolean(role)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="任务设置"
      description={subtitleParts.join(" · ")}
      maxWidthClassName="sm:max-w-[960px]"
    >
      <RoleSettingsPage key={role.id} roleIdOverride={role.id} embeddedInModal />
    </Dialog>
  );
}
