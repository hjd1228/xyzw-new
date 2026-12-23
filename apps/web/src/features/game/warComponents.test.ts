import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AllianceHint, MonthlyReports, RoleSummary } from "@xyzw/contracts";
import { queryKeys } from "@/lib/query-keys";
import { BattleReportsPanel } from "./components/BattleReportsPanel";
import { SaltMapSnapshot } from "./components/SaltMapSnapshot";
import { WarMonthlyReportView } from "./components/WarMonthlyReportView";
import {
  WarStandingsDetail,
  type WarReportDetail,
} from "./components/WarStandingsDetail";

const ROLE_A_ID = "434cc41b-da68-4a4a-8cef-80cc87cbb8cf";
const ROLE_B_ID = "434cc41b-da68-4a4a-8cef-80cc87cbb8d0";
const REPORT_1_ID = "b8456d0d-94e0-4d3f-8168-64205112faca";
const REPORT_2_ID = "b8456d0d-94e0-4d3f-8168-64205112facb";

const ALL_SEVEN_AMBIGUOUS: AllianceHint = {
  status: "ambiguous",
  hits: [
    { name: "龙盟", keyword: "龙盟" },
    { name: "曦盟", keyword: "曦盟" },
    { name: "大联盟", keyword: "大联盟" },
    { name: "正义联盟", keyword: "正义联盟" },
    { name: "战盟", keyword: "战盟" },
    { name: "梦盟", keyword: "梦盟" },
    { name: "金砖联盟", keyword: "金砖联盟" },
  ],
};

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

function makePeachReport(overrides: Partial<WarReportDetail> = {}): WarReportDetail {
  return {
    id: REPORT_1_ID,
    roleId: ROLE_A_ID,
    kind: "standings",
    mode: "peach",
    date: "2026-01-04",
    updatedAt: "2026-12-15T05:51:55.490Z",
    outcome: "win",
    own: {
      id: "10",
      name: "青岚俱乐部",
      memberCount: 2,
      kills: 15,
      revives: 3,
      alliance: ALL_SEVEN_AMBIGUOUS,
      announcement: "龙盟、曦盟、大联盟、正义联盟、战盟、梦盟、金砖联盟",
      members: [
        { id: "1", name: "本方甲", kills: 10, revives: 2 },
        { id: "2", name: "本方乙", kills: 5, revives: 1 },
      ],
    },
    opponent: {
      id: "20",
      name: "月照俱乐部",
      memberCount: 1,
      kills: 8,
      revives: 1,
      alliance: { status: "unknown", hits: [] },
      announcement: null,
      members: [{ id: "9", name: "对手九号", kills: 8, revives: 1 }],
    },
    ...overrides,
  };
}

function makeMonthlyFixture(roleId: string): MonthlyReports {
  return {
    roleId,
    mode: "club_war",
    month: "2026-01",
    matchCount: 1,
    source: "synced",
    asOf: "2026-12-15",
    scheduleVersion: "0d6eb0483b",
    calendar: [
      {
        date: "2026-01-03",
        status: "synced",
        source: "salt_reference",
        season: 42,
        type: 1,
        freeRevives: 5,
        reportId: REPORT_1_ID,
        updatedAt: "2026-12-15T05:51:55.490Z",
        outcome: null,
        ownClubId: "10",
        opponentClubId: "20",
        ownClubName: "青岚俱乐部",
        opponentClubName: "月照俱乐部",
        ownRevives: 3,
        opponentRevives: 1,
        ownKills: 15,
        opponentKills: 8,
        ownBattleScore: 0,
        opponentBattleScore: null,
        ownPills: 5,
        opponentPills: 2,
        ownAlliance: ALL_SEVEN_AMBIGUOUS,
        opponentAlliance: { status: "unknown", hits: [] },
      },
      {
        date: "2026-01-10",
        status: "missing",
        source: "salt_reference",
        season: 42,
        type: 1,
        freeRevives: 5,
        reportId: null,
        updatedAt: null,
        outcome: null,
        ownClubId: null,
        opponentClubId: null,
        ownClubName: null,
        opponentClubName: null,
        ownRevives: null,
        opponentRevives: null,
        ownKills: null,
        opponentKills: null,
        ownPills: null,
        opponentPills: null,
        ownAlliance: null,
        opponentAlliance: null,
      },
    ],
    missingDates: ["2026-01-10"],
    legacyDates: [],
    clubTotals: [{
      id: "10", name: "青岚俱乐部", matches: 1, kills: 15, deaths: null,
      buildings: null, revives: 3, pills: 5, battleScore: 0, killDeathRatio: null,
    }],
    memberRankings: [{
      id: "1", name: "本方甲", clubId: "10", matches: 1, kills: 0, deaths: 5,
      buildings: null, revives: null, streak: null, pills: null, killDeathRatio: 0,
    }],
    alliances: [{
      name: "龙盟", source: "announcement", clubCount: 1, matches: 1,
      kills: 15, deaths: null, buildings: null, revives: 3, pills: 5, battleScore: 0,
    }],
    csv: "\uFEFFsection\n",
  };
}

