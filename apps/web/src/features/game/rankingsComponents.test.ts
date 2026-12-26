import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Ranking, RoleSummary } from "@xyzw/contracts";
import { queryKeys } from "@/lib/query-keys";
import { BattleReportsPanel } from "./components/BattleReportsPanel";
import { ClubTowerProgressSection } from "./components/ClubTowerProgressSection";
import { DuelReportDetailCard } from "./components/DuelReportDetailCard";
import { PvpAndRanksPanel } from "./components/PvpAndRanksPanel";
import { RankingBoardsSection } from "./components/RankingBoardsSection";
import { TowerAndLineupPanel } from "./components/TowerAndLineupPanel";
import {
  ClubPvpContent,
  WeirdTowerContent,
} from "@/features/tokens/components/quick-actions/BattleAndClubActionsContent";
import type { MatchReport } from "./rankings";

const ROLE_A_ID = "850330df-171d-497a-a812-8a7317456753";
const ROLE_B_ID = "850330df-171d-497a-a812-8a7317456754";
const REPORT_WIN_ID = "cf490fca-bd64-4380-86dc-b1a7976e1e3f";
const REPORT_LOSS_ID = "b4a4f4c1-6e30-4323-ab7e-0a8f128b4f0c";
const REPORT_UNKNOWN_ID = "52d666c8-2f73-4169-b135-2e1639be217f";

function makeRole(id: string, name: string, server: string): RoleSummary {
  return {
    id,
    name,
    server,
    tokenMasked: "****",
    connectionState: "disconnected",
    autoTaskEnabled: false,
    lastActiveAt: null,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function renderWithProviders(
  element: React.ReactElement,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
): string {
  return renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(QueryClientProvider, { client }, element)
    )
  );
}

