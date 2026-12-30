import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createStubProtocolAdapter } from "@xyzw/shared";
import { RoleSummarySchema } from "@xyzw/contracts";
import { fixture, account, key } from "../../test/client.js";
import { openDatabase } from "../../db/client.js";
import { roles } from "../../db/schema/roles.js";
import { runs } from "../../db/schema/workbench.js";
import { jarResetOperations } from "../../db/schema/jar.js";
import { eq } from "drizzle-orm";

async function setup(t: TestContext, revokePath?: string) {
  const db = openDatabase(":memory:"), calls: string[] = [];
  const f = await fixture(t, undefined, { db, adapter: {
    ...createStubProtocolAdapter(), getStatus: () => "disconnected",
    async sendCommand(_id, { command }) { calls.push(command); return { ok: true, command,
      data: command === "role_getroleinfo" ? { role: { roleId: 7001, bottleHelpers: { helperStopTime: Date.now() / 1000 + 3600 } } } : {} }; },
  } }, app => {
    app.addHook("preValidation", async req => {
      if (req.url.endsWith(revokePath ?? "nonexistent") && req.identity)
        db.$client.prepare("UPDATE sessions SET revoked_at=? WHERE user_id=?").run(new Date().toISOString(), req.identity.user.id);
    });
  })();
  await f.call("register", 200, account());
  const role = RoleSummarySchema.parse(await f.call("/roles", 200, { name: "JarReview", server: "1", rawToken: key() }));
  return { ...f, db, role, calls, path: "/game/roles/" + role.id + "/jar" };
}

for (const action of ["reset", "refresh"]) {
  test(`jar ${action} revalidates a session revoked after initial authentication`, async t => {
    const f = await setup(t, "/jar/" + action);
    await f.call(f.path + "/" + action, 401, action === "reset" ? { requestId: randomUUID() } : {});
    assert.equal(f.db.select().from(runs).all().length, 0);
    assert.deepEqual(f.calls, []);
  });
}

test("a requested finished jar run stays queryable when a newer run is active", async t => {
  const f = await setup(t), a = randomUUID(), b = randomUUID();
  const role = f.db.select().from(roles).where(eq(roles.id, f.role.id)).get()!;
  f.db.update(roles).set({ gameRoleId: "7001" }).where(eq(roles.id, role.id)).run();
  for (const [id, status, at] of [[a, "failed", "2026-12-30T07:00:00.000Z"], [b, "queued", "2026-12-30T07:00:01.000Z"]] as const) {
    f.db.insert(runs).values({ id, roleId: role.id, roleName: role.name, userId: role.userId,
      trigger: "manual", status, startedAt: at, finishedAt: status === "failed" ? at : null,
      summary: id === a ? "A本次操作失败" : "B已排队", activeRole: status === "queued" ? role.id : null }).run();
    f.db.insert(jarResetOperations).values({ roleId: role.id, operationId: id, runId: id,
      server: role.server, gameRoleId: "7001", phase: status, message: id === a ? "A失败" : "B排队", updatedAt: at }).run();
  }
  const value = await f.call(f.path + "?runId=" + a, 200, undefined, "GET") as {
    requestedRun?: { id: string; status: string; summary: string }; operation: { runId: string }; activeRunId: string;
  };
  assert.equal(value.requestedRun?.id, a);
  assert.equal(value.requestedRun?.status, "failed");
  assert.equal(value.requestedRun?.summary, "A本次操作失败");
  assert.equal(value.operation.runId, b);
  assert.equal(value.activeRunId, b);
  assert.deepEqual(f.calls, []);
  await f.call(f.path + "?runId=" + randomUUID(), 404, undefined, "GET");
});