function renderWithQuery(
  element: React.ReactElement,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
): string {
  return renderToStaticMarkup(
    React.createElement(QueryClientProvider, { client }, element)
  );
}

test("B3-02/03/04/05 component mount: WarStandingsDetail blocks mismatched expectedRoleId, wraps 7-alliance badge, and shows real announcement coverage", () => {
  // 1. Valid peach report renders opponent member lineup button, wrapping 7-alliance badge, and own-only coverage
  const report1 = makePeachReport();
  const html1 = renderWithQuery(
    React.createElement(WarStandingsDetail, {
      report: report1,
      expectedRoleId: ROLE_A_ID,
    })
  );
  assert.ok(html1.includes("对手九号"));
  assert.ok(html1.includes("查询当前阵容"));
  assert.equal(html1.includes("K/D"), false);
  assert.ok(html1.includes("公告：仅本方已获取"));
  assert.ok(html1.includes("whitespace-normal"));
  assert.ok(html1.includes("break-words"));
  for (const name of ["龙盟", "曦盟", "大联盟", "正义联盟", "战盟", "梦盟", "金砖联盟"]) {
    assert.ok(html1.includes(name), `missing alliance ${name}`);
  }

  // 2. Switching to a second cached report renders only the new opponent without old member 9
  const report2 = makePeachReport({
    id: REPORT_2_ID,
    date: "2026-01-11",
    updatedAt: "2026-12-15T06:00:00.000Z",
    opponent: {
      id: "30",
      name: "新对手俱乐部",
      memberCount: 1,
      kills: 12,
      revives: 2,
      alliance: { status: "unknown", hits: [] },
      announcement: null,
      members: [{ id: "19", name: "对手十九号", kills: 12, revives: 2 }],
    },
  });
  const html2 = renderWithQuery(
    React.createElement(WarStandingsDetail, {
      report: report2,
      expectedRoleId: ROLE_A_ID,
    })
  );
  assert.ok(html2.includes("对手十九号"));
  assert.equal(html2.includes("对手九号"), false);
  assert.equal(html2.includes("查询中..."), false);

  // 3. Partial report with own.id=null & opponent=null accurately reports no announcement queried
  const partialHtml = renderWithQuery(
    React.createElement(WarStandingsDetail, {
      report: makePeachReport({
        mode: "club_war",
        outcome: undefined,
        own: {
          id: null,
          name: "无编号俱乐部",
          memberCount: 1,
          kills: 3,
          members: [{ id: "1", name: "甲", kills: 3 }],
          announcement: null,
        },
        opponent: null,
      }),
      expectedRoleId: ROLE_A_ID,
    })
  );
  assert.ok(partialHtml.includes("公告：未获取"));
  assert.ok(partialHtml.includes("缺少俱乐部 ID，未查询公告"));
  assert.equal(partialHtml.includes("已查询双方"), false);

  // 4. B3-03: mismatched expectedRoleId renders danger alert and zero lineup query buttons
  const mismatchedHtml = renderWithQuery(
    React.createElement(WarStandingsDetail, {
      report: makePeachReport({ roleId: ROLE_B_ID }),
      expectedRoleId: ROLE_A_ID,
    })
  );
  assert.ok(mismatchedHtml.includes("已拦截错位结果"));
  assert.equal(mismatchedHtml.includes("查询当前阵容"), false);
  assert.equal(mismatchedHtml.includes("对手九号"), false);
});