test("B4 RankingBoardsSection renders peak ties/gaps/unknown/lossless power, club alliances without duel button, and gold groups", () => {
  function redQuenchCell(markup: string, name: string) {
    const row = markup.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)?.find((row) => row.includes(name));
    assert.ok(row);
    return Array.from(row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g))[4]?.[1];
  }
  const peakData: Ranking = {
    roleId: ROLE_A_ID,
    checkedAt: "2026-12-15T09:17:44.708Z",
    board: "peak",
    items: [
      {
        name: "南风",
        serverId: "503",
        power: "9007199254741003",
        rank: 1,
        score: 1850,
        redQuench: 0,
        playerId: "21",
      },
      {
        name: "北川",
        serverId: "501",
        power: null,
        rank: 1,
        score: 1702,
        playerId: "22",
      },
      {
        name: "繁星",
        serverId: "802",
        power: "0",
        rank: 4,
        score: 0,
        playerId: "24",
      },
      {
        name: "余晖",
        serverId: null,
        power: null,
        rank: null,
        score: null,
        playerId: "9007199254741003",
      },
    ],
  };

  const peakHtml = renderWithProviders(
    React.createElement(RankingBoardsSection, {
      roleId: ROLE_A_ID,
      board: "peak",
      onFillDuelTarget: () => {},
      initialState: {
        roleId: ROLE_A_ID,
        scopeKey: `${ROLE_A_ID}:peak`,
        status: "success",
        data: peakData,
        error: null,
      },
    })
  );
  assert.ok(peakHtml.includes("#1"));
  assert.ok(peakHtml.includes("#4"));
  assert.ok(peakHtml.includes("9007199254741003"));
  assert.ok(peakHtml.includes("未知"));
  assert.ok(peakHtml.includes("填入切磋"));
  assert.match(peakHtml, /<th[^>]*>红淬<\/th>/);
  assert.equal(redQuenchCell(peakHtml, "南风"), "0");
  assert.equal(redQuenchCell(peakHtml, "北川"), "未知");
  // Unsafe playerId exceeding MAX_SAFE_INTEGER cannot fill duel target
  assert.ok(peakHtml.includes("不可切磋"));

  const clubData: Ranking = {
    roleId: ROLE_A_ID,
    checkedAt: "2026-12-15T09:17:44.726Z",
    board: "club",
    items: [
      {
        name: "青岚",
        serverId: null,
        power: null,
        rank: 3,
        score: null,
        redQuench: 17,
        clubId: "8",
        alliance: {
          status: "ambiguous",
          hits: [
            { name: "战盟", keyword: "战盟" },
            { name: "梦盟", keyword: "梦盟" },
          ],
        },
      },
      {
        name: "月照",
        serverId: null,
        power: "9007199254741003",
        rank: 6,
        score: null,
        clubId: "7",
        alliance: {
          status: "inferred",
          hits: [{ name: "龙盟", keyword: "龍盟" }],
        },
      },
    ],
  };

  const clubHtml = renderWithProviders(
    React.createElement(RankingBoardsSection, {
      roleId: ROLE_A_ID,
      board: "club",
      onFillDuelTarget: () => {},
      initialState: {
        roleId: ROLE_A_ID,
        scopeKey: `${ROLE_A_ID}:club`,
        status: "success",
        data: clubData,
        error: null,
      },
    })
  );
  assert.ok(clubHtml.includes("待确认（战盟（战盟）、梦盟（梦盟））"));
  assert.ok(clubHtml.includes("公告推测 · 龙盟（命中 龍盟）"));
  assert.ok(clubHtml.includes("9007199254741003"));
  assert.equal(redQuenchCell(clubHtml, "青岚"), "17");
  assert.equal(redQuenchCell(clubHtml, "月照"), "未知");
  // Club rows MUST NEVER have duel fill button
  assert.equal(clubHtml.includes("填入切磋"), false);

  const goldData: Ranking = {
    roleId: ROLE_A_ID,
    checkedAt: "2026-12-15T09:17:44.757Z",
    board: "gold",
    group: 2,
    startRank: 101,
    endRank: 200,
    items: [
      {
        name: "山海101",
        serverId: null,
        power: null,
        rank: 101,
        score: 899,
        redQuench: 8,
        clubId: "141",
        alliance: { status: "unknown", hits: [] },
      },
    ],
  };
  const goldHtml = renderWithProviders(
    React.createElement(RankingBoardsSection, {
      roleId: ROLE_A_ID,
      board: "gold",
      initialGoldGroup: 2,
      onFillDuelTarget: () => {},
      initialState: {
        roleId: ROLE_A_ID,
        scopeKey: `${ROLE_A_ID}:gold:2`,
        status: "success",
        data: goldData,
        error: null,
      },
    })
  );
  assert.ok(goldHtml.includes("第 2 组 · 名次 101–200"));
  assert.ok(goldHtml.includes("#101"));
  assert.equal(redQuenchCell(goldHtml, "山海101"), "8");
  assert.equal(goldHtml.includes("填入切磋"), false);
});

