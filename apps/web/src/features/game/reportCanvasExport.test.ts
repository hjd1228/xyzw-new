import test from "node:test";
import assert from "node:assert/strict";
import type { ReportListItem } from "@/features/game/api";
import {
  aggregateMonthlyWarReports,
  getRecentShanghaiWeekdays,
  getTodayShanghaiDate,
} from "./reportCanvasExport";

test("getTodayShanghaiDate and getRecentShanghaiWeekdays compute exact Shanghai dates", () => {
  // 2026-12-14T15:00:00Z is 2026-12-14 23:00 in Asia/Shanghai (Monday)
  const mon = new Date("2026-12-14T15:00:00Z");
  assert.equal(getTodayShanghaiDate(mon), "2026-12-14");

  // Recent 4 Saturdays (weekday = 6) before Monday 2026-12-14
  assert.deepEqual(getRecentShanghaiWeekdays(6, 4, mon), [
    "2026-12-12",
    "2026-12-05",
    "2026-11-28",
    "2026-11-21",
  ]);

  // Recent 2 Sundays (weekday = 0) before Monday 2026-12-14
  assert.deepEqual(getRecentShanghaiWeekdays(0, 2, mon), [
    "2026-12-13",
    "2026-12-06",
  ]);
});

test("aggregateMonthlyWarReports aggregates synced standings by month and mode", () => {
  const reports: ReportListItem[] = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      roleId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      kind: "standings",
      mode: "club_war",
      date: "2026-12-12",
      updatedAt: "2026-12-12T13:00:00Z",
      own: {
        id: "c1",
        name: "本方团",
        memberCount: 25,
        kills: 120,
        deaths: 40,
        buildings: 18,
        revives: 15,
      },
      opponent: {
        id: "c2",
        name: "对手团",
        memberCount: 24,
        kills: 90,
      },
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      roleId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      kind: "standings",
      mode: "club_war",
      date: "2026-12-05",
      updatedAt: "2026-12-05T13:00:00Z",
      own: {
        id: "c1",
        name: "本方团",
        memberCount: 26,
        kills: 80,
        deaths: 50,
        buildings: 10,
        revives: 9,
      },
      opponent: null,
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      roleId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      kind: "standings",
      mode: "peach",
      date: "2026-12-13",
      updatedAt: "2026-12-13T13:00:00Z",
      own: {
        id: "c1",
        name: "本方团",
        memberCount: 20,
        kills: 55,
      },
      opponent: null,
    },
  ];

  const rows = aggregateMonthlyWarReports(reports);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]!.month, "2026-12");
  assert.equal(rows[0]!.mode, "club_war");
  assert.equal(rows[0]!.matchCount, 2);
  assert.equal(rows[0]!.ownKills, 200);
  assert.equal(rows[0]!.ownDeaths, 90);
  assert.equal(rows[0]!.ownBuildings, 28);
  assert.equal(rows[0]!.ownRevives, 24);
  assert.equal(rows[0]!.opponentKills, 90);
  assert.equal(rows[0]!.opponentMatchedCount, 1);

  assert.equal(rows[1]!.mode, "peach");
  assert.equal(rows[1]!.ownKills, 55);
});
