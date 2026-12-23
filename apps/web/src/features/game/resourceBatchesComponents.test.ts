import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ResourceBatchCard,
  ResourceBatchReceiptsSlot,
} from "./components/ResourceBatchCard";
import {
  createInitialResourceBatchState,
  type ResourceBatch,
  type ResourceBatchViewState,
} from "./resourceBatches";
import { OperationLogsSection } from "@/features/task-control/components/OperationLogsSection";

const ROLE_A = "c20169fd-d05d-4d47-b176-594b882ab517";
const REQ_1 = "d0eae1a9-85fc-4692-a69c-9155fd1a79b4";
const BATCH_1 = "b8b2cf7f-1fdc-4160-a244-f68eeb557dee";
const TS = "2026-12-16T02:00:00.000Z";

const noopCallbacks = {
  onRefreshLatest: () => {},
  onConfirmStart: () => {},
  onCancelConfirmation: () => {},
  onRecoverPendingStart: () => {},
  onDismissPendingStart: () => {},
  onStopBatch: () => {},
  onVerifyBatch: () => {},
  onViewReceipts: () => {},
};

function renderCard(state: ResourceBatchViewState, compact: boolean) {
  return renderToStaticMarkup(
    React.createElement(ResourceBatchCard, {
      roleId: ROLE_A,
      roleName: "测试咸鱼 · 1区",
      state,
      compact,
      ...noopCallbacks,
    })
  );
}

test("C3 ResourceBatchCard renders empty state, confirmation notice, and lost-start recovery banner in desktop & compact modes", () => {
  const emptyState = createInitialResourceBatchState(ROLE_A);
  for (const compact of [false, true]) {
    const html = renderCard(emptyState, compact);
    assert.ok(html.includes("暂无近期资源批次"));
    assert.ok(html.includes("不连接游戏服"));
  }

  const confirmState: ResourceBatchViewState = {
    ...emptyState,
    confirmation: {
      roleId: ROLE_A,
      requestId: REQ_1,
      action: { actionId: "chest", itemId: 2001, count: 27 },
      label: "批量开箱 · 木质宝箱 × 27",
    },
  };
  for (const compact of [false, true]) {
    const html = renderCard(confirmState, compact);
    assert.ok(html.includes("确认发起后台资源批次"));
    assert.ok(html.includes("离开或关闭页面后仍会继续执行"));
    assert.ok(html.includes("确认发起批次"));
    assert.ok(html.includes("取消"));
  }

  const pendingStartState: ResourceBatchViewState = {
    ...emptyState,
    pendingStart: {
      roleId: ROLE_A,
      requestId: REQ_1,
      action: { actionId: "chest", itemId: 2001, count: 27 },
      label: "批量开箱 · 木质宝箱 × 27",
      notFoundOnce: true,
      serverAcknowledged: false,
    },
  };
  for (const compact of [false, true]) {
    const html = renderCard(pendingStartState, compact);
    assert.ok(html.includes("启动响应丢失"));
    assert.ok(html.includes("按原请求号查询状态"));
    assert.ok(html.includes("禁止换号重发或回退到同步动作"));
    assert.ok(html.includes("确认未受理，解除锁定"));
  }
});