test("B4 ClubTowerProgressSection preserves server order, duplicate names, lossless power, 0/42/null progress, and unmatchedCount", () => {
  const towerData: Ranking = {
    roleId: ROLE_A_ID,
    checkedAt: "2026-12-15T09:17:44.739Z",
    board: "tower",
    clubId: "7",
    clubName: "月照",
    unmatchedCount: 1,
    items: [
      {
        name: "沉舟",
        serverId: "111",
        power: "9007199254741003",
        playerId: "11",
        progress: { towerId: 42, chapter: 5, floor: 3 },
      },
      {
        name: "风声",
        serverId: null,
        power: "9007199254741002",
        playerId: "14",
        progress: { towerId: 42, chapter: 5, floor: 3 },
      },
      {
        name: "朝雨",
        serverId: "112",
        power: "0",
        playerId: "12",
        progress: { towerId: 0, chapter: 1, floor: 1 },
      },
      {
        name: "朝雨",
        serverId: "115",
        power: null,
        playerId: "13",
        progress: null,
      },
    ],
  };

  const html = renderWithProviders(
    React.createElement(ClubTowerProgressSection, {
      roleId: ROLE_A_ID,
      initialState: {
        roleId: ROLE_A_ID,
        scopeKey: `${ROLE_A_ID}:tower`,
        status: "success",
        data: towerData,
        error: null,
      },
    })
  );

  assert.ok(html.includes("月照"));
  assert.ok(html.includes("俱乐部 ID 7"));
  assert.ok(html.includes("另有 1 条怪异塔成绩未匹配当前俱乐部名册"));
  assert.ok(html.includes("序号"));
  assert.ok(html.includes("第 5 章 第 3 层（ID 42）"));
  assert.ok(html.includes("第 1 章 第 1 层（ID 0）"));
  assert.ok(html.includes("无匹配成绩"));
  assert.ok(html.includes("ID 12"));
  assert.ok(html.includes("ID 13"));
  // Order preserved: 9007199254741003 appears before 9007199254741002
  assert.ok(
    html.indexOf("9007199254741003") < html.indexOf("9007199254741002")
  );
  // Must not infer unjoined
  assert.equal(html.includes("未参与）"), true); // disclaimer mentions 不推断未参与
});

test("B4 DuelReportDetailCard renders win/loss/unknown/legacy safely and blocks mismatched identity", () => {
  const winReport: MatchReport = {
    id: REPORT_WIN_ID,
    roleId: ROLE_A_ID,
    mode: "duel",
    opponentName: "南风",
    opponentServer: "503",
    result: "win",
    rounds: 12,
    powerSelf: "9007199254741003",
    powerOpponent: "8752123456789345",
    foughtAt: "2026-12-15T09:17:45.216Z",
    duel: {
      targetId: "21",
      targetVerified: true,
      selfName: "沉舟",
      selfServer: "111",
      selfDefeated: 1,
      opponentDefeated: 3,
      timeSource: "observed",
    },
    direction: "attack",
  };

  const winHtml = renderWithProviders(
    React.createElement(DuelReportDetailCard, {
      report: winReport,
      expectedRoleId: ROLE_A_ID,
      expectedReportId: REPORT_WIN_ID,
      expectedTargetId: "21",
    })
  );
  assert.ok(winHtml.includes("本方胜"));
  assert.ok(winHtml.includes("12 回合"));
  assert.ok(winHtml.includes("沉舟"));
  assert.ok(winHtml.includes("南风"));
  assert.ok(winHtml.includes("9007199254741003"));
  assert.ok(winHtml.includes("8752123456789345"));
  assert.ok(winHtml.includes("1 人"));
  assert.ok(winHtml.includes("3 人"));
  assert.ok(winHtml.includes("已核对对手 ID"));
  assert.ok(winHtml.includes("采集时间"));
  assert.ok(winHtml.includes("下载切磋摘要图"));

  // Unknown result with unverified target & special characters
  const unknownReport: MatchReport = {
    ...winReport,
    id: REPORT_UNKNOWN_ID,
    opponentName: "未核实 <名字> & 甲",
    result: null,
    rounds: null,
    duel: {
      targetId: "21",
      targetVerified: false,
      selfName: "沉舟",
      selfServer: "111",
      selfDefeated: 1,
      opponentDefeated: null,
      timeSource: "observed",
    },
  };
  const unknownHtml = renderWithProviders(
    React.createElement(DuelReportDetailCard, {
      report: unknownReport,
      expectedRoleId: ROLE_A_ID,
      expectedReportId: REPORT_UNKNOWN_ID,
    })
  );
  assert.ok(unknownHtml.includes("结果未知"));
  assert.equal(unknownHtml.includes("本方负"), false);
  assert.equal(unknownHtml.includes("战败"), false);
  assert.ok(unknownHtml.includes("请求目标 ID"));
  assert.ok(unknownHtml.includes("未核实 &lt;名字&gt; &amp; 甲"));
  assert.equal(unknownHtml.includes("<名字>"), false);
  assert.ok(unknownHtml.includes("下载切磋摘要图"));

  // Legacy duel without `duel` field
  const legacyHtml = renderWithProviders(
    React.createElement(DuelReportDetailCard, {
      report: { ...winReport, id: REPORT_LOSS_ID, result: "loss", duel: undefined },
      expectedRoleId: ROLE_A_ID,
      expectedReportId: REPORT_LOSS_ID,
    })
  );
  assert.ok(legacyHtml.includes("本方负"));
  assert.ok(legacyHtml.includes("旧版切磋记录"));
  assert.ok(legacyHtml.includes("下载切磋摘要图"));

  // Mismatched expected roleId -> blocked & zero download button
  const mismatchHtml = renderWithProviders(
    React.createElement(DuelReportDetailCard, {
      report: winReport,
      expectedRoleId: ROLE_B_ID,
      expectedReportId: REPORT_WIN_ID,
    })
  );
  assert.ok(mismatchHtml.includes("已拦截错位结果"));
  assert.equal(mismatchHtml.includes("下载切磋摘要图"), false);

  // B4-02 wronghistory-: mismatched expectedTargetId -> blocked & zero download button
  const wrongTargetHtml = renderWithProviders(
    React.createElement(DuelReportDetailCard, {
      report: {
        ...winReport,
        duel: { ...winReport.duel!, targetId: "99" },
      },
      expectedRoleId: ROLE_A_ID,
      expectedReportId: REPORT_WIN_ID,
      expectedTargetId: "21",
    })
  );
  assert.ok(wrongTargetHtml.includes("目标角色 ID 与预期目标不一致"));
  assert.equal(wrongTargetHtml.includes("已核对对手 ID 99"), false);
  assert.equal(wrongTargetHtml.includes("下载切磋摘要图"), false);

  // B4-02 legacy / missingnew: expectedTargetId known but detail missing `duel` -> blocked & zero download button
  const missingDuelHtml = renderWithProviders(
    React.createElement(DuelReportDetailCard, {
      report: { ...winReport, duel: undefined },
      expectedRoleId: ROLE_A_ID,
      expectedReportId: REPORT_WIN_ID,
      expectedTargetId: "21",
    })
  );
  assert.ok(missingDuelHtml.includes("缺少预期的目标核对信息"));
  assert.equal(missingDuelHtml.includes("旧版切磋记录"), false);
  assert.equal(missingDuelHtml.includes("下载切磋摘要图"), false);
});