test("B3-01/05/06 component mount: WarMonthlyReportView handles empty month without spinner, disables mismatched sync date fill, and wraps 7-alliance badge", () => {
  // 1. B3-06: empty month renders prompt (not loading) and disables refresh & CSV export buttons
  const emptyClient = new QueryClient();
  const emptyHtml = renderWithQuery(
    React.createElement(WarMonthlyReportView, {
      roleId: ROLE_A_ID,
      roleName: "角色A",
      mode: "club_war",
      month: "",
      onMonthChange: () => {},
      onOpenReport: () => {},
      onSelectSyncDate: () => {},
    }),
    emptyClient
  );
  assert.ok(emptyHtml.includes("请先选择要查看的统计月份"));
  assert.equal(emptyHtml.includes("正在加载"), false);
  assert.match(emptyHtml, /<button[^>]*disabled=""[^>]*>[\s\S]*?刷新月报/);
  assert.match(
    emptyHtml,
    /<button[^>]*disabled=""[^>]*>[\s\S]*?导出完整月报 CSV/
  );

  // 2. B3-01 + B3-05: cached monthly report with role mismatch disables "填入同步日期" and wraps 7-alliance badge
  const cachedClient = new QueryClient();
  cachedClient.setQueryData(
    queryKeys.gameMonthlyBattleReports(ROLE_B_ID, "club_war", "2026-01", true),
    makeMonthlyFixture(ROLE_B_ID)
  );
  const mismatchHtml = renderWithQuery(
    React.createElement(WarMonthlyReportView, {
      roleId: ROLE_B_ID,
      roleName: "角色B",
      mode: "club_war",
      month: "2026-01",
      onMonthChange: () => {},
      onOpenReport: () => {},
      onSelectSyncDate: () => {},
      syncDateDisabledReason: "当前顶部同步目标角色与月报角色不一致",
    }),
    cachedClient
  );
  assert.ok(mismatchHtml.includes("whitespace-normal"));
  assert.ok(mismatchHtml.includes("金砖联盟"));
  assert.match(mismatchHtml, /<span>历史总分 0<\/span>/);
  assert.match(mismatchHtml, /<span>历史总分 未知<\/span>/);
  assert.match(mismatchHtml, /<th[^>]*>历史总分<\/th>/);
  assert.match(mismatchHtml, /<th[^>]*>K\/D<\/th>/);
  assert.match(mismatchHtml, /<td[^>]*>0\.00<\/td>/);
  assert.match(
    mismatchHtml,
    /<button[^>]*disabled=""[^>]*>填入同步日期<\/button>/
  );

  // 3. When roles match (no disabled reason), "填入同步日期" button is enabled
  const matchedHtml = renderWithQuery(
    React.createElement(WarMonthlyReportView, {
      roleId: ROLE_B_ID,
      roleName: "角色B",
      mode: "club_war",
      month: "2026-01",
      onMonthChange: () => {},
      onOpenReport: () => {},
      onSelectSyncDate: () => {},
      syncDateDisabledReason: null,
    }),
    cachedClient
  );
  assert.ok(matchedHtml.includes(">填入同步日期</button>"));
  assert.equal(
    /<button[^>]*disabled=""[^>]*>填入同步日期<\/button>/.test(matchedHtml),
    false
  );
});

test("B3-01/05 component mount: BattleReportsPanel keeps explicit sync target role and wraps 7-alliance badges in list & map", () => {
  const roleA = makeRole(ROLE_A_ID, "角色A", "S1");
  const roleB = makeRole(ROLE_B_ID, "角色B", "S2");
  const client = new QueryClient();
  client.setQueryData(queryKeys.gameBattleReports(ROLE_A_ID, undefined), {
    items: [
      {
        id: REPORT_1_ID,
        roleId: ROLE_A_ID,
        kind: "standings",
        mode: "club_war",
        date: "2026-01-03",
        updatedAt: "2026-12-15T05:51:55.490Z",
        own: {
          id: "10",
          name: "青岚俱乐部",
          memberCount: 2,
          kills: 15,
          alliance: ALL_SEVEN_AMBIGUOUS,
        },
        opponent: null,
      },
    ],
  });

  const panelHtml = renderWithQuery(
    React.createElement(BattleReportsPanel, {
      role: roleA,
      roles: [roleA, roleB],
      onSelectRole: () => {},
    }),
    client
  );
  assert.ok(panelHtml.includes("当前同步目标角色："));
  assert.ok(panelHtml.includes("角色A"));
  assert.ok(panelHtml.includes("whitespace-normal"));
  assert.ok(panelHtml.includes("金砖联盟"));

  const mapHtml = renderToStaticMarkup(
    React.createElement(SaltMapSnapshot, {
      saltMap: {
        buildings: [],
        clubs: [
          {
            id: "10",
            name: "青岚俱乐部",
            kills: 10,
            participants: 20,
            online: 10,
            revives: 3,
            score: 100,
            alliance: ALL_SEVEN_AMBIGUOUS,
          },
        ],
      },
    })
  );
  assert.ok(mapHtml.includes("whitespace-normal"));
  assert.ok(mapHtml.includes("金砖联盟"));
});
