import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createScheduleAdmission, MINUTE_MS } from "./admission.js";

function setup(t: TestContext, time = "08:00:00") {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-30T" + time + "+08:00") });
  const minute = Math.floor(Date.now() / MINUTE_MS);
  const started: string[] = [], expired: string[] = [];
  const leases = new Map<string, { resolve: () => void; reject: (error: Error) => void }>();
  const admission = createScheduleAdmission({
    isClosing: () => false,
    expired: ({ roleId }) => expired.push(roleId),
    attempt({ roleId }) {
      started.push(roleId);
      return new Promise<void>((resolve, reject) => leases.set(roleId, { resolve, reject }));
    },
  });
  t.after(() => admission.clear());
  return {
    admission, started, expired, leases,
    enqueue(roleId: string, jar = false) {
      admission.enqueue({ roleId, minute, jar, rolePlan: !jar, due: new Set() });
    },
  };
}

test("starts are spaced, jar takes priority and ordinary work cannot consume the last slot", async (t) => {
  const f = setup(t);
  for (const name of ["a", "b", "c", "d"]) f.enqueue(name);
  f.admission.drain();
  t.mock.timers.tick(1999);
  assert.deepEqual(f.started, ["a"]);
  t.mock.timers.tick(1);
  t.mock.timers.tick(2000);
  t.mock.timers.tick(2000);
  assert.deepEqual(f.started, ["a", "b", "c"]);

  f.enqueue("jar1", true);
  f.enqueue("jar2", true);
  f.admission.drain();
  t.mock.timers.tick(2000);
  assert.deepEqual(f.started, ["a", "b", "c", "jar1"]);
  // Lease rejection releases capacity; it must not restart that occurrence.
  f.leases.get("a")!.reject(new Error("adapter failed"));
  await Promise.resolve();
  assert.deepEqual(f.started, ["a", "b", "c", "jar1", "jar2"]);
  f.leases.get("jar1")!.resolve();
  await Promise.resolve();
  t.mock.timers.tick(2000);
  assert.deepEqual(f.started, ["a", "b", "c", "jar1", "jar2", "d"]);
});

test("queued occurrences expire without a lease and can be explicitly cancelled", (t) => {
  const f = setup(t);
  f.enqueue("jar1", true);
  f.enqueue("jar2", true);
  f.enqueue("jar3", true);
  f.enqueue("jar4", true);
  f.enqueue("jar5", true);
  f.enqueue("ordinary");
  f.enqueue("cancelled", true);
  assert.equal(f.admission.removeRole("cancelled"), true);
  f.admission.drain();
  for (let i = 0; i < 3; i++) t.mock.timers.tick(2000);
  t.mock.timers.tick(5 * MINUTE_MS - 6000);
  assert.deepEqual(f.expired, ["ordinary"]);
  t.mock.timers.tick(10 * MINUTE_MS);
  assert.deepEqual(f.expired, ["ordinary", "jar5"]);
  assert.deepEqual(f.started, ["jar1", "jar2", "jar3", "jar4"]);
});

test("even a waiting jar cannot start at Shanghai midnight", (t) => {
  const f = setup(t, "23:59:59");
  f.enqueue("otherJar", true);
  f.enqueue("queuedJar", true);
  f.admission.drain();
  t.mock.timers.tick(1000);
  assert.deepEqual(f.expired, ["queuedJar"]);
  assert.deepEqual(f.started, ["otherJar"]);
});