test("B4 workbench panels and quick modals mount cleanly without misnomer 全服榜", () => {
  const roleA = makeRole(ROLE_A_ID, "沉舟", "111");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(queryKeys.gameBattleReports(ROLE_A_ID, undefined), {
    items: [
      {
        id: REPORT_UNKNOWN_ID,
        roleId: ROLE_A_ID,
        mode: "duel",
        opponentName: "未核实 <名字> & 甲",
        opponentServer: "503",
        result: null,
        rounds: null,
        powerSelf: "9007199254741003",
        powerOpponent: "8752123456789345",
        foughtAt: "2026-12-15T09:17:45.588Z",
        duel: {
          targetId: "21",
          targetVerified: false,
          selfName: "沉舟",
          selfServer: "111",
          selfDefeated: 1,
          opponentDefeated: null,
          timeSource: "observed",
        },
        direction: "attack",
      },
    ],
  });

  const pvpHtml = renderWithProviders(
    React.createElement(PvpAndRanksPanel, { role: roleA }),
    client
  );
  assert.equal(pvpHtml.includes("全服榜"), false);
  assert.ok(pvpHtml.includes("巅峰榜"));
  assert.ok(pvpHtml.includes("区服榜"));
  assert.ok(pvpHtml.includes("俱乐部区域榜"));
  assert.ok(pvpHtml.includes("黄金积分榜"));
  assert.ok(pvpHtml.includes("伟大航路"));
  assert.ok(pvpHtml.includes("本俱乐部成员"));
  assert.ok(pvpHtml.includes("执行挑战"));
  assert.ok(pvpHtml.includes("刷新最近批次"));

  const towerHtml = renderWithProviders(
    React.createElement(TowerAndLineupPanel, { role: roleA }),
    client
  );
  assert.ok(towerHtml.includes("怪异咸将塔"));
  assert.ok(towerHtml.includes("本俱乐部怪异塔推进榜"));

  const reportsHtml = renderWithProviders(
    React.createElement(BattleReportsPanel, { role: roleA, roles: [roleA] }),
    client
  );
  assert.ok(reportsHtml.includes("结果未知"));
  assert.ok(reportsHtml.includes("请求目标 ID 21"));
  assert.ok(reportsHtml.includes("9007199254741003"));

  const quickPvpHtml = renderWithProviders(
    React.createElement(ClubPvpContent, { role: roleA, onClose: () => {} }),
    client
  );
  assert.equal(quickPvpHtml.includes("全服榜"), false);
  assert.ok(quickPvpHtml.includes("榜单查询"));
  assert.ok(quickPvpHtml.includes("伟大航路"));

  const quickTowerHtml = renderWithProviders(
    React.createElement(WeirdTowerContent, { role: roleA, onClose: () => {} }),
    client
  );
  assert.ok(quickTowerHtml.includes("俱乐部统计"));
  assert.ok(quickTowerHtml.includes("个人操作"));
  assert.ok(quickTowerHtml.includes("本俱乐部怪异塔推进榜"));
});

