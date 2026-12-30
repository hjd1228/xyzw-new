import test from "node:test";
import assert from "node:assert/strict";
import {
  API_CLIENT_UNREADABLE_RESPONSE,
  ApiClientError,
} from "@/lib/api-client";
import {
  createResourceBatchController,
  formatResourceBatchActionLabel,
  getResourceBatchReasonMeta,
  isMonthlyProgressUnknown,
  isResourceBatchStartLocked,
  shouldAcceptBatchUpdate,
  validateResourceBatchVerificationResponse,
  type ResourceBatch,
  type ResourceBatchStart,
  type ResourceBatchVerification,
} from "./resourceBatches";

const ROLE_A = "c20169fd-d05d-4d47-b176-594b882ab517";
const ROLE_B = "97a44646-9ab0-4f06-bef7-d2cafd7cb47d";
const REQ_1 = "d0eae1a9-85fc-4692-a69c-9155fd1a79b4";
const REQ_2 = "dd858b77-1d69-4618-babc-63dc07253985";
const REQ_MONTHLY = "5dfbee48-b48d-4fe5-8d8a-525b97db2ce1";
const REQ_MONTHLY_2 = "90559b4d-2b32-44ea-be4a-b58bbe8065f1";
const REQ_RECRUIT = "f9b5a735-222f-4a22-9e59-fd96397a2d5d";
const REQ_FISH = "ac16b364-bcce-46c3-bdd5-0d7cbe34e819";
const REQ_LOW = "f955ded3-6713-46a5-a527-90dc5de517e5";
const REQ_MISMATCH = "021cd603-b7c2-4086-83f1-dd21871af57d";

const BATCH_CHEST = "b8b2cf7f-1fdc-4160-a244-f68eeb557dee";
const BATCH_MONTHLY = "41e27a0e-13c5-4b43-90dd-4a456324996c";
const BATCH_AT_GOAL = "ae0bc642-d41c-4ea2-bc63-e92b66a40945";
const BATCH_RECRUIT = "845c4a25-b487-4521-8071-9c9e6f1e2bc7";
const BATCH_FISH = "883292d9-d3f3-4b6f-9a1b-6a793c3ae3a4";
const BATCH_LOW = "171af679-b6d9-4345-ada0-5ac5052e9f69";
const BATCH_MISMATCH = "45a4aef8-a172-41d9-a19f-560becbbe712";

const TS = "2026-12-16T02:00:00.000Z";

