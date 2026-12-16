import test from "node:test";
import assert from "node:assert/strict";
import {
  ActionResponseSchema,
  MonthlyReportsSchema,
  PeachLineupSchema,
  ReportsSchema,
  SaltAlliancesSchema,
  WarReportSchema,
  type MonthlyReports,
  type PeachLineup,
  type SaltAlliances,
} from "@xyzw/contracts";
import { ApiClientError, clearCsrfTokenCache } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import {
  fetchBattleReportDetail,
  fetchBattleReports,
  fetchMonthlyBattleReports,
  fetchPeachLineup,
  fetchSaltAlliances,
} from "./api";
import {
  ALLIANCE_BADGE_CLASS,
  SALT_SCORE_PART_FIELDS,
  buildMonthlyCsvFilename,
  canExportMonthlyCsv,
  createEmptyPeachLineupState,
  createEmptySyncDateBinding,
  createPeachLineupController,
  createSaltAlliancesController,
  formatAllianceHint,
  formatLosslessPower,
  formatNullableCount,
  formatWarAnnouncementSummary,
  formatWarError,
  formatWarOutcome,
  formatWarSyncNotice,
  isLineupStateForReport,
  isSelectableSaltClubId,
  isValidPeachOpponentMemberId,
  isValidWarMonth,
  resolveMonthlySyncDateFill,
  validateBattleReportDetail,
  validateBattleReportsList,
  validateSyncDateForAction,
} from "./warAnalytics";

const ROLE_A = "434cc41b-da68-4a4a-8cef-80cc87cbb8cf";
const ROLE_B = "434cc41b-da68-4a4a-8cef-80cc87cbb8d0";
const REPORT_REGULAR = "ca59352b-4394-4727-8267-c609a9650cd6";
const REPORT_EXTENDED = "7b56bc5c-887f-46e6-8494-fb958ab89b4f";
const REPORT_PEACH = "b8456d0d-94e0-4d3f-8168-64205112faca";

