import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TaskOverview, TaskOverviewInspection, TaskOverviewItem } from "@xyzw/contracts";
import { ApiClientError } from "@/lib/api-client";
import { TaskOverviewCard } from "./components/TaskOverviewCard";
import { TaskOverviewInspectionResults } from "./components/TaskOverviewInspection";
import { formatTaskOverviewInspectionError, parseRoleTaskOverview, parseRoleTaskOverviewInspection } from "./taskOverview";

const roleId = "156cbaf7-1f62-4303-ac29-55a59613ac23";
const date = "2026-12-31";
const observedAt = "2026-12-31T04:00:00.000Z";
const jar: TaskOverviewItem = {
  key: "living.refillJarClock@04:00",
  label: "罐子发条",
  periodLabel: "今日 · 12:00 轮次",
  status: "completed",
  counted: true,
  dueAt: observedAt,
  observedAt,
  progress: null,
  detail: "已核对助手计时",
};
const data: TaskOverview = {
  roleId, date,
  groups: [
    { key: "daily", from: date, to: date, total: 2, completed: 1, items: [
      jar,
      { ...jar, key: "daily.claimGongfa", label: "功法残卷", status: "pending_verification" },
      { ...jar, key: "living.refillJarClock@16:00", status: "not_due", counted: false, observedAt: null, detail: null },
    ] },
    { key: "weekly", from: "2026-12-28", to: "2027-01-03", total: null, completed: 0, items: [] },
    { key: "monthly", from: "2026-12-01", to: date, total: 1, completed: 0, items: [
      { ...jar, key: "monthly.fish", label: "月度钓鱼", status: "in_progress", progress: { current: 30, target: 320 } },
    ] },
    { key: "event", from: date, to: date, total: 0, completed: 0, items: [
      { ...jar, key: "event.apexAutoBet", label: "逐鹿竞猜", status: "no_evidence", counted: false, observedAt: null, detail: null },
    ] },
  ],
};

test("task overview rejects a different role/date and forged completion counts", () => {
  assert.deepEqual(parseRoleTaskOverview(data, roleId, date), data);
  assert.throws(() => parseRoleTaskOverview(data, "someone else", date), /不匹配/);
  assert.throws(() => parseRoleTaskOverview(data, roleId, "2027-01-01"), /不匹配/);
  const forged = structuredClone(data);
  forged.groups[0]!.completed = 2;
  assert.throws(() => parseRoleTaskOverview(forged, roleId, date), /响应无效/);
});

test("the task overview distinguishes history, unknown eligibility, progress and due rounds", () => {
  const html = renderToStaticMarkup(createElement(TaskOverviewCard, { data, date, today: date, loading: false }));
  for (const label of ["已完成 1 / 2", "历史计划不全", "未到时间", "结果待核对", "资格未核实，暂不计入", "进度 30 / 320", "不连接游戏服"]) {
    assert.ok(html.includes(label), label);
  }
  assert.ok(!html.includes("0 / 0"));
  const stale = renderToStaticMarkup(createElement(TaskOverviewCard, { data, date: "2026-12-30", today: date, loading: true }));
  assert.ok(!stale.includes("罐子发条"));
  assert.ok(stale.includes("正在读取任务总览"));
});

test("live inspection requires an explicit click, warns of session interruption, and is disabled for history", () => {
  const current = renderToStaticMarkup(createElement(TaskOverviewCard, { roleId, data, date, today: date, loading: false }));
  assert.match(current, /游戏服只读查询/);
  assert.match(current, /无需开启定时.*不执行任务、不领奖、不消耗资源/);
  assert.match(current, /可能打断当前游戏会话/);
  assert.doesNotMatch(current, /确认连接并查询|游戏服查询时间/);
  const history = renderToStaticMarkup(createElement(TaskOverviewCard, { roleId, date: "2026-12-30", today: date, loading: false }));
  assert.match(history, /<button[^>]*disabled[^>]*>仅查询进度<\/button>/);
  assert.match(history, /历史日期仅能查看站内记录/);
});

test("live inspection rejects results for a different role, a different day, or bogus completion", () => {
  const result: TaskOverviewInspection = { roleId, date, checkedAt: observedAt, items: [
    { key: "monthly.fish", label: "月度钓鱼", status: "in_progress", progress: { current: 25, target: 320 }, detail: "本月累计" },
    { key: "daily.claimGongfa", label: "功法残卷", status: "unknown", progress: null, detail: "回包缺字段" },
  ] };
  assert.deepEqual(parseRoleTaskOverviewInspection(result, roleId, date), result);
  assert.throws(() => parseRoleTaskOverviewInspection(result, "another role", date), /不匹配/);
  assert.throws(() => parseRoleTaskOverviewInspection(result, roleId, "2026-12-30"), /不匹配/);
  assert.throws(() => parseRoleTaskOverviewInspection({ ...result, checkedAt: "2026-12-31T16:00:01.000Z" }, roleId, date), /响应无效/);
  const forged = structuredClone(result);
  forged.items[0]!.status = "completed";
  assert.throws(() => parseRoleTaskOverviewInspection(forged, roleId, date), /响应无效/);
  const html = renderToStaticMarkup(createElement(TaskOverviewInspectionResults, { result }));
  for (const label of ["游戏服查询时间", "月度钓鱼", "进度 25 / 320", "功法残卷", "无法确认", "回包缺字段"])
    assert.ok(html.includes(label), label);
  assert.doesNotMatch(html, /已确认完成/);
  assert.match(formatTaskOverviewInspectionError(new ApiClientError("当前状态不允许此操作", { status: 409, code: "CONFLICT" })), /正在运行任务或已暂停/);
  assert.match(formatTaskOverviewInspectionError(new ApiClientError("北京时间已跨日", { status: 409, code: "CONFLICT" })), /跨日/);
});
