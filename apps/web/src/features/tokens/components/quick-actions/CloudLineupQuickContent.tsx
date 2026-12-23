import {
  CloudLineupWorkspace,
  type CloudLineupWorkspaceProps,
} from "@/features/game/components/CloudLineupWorkspace";
import type { QuickActionProps } from "./quickActionShared";

export function CloudLineupContent({
  role,
  onClose,
  initialReviewState,
}: QuickActionProps & {
  initialReviewState?: CloudLineupWorkspaceProps["initialReviewState"];
}) {
  return (
    <CloudLineupWorkspace
      role={role}
      compact
      onClose={onClose}
      initialReviewState={initialReviewState}
    />
  );
}