const FIXTURE_EMPTY_MONTHLY: MonthlyReports = {
  roleId: ROLE_A,
  mode: "club_war",
  month: "2026-12",
  matchCount: 0,
  source: "synced",
  asOf: "2026-12-15",
  scheduleVersion: "0d6eb0483b",
  calendar: [
    {
      date: "2026-12-05",
      status: "missing",
      source: "salt_reference",
      season: 53,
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
    {
      date: "2026-12-12",
      status: "missing",
      source: "salt_reference",
      season: 53,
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
    {
      date: "2026-12-19",
      status: "upcoming",
      source: "salt_reference",
      season: 53,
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
  missingDates: ["2026-12-05", "2026-12-12"],
  legacyDates: [],
  clubTotals: [],
  memberRankings: [],
  alliances: [],
  csv: null,
};

const FIXTURE_OUTSIDE_MONTHLY: MonthlyReports = {
  roleId: ROLE_A,
  mode: "club_war",
  month: "2028-01",
  matchCount: 0,
  source: "synced",
  asOf: "2026-12-15",
  scheduleVersion: null,
  calendar: [],
  missingDates: [],
  legacyDates: [],
  clubTotals: [],
  memberRankings: [],
  alliances: [],
  csv: null,
};

const FIXTURE_SALT_MONTHLY: MonthlyReports = {
  roleId: ROLE_A,
  mode: "club_war",
  month: "2026-01",
  matchCount: 2,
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
      reportId: REPORT_REGULAR,
      updatedAt: "2026-12-15T05:51:55.472Z",
      outcome: null,
      ownClubId: "10",
      opponentClubId: "20",
      ownClubName: "青岚",
      opponentClubName: "月照",
      ownRevives: null,
      opponentRevives: null,
      ownKills: 7,
      opponentKills: 4,
      ownPills: 9,
      opponentPills: 2,
      ownAlliance: {
        status: "inferred",
        hits: [{ name: "龙盟", keyword: "龍盟" }],
      },
      opponentAlliance: {
        status: "ambiguous",
        hits: [
          { name: "战盟", keyword: "战盟" },
          { name: "梦盟", keyword: "梦盟" },
        ],
      },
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
    {
      date: "2026-01-17",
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
    {
      date: "2026-01-24",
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
    {
      date: "2026-01-25",
      status: "missing",
      source: "salt_reference",
      season: 42,
      type: 2,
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
    {
      date: "2026-01-31",
      status: "synced",
      source: "salt_reference",
      season: 42,
      type: 6,
      freeRevives: 10,
      reportId: REPORT_EXTENDED,
      updatedAt: "2026-12-15T05:51:55.480Z",
      outcome: null,
      ownClubId: "10",
      opponentClubId: "20",
      ownClubName: "青岚",
      opponentClubName: "月照",
      ownRevives: null,
      opponentRevives: null,
      ownKills: 7,
      opponentKills: 4,
      ownPills: 1,
      opponentPills: 0,
      ownAlliance: {
        status: "inferred",
        hits: [{ name: "曦盟", keyword: "曦聯盟" }],
      },
      opponentAlliance: {
        status: "ambiguous",
        hits: [
          { name: "战盟", keyword: "战盟" },
          { name: "梦盟", keyword: "梦盟" },
        ],
      },
    },
  ],
  missingDates: ["2026-01-10", "2026-01-17", "2026-01-24", "2026-01-25"],
  legacyDates: [],
  clubTotals: [
    {
      matches: 2,
      kills: 14,
      deaths: 42,
      buildings: 6,
      revives: null,
      pills: 10,
      id: "10",
      name: "青岚",
    },
    {
      matches: 2,
      kills: 8,
      deaths: 16,
      buildings: null,
      revives: null,
      pills: 2,
      id: "20",
      name: "月照",
    },
  ],
  memberRankings: [
    {
      matches: 2,
      kills: 14,
      deaths: 18,
      buildings: 0,
      revives: null,
      pills: 3,
      id: "7",
      name: "甲",
      clubId: "10",
      streak: null,
    },
    {
      matches: 2,
      kills: 8,
      deaths: 16,
      buildings: null,
      revives: null,
      pills: 2,
      id: "9",
      name: "丙",
      clubId: "20",
      streak: null,
    },
    {
      matches: 2,
      kills: 0,
      deaths: 24,
      buildings: 6,
      revives: null,
      pills: 7,
      id: "8",
      name: "乙",
      clubId: "10",
      streak: null,
    },
  ],
  alliances: [
    {
      matches: 1,
      kills: 7,
      deaths: 21,
      buildings: 3,
      revives: null,
      pills: 9,
      name: "龙盟",
      source: "announcement",
      clubCount: 1,
    },
    {
      matches: 1,
      kills: 7,
      deaths: 21,
      buildings: 3,
      revives: null,
      pills: 1,
      name: "曦盟",
      source: "announcement",
      clubCount: 1,
    },
  ],
  csv: '\uFEFF"月份","玩法","类别"\r\n"2026-01","盐场","联盟推测"\r\n',
};

const FIXTURE_PEACH_MONTHLY: MonthlyReports = {
  roleId: ROLE_A,
  mode: "peach",
  month: "2026-01",
  matchCount: 1,
  source: "synced",
  asOf: "2026-12-15",
  scheduleVersion: "peach-first-three-sundays",
  calendar: [
    {
      date: "2026-01-04",
      status: "synced",
      source: "peach_reference",
      season: null,
      type: null,
      freeRevives: null,
      reportId: REPORT_PEACH,
      updatedAt: "2026-12-15T05:51:55.490Z",
      outcome: "win",
      ownClubId: "10",
      opponentClubId: "20",
      ownClubName: "青岚",
      opponentClubName: "月照",
      ownRevives: 0,
      opponentRevives: 3,
      ownKills: 9,
      opponentKills: 0,
      ownPills: null,
      opponentPills: null,
      ownAlliance: {
        status: "inferred",
        hits: [{ name: "龙盟", keyword: "龍盟" }],
      },
      opponentAlliance: {
        status: "ambiguous",
        hits: [
          { name: "战盟", keyword: "战盟" },
          { name: "梦盟", keyword: "梦盟" },
        ],
      },
    },
    {
      date: "2026-01-11",
      status: "missing",
      source: "peach_reference",
      season: null,
      type: null,
      freeRevives: null,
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
  missingDates: ["2026-01-11"],
  legacyDates: [],
  clubTotals: [
    {
      matches: 1,
      kills: 9,
      deaths: null,
      buildings: null,
      revives: 0,
      pills: null,
      id: "10",
      name: "青岚",
    },
    {
      matches: 1,
      kills: 0,
      deaths: null,
      buildings: null,
      revives: 3,
      pills: null,
      id: "20",
      name: "月照",
    },
  ],
  memberRankings: [
    {
      matches: 1,
      kills: 9,
      deaths: null,
      buildings: null,
      revives: 0,
      pills: null,
      id: "7",
      name: "甲",
      clubId: "10",
      streak: 3,
    },
    {
      matches: 1,
      kills: 0,
      deaths: null,
      buildings: null,
      revives: 3,
      pills: null,
      id: "9",
      name: "丙",
      clubId: "20",
      streak: null,
    },
  ],
  alliances: [
    {
      matches: 1,
      kills: 9,
      deaths: null,
      buildings: null,
      revives: 0,
      pills: null,
      name: "龙盟",
      source: "announcement",
      clubCount: 1,
    },
  ],
  csv: '\uFEFF"月份","玩法","类别"\r\n"2026-01","蟠桃园","联盟推测"\r\n',
};

const FIXTURE_SALT_ALLIANCES: SaltAlliances = {
  roleId: ROLE_A,
  date: "2026-12-15",
  checkedAt: "2026-12-15T05:51:55.507Z",
  items: [
    {
      clubId: "10",
      name: "青岚",
      announcement: "龍盟 · 合成公告",
      alliance: {
        status: "inferred",
        hits: [{ name: "龙盟", keyword: "龍盟" }],
      },
    },
    {
      clubId: "20",
      name: "月照",
      announcement: "战盟与梦盟联谊",
      alliance: {
        status: "ambiguous",
        hits: [
          { name: "战盟", keyword: "战盟" },
          { name: "梦盟", keyword: "梦盟" },
        ],
      },
    },
    {
      clubId: "30",
      name: "风行",
      announcement: "今晚集合",
      alliance: { status: "unknown", hits: [] },
    },
  ],
};

const FIXTURE_PEACH_TEAM: PeachLineup = {
  roleId: ROLE_A,
  reportId: REPORT_PEACH,
  memberId: "9",
  checkedAt: "2026-12-15T05:51:55.496Z",
  source: "current",
  team: {
    heroes: [101, 117],
    teamPower: "9007199254741003",
  },
};

const FIXTURE_PEACH_UNVERIFIED: PeachLineup = {
  roleId: ROLE_A,
  reportId: REPORT_PEACH,
  memberId: "9",
  checkedAt: "2026-12-15T05:51:55.498Z",
  source: "current",
  team: null,
};

test("B3 offline fixtures validate against contracts, preserve lossless power & 0 vs unknown, format all 3 alliance states, and verify SaltMap scoreParts sum", () => {
  // Monthly fixtures: empty, outside, saltMonthly, peachMonthly
  assert.equal(MonthlyReportsSchema.parse(FIXTURE_EMPTY_MONTHLY).matchCount, 0);
  assert.equal(
    MonthlyReportsSchema.parse(FIXTURE_OUTSIDE_MONTHLY).scheduleVersion,
    null
  );
  const saltMonthly = MonthlyReportsSchema.parse(FIXTURE_SALT_MONTHLY);
  assert.equal(saltMonthly.matchCount, 2);
  assert.equal(saltMonthly.missingDates.length, 4);
  assert.equal(saltMonthly.clubTotals[0]?.pills, 10);
  assert.equal(saltMonthly.alliances.length, 2);

  const peachMonthly = MonthlyReportsSchema.parse(FIXTURE_PEACH_MONTHLY);
  assert.equal(peachMonthly.calendar[0]?.outcome, "win");
  assert.equal(peachMonthly.calendar[0]?.ownRevives, 0);
  assert.equal(peachMonthly.calendar[0]?.opponentKills, 0);
  assert.equal(peachMonthly.calendar[0]?.ownPills, null);

  // CSV export guards: empty/outside disabled; saltMonthly/peachMonthly enabled with single BOM
  assert.equal(
    canExportMonthlyCsv({
      loading: false,
      error: null,
      data: FIXTURE_EMPTY_MONTHLY,
      expectedRoleId: ROLE_A,
      expectedMode: "club_war",
      expectedMonth: "2026-12",
    }),
    false
  );
  assert.equal(
    canExportMonthlyCsv({
      loading: false,
      error: null,
      data: FIXTURE_OUTSIDE_MONTHLY,
      expectedRoleId: ROLE_A,
      expectedMode: "club_war",
      expectedMonth: "2028-01",
    }),
    false
  );
  assert.equal(
    canExportMonthlyCsv({
      loading: false,
      error: null,
      data: saltMonthly,
      expectedRoleId: ROLE_A,
      expectedMode: "club_war",
      expectedMonth: "2026-01",
    }),
    true
  );
  // Mismatched month/mode/role or loading disables export
  assert.equal(
    canExportMonthlyCsv({
      loading: false,
      error: null,
      data: saltMonthly,
      expectedRoleId: ROLE_B,
      expectedMode: "club_war",
      expectedMonth: "2026-01",
    }),
    false
  );
  assert.equal(
    canExportMonthlyCsv({
      loading: true,
      error: null,
      data: saltMonthly,
      expectedRoleId: ROLE_A,
      expectedMode: "club_war",
      expectedMonth: "2026-01",
    }),
    false
  );
  assert.equal(saltMonthly.csv?.startsWith("\uFEFF"), true);
  assert.equal(saltMonthly.csv?.startsWith("\uFEFF\uFEFF"), false);
  assert.equal(
    buildMonthlyCsvFilename("club_war", "2026-01", "主号/测试", ROLE_A),
    "xyzw-salt-monthly-主号_测试-2026-01.csv"
  );
  assert.equal(
    buildMonthlyCsvFilename("peach", "2026-01", undefined, ROLE_A),
    `xyzw-peach-monthly-${ROLE_A.slice(0, 8)}-2026-01.csv`
  );

  // Query keys distinguish includeCsv=true vs includeCsv=false
  assert.notDeepEqual(
    queryKeys.gameMonthlyBattleReports(ROLE_A, "club_war", "2026-01", true),
    queryKeys.gameMonthlyBattleReports(ROLE_A, "club_war", "2026-01", false)
  );

  // Alliance hint formatting (all 3 states + missing)
  assert.equal(
    formatAllianceHint(FIXTURE_SALT_ALLIANCES.items[0]!.alliance).label,
    "公告推测 · 龙盟（命中 龍盟）"
  );
  assert.equal(
    formatAllianceHint(FIXTURE_SALT_ALLIANCES.items[1]!.alliance).label,
    "待确认（战盟（战盟）、梦盟（梦盟））"
  );
  assert.equal(
    formatAllianceHint(FIXTURE_SALT_ALLIANCES.items[2]!.alliance).label,
    "未知"
  );
  assert.equal(formatAllianceHint(null).label, "未知");
  assert.equal(formatAllianceHint(undefined).label, "未知");

  // Lossless power & 0 vs unknown distinction
  assert.equal(formatNullableCount(0), "0");
  assert.equal(formatNullableCount(null), "未知");
  assert.equal(formatNullableCount(undefined), "未知");
  assert.equal(
    formatLosslessPower(FIXTURE_PEACH_TEAM.team?.teamPower),
    "9007199254741003"
  );
  assert.equal(formatLosslessPower("0"), "0");
  assert.equal(formatLosslessPower(null), "未知");
  assert.equal(formatWarOutcome("win").label, "胜");
  assert.equal(formatWarOutcome("loss").label, "负");
  assert.equal(formatWarOutcome(null).label, "未知");

  // SaltMap fixture: scoreParts sum equals 43 and covers all 7 fields
  const mapAction = ActionResponseSchema.parse({
    actionId: "salt.map",
    executedAt: "2026-12-15T05:51:55.518Z",
    saltMap: {
      buildings: [
        { id: "0_0", type: 1, clubId: "10", point: 1 },
        { id: "6_0", type: 7, clubId: "10", point: 7 },
      ],
      clubs: [
        {
          id: "10",
          name: "青岚",
          kills: 5,
          participants: 1,
          scoreParts: {
            blessing: 15,
            core: 6,
            goldJar: 5,
            silverJar: 3,
            headquarters: 4,
            smallPoint: 3,
            other: 7,
          },
          alliance: {
            status: "inferred",
            hits: [{ name: "曦盟", keyword: "曦盟" }],
          },
          online: 1,
          revives: 2,
          score: 43,
        },
      ],
    },
  });
  const club = mapAction.saltMap!.clubs[0]!;
  const partSum = SALT_SCORE_PART_FIELDS.reduce(
    (sum, part) => sum + club.scoreParts![part.key],
    0
  );
  assert.equal(partSum, 43);
  assert.equal(partSum, club.score);

  // List omits announcement raw text while detail carries announcement raw text
  const listParsed = ReportsSchema.parse({
    items: [
      {
        id: REPORT_PEACH,
        roleId: ROLE_A,
        kind: "standings",
        mode: "peach",
        date: "2026-01-04",
        updatedAt: "2026-12-15T05:51:55.490Z",
        outcome: "win",
        counterSource: "explicit",
        own: {
          id: "10",
          name: "青岚",
          memberCount: 1,
          alliance: {
            status: "inferred",
            hits: [{ name: "龙盟", keyword: "龍盟" }],
          },
          kills: 9,
          revives: 0,
        },
        opponent: null,
      },
    ],
  });
  assert.equal("announcement" in (listParsed.items[0] as { own: object }).own, false);
  const detailParsed = WarReportSchema.parse({
    ...(listParsed.items[0] as object),
    own: {
      ...(listParsed.items[0] as { own: object }).own,
      members: [{ id: "7", name: "甲", kills: 9, revives: 0, streak: 3 }],
      announcement: "龍盟 · 合成公告",
    },
    opponent: null,
  });
  assert.equal(detailParsed.own.announcement, "龍盟 · 合成公告");
  assert.equal(PeachLineupSchema.parse(FIXTURE_PEACH_TEAM).team?.teamPower, "9007199254741003");
  assert.equal(PeachLineupSchema.parse(FIXTURE_PEACH_UNVERIFIED).team, null);
  assert.equal(SaltAlliancesSchema.parse(FIXTURE_SALT_ALLIANCES).items.length, 3);
});

test("B3 API helpers enforce CSRF, no-store, strict identity checks, and Chinese error messages", async () => {
  const originalFetch = globalThis.fetch;
  clearCsrfTokenCache();
  const calls: Array<{
    url: string;
    method: string;
    cache?: RequestCache;
    body?: string;
    csrf?: string | null;
  }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url === "/api/v1/auth/csrf") {
      return new Response(
        JSON.stringify({ ok: true, data: { csrfToken: "csrf_b3_token" } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method ?? "GET",
      cache: init?.cache,
      body: typeof init?.body === "string" ? init.body : undefined,
      csrf: headers.get("X-CSRF-Token"),
    });

    if (calls.length === 1) {
      return new Response(
        JSON.stringify({ ok: true, data: FIXTURE_SALT_MONTHLY }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (calls.length === 2) {
      return new Response(
        JSON.stringify({ ok: true, data: FIXTURE_SALT_ALLIANCES }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (calls.length === 3) {
      return new Response(
        JSON.stringify({ ok: true, data: FIXTURE_PEACH_TEAM }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (calls.length === 4) {
      // Out-of-order salt alliances response must be rejected
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            ...FIXTURE_SALT_ALLIANCES,
            items: [
              FIXTURE_SALT_ALLIANCES.items[1]!,
              FIXTURE_SALT_ALLIANCES.items[0]!,
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    // Wrong memberId on peach lineup must be rejected
    return new Response(
      JSON.stringify({
        ok: true,
        data: { ...FIXTURE_PEACH_TEAM, memberId: "7" },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const monthly = await fetchMonthlyBattleReports({
      roleId: ROLE_A,
      mode: "club_war",
      month: "2026-01",
      includeCsv: true,
    });
    assert.equal(monthly.matchCount, 2);
    assert.equal(calls[0]?.method, "GET");
    assert.equal(calls[0]?.cache, "no-store");
    assert.equal(
      calls[0]?.url,
      `/api/v1/game/battle-reports/monthly?roleId=${ROLE_A}&mode=club_war&month=2026-01&includeCsv=true`
    );

    const alliances = await fetchSaltAlliances(ROLE_A, {
      clubIds: ["10", "20", "30"],
    });
    assert.equal(alliances.items.length, 3);
    assert.equal(calls[1]?.method, "POST");
    assert.equal(calls[1]?.cache, "no-store");
    assert.equal(calls[1]?.csrf, "csrf_b3_token");
    assert.equal(calls[1]?.url, `/api/v1/game/roles/${ROLE_A}/salt/alliances`);

    const lineup = await fetchPeachLineup(ROLE_A, {
      reportId: REPORT_PEACH,
      expectedUpdatedAt: "2026-12-15T05:51:55.490Z",
      memberId: "9",
    });
    assert.equal(lineup.team?.teamPower, "9007199254741003");
    assert.equal(calls[2]?.method, "POST");
    assert.equal(calls[2]?.cache, "no-store");
    assert.equal(calls[2]?.csrf, "csrf_b3_token");
    assert.equal(calls[2]?.url, `/api/v1/game/roles/${ROLE_A}/peach/lineup`);

    await assert.rejects(
      () => fetchSaltAlliances(ROLE_A, { clubIds: ["10", "20"] }),
      /顺序不一致/
    );
    await assert.rejects(
      () =>
        fetchPeachLineup(ROLE_A, {
          reportId: REPORT_PEACH,
          expectedUpdatedAt: "2026-12-15T05:51:55.490Z",
          memberId: "9",
        }),
      /不一致/
    );
  } finally {
    globalThis.fetch = originalFetch;
    clearCsrfTokenCache();
  }
});

test("SaltAlliancesController guards selection limits, stale 409 board, duplicate clicks, date/order mismatches, timeout, and role switches", async () => {
  assert.equal(isSelectableSaltClubId("10"), true);
  assert.equal(isSelectableSaltClubId("0"), false);
  assert.equal(isSelectableSaltClubId(undefined), false);

  let calls = 0;
  let resolveSlow: ((res: SaltAlliances) => void) | null = null;
  let mode: "ok" | "stale409" | "wrongDate" | "slow" | "timeout" = "ok";

  const ctrl = createSaltAlliancesController({
    initialRoleId: ROLE_A,
    timeoutMs: 25,
    fetchAlliances: (_roleId, _req, signal) => {
      calls += 1;
      if (mode === "stale409") {
        return Promise.reject(
          new ApiClientError("当前状态不允许此操作", {
            status: 409,
            code: "CONFLICT",
          })
        );
      }
      if (mode === "wrongDate") {
        return Promise.resolve({
          ...FIXTURE_SALT_ALLIANCES,
          date: "2026-12-14",
        });
      }
      if (mode === "slow") {
        return new Promise<SaltAlliances>((resolve, reject) => {
          resolveSlow = resolve;
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      if (mode === "timeout") {
        return new Promise<SaltAlliances>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      return Promise.resolve(FIXTURE_SALT_ALLIANCES);
    },
    onStateChange: () => {},
  });

  // Duplicate IDs or >5 IDs rejected client-side with 0 requests
  assert.equal(await ctrl.query(["10", "10"]), false);
  assert.equal(await ctrl.query(["1", "2", "3", "4", "5", "6"]), false);
  assert.equal(await ctrl.query([]), false);
  assert.equal(calls, 0);

  // Normal query succeeds
  assert.equal(
    await ctrl.query(["10", "20", "30"], { expectedDate: "2026-12-15" }),
    true
  );
  assert.equal(calls, 1);
  assert.equal(ctrl.getState().data?.items.length, 3);

  // 409 clears old result, sets staleBoard=true, no auto-retry
  mode = "stale409";
  assert.equal(await ctrl.query(["40"]), false);
  assert.equal(calls, 2);
  assert.equal(ctrl.getState().data, null);
  assert.equal(ctrl.getState().staleBoard, true);
  assert.ok(ctrl.getState().error?.includes("刷新"));

  // Wrong date clears old result
  mode = "wrongDate";
  assert.equal(
    await ctrl.query(["10", "20", "30"], { expectedDate: "2026-12-15" }),
    false
  );
  assert.equal(ctrl.getState().data, null);

  // Double-click deduplication + role switch aborts in-flight and discards late response
  mode = "slow";
  const p1 = ctrl.query(["10", "20", "30"], { expectedDate: "2026-12-15" });
  const pDup = ctrl.query(["10", "20", "30"], { expectedDate: "2026-12-15" });
  assert.equal(await pDup, false);
  assert.equal(calls, 4);
  ctrl.setRole(ROLE_B);
  resolveSlow!(FIXTURE_SALT_ALLIANCES);
  assert.equal(await p1, false);
  assert.equal(ctrl.getState().data, null);

  // Timeout sets Chinese error with 0 auto-retries
  mode = "timeout";
  assert.equal(await ctrl.query(["10"]), false);
  assert.equal(calls, 5);
  assert.ok(ctrl.getState().error?.includes("超时"));
  ctrl.dispose();
});

test("PeachLineupController validates opponent memberId, handles team/unverified/409/404/mismatch/late-response/timeout cleanly", async () => {
  assert.equal(isValidPeachOpponentMemberId("9"), true);
  assert.equal(isValidPeachOpponentMemberId("0"), false);
  assert.equal(isValidPeachOpponentMemberId("abc"), false);
  assert.equal(isValidPeachOpponentMemberId("9007199254741003"), false);
  assert.equal(isValidPeachOpponentMemberId(null), false);

  let calls = 0;
  let resolveSlow: ((res: PeachLineup) => void) | null = null;
  let mode: "team" | "unverified" | "stale409" | "notFound404" | "wrongMember" | "slow" =
    "team";

  const ctrl = createPeachLineupController({
    initialRoleId: ROLE_A,
    initialReportId: REPORT_PEACH,
    fetchLineup: (_roleId, _req, signal) => {
      calls += 1;
      if (mode === "unverified") return Promise.resolve(FIXTURE_PEACH_UNVERIFIED);
      if (mode === "stale409") {
        return Promise.reject(
          new ApiClientError("当前状态不允许此操作", {
            status: 409,
            code: "CONFLICT",
          })
        );
      }
      if (mode === "notFound404") {
        return Promise.reject(
          new ApiClientError("资源不存在", {
            status: 404,
            code: "RESOURCE_NOT_FOUND",
          })
        );
      }
      if (mode === "wrongMember") {
        return Promise.resolve({ ...FIXTURE_PEACH_TEAM, memberId: "7" });
      }
      if (mode === "slow") {
        return new Promise<PeachLineup>((resolve, reject) => {
          resolveSlow = resolve;
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }
      return Promise.resolve(FIXTURE_PEACH_TEAM);
    },
    onStateChange: () => {},
  });

  const validReq = {
    reportId: REPORT_PEACH,
    expectedUpdatedAt: "2026-12-15T05:51:55.490Z",
    memberId: "9",
  };

  // Invalid memberId rejected with 0 requests
  assert.equal(await ctrl.query({ ...validReq, memberId: "0" }), false);
  assert.equal(calls, 0);

  // Valid team with lossless power
  assert.equal(await ctrl.query(validReq), true);
  assert.equal(ctrl.getState().data?.team?.teamPower, "9007199254741003");
  assert.deepEqual(ctrl.getState().data?.team?.heroes, [101, 117]);

  // Unverified (team: null) clears previous team and displays null cleanly
  mode = "unverified";
  assert.equal(await ctrl.query(validReq), true);
  assert.equal(ctrl.getState().data?.team, null);

  // Wrong member response clears previous data
  mode = "wrongMember";
  assert.equal(await ctrl.query(validReq), false);
  assert.equal(ctrl.getState().data, null);
  assert.ok(ctrl.getState().error?.includes("不一致"));

  // 409 stale report sets staleReport=true, clears data, no auto-retry
  mode = "stale409";
  assert.equal(await ctrl.query(validReq), false);
  assert.equal(ctrl.getState().data, null);
  assert.equal(ctrl.getState().staleReport, true);
  assert.ok(ctrl.getState().error?.includes("409"));

  // 404 non-opponent
  mode = "notFound404";
  assert.equal(await ctrl.query(validReq), false);
  assert.equal(ctrl.getState().data, null);
  assert.ok(ctrl.getState().error?.includes("404"));

  // Slow response discarded when context switches (report/role change or modal close)
  mode = "slow";
  const pSlow = ctrl.query(validReq);
  const pDup = ctrl.query(validReq);
  assert.equal(await pDup, false);
  ctrl.setContext(ROLE_B, REPORT_PEACH);
  resolveSlow!(FIXTURE_PEACH_TEAM);
  assert.equal(await pSlow, false);
  assert.equal(ctrl.getState().data, null);

  // Error code formatting covers 400/401/403/429/502/503 without leaking raw Zod JSON
  for (const status of [400, 401, 403, 429, 502, 503]) {
    const msg = formatWarError(
      new ApiClientError("", { status, code: "ERR" }),
      "peachLineup"
    );
    assert.ok(msg.includes(String(status)), `status=${status}`);
  }
  const rawZod = new Error('[{"code":"invalid_type","path":["team"]}]');
  rawZod.name = "ZodError";
  assert.equal(formatWarError(rawZod, "peachLineup").includes("invalid_type"), false);

  ctrl.dispose();
});

test("B3-01: monthly sync date fill blocks cross-role overwrite and binds date to role and mode", () => {
  // Top active role is A, viewing B's monthly report -> blocked for both club_war and peach
  for (const mode of ["club_war", "peach"] as const) {
    const blocked = resolveMonthlySyncDateFill({
      date: mode === "club_war" ? "2026-01-03" : "2026-01-04",
      activeRoleId: ROLE_A,
      activeRoleName: "角色A",
      monthlyRoleId: ROLE_B,
      monthlyRoleName: "角色B",
      mode,
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.ok(blocked.error.includes("角色A"));
      assert.ok(blocked.error.includes("角色B"));
    }
  }

  // Same role fill binds date to role + mode
  const saltFilled = resolveMonthlySyncDateFill({
    date: "2026-01-03",
    activeRoleId: ROLE_B,
    activeRoleName: "角色B",
    monthlyRoleId: ROLE_B,
    monthlyRoleName: "角色B",
    mode: "club_war",
  });
  assert.equal(saltFilled.ok, true);
  if (!saltFilled.ok) return;

  // Matching action succeeds
  assert.deepEqual(
    validateSyncDateForAction({
      binding: saltFilled.binding,
      activeRoleId: ROLE_B,
      actionId: "salt",
    }),
    { ok: true, date: "2026-01-03" }
  );

  // Wrong mode (peach) with salt-bound date is blocked
  const wrongMode = validateSyncDateForAction({
    binding: saltFilled.binding,
    activeRoleId: ROLE_B,
    actionId: "peach",
  });
  assert.equal(wrongMode.ok, false);

  // Wrong activeRoleId (switched back to A) is blocked
  const wrongRole = validateSyncDateForAction({
    binding: saltFilled.binding,
    activeRoleId: ROLE_A,
    actionId: "salt",
  });
  assert.equal(wrongRole.ok, false);

  // Manual date (mode: null) works for current role in both salt and peach
  const manual = { date: "2026-01-04", roleId: ROLE_B, mode: null };
  assert.deepEqual(
    validateSyncDateForAction({
      binding: manual,
      activeRoleId: ROLE_B,
      actionId: "peach",
    }),
    { ok: true, date: "2026-01-04" }
  );

  // Empty binding resets cleanly
  assert.deepEqual(
    validateSyncDateForAction({
      binding: createEmptySyncDateBinding(ROLE_A),
      activeRoleId: ROLE_A,
      actionId: "salt",
    }),
    { ok: true, date: undefined }
  );
});

test("B3-02: peach lineup controller binds updatedAt version, clears on switch/resync/409 refresh, and drops late responses", async () => {
  const REPORT_PEACH_2 = "b8456d0d-94e0-4d3f-8168-64205112facb";
  const V1 = "2026-12-15T05:51:55.490Z";
  const V2 = "2026-12-15T06:10:00.000Z";

  let resolveSlow: ((v: PeachLineup) => void) | null = null;
  let behavior: "ok" | "slow" | "stale409" = "ok";
  const receivedExpectedUpdatedAt: string[] = [];
  const emitted: Array<{
    reportId: string;
    reportUpdatedAt: string;
    loading: boolean;
    staleReport: boolean;
    error: string | null;
    memberId: string | null;
    power: string | null;
  }> = [];

  const ctrl = createPeachLineupController({
    initialRoleId: ROLE_A,
    initialReportId: REPORT_PEACH,
    initialReportUpdatedAt: V1,
    fetchLineup: async (_roleId, req) => {
      receivedExpectedUpdatedAt.push(req.expectedUpdatedAt);
      if (behavior === "slow") {
        return await new Promise<PeachLineup>((resolve) => {
          resolveSlow = resolve;
        });
      }
      if (behavior === "stale409") {
        throw new ApiClientError("战报已更新", {
          status: 409,
          code: "CONFLICT",
        });
      }
      return {
        ...FIXTURE_PEACH_TEAM,
        reportId: req.reportId,
        memberId: req.memberId,
      };
    },
    onStateChange: (s) => {
      emitted.push({
        reportId: s.reportId,
        reportUpdatedAt: s.reportUpdatedAt,
        loading: s.loading,
        staleReport: s.staleReport,
        error: s.error,
        memberId: s.activeMemberId,
        power: s.data?.team?.teamPower ?? null,
      });
    },
  });

  // 1. Query member 9 on report 1 (V1)
  assert.equal(
    await ctrl.query({
      reportId: REPORT_PEACH,
      expectedUpdatedAt: V1,
      memberId: "9",
    }),
    true
  );
  assert.equal(
    isLineupStateForReport(ctrl.getState(), {
      roleId: ROLE_A,
      id: REPORT_PEACH,
      updatedAt: V1,
    }),
    true
  );
  // Render-time check immediately flags state as NOT matching report 2 or V2
  assert.equal(
    isLineupStateForReport(ctrl.getState(), {
      roleId: ROLE_A,
      id: REPORT_PEACH_2,
      updatedAt: V1,
    }),
    false
  );
  assert.equal(
    isLineupStateForReport(ctrl.getState(), {
      roleId: ROLE_A,
      id: REPORT_PEACH,
      updatedAt: V2,
    }),
    false
  );

  // 2. Switch to cached report 2 -> immediately clears old result
  ctrl.setContext(ROLE_A, REPORT_PEACH_2, V1);
  assert.equal(ctrl.getState().data, null);
  assert.equal(ctrl.getState().activeMemberId, null);
  assert.equal(ctrl.getState().loading, false);

  // 3. Slow query on report 2, then switch back to report 1 before resolve -> late response dropped
  behavior = "slow";
  const pendingSlow = ctrl.query({
    reportId: REPORT_PEACH_2,
    expectedUpdatedAt: V1,
    memberId: "19",
  });
  assert.equal(ctrl.getState().loading, true);
  ctrl.setContext(ROLE_A, REPORT_PEACH, V1);
  assert.equal(ctrl.getState().loading, false);
  resolveSlow!({
    ...FIXTURE_PEACH_TEAM,
    reportId: REPORT_PEACH_2,
    memberId: "19",
  });
  assert.equal(await pendingSlow, false);
  assert.equal(ctrl.getState().data, null);
  assert.equal(ctrl.getState().loading, false);

  // 4. Hit 409 stale report, then refresh to V2 -> error & staleReport cleared, next manual query uses V2
  behavior = "stale409";
  assert.equal(
    await ctrl.query({
      reportId: REPORT_PEACH,
      expectedUpdatedAt: V1,
      memberId: "9",
    }),
    false
  );
  assert.equal(ctrl.getState().staleReport, true);
  assert.ok(ctrl.getState().error?.includes("409"));

  ctrl.setContext(ROLE_A, REPORT_PEACH, V2);
  assert.equal(ctrl.getState().staleReport, false);
  assert.equal(ctrl.getState().error, null);
  assert.equal(ctrl.getState().activeMemberId, null);

  behavior = "ok";
  assert.equal(
    await ctrl.query({
      reportId: REPORT_PEACH,
      expectedUpdatedAt: V2,
      memberId: "9",
    }),
    true
  );
  assert.equal(receivedExpectedUpdatedAt.at(-1), V2);
  assert.equal(ctrl.getState().data?.team?.teamPower, "9007199254741003");

  // Empty helper matches new report cleanly
  const empty = createEmptyPeachLineupState(ROLE_A, REPORT_PEACH, V2);
  assert.equal(
    isLineupStateForReport(empty, {
      roleId: ROLE_A,
      id: REPORT_PEACH,
      updatedAt: V2,
    }),
    true
  );

  ctrl.dispose();
});

test("B3-03: fetchBattleReports & fetchBattleReportDetail validate schema and reject wrong id/roleId/mode/date", async () => {
  const originalFetch = globalThis.fetch;
  const REPORT_B = "b8456d0d-94e0-4d3f-8168-64205112facc";
  const detailRoleB = {
    id: REPORT_B,
    roleId: ROLE_B,
    kind: "standings" as const,
    mode: "peach" as const,
    date: "2026-01-11",
    updatedAt: "2026-12-15T05:51:55.490Z",
    outcome: "win" as const,
    own: {
      id: "100",
      name: "角色B本方",
      memberCount: 1,
      kills: 5,
      members: [{ id: "101", name: "甲", kills: 5 }],
    },
    opponent: {
      id: "200",
      name: "角色B对手",
      memberCount: 1,
      kills: 2,
      members: [{ id: "19", name: "对手19", kills: 2 }],
    },
  };

  try {
    // 1. Tampered detail response: requested Role A Jan 4, received valid Role B Jan 11
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: true, data: detailRoleB }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;

    await assert.rejects(
      () =>
        fetchBattleReportDetail({
          id: REPORT_PEACH,
          roleId: ROLE_A,
          mode: "peach",
          date: "2026-01-04",
        }),
      /不一致/
    );

    // 2. Even if tampered response forges matching id, roleId mismatch is still rejected
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          data: { ...detailRoleB, id: REPORT_PEACH, date: "2026-01-04" },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )) as typeof fetch;

    await assert.rejects(
      () =>
        fetchBattleReportDetail({
          id: REPORT_PEACH,
          roleId: ROLE_A,
          mode: "peach",
          date: "2026-01-04",
        }),
      /所属角色/
    );

    // 3. Date mismatch rejected
    const badDate = validateBattleReportDetail(
      { ...detailRoleB, id: REPORT_PEACH, roleId: ROLE_A },
      {
        id: REPORT_PEACH,
        roleId: ROLE_A,
        mode: "peach",
        date: "2026-01-04",
      }
    );
    assert.equal(badDate.ok, false);

    // 4. Mode mismatch rejected
    const badMode = validateBattleReportDetail(
      { ...detailRoleB, id: REPORT_PEACH, roleId: ROLE_A, date: "2026-01-04" },
      {
        id: REPORT_PEACH,
        roleId: ROLE_A,
        mode: "club_war",
        date: "2026-01-04",
      }
    );
    assert.equal(badMode.ok, false);

    // 5. Malformed detail rejected
    const malformed = validateBattleReportDetail(
      { id: REPORT_PEACH, broken: true },
      { id: REPORT_PEACH, roleId: ROLE_A, mode: "peach" }
    );
    assert.equal(malformed.ok, false);

    // 6. List validator rejects wrong roleId / mode in filtered list
    const badList = validateBattleReportsList(
      {
        items: [
          {
            id: REPORT_B,
            roleId: ROLE_B,
            kind: "standings",
            mode: "peach",
            date: "2026-01-11",
            updatedAt: "2026-12-15T05:51:55.490Z",
            own: { id: "100", name: "本方", memberCount: 1, kills: 1 },
            opponent: null,
          },
        ],
      },
      { roleId: ROLE_A, mode: "peach" }
    );
    assert.equal(badList.ok, false);

    // 7. Valid list & detail pass
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          data: {
            items: [
              {
                id: REPORT_B,
                roleId: ROLE_B,
                kind: "standings",
                mode: "peach",
                date: "2026-01-11",
                updatedAt: "2026-12-15T05:51:55.490Z",
                own: { id: "100", name: "本方", memberCount: 1, kills: 1 },
                opponent: null,
              },
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )) as typeof fetch;

    const okList = await fetchBattleReports({ roleId: ROLE_B, mode: "peach" });
    assert.equal(okList.items.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("B3-04: sync notice never falsely claims both club announcements were queried and detail summary reflects real coverage", () => {
  const msgWithAnn = formatWarSyncNotice({
    label: "盐场战报",
    roleName: "角色A",
    count: 1,
    includeAnnouncements: true,
  });
  assert.equal(msgWithAnn.includes("已查询双方俱乐部公告"), false);
  assert.ok(msgWithAnn.includes("已启用公告查询，结果见详情"));

  const msgZero = formatWarSyncNotice({
    label: "盐场战报",
    count: 0,
    includeAnnouncements: true,
  });
  assert.equal(msgZero.includes("已查询双方"), false);
  assert.ok(msgZero.includes("0 条"));

  const baseReport = {
    id: REPORT_REGULAR,
    roleId: ROLE_A,
    kind: "standings" as const,
    mode: "club_war" as const,
    date: "2026-01-03",
    updatedAt: "2026-12-15T05:51:55.472Z",
    own: {
      id: null,
      name: "本方",
      memberCount: 5,
      kills: 10,
      members: [],
      announcement: null,
    },
    opponent: null,
  };
  assert.equal(formatWarAnnouncementSummary(baseReport).coverage, "none");
  assert.equal(
    formatWarAnnouncementSummary({
      ...baseReport,
      own: { ...baseReport.own, id: "10", announcement: "欢迎加入龙盟" },
    }).coverage,
    "own_only"
  );
  assert.equal(
    formatWarAnnouncementSummary({
      ...baseReport,
      own: { ...baseReport.own, id: "10", announcement: "欢迎加入龙盟" },
      opponent: {
        id: "20",
        name: "对手",
        memberCount: 5,
        kills: 8,
        members: [],
        announcement: "",
      },
    }).coverage,
    "both"
  );
});

test("B3-05 & B3-06: alliance badge allows wrapping and empty/invalid month disables monthly CSV export", () => {
  assert.ok(ALLIANCE_BADGE_CLASS.includes("whitespace-normal"));
  assert.ok(ALLIANCE_BADGE_CLASS.includes("break-words"));
  assert.ok(ALLIANCE_BADGE_CLASS.includes("max-w-full"));

  assert.equal(isValidWarMonth(""), false);
  assert.equal(isValidWarMonth("2026-13"), false);
  assert.equal(isValidWarMonth("2026-01"), true);

  assert.equal(
    canExportMonthlyCsv({
      loading: false,
      error: null,
      data: FIXTURE_SALT_MONTHLY,
      expectedRoleId: ROLE_A,
      expectedMode: "club_war",
      expectedMonth: "",
    }),
    false
  );
});