test("C3 ResourceBatchCard separates planned, completed, unconfirmed, remaining, and inventory balance; renders stopping disabled state", () => {
  const inFlightBatch: ResourceBatch = {
    roleId: ROLE_A,
    batchId: BATCH_1,
    requestId: REQ_1,
    action: { actionId: "chest", itemId: 2001, count: 27 },
    version: 5,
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
        completed: 10,
        unconfirmed: 10,
        remaining: 7,
        before: 70,
        balance: 60,
      },
    ],
  };

  for (const compact of [false, true]) {
    const runningHtml = renderCard(
      { ...createInitialResourceBatchState(ROLE_A), batch: inFlightBatch },
      compact
    );
    assert.ok(runningHtml.includes("木质宝箱"));
    assert.ok(runningHtml.includes("计划次数"));
    assert.ok(runningHtml.includes("已确认完成"));
    assert.ok(runningHtml.includes("待核对（已发出）"));
    assert.ok(runningHtml.includes("未发送次数"));
    assert.ok(runningHtml.includes("库存余额（与未发送次数分开）"));
    assert.ok(runningHtml.includes("起始库存"));
    assert.ok(runningHtml.includes("最近核对库存"));
    assert.ok(runningHtml.includes(">27<"));
    assert.ok(runningHtml.includes(">10<"));
    assert.ok(runningHtml.includes(">7<"));
    assert.ok(runningHtml.includes("<strong>70</strong>"));
    assert.ok(runningHtml.includes("<strong>60</strong>"));
    assert.ok(runningHtml.includes(">停止<"));
    assert.ok(runningHtml.includes("查看本批回执"));

    const stoppingHtml = renderCard(
      {
        ...createInitialResourceBatchState(ROLE_A),
        batch: { ...inFlightBatch, version: 6, status: "stopping" },
      },
      compact
    );
    assert.ok(stoppingHtml.includes("正在停止收尾"));
    assert.ok(stoppingHtml.includes("等待当前已发出的一组回读收尾"));
    assert.match(
      stoppingHtml,
      /<button[^>]*disabled=""[^>]*>.*停止收尾中（等待当前组回读）/
    );
  }
});