function createFakeTimers() {
  let nextId = 1;
  const tasks = new Map<number, { fn: () => void; ms: number }>();
  return {
    setTimeoutFn(fn: () => void, ms: number) {
      const id = nextId++;
      tasks.set(id, { fn, ms });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeoutFn(id: ReturnType<typeof setTimeout>) {
      tasks.delete(id as unknown as number);
    },
    pendingCount() {
      return tasks.size;
    },
    lastDelay() {
      const entries = [...tasks.values()];
      return entries.length > 0 ? entries[entries.length - 1]!.ms : null;
    },
    async runNext() {
      const first = tasks.entries().next().value as
        | [number, { fn: () => void; ms: number }]
        | undefined;
      if (!first) return false;
      tasks.delete(first[0]);
      first[1].fn();
      await Promise.resolve();
      await Promise.resolve();
      return true;
    },
  };
}

function makeChestBatch(overrides: Partial<ResourceBatch> = {}): ResourceBatch {
  return {
    roleId: ROLE_A,
    batchId: BATCH_CHEST,
    requestId: REQ_1,
    action: { actionId: "chest", itemId: 2001, count: 27 },
    version: 1,
    status: "running",
    reason: null,
    startedAt: TS,
    updatedAt: TS,
    initial: null,
    progress: null,
    lines: [
      {
        key: "wooden-chest",
        planned: 27,
        completed: 0,
        unconfirmed: 0,
        remaining: 27,
        before: null,
        balance: null,
      },
    ],
    ...overrides,
  };
}

test("arena confirms the chosen avoid filters and stops the same batch", async () => {
  const action = {
    actionId: "arena" as const,
    count: 2,
    avoid: { roleIds: [123456], heroIds: [101], lineupTypes: ["灼烧"] },
  };
  const running = makeChestBatch({
    action,
    lines: [
      {
        key: "arena-ticket",
        planned: 2,
        completed: 1,
        unconfirmed: 0,
        remaining: 1,
        before: 5,
        balance: 4,
      },
    ],
  });
  const stopped: ResourceBatch = {
    ...running,
    status: "stopped",
    reason: "user_stop",
    version: 2,
  };
  const submissions: ResourceBatchStart[] = [];
  const controller = createResourceBatchController({
    initialRoleId: ROLE_A,
    generateRequestId: () => REQ_1,
    fetchLatest: async () => ({ roleId: ROLE_A, batch: null }),
    fetchById: async () => running,
    startBatch: async (roleId, request) => {
      assert.equal(roleId, ROLE_A);
      submissions.push(request);
      return running;
    },
    stopBatch: async (roleId, batchId) => {
      assert.equal(roleId, ROLE_A);
      assert.equal(batchId, running.batchId);
      return stopped;
    },
    verifyBatch: async () => null,
    onStateChange: () => undefined,
    ...createFakeTimers(),
  });

  assert.equal(controller.requestConfirmation(action), true);
  assert.deepEqual(submissions, []);
  assert.equal(await controller.confirmStart(), true);
  assert.deepEqual(submissions, [{ requestId: REQ_1, action }]);
  assert.equal(await controller.stopCurrentBatch(), true);
  assert.equal(controller.getState().batch?.status, "stopped");
  assert.equal(controller.getState().batch?.lines[0]?.completed, 1);
  controller.dispose();
});

test("C3 controller: empty open, confirmation gate, unique requestId, duplicate-click lock, polling, and 409 busy", async () => {
  const timers = createFakeTimers();
  const reqIds = [REQ_1, REQ_2];
  let reqIdx = 0;
  let startCalls = 0;
  let startedBatchId = "";
  let resolveStart: ((value: unknown) => void) | null = null;
  let pollResponse: ResourceBatch = makeChestBatch({
    version: 5,
    lines: [
      {
        key: "wooden-chest",
        planned: 27,
        completed: 10,
        unconfirmed: 10,
        remaining: 7,
        before: 70,
        balance: 60,
      },
    ],
  });

  const controller = createResourceBatchController({
    initialRoleId: ROLE_A,
    fetchLatest: async (roleId) => ({ roleId, batch: null }),
    fetchById: async () => pollResponse,
    startBatch: async (_roleId, _body) => {
      startCalls += 1;
      return new Promise((resolve) => {
        resolveStart = resolve;
      });
    },
    stopBatch: async () => {
      throw new Error("unexpected stop");
    },
    verifyBatch: async () => {
      throw new Error("unexpected verify");
    },
    generateRequestId: () => reqIds[reqIdx++]!,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onStateChange: () => {},
    onBatchStarted: (b) => {
      startedBatchId = b.batchId;
    },
  });

  await controller.loadLatest();
  assert.equal(controller.getState().batch, null);
  assert.equal(startCalls, 0);
  assert.equal(timers.pendingCount(), 0);

  // Requesting confirmation does NOT POST yet
  assert.equal(
    controller.requestConfirmation({ actionId: "chest", itemId: 2001, count: 27 }),
    true
  );
  assert.equal(startCalls, 0);
  assert.equal(controller.getState().confirmation?.requestId, REQ_1);

  // Cancel and re-request generates a new independent requestId
  controller.cancelConfirmation();
  assert.equal(controller.getState().confirmation, null);
  reqIdx = 0; // reset to verify second generated ID
  assert.equal(
    controller.requestConfirmation({ actionId: "chest", itemId: 2001, count: 27 }),
    true
  );
  assert.equal(controller.getState().confirmation?.requestId, REQ_1);

  // Rapid duplicate confirmStart clicks only fire ONE POST
  const p1 = controller.confirmStart();
  const p2 = controller.confirmStart();
  assert.equal(startCalls, 1);
  assert.equal(isResourceBatchStartLocked(controller.getState()), true);
  assert.equal(await p2, false);

  resolveStart!(makeChestBatch({ version: 1 }));
  assert.equal(await p1, true);
  assert.equal(startedBatchId, BATCH_CHEST);
  assert.equal(controller.getState().batch?.version, 1);
  assert.equal(timers.pendingCount(), 1);
  assert.equal(timers.lastDelay(), 2000);

  // Locked while running
  assert.equal(
    controller.requestConfirmation({ actionId: "chest", itemId: 2001, count: 10 }),
    false
  );

  // 2s poll fetches inFlight (v5)
  await timers.runNext();
  const line = controller.getState().batch?.lines[0];
  assert.equal(controller.getState().batch?.version, 5);
  assert.equal(line?.planned, 27);
  assert.equal(line?.completed, 10);
  assert.equal(line?.unconfirmed, 10);
  assert.equal(line?.remaining, 7);
  assert.equal(line?.before, 70);
  assert.equal(line?.balance, 60);

  controller.dispose();

  // 409 busy on a fresh controller does NOT auto-retry or fabricate batch
  let busyStartCalls = 0;
  const busyController = createResourceBatchController({
    initialRoleId: ROLE_A,
    fetchLatest: async (roleId) => ({ roleId, batch: null }),
    fetchById: async () => {
      throw new Error("unexpected");
    },
    startBatch: async () => {
      busyStartCalls += 1;
      throw new ApiClientError("当前状态不允许此操作", {
        status: 409,
        code: "CONFLICT",
      });
    },
    stopBatch: async () => {
      throw new Error("unexpected");
    },
    verifyBatch: async () => {
      throw new Error("unexpected");
    },
    generateRequestId: () => REQ_2,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onStateChange: () => {},
  });

  busyController.requestConfirmation({
    actionId: "chest",
    itemId: 2001,
    count: 27,
  });
  assert.equal(await busyController.confirmStart(), false);
  assert.equal(busyStartCalls, 1);
  assert.equal(busyController.getState().errorStatus, 409);
  assert.equal(busyController.getState().batch, null);
  assert.equal(busyController.getState().pendingStart, null);
  busyController.dispose();
});

test("C3 controller: lost start response recovers via GET ?requestId without resending or changing requestId", async () => {
  const timers = createFakeTimers();
  const lookupQueries: Array<{ requestId?: string } | undefined> = [];
  let startCalls = 0;
  let lookupShouldReturnBatch = false;

  const recoveredBatch = makeChestBatch({
    version: 5,
    lines: [
      {
        key: "wooden-chest",
        planned: 27,
        completed: 10,
        unconfirmed: 10,
        remaining: 7,
        before: 70,
        balance: 60,
      },
    ],
  });

  const controller = createResourceBatchController({
    initialRoleId: ROLE_A,
    fetchLatest: async (roleId, query) => {
      lookupQueries.push(query);
      return {
        roleId,
        batch: lookupShouldReturnBatch ? recoveredBatch : null,
      };
    },
    fetchById: async () => recoveredBatch,
    startBatch: async () => {
      startCalls += 1;
      throw new TypeError("Failed to fetch");
    },
    stopBatch: async () => {
      throw new Error("unexpected");
    },
    verifyBatch: async () => {
      throw new Error("unexpected");
    },
    generateRequestId: () => REQ_1,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onStateChange: () => {},
  });

  controller.requestConfirmation({ actionId: "chest", itemId: 2001, count: 27 });
  // First recovery returns null -> keeps role locked and never re-POSTs
  assert.equal(await controller.confirmStart(), false);
  assert.equal(startCalls, 1);
  assert.deepEqual(lookupQueries, [{ requestId: REQ_1 }]);
  assert.equal(controller.getState().pendingStart?.requestId, REQ_1);
  assert.equal(controller.getState().pendingStart?.notFoundOnce, true);
  assert.equal(isResourceBatchStartLocked(controller.getState()), true);

  // Manual re-query by original requestId finds the batch!
  lookupShouldReturnBatch = true;
  assert.equal(await controller.recoverPendingStart(), true);
  assert.equal(startCalls, 1); // NEVER re-POSTed!
  assert.deepEqual(lookupQueries, [{ requestId: REQ_1 }, { requestId: REQ_1 }]);
  assert.equal(controller.getState().pendingStart, null);
  assert.equal(controller.getState().batch?.batchId, BATCH_CHEST);
  assert.equal(controller.getState().batch?.version, 5);
  assert.equal(timers.pendingCount(), 1);
  controller.dispose();
});

test("C3 controller: stopping, delayed running response rejection, terminal stop, stop timeout re-query, and reopen latest", async () => {
  const timers = createFakeTimers();
  let terminalBatchId = "";
  const v5Running = makeChestBatch({
    version: 5,
    status: "running",
    lines: [
      {
        key: "wooden-chest",
        planned: 27,
        completed: 10,
        unconfirmed: 10,
        remaining: 7,
        before: 70,
        balance: 60,
      },
    ],
  });
  const v6Stopping = makeChestBatch({
    version: 6,
    status: "stopping",
    lines: v5Running.lines,
  });
  const v8Stopped = makeChestBatch({
    version: 8,
    status: "stopped",
    reason: "user_stop",
    lines: [
      {
        key: "wooden-chest",
        planned: 27,
        completed: 20,
        unconfirmed: 0,
        remaining: 7,
        before: 70,
        balance: 50,
      },
    ],
  });

  let stopMode: "ok" | "timeout" = "timeout";
  let nextPollBatch: ResourceBatch = v6Stopping;
  let stopCalls = 0;

  const controller = createResourceBatchController({
    initialRoleId: ROLE_A,
    fetchLatest: async (roleId) => ({ roleId, batch: v5Running }),
    fetchById: async () => nextPollBatch,
    startBatch: async () => v5Running,
    stopBatch: async () => {
      stopCalls += 1;
      if (stopMode === "timeout") {
        throw new Error("Request timeout");
      }
      return v6Stopping;
    },
    verifyBatch: async () => {
      throw new Error("unexpected");
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onStateChange: () => {},
    onBatchTerminal: (b) => {
      terminalBatchId = b.batchId;
    },
  });

  await controller.loadLatest();
  assert.equal(controller.getState().batch?.status, "running");

  // Stop times out -> immediately re-queries original batch and picks up v6Stopping!
  await controller.stopCurrentBatch();
  assert.equal(stopCalls, 1);
  assert.equal(controller.getState().batch?.status, "stopping");
  assert.equal(controller.getState().batch?.version, 6);

  // Duplicate stop while stopping is ignored
  assert.equal(await controller.stopCurrentBatch(), false);
  assert.equal(stopCalls, 1);

  // Delayed v5 running response MUST NOT overwrite v6 stopping
  assert.equal(shouldAcceptBatchUpdate(v6Stopping, v5Running), false);
  nextPollBatch = v5Running;
  assert.equal(await controller.pollNow(), false);
  assert.equal(controller.getState().batch?.status, "stopping");
  assert.equal(controller.getState().batch?.version, 6);

  // Next poll returns v8 stopped -> stops polling & triggers onBatchTerminal
  nextPollBatch = v8Stopped;
  assert.equal(await controller.pollNow(), true);
  assert.equal(controller.getState().batch?.status, "stopped");
  assert.equal(controller.getState().batch?.reason, "user_stop");
  assert.equal(controller.getState().batch?.lines[0]?.completed, 20);
  assert.equal(controller.getState().batch?.lines[0]?.unconfirmed, 0);
  assert.equal(controller.getState().batch?.lines[0]?.remaining, 7);
  assert.equal(controller.getState().batch?.lines[0]?.balance, 50);
  assert.equal(timers.pendingCount(), 0);
  assert.equal(terminalBatchId, BATCH_CHEST);

  // Delayed running/stopping never overwrites terminal stopped
  assert.equal(shouldAcceptBatchUpdate(v8Stopped, v5Running), false);
  assert.equal(shouldAcceptBatchUpdate(v8Stopped, v6Stopping), false);

  controller.dispose();
});

test("C3 controller: monthly dual fill (unknown plan -> done -> atGoal -> progress_mismatch + verifyMonthly)", async () => {
  const timers = createFakeTimers();
  const monthlyAction = {
    actionId: "monthly.fill",
    fish: 320,
    arena: 240,
    teamId: 4,
  } as const;

  const monthlyPlan: ResourceBatch = {
    roleId: ROLE_A,
    batchId: BATCH_MONTHLY,
    requestId: REQ_MONTHLY,
    action: monthlyAction,
    version: 1,
    status: "running",
    reason: null,
    startedAt: TS,
    updatedAt: TS,
    initial: null,
    progress: null,
    lines: [
      {
        key: "normal-fishing-rod",
        planned: null,
        completed: 0,
        unconfirmed: 0,
        remaining: null,
        before: null,
        balance: null,
      },
      {
        key: "arena-ticket",
        planned: null,
        completed: 0,
        unconfirmed: 0,
        remaining: null,
        before: null,
        balance: null,
      },
    ],
  };

  const monthlyDone: ResourceBatch = {
    ...monthlyPlan,
    version: 13,
    status: "completed",
    initial: { fish: 307, arena: 238 },
    progress: { fish: 320, arena: 240 },
    lines: [
      {
        key: "normal-fishing-rod",
        planned: 13,
        completed: 13,
        unconfirmed: 0,
        remaining: 0,
        before: 80,
        balance: 67,
      },
      {
        key: "arena-ticket",
        planned: 2,
        completed: 2,
        unconfirmed: 0,
        remaining: 0,
        before: 6,
        balance: 4,
      },
    ],
  };

  const atGoal: ResourceBatch = {
    roleId: ROLE_A,
    batchId: BATCH_AT_GOAL,
    requestId: REQ_MONTHLY_2,
    action: monthlyAction,
    version: 3,
    status: "completed",
    reason: null,
    startedAt: TS,
    updatedAt: TS,
    initial: { fish: 320, arena: 240 },
    progress: { fish: 320, arena: 240 },
    lines: [
      {
        key: "normal-fishing-rod",
        planned: 0,
        completed: 0,
        unconfirmed: 0,
        remaining: 0,
        before: null,
        balance: null,
      },
      {
        key: "arena-ticket",
        planned: 0,
        completed: 0,
        unconfirmed: 0,
        remaining: 0,
        before: null,
        balance: null,
      },
    ],
  };

  const mismatchBatch: ResourceBatch = {
    roleId: ROLE_A,
    batchId: BATCH_MISMATCH,
    requestId: REQ_MISMATCH,
    action: monthlyAction,
    version: 5,
    status: "failed",
    reason: "progress_mismatch",
    startedAt: TS,
    updatedAt: TS,
    initial: { fish: 302, arena: 240 },
    progress: { fish: 303, arena: 240 },
    lines: [
      {
        key: "normal-fishing-rod",
        planned: 18,
        completed: 0,
        unconfirmed: 10,
        remaining: 8,
        before: 67,
        balance: 57,
      },
      {
        key: "arena-ticket",
        planned: 0,
        completed: 0,
        unconfirmed: 0,
        remaining: 0,
        before: null,
        balance: null,
      },
    ],
  };

  const verifyMonthlyRes: ResourceBatchVerification = {
    roleId: ROLE_A,
    batchId: BATCH_MISMATCH,
    checkedAt: TS,
    balances: [
      { key: "normal-fishing-rod", value: 57 },
      { key: "arena-ticket", value: 4 },
    ],
    progress: { fish: 303, arena: 240 },
  };

  const startQueue = [monthlyPlan, atGoal, mismatchBatch];
  const reqQueue = [REQ_MONTHLY, REQ_MONTHLY_2, REQ_MISMATCH];
  let idx = 0;

  const controller = createResourceBatchController({
    initialRoleId: ROLE_A,
    fetchLatest: async (roleId) => ({ roleId, batch: null }),
    fetchById: async () => monthlyDone,
    startBatch: async () => startQueue[idx - 1]!,
    stopBatch: async () => {
      throw new Error("unexpected");
    },
    verifyBatch: async () => verifyMonthlyRes,
    generateRequestId: () => reqQueue[idx++]!,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onStateChange: () => {},
  });

  // 1. Start monthlyPlan -> initial null, planned null
  controller.requestConfirmation(monthlyAction);
  await controller.confirmStart();
  assert.equal(controller.getState().batch?.lines[0]?.planned, null);
  assert.equal(controller.getState().batch?.lines[1]?.planned, null);

  // Poll -> monthlyDone
  await timers.runNext();
  assert.equal(controller.getState().batch?.status, "completed");
  assert.equal(controller.getState().batch?.lines[0]?.completed, 13);
  assert.equal(controller.getState().batch?.lines[1]?.completed, 2);
  assert.equal(timers.pendingCount(), 0);

  // 2. Start again -> atGoal (planned 0, before/balance null)
  controller.requestConfirmation(monthlyAction);
  await controller.confirmStart();
  assert.equal(controller.getState().batch?.lines[0]?.planned, 0);
  assert.equal(controller.getState().batch?.lines[0]?.before, null);
  assert.equal(timers.pendingCount(), 0);

  // 3. Mismatch + manual verifyMonthly
  controller.requestConfirmation(monthlyAction);
  await controller.confirmStart();
  assert.equal(controller.getState().batch?.reason, "progress_mismatch");
  assert.equal(controller.getState().verification, null);
  assert.equal(await controller.verifyCurrentBatch(), true);
  assert.deepEqual(controller.getState().verification, verifyMonthlyRes);
  // Original batch counts remain untouched
  assert.equal(controller.getState().batch?.lines[0]?.completed, 0);
  assert.equal(controller.getState().batch?.lines[0]?.unconfirmed, 10);
  controller.dispose();
});

test("C3 controller: replyLost stays failed, uncertain 502 verify preserves history, retry verify succeeds without rewriting batch, insufficient_balance zero dispatched", async () => {
  const timers = createFakeTimers();
  const replyLost: ResourceBatch = {
    roleId: ROLE_A,
    batchId: BATCH_RECRUIT,
    requestId: REQ_RECRUIT,
    action: { actionId: "recruit", count: 21 },
    version: 5,
    status: "failed",
    reason: "upstream_error",
    startedAt: TS,
    updatedAt: TS,
    initial: null,
    progress: null,
    lines: [
      {
        key: "recruit-token",
        planned: 21,
        completed: 10,
        unconfirmed: 0,
        remaining: 11,
        before: 100,
        balance: 90,
      },
    ],
  };

  const uncertainFish: ResourceBatch = {
    roleId: ROLE_A,
    batchId: BATCH_FISH,
    requestId: REQ_FISH,
    action: { actionId: "fish", type: 2, count: 15 },
    version: 4,
    status: "failed",
    reason: "upstream_error",
    startedAt: TS,
    updatedAt: TS,
    initial: null,
    progress: null,
    lines: [
      {
        key: "gold-fishing-rod",
        planned: 15,
        completed: 0,
        unconfirmed: 10,
        remaining: 5,
        before: 20,
        balance: 20,
      },
    ],
  };

  const insufficientChest: ResourceBatch = {
    roleId: ROLE_A,
    batchId: BATCH_LOW,
    requestId: REQ_LOW,
    action: { actionId: "chest", itemId: 2001, count: 27 },
    version: 3,
    status: "failed",
    reason: "insufficient_balance",
    startedAt: TS,
    updatedAt: TS,
    initial: null,
    progress: null,
    lines: [
      {
        key: "wooden-chest",
        planned: 27,
        completed: 0,
        unconfirmed: 0,
        remaining: 27,
        before: 8,
        balance: 8,
      },
    ],
  };

  let verifyAttempt = 0;
  let currentLatest: ResourceBatch = replyLost;

  const controller = createResourceBatchController({
    initialRoleId: ROLE_A,
    fetchLatest: async (roleId) => ({ roleId, batch: currentLatest }),
    fetchById: async () => currentLatest,
    startBatch: async () => currentLatest,
    stopBatch: async () => currentLatest,
    verifyBatch: async () => {
      verifyAttempt += 1;
      if (verifyAttempt === 1) {
        throw new ApiClientError("游戏服务未返回有效结果", {
          status: 502,
          code: "PROTOCOL_ERROR",
        });
      }
      return {
        roleId: ROLE_A,
        batchId: BATCH_FISH,
        checkedAt: TS,
        balances: [{ key: "gold-fishing-rod", value: 10 }],
        progress: null,
      };
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onStateChange: () => {},
  });

  // replyLost stays failed with 10 confirmed, 11 unsent
  await controller.loadLatest();
  assert.equal(controller.getState().batch?.status, "failed");
  assert.equal(controller.getState().batch?.lines[0]?.completed, 10);
  assert.equal(controller.getState().batch?.lines[0]?.remaining, 11);

  // uncertainFish: first verify fails 502, second verify succeeds without rewriting history
  currentLatest = uncertainFish;
  await controller.loadLatest();
  assert.equal(await controller.verifyCurrentBatch(), false);
  assert.equal(controller.getState().verifyErrorStatus, 502);
  assert.equal(controller.getState().batch?.lines[0]?.completed, 0);
  assert.equal(controller.getState().batch?.lines[0]?.unconfirmed, 10);
  assert.equal(controller.getState().batch?.lines[0]?.balance, 20);

  assert.equal(await controller.verifyCurrentBatch(), true);
  assert.equal(controller.getState().verifyError, null);
  assert.equal(controller.getState().verification?.balances[0]?.value, 10);
  // History MUST remain unchanged!
  assert.equal(controller.getState().batch?.lines[0]?.completed, 0);
  assert.equal(controller.getState().batch?.lines[0]?.unconfirmed, 10);
  assert.equal(controller.getState().batch?.lines[0]?.remaining, 5);
  assert.equal(controller.getState().batch?.lines[0]?.balance, 20);

  // insufficient_balance: zero dispatched
  currentLatest = insufficientChest;
  await controller.loadLatest();
  assert.equal(controller.getState().batch?.reason, "insufficient_balance");
  assert.equal(controller.getState().batch?.lines[0]?.completed, 0);
  assert.equal(controller.getState().batch?.lines[0]?.remaining, 27);
  controller.dispose();
});

test("C3 controller: 429 backoff, transient poll failure preserves last valid batch, 401/404 clears invisible data, role switch & invalid input guards", async () => {
  const timers = createFakeTimers();
  const running = makeChestBatch({ version: 2 });
  let pollError: unknown = new ApiClientError("请求过于频繁", {
    status: 429,
    code: "RATE_LIMITED",
  });

  const controller = createResourceBatchController({
    initialRoleId: ROLE_A,
    fetchLatest: async (roleId) => ({
      roleId,
      batch: roleId === ROLE_A ? running : null,
    }),
    fetchById: async () => {
      if (pollError) throw pollError;
      return makeChestBatch({ version: 3 });
    },
    startBatch: async () => {
      throw new ApiClientError("请求参数不符合要求", {
        status: 400,
        code: "VALIDATION_ERROR",
      });
    },
    stopBatch: async () => running,
    verifyBatch: async () => {
      throw new Error("unexpected");
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onStateChange: () => {},
  });

  await controller.loadLatest();
  assert.equal(controller.getState().batch?.version, 2);

  // 429 backoff keeps last valid batch and increases delay to 4000ms -> 8000ms
  await timers.runNext();
  assert.equal(controller.getState().batch?.version, 2);
  assert.equal(controller.getState().pollStale, true);
  assert.equal(controller.getState().errorStatus, 429);
  assert.equal(timers.lastDelay(), 4000);

  await timers.runNext();
  assert.equal(timers.lastDelay(), 8000);

  // Recovery resets delay back to 2000ms
  pollError = null;
  await timers.runNext();
  assert.equal(controller.getState().batch?.version, 3);
  assert.equal(controller.getState().pollStale, false);
  assert.equal(timers.lastDelay(), 2000);

  // 404 wrongRole clears batch & stops polling
  pollError = new ApiClientError("资源不存在", {
    status: 404,
    code: "RESOURCE_NOT_FOUND",
  });
  await timers.runNext();
  assert.equal(controller.getState().batch, null);
  assert.equal(controller.getState().errorStatus, 404);
  assert.equal(timers.pendingCount(), 0);

  // Invalid input (count 101 or monthly 0+0) rejected locally without showing any batch
  assert.equal(
    controller.requestConfirmation({
      actionId: "chest",
      itemId: 2001,
      count: 101,
    }),
    false
  );
  assert.equal(controller.getState().errorStatus, 400);
  assert.equal(controller.getState().batch, null);
  assert.equal(
    controller.requestConfirmation({
      actionId: "monthly.fill",
      fish: 0,
      arena: 0,
    }),
    false
  );

  // Role switch discards in-flight response from previous role
  let resolveRoleA: ((v: unknown) => void) | null = null;
  const raceController = createResourceBatchController({
    initialRoleId: ROLE_A,
    fetchLatest: async (roleId) => {
      if (roleId === ROLE_A) {
        return new Promise((resolve) => {
          resolveRoleA = resolve;
        });
      }
      return { roleId: ROLE_B, batch: null };
    },
    fetchById: async () => running,
    startBatch: async (_r, _b: ResourceBatchStart) => running,
    stopBatch: async () => running,
    verifyBatch: async () => {
      throw new Error("unexpected");
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onStateChange: () => {},
  });

  const pendingRoleA = raceController.loadLatest();
  await raceController.setRole(ROLE_B);
  resolveRoleA!({ roleId: ROLE_A, batch: running });
  await pendingRoleA;
  assert.equal(raceController.getState().roleId, ROLE_B);
  assert.equal(raceController.getState().batch, null);

  controller.dispose();
  raceController.dispose();
});

test("C3 verification validator rejects mismatched roleId, batchId, balance items, or monthly progress type", () => {
  const chestBatch = makeChestBatch({
    status: "stopped",
    reason: "user_stop",
    version: 8,
    lines: [
      {
        key: "wooden-chest",
        planned: 27,
        completed: 20,
        unconfirmed: 0,
        remaining: 7,
        before: 70,
        balance: 50,
      },
    ],
  });

  assert.equal(
    validateResourceBatchVerificationResponse(
      {
        roleId: ROLE_B,
        batchId: BATCH_CHEST,
        checkedAt: TS,
        balances: [{ key: "wooden-chest", value: 50 }],
        progress: null,
      },
      chestBatch
    ).ok,
    false
  );

  assert.equal(
    validateResourceBatchVerificationResponse(
      {
        roleId: ROLE_A,
        batchId: BATCH_FISH,
        checkedAt: TS,
        balances: [{ key: "wooden-chest", value: 50 }],
        progress: null,
      },
      chestBatch
    ).ok,
    false
  );

  assert.equal(
    validateResourceBatchVerificationResponse(
      {
        roleId: ROLE_A,
        batchId: BATCH_CHEST,
        checkedAt: TS,
        balances: [{ key: "gold-fishing-rod", value: 50 }],
        progress: null,
      },
      chestBatch
    ).ok,
    false
  );

  // Ordinary batch MUST have progress: null
  assert.equal(
    validateResourceBatchVerificationResponse(
      {
        roleId: ROLE_A,
        batchId: BATCH_CHEST,
        checkedAt: TS,
        balances: [{ key: "wooden-chest", value: 50 }],
        progress: { fish: 10, arena: 10 },
      },
      chestBatch
    ).ok,
    false
  );

  // Monthly batch MUST have non-null progress and exact balance keys
  const monthlyBatch: ResourceBatch = {
    roleId: ROLE_A,
    batchId: BATCH_MISMATCH,
    requestId: REQ_MISMATCH,
    action: { actionId: "monthly.fill", fish: 320, arena: 240, teamId: 4 },
    version: 5,
    status: "failed",
    reason: "period_changed",
    startedAt: "2026-11-30T15:59:50.000Z",
    updatedAt: "2026-11-30T16:00:05.000Z",
    initial: { fish: 300, arena: 230 },
    progress: { fish: 310, arena: 230 },
    lines: [
      {
        key: "normal-fishing-rod",
        planned: 20,
        completed: 10,
        unconfirmed: 0,
        remaining: 10,
        before: 50,
        balance: 40,
      },
      {
        key: "arena-ticket",
        planned: 10,
        completed: 0,
        unconfirmed: 0,
        remaining: 10,
        before: null,
        balance: null,
      },
    ],
  };

  assert.equal(
    validateResourceBatchVerificationResponse(
      {
        roleId: ROLE_A,
        batchId: BATCH_MISMATCH,
        checkedAt: "2026-11-30T16:05:00.000Z",
        balances: [
          { key: "normal-fishing-rod", value: 40 },
          { key: "arena-ticket", value: 12 },
        ],
        progress: null,
      },
      monthlyBatch
    ).ok,
    false
  );

  assert.equal(
    validateResourceBatchVerificationResponse(
      {
        roleId: ROLE_A,
        batchId: BATCH_MISMATCH,
        checkedAt: "2026-11-30T16:05:00.000Z",
        balances: [
          { key: "normal-fishing-rod", value: 40 },
          { key: "arena-ticket", value: 12 },
        ],
        progress: { fish: 0, arena: 0 },
      },
      monthlyBatch
    ).ok,
    true
  );
});

test("C3-01: truncated 2xx start response stays locked (serverAcknowledged), queries by original requestId, and blocks manual unlock or re-submit", async () => {
  const timers = createFakeTimers();
  let startCalls = 0;
  const lookups: Array<{ requestId?: string } | undefined> = [];
  let lookupResult: ResourceBatch | null = null;
  const startedIds: string[] = [];

  const controller = createResourceBatchController({
    initialRoleId: ROLE_A,
    fetchLatest: async (roleId, query) => {
      lookups.push(query);
      return { roleId, batch: lookupResult };
    },
    fetchById: async () => makeChestBatch({ version: 2 }),
    startBatch: async () => {
      startCalls += 1;
      throw new ApiClientError("服务端已返回成功状态，但响应正文缺失或不完整", {
        status: 200,
        code: API_CLIENT_UNREADABLE_RESPONSE,
      });
    },
    stopBatch: async () => makeChestBatch({ status: "stopping", version: 2 }),
    verifyBatch: async () => {
      throw new Error("unexpected");
    },
    generateRequestId: () => REQ_1,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onStateChange: () => {},
    onBatchStarted: (b) => startedIds.push(b.batchId),
  });

  controller.requestConfirmation({ actionId: "chest", itemId: 2001, count: 27 });
  assert.equal(await controller.confirmStart(), false);
  assert.equal(startCalls, 1);
  assert.deepEqual(lookups, [{ requestId: REQ_1 }]);
  assert.equal(controller.getState().pendingStart?.serverAcknowledged, true);
  assert.equal(isResourceBatchStartLocked(controller.getState()), true);

  // Manual dismiss MUST be refused when serverAcknowledged is true
  controller.dismissPendingStart();
  assert.ok(controller.getState().pendingStart);
  assert.equal(
    controller.requestConfirmation({ actionId: "chest", itemId: 2001, count: 27 }),
    false
  );

  // Recover via loadLatest (C3-03) when original requestId matches
  lookupResult = makeChestBatch({ version: 3, status: "running" });
  assert.equal(await controller.loadLatest(), true);
  assert.equal(controller.getState().pendingStart, null);
  assert.equal(controller.getState().batch?.batchId, BATCH_CHEST);
  assert.deepEqual(startedIds, [BATCH_CHEST]);
  assert.ok(controller.getState().notice?.message.includes("已按原请求号找回该批次"));
  controller.dispose();
});

test("C3-02 & C3-03: 401/404 fires onDataCleared and loadLatest switching to batch B fires onLatestResolved and clears stale notice", async () => {
  const timers = createFakeTimers();
  const batchA = makeChestBatch({
    batchId: BATCH_CHEST,
    requestId: REQ_1,
    status: "completed",
    version: 6,
    lines: [
      {
        key: "wooden-chest",
        planned: 27,
        completed: 27,
        unconfirmed: 0,
        remaining: 0,
        before: 70,
        balance: 43,
      },
    ],
  });
  const batchB = makeChestBatch({
    batchId: BATCH_FISH,
    requestId: REQ_2,
    action: { actionId: "fish", type: 2, count: 15 },
    status: "running",
    version: 2,
    lines: [
      {
        key: "gold-fishing-rod",
        planned: 15,
        completed: 0,
        unconfirmed: 0,
        remaining: 15,
        before: 20,
        balance: 20,
      },
    ],
  });
  let currentLatest: ResourceBatch | null = batchA;
  let pollError: unknown = null;
  const resolvedEvents: Array<{ next: string | null; prev: string | null }> = [];
  const clearedStatuses: number[] = [];

  const controller = createResourceBatchController({
    initialRoleId: ROLE_A,
    fetchLatest: async (roleId) => ({ roleId, batch: currentLatest }),
    fetchById: async () => {
      if (pollError) throw pollError;
      return { ...batchB, version: 3 };
    },
    startBatch: async () => batchA,
    stopBatch: async () => batchB,
    verifyBatch: async () => {
      throw new Error("unexpected");
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onStateChange: () => {},
    onLatestResolved: (batch, info) => {
      resolvedEvents.push({
        next: batch?.batchId ?? null,
        prev: info.previousBatchId,
      });
    },
    onDataCleared: (status) => {
      clearedStatuses.push(status);
    },
  });

  await controller.loadLatest();
  assert.equal(controller.getState().batch?.batchId, BATCH_CHEST);

  // Another client starts batch B -> loadLatest switches cleanly
  currentLatest = batchB;
  await controller.loadLatest();
  assert.equal(controller.getState().batch?.batchId, BATCH_FISH);
  assert.equal(controller.getState().notice, null);
  assert.deepEqual(resolvedEvents.at(-1), {
    next: BATCH_FISH,
    prev: BATCH_CHEST,
  });

  // Poll 401 triggers onDataCleared
  pollError = new ApiClientError("未登录", { status: 401, code: "UNAUTHORIZED" });
  await timers.runNext();
  assert.equal(controller.getState().batch, null);
  assert.deepEqual(clearedStatuses, [401]);
  controller.dispose();
});

test("C3-04: old batch verification never leaks verifying state into new batch and failed re-verify marks prior result stale", async () => {
  const timers = createFakeTimers();
  const batchA = makeChestBatch({
    batchId: BATCH_CHEST,
    requestId: REQ_1,
    status: "completed",
    version: 6,
    lines: [
      {
        key: "wooden-chest",
        planned: 27,
        completed: 27,
        unconfirmed: 0,
        remaining: 0,
        before: 70,
        balance: 43,
      },
    ],
  });
  const batchB = makeChestBatch({
    batchId: BATCH_RECRUIT,
    requestId: REQ_2,
    action: { actionId: "recruit", count: 10 },
    status: "completed",
    version: 2,
    lines: [
      {
        key: "recruit-token",
        planned: 10,
        completed: 10,
        unconfirmed: 0,
        remaining: 0,
        before: 50,
        balance: 40,
      },
    ],
  });
  const verifyHolder: { resolve: ((v: unknown) => void) | null } = {
    resolve: null,
  };
  let verifyCount = 0;

  const controller = createResourceBatchController({
    initialRoleId: ROLE_A,
    fetchLatest: async (roleId) => ({ roleId, batch: batchA }),
    fetchById: async () => batchA,
    startBatch: async () => batchB,
    stopBatch: async () => batchA,
    verifyBatch: async () => {
      verifyCount += 1;
      if (verifyCount === 1) {
        return {
          roleId: ROLE_A,
          batchId: BATCH_CHEST,
          checkedAt: TS,
          balances: [{ key: "wooden-chest", value: 43 }],
          progress: null,
        };
      }
      if (verifyCount === 2) {
        throw new ApiClientError("回读失败", { status: 502, code: "PROTOCOL_ERROR" });
      }
      return new Promise((resolve) => {
        verifyHolder.resolve = resolve;
      });
    },
    generateRequestId: () => REQ_2,
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onStateChange: () => {},
  });

  await controller.loadLatest();
  // First verify succeeds -> fresh live value
  assert.equal(await controller.verifyCurrentBatch(), true);
  assert.equal(controller.getState().verificationStale, false);
  assert.equal(controller.getState().verification?.balances[0]?.value, 43);

  // Second verify fails -> previous result marked stale
  assert.equal(await controller.verifyCurrentBatch(), false);
  assert.equal(controller.getState().verificationStale, true);
  assert.equal(controller.getState().verifyErrorStatus, 502);

  // Third verify hangs while user confirms batch B -> verifying resets for B!
  const pendingVerify = controller.verifyCurrentBatch();
  assert.equal(controller.getState().verifying, true);
  assert.equal(controller.getState().verifyingBatchId, BATCH_CHEST);

  controller.requestConfirmation({ actionId: "recruit", count: 10 });
  assert.equal(await controller.confirmStart(), true);
  assert.equal(controller.getState().batch?.batchId, BATCH_RECRUIT);
  assert.equal(controller.getState().verifying, false);
  assert.equal(controller.getState().verifyingBatchId, null);

  verifyHolder.resolve?.({
    roleId: ROLE_A,
    batchId: BATCH_CHEST,
    checkedAt: TS,
    balances: [{ key: "wooden-chest", value: 20 }],
    progress: null,
  });
  await pendingVerify;
  assert.equal(controller.getState().batch?.batchId, BATCH_RECRUIT);
  assert.equal(controller.getState().verification, null);
  controller.dispose();
});

test("C3-05, C3-06, C3-07: loadLatest rejects mutated fixed fields for same batchId, insufficient_balance distinguishes partial vs zero dispatch, and monthly labels hide teamId when arena=0", async () => {
  const timers = createFakeTimers();
  const initialBatch = makeChestBatch({ version: 2, status: "running" });
  let latestPayload: ResourceBatch = initialBatch;

  const controller = createResourceBatchController({
    initialRoleId: ROLE_A,
    fetchLatest: async (roleId) => ({ roleId, batch: latestPayload }),
    fetchById: async () => initialBatch,
    startBatch: async () => initialBatch,
    stopBatch: async () => initialBatch,
    verifyBatch: async () => {
      throw new Error("unexpected");
    },
    setTimeoutFn: timers.setTimeoutFn,
    clearTimeoutFn: timers.clearTimeoutFn,
    onStateChange: () => {},
  });

  await controller.loadLatest();
  // Mutate requestId on same batchId -> rejected
  latestPayload = makeChestBatch({ version: 2, requestId: REQ_2 });
  assert.equal(await controller.loadLatest(), false);
  assert.equal(controller.getState().batch?.requestId, REQ_1);
  assert.ok(controller.getState().error?.includes("请求号"));

  // Mutate action/item on same batchId -> rejected
  latestPayload = makeChestBatch({
    version: 2,
    action: { actionId: "chest", itemId: 2002, count: 27 },
    lines: [{ ...initialBatch.lines[0]!, key: "bronze-chest" }],
  });
  assert.equal(await controller.loadLatest(), false);
  assert.equal(controller.getState().batch?.action.actionId, "chest");
  assert.ok(controller.getState().error?.includes("动作参数"));
  controller.dispose();

  // C3-06: partial consumption before insufficient_balance vs zero dispatch
  const zeroDispatch = makeChestBatch({
    status: "failed",
    reason: "insufficient_balance",
    lines: [
      {
        key: "wooden-chest",
        planned: 27,
        completed: 0,
        unconfirmed: 0,
        remaining: 27,
        before: 8,
        balance: 8,
      },
    ],
  });
  const partialDispatch = makeChestBatch({
    status: "failed",
    reason: "insufficient_balance",
    lines: [
      {
        key: "wooden-chest",
        planned: 27,
        completed: 10,
        unconfirmed: 0,
        remaining: 17,
        before: 18,
        balance: 8,
      },
    ],
  });
  assert.equal(
    getResourceBatchReasonMeta(zeroDispatch)?.title,
    "库存不足（零下发保护）"
  );
  assert.equal(
    getResourceBatchReasonMeta(partialDispatch)?.title,
    "库存不足 · 后续分组未发送"
  );
  assert.ok(
    getResourceBatchReasonMeta(partialDispatch)?.detail.includes("已确认完成 10 次")
  );

  // C3-07: fish-only monthly fill never mentions slot switch even if teamId exists
  const fishOnlyLabel = formatResourceBatchActionLabel({
    actionId: "monthly.fill",
    fish: 20,
    arena: 0,
    teamId: 4,
  });
  assert.equal(fishOnlyLabel.includes("4 号槽"), false);
  const dualLabel = formatResourceBatchActionLabel({
    actionId: "monthly.fill",
    fish: 20,
    arena: 5,
    teamId: 4,
  });
  assert.equal(dualLabel.includes("临时切换 4 号槽"), true);
  assert.match(dualLabel, /竞技场最多 5 场（进度达标即停）/);

  const failedBeforeInitial: ResourceBatch = {
    roleId: ROLE_A,
    batchId: BATCH_MONTHLY,
    requestId: REQ_MONTHLY,
    action: { actionId: "monthly.fill", fish: 320, arena: 0 },
    version: 2,
    status: "failed",
    reason: "upstream_error",
    startedAt: TS,
    updatedAt: TS,
    initial: null,
    progress: null,
    lines: [
      {
        key: "normal-fishing-rod",
        planned: null,
        completed: 0,
        unconfirmed: 0,
        remaining: null,
        before: null,
        balance: null,
      },
    ],
  };
  assert.equal(isMonthlyProgressUnknown(failedBeforeInitial), true);
});
