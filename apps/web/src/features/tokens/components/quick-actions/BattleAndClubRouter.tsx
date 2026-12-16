import type { RoleSummary } from "@xyzw/contracts";
import {
  ApexProgressContent,
  CampChallengeContent,
  ClubPvpContent,
  PeachGardenContent,
  SaltWarReportContent,
  WeirdTowerContent,
} from "./BattleAndClubActionsContent";

export type BattleActionId =
  | "club-pvp"
  | "salt-report"
  | "camp"
  | "peach"
  | "weird-tower"
  | "apex";

export function BattleAndClubRouter({
  actionId,
  role,
  onClose,
}: {
  actionId: BattleActionId;
  role: RoleSummary;
  onClose: () => void;
}) {
  if (actionId === "club-pvp")
    return <ClubPvpContent key={role.id} role={role} onClose={onClose} />;
  if (actionId === "salt-report")
    return <SaltWarReportContent key={role.id} role={role} onClose={onClose} />;
  if (actionId === "camp")
    return <CampChallengeContent key={role.id} role={role} onClose={onClose} />;
  if (actionId === "peach")
    return <PeachGardenContent key={role.id} role={role} onClose={onClose} />;
  if (actionId === "apex")
    return <ApexProgressContent key={role.id} role={role} onClose={onClose} />;
  return <WeirdTowerContent key={role.id} role={role} onClose={onClose} />;
}