test("C3 ResourceBatchCard renders monthly unknown plan, atGoal plan=0, lineup_unconfirmed warning, and period_changed cross-month verification", () => {
  const monthlyUnknown: ResourceBatch = {
    roleId: ROLE_A,
    batchId: BATCH_1,
    requestId: REQ_1,
    action: { actionId: "monthly.fill", fish: 320, arena: 240, teamId: 4 },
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

  const unknownHtml = renderCard(
    { ...createInitialResourceBatchState(ROLE_A), batch: monthlyUnknown },
    false
  );
  assert.ok(unknownHtml.includes("普通鱼竿"));
  assert.ok(unknownHtml.includes("竞技场挑战券"));
  assert.ok(unknownHtml.includes("卡槽 4 号槽"));
  assert.ok(unknownHtml.includes("初查中 · 计划未知"));
  assert.ok(unknownHtml.includes("初查中（进度未知）"));

  const atGoalBatch: ResourceBatch = {
    ...monthlyUnknown,
    version: 3,
    status: "completed",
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
  const atGoalHtml = renderCard(
    { ...createInitialResourceBatchState(ROLE_A), batch: atGoalBatch },
    true
  );
  assert.ok(atGoalHtml.includes("已达目标 · 计划 0（无消耗）"));

  const lineupUnconfirmedBatch: ResourceBatch = {
    ...monthlyUnknown,
    version: 5,
    status: "failed",
    reason: "lineup_unconfirmed",
    initial: { fish: 320, arena: 238 },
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
        planned: 2,
        completed: 2,
        unconfirmed: 0,
        remaining: 0,
        before: 6,
        balance: 4,
      },
    ],
  };
  const lineupHtml = renderCard(
    { ...createInitialResourceBatchState(ROLE_A), batch: lineupUnconfirmedBatch },
    false
  );
  assert.ok(lineupHtml.includes("原阵容卡槽恢复未确认"));
  assert.ok(lineupHtml.includes("请立即检查当前激活卡槽"));

  // Cross-month period_changed with verification in the next Shanghai month
  // 2026-11-30T15:59:50.000Z is 2026-11-30 23:59:50 CST (2026-11)
  // 2026-11-30T16:05:00.000Z is 2026-12-01 00:05:00 CST (2026-12)
  const crossMonthBatch: ResourceBatch = {
    ...monthlyUnknown,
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

  for (const compact of [false, true]) {
    const html = renderCard(
      {
        ...createInitialResourceBatchState(ROLE_A),
        batch: crossMonthBatch,
        verification: {
          roleId: ROLE_A,
          batchId: BATCH_1,
          checkedAt: "2026-11-30T16:05:00.000Z",
          balances: [
            { key: "normal-fishing-rod", value: 40 },
            { key: "arena-ticket", value: 12 },
          ],
          progress: { fish: 0, arena: 0 },
        },
      },
      compact
    );
    assert.ok(html.includes("检测到上海跨日/跨月结算"));
    assert.ok(html.includes("跨月进度分开展示"));
    assert.ok(html.includes("原批次月份（2026-11）"));
    assert.ok(html.includes("核对新月份（2026-12）"));
    assert.ok(html.includes("可能触发顶号"));
    assert.ok(html.includes("不会修改原批次的已确认或待核对数量"));
  }
});

test("C3 OperationLogsSection exposes 不限日期 button and empty-receipt disclaimer for cross-day batch inspection", () => {
  const html = renderToStaticMarkup(
    React.createElement(OperationLogsSection, {
      roleId: ROLE_A,
      todayShanghai: "2026-12-16",
      initialState: {
        roleId: ROLE_A,
        date: "2026-12-15",
        batchId: BATCH_1,
        runId: "",
        pageSize: 20,
        anchor: null,
        pagination: { page: 1, pageSize: 20, total: 0, hasMore: false },
        items: [],
        loading: false,
        loadingMore: false,
        error: null,
        errorStatus: null,
      },
    })
  );
  assert.ok(html.includes("不限日期"));
  assert.ok(html.includes("空回执不代表未执行"));
});

test("C3-01..C3-07 UI rendering: serverAcknowledged hides unlock, suspended receipts slot clears old table, stale verify labels non-live, partial insufficient_balance & failed initial monthly", () => {
  const base = createInitialResourceBatchState(ROLE_A);

  // C3-01: serverAcknowledged hides manual unlock button
  const ackHtml = renderCard(
    {
      ...base,
      pendingStart: {
        roleId: ROLE_A,
        requestId: REQ_1,
        action: { actionId: "chest", itemId: 2001, count: 27 },
        label: "批量开箱 · 木质宝箱 × 27",
        notFoundOnce: true,
        serverAcknowledged: true,
      },
    },
    false
  );
  assert.ok(ackHtml.includes("按原请求号查询状态"));
  assert.equal(ackHtml.includes("确认未受理，解除锁定"), false);

  // C3-02: ResourceBatchReceiptsSlot renders cleared notice when suspended
  const suspendedHtml = renderToStaticMarkup(
    React.createElement(ResourceBatchReceiptsSlot, {
      roleId: ROLE_A,
      receipts: {
        batchId: "",
        clearDateToken: 1,
        refreshToken: 1,
        suspended: true,
        bindSeq: 1,
      },
      onClearExternalFilter: () => {},
      title: "操作回执与奖励/消耗",
    })
  );
  assert.ok(suspendedHtml.includes("已清除本区回执"));

  // C3-04 & C3-06: stale verification & partial insufficient_balance
  const partialBatch: ResourceBatch = {
    roleId: ROLE_A,
    batchId: BATCH_1,
    requestId: REQ_1,
    action: { actionId: "chest", itemId: 2001, count: 27 },
    version: 4,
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
        completed: 10,
        unconfirmed: 0,
        remaining: 17,
        before: 18,
        balance: 8,
      },
    ],
  };
  const staleHtml = renderCard(
    {
      ...base,
      batch: partialBatch,
      verification: {
        roleId: ROLE_A,
        batchId: BATCH_1,
        checkedAt: TS,
        balances: [{ key: "wooden-chest", value: 43 }],
        progress: null,
      },
      verificationStale: true,
      verifyError: "手动回读核对失败（502）",
    },
    true
  );
  assert.ok(staleHtml.includes("库存不足 · 后续分组未发送"));
  assert.equal(staleHtml.includes("零下发保护"), false);
  assert.ok(staleHtml.includes("上次成功核对结果（非实时值）"));
  assert.ok(staleHtml.includes("上次核对库存"));

  // C3-07: terminal monthly failed before initial progress never shows "正在初查" and hides slot when arena=0
  const failedInitialMonthly: ResourceBatch = {
    roleId: ROLE_A,
    batchId: BATCH_1,
    requestId: REQ_1,
    action: { actionId: "monthly.fill", fish: 320, arena: 0, teamId: 4 },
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
  const monthlyHtml = renderCard(
    { ...base, batch: failedInitialMonthly },
    true
  );
  assert.ok(monthlyHtml.includes("未取得进度"));
  assert.equal(monthlyHtml.includes("正在初查"), false);
  assert.equal(monthlyHtml.includes("4 号槽"), false);
});
