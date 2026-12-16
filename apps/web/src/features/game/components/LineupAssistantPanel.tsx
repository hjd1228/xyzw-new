import type { RoleSummary } from "@xyzw/contracts";
import {
  CloudLineupWorkspace,
  type CloudLineupWorkspaceProps,
} from "@/features/game/components/CloudLineupWorkspace";

interface LineupAssistantPanelProps {
  role: RoleSummary;
  /** Optional preloaded review state for SSR / component unit tests. */
  initialReviewState?: CloudLineupWorkspaceProps["initialReviewState"];
}

export function LineupAssistantPanel({
  role,
  initialReviewState,
}: LineupAssistantPanelProps) {
  return (
    <CloudLineupWorkspace
      role={role}
      compact={false}
      initialReviewState={initialReviewState}
    />
  );
}
