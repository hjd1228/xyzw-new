import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import {
  AutomationApprovalSchema,
  automationParent,
  type AutomationApproval,
  type UpdateAutomationApproval,
  type AutomationKey,
  type RoleSettingValues,
} from "@xyzw/contracts";
import type { Db } from "../../db/client.js";
import { roles, type Role } from "../../db/schema/roles.js";
import { automationApprovals, scannedRoles } from "../../db/schema/game.js";
import { ApiError, missing } from "../../plugins/errorHandler.js";
import { iso } from "../../plugins/auth.js";
import { readSettings } from "./settings.js";

const numericId = z.string().regex(/^[1-9]\d{0,30}$/);

export function enabled(values: RoleSettingValues, key: AutomationKey) {
  const parent = automationParent(key);
  return values[key] && (!parent || values[parent] === true);
}

// Bind a consent to the actual credential, not just a user-editable role name.
// The digest is server-only and is never used as a game credential.
function scope(role: Role, id: string | null) {
  return createHash("sha256")
    .update(JSON.stringify([role.id, role.server, id, role.encrypted]))
    .digest("hex");
}
export function readAutomation(db: Db, owner: Pick<Role, "id" | "userId">) {
  const record = db
    .select({
      role: roles,
      scanned: scannedRoles.gameRoleId,
      stored: automationApprovals,
    })
    .from(roles)
    .leftJoin(scannedRoles, eq(scannedRoles.roleId, roles.id))
    .leftJoin(automationApprovals, eq(automationApprovals.roleId, roles.id))
    .where(
      and(
        eq(roles.userId, owner.userId),
        eq(roles.id, owner.id),
        isNull(roles.deletedAt),
      ),
    )
    .get();
  if (!record) throw missing();
  const { role, stored, scanned } = record;
  const gameRoleId =
    scanned && role.gameRoleId && scanned !== role.gameRoleId
      ? null
      : (numericId.safeParse(scanned ?? role.gameRoleId).data ?? null);
  const settings = readSettings(db, role);
  const binding = scope(role, gameRoleId);
  const valid =
    !!stored &&
    !!gameRoleId &&
    stored.scope === binding &&
    stored.settingsUpdatedAt === settings.updatedAt;
  const approval = AutomationApprovalSchema.parse({
    roleId: role.id,
    gameRoleId,
    settingsUpdatedAt: settings.updatedAt,
    updatedAt: stored?.updatedAt ?? role.createdAt,
    grants: valid ? stored.grants : [],
    options: valid ? stored.options : {},
  });
  return { approval, binding, values: settings.values };
}
export type AutomationState = ReturnType<typeof readAutomation>;

// Called inside the credential writer's transaction. Even a user who has
// never saved grants may have an approval form open with the initial version.
export function invalidateAutomation(
  db: Db,
  role: Pick<Role, "id" | "userId">,
) {
  const { approval, binding } = readAutomation(db, role);
  const next = {
    settingsUpdatedAt: approval.settingsUpdatedAt,
    scope: binding,
    grants: [],
    options: {},
    updatedAt: iso(Math.max(Date.now(), Date.parse(approval.updatedAt) + 1)),
  };
  db.insert(automationApprovals)
    .values({ roleId: role.id, ...next })
    .onConflictDoUpdate({ target: automationApprovals.roleId, set: next })
    .run();
}
export function saveAutomation(
  db: Db,
  role: Role,
  request: UpdateAutomationApproval,
): AutomationApproval {
  return db.transaction(
    () => {
      const { approval, values, binding } = readAutomation(db, role);
      if (
        request.expectedGameRoleId !== approval.gameRoleId ||
        request.expectedUpdatedAt !== approval.updatedAt ||
        request.expectedSettingsUpdatedAt !== approval.settingsUpdatedAt ||
        request.grants.some((g) => !enabled(values, g.key))
      )
        throw new ApiError(
          409,
          "CONFLICT",
          "角色身份、开关或授权已变化，请重新核对",
          [approval],
        );
      const updatedAt = iso(
        Math.max(Date.now(), Date.parse(approval.updatedAt) + 1),
      );
      const next = {
        settingsUpdatedAt: approval.settingsUpdatedAt,
        scope: binding,
        grants: request.grants,
        options: request.options,
        updatedAt,
      };
      db.insert(automationApprovals)
        .values({ roleId: role.id, ...next })
        .onConflictDoUpdate({ target: automationApprovals.roleId, set: next })
        .run();
      return {
        ...approval,
        grants: next.grants,
        options: next.options,
        updatedAt,
      };
    },
    { behavior: "immediate" },
  );
}