test("B4-01 & B4-03 dual entries display unverified opponent explicitly, hide stale target lineup, and never mix error with 正在核对", () => {
  const roleA = makeRole(ROLE_A_ID, "沉舟", "111");
  const unverifiedOpponentState = {
    roleId: ROLE_A_ID,
    targetInput: "21",
    targetId: 21,
    status: "success" as const,
    data: {
      roleId: ROLE_A_ID,
      targetId: 21,
      verified: false,
      heroes: [{ slot: 1, heroId: 101, name: "吕布", level: 4000 }],
      executedAt: "2026-12-15T10:00:00.000Z",
    },
    error: null,
  };
  const duelErrorState = {
    roleId: ROLE_A_ID,
    targetInput: "21",
    targetId: 21,
    phase: "error" as const,
    actionInFlight: false,
    data: null,
    notice: null,
    error: "切磋战报中的目标角色 ID 与预期目标不一致，已拦截错位结果，禁止展示与下载。",
  };

  for (const element of [
    React.createElement(PvpAndRanksPanel, {
      role: roleA,
      initialTargetId: "21",
      initialOpponentState: unverifiedOpponentState,
      initialDuelState: duelErrorState,
    }),
    React.createElement(ClubPvpContent, {
      role: roleA,
      onClose: () => {},
      initialTargetId: "21",
      initialOpponentState: unverifiedOpponentState,
      initialDuelState: duelErrorState,
    }),
  ]) {
    const html = renderWithProviders(element);
    assert.ok(html.includes("未核实目标身份"));
    assert.ok(html.includes("未核实"));
    assert.ok(html.includes("吕布"));
    assert.ok(html.includes("目标角色 ID 与预期目标不一致"));
    assert.equal(html.includes("正在核对"), false);
  }

  // Target changed to 87 while state still holds 21 -> render guard hides 21's heroes
  for (const element of [
    React.createElement(PvpAndRanksPanel, {
      role: roleA,
      initialTargetId: "87",
      initialOpponentState: unverifiedOpponentState,
    }),
    React.createElement(ClubPvpContent, {
      role: roleA,
      onClose: () => {},
      initialTargetId: "87",
      initialOpponentState: unverifiedOpponentState,
    }),
  ]) {
    const html = renderWithProviders(element);
    assert.equal(html.includes("吕布"), false);
    assert.equal(html.includes("未核实目标身份"), false);
  }
});
