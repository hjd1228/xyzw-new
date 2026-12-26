import type { z } from "zod";
import type { WarReportSchema } from "@xyzw/contracts";
import { WarMemberAvatar } from "./WarMemberAvatar";

type WarReportDetail = z.infer<typeof WarReportSchema>;
type ClubDetail = WarReportDetail["own"];
type MemberRow = ClubDetail["members"][number];

type RankField =
  | "kills"
  | "buildings"
  | "revives"
  | "pills"
  | "streak"
  | "deaths"
  | "killDeathRatio";

interface RankGroupDef {
  key: RankField;
  title: string;
}

const SALT_GROUPS: readonly RankGroupDef[] = [
  { key: "kills", title: "击杀榜" },
  { key: "buildings", title: "攻城榜" },
  { key: "killDeathRatio", title: "K/D榜" },
  { key: "pills", title: "用丹榜" },
];

const PEACH_GROUPS: readonly RankGroupDef[] = [
  { key: "kills", title: "击杀榜" },
  { key: "revives", title: "复活榜" },
  { key: "streak", title: "最高连杀" },
];

function getMetricValue(row: MemberRow, key: RankField): number {
  if (key === "killDeathRatio") {
    if (typeof row.killDeathRatio === "number" && Number.isFinite(row.killDeathRatio)) {
      return row.killDeathRatio;
    }
    if (typeof row.deaths === "number" && Number.isFinite(row.deaths) && row.deaths > 0) {
      return row.kills / row.deaths;
    }
    return 0;
  }
  const raw = row[key];
  return typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
}

function formatRankValue(value: number, key: RankField): string {
  return key === "killDeathRatio" ? value.toFixed(2) : String(value);
}

function top3(members: MemberRow[], key: RankField) {
  return [...members]
    .map((m) => ({
      id: m.id ?? m.name ?? Math.random().toString(36),
      name: m.name ?? (m.id ? `ID ${m.id}` : "未知成员"),
      avatarUrl: m.avatarUrl ?? null,
      value: getMetricValue(m, key),
    }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 3);
}

export function WarTopRankComparisonPanel({
  own,
  opponent,
  mode,
}: {
  own: ClubDetail;
  opponent: ClubDetail | null;
  mode: WarReportDetail["mode"];
}) {
  const groups = mode === "club_war" ? SALT_GROUPS : PEACH_GROUPS;
  const showOpponent = mode !== "club_war" && Boolean(opponent);

  return (
    <div className="grid gap-2.5 md:grid-cols-2">
      {groups.map((group) => {
        const ownTop = top3(own.members, group.key);
        const oppTop = showOpponent && opponent ? top3(opponent.members, group.key) : [];
        const maxRows = showOpponent
          ? Math.max(ownTop.length, oppTop.length)
          : ownTop.length;
        const maxVal = Math.max(
          1,
          ownTop[0]?.value ?? 0,
          oppTop[0]?.value ?? 0,
        );

        return (
          <section
            key={group.key}
            className="min-w-0 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 space-y-2"
          >
            {showOpponent ? (
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-[11px]">
                <span className="font-semibold text-[var(--accent-primary)]">
                  我方
                </span>
                <span className="font-bold text-[var(--ink-primary)]">
                  {group.title}{" "}
                  <span className="font-mono text-[10px] font-medium text-[var(--ink-muted)]">
                    TOP 3
                  </span>
                </span>
                <span className="text-right font-semibold text-[var(--status-warn)]">
                  敌方
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-[var(--ink-primary)]">
                  {group.title}{" "}
                  <span className="font-mono text-[10px] font-medium text-[var(--ink-muted)]">
                    TOP 3
                  </span>
                </span>
                <span className="font-semibold text-[var(--accent-primary)]">
                  我方
                </span>
              </div>
            )}

            {maxRows === 0 ? (
              <p className="py-1 text-center text-[11px] text-[var(--ink-muted)]">
                暂无上榜成员
              </p>
            ) : (
              <div className="space-y-1.5">
                {Array.from({ length: maxRows }, (_, idx) => {
                  const left = ownTop[idx];
                  const right = oppTop[idx];
                  if (!showOpponent && left) {
                    return (
                      <div
                        key={left.id}
                        className="grid grid-cols-[22px_1fr] items-center gap-1.5 text-[11px]"
                      >
                        <span className="text-center font-mono text-[10px] font-bold text-[var(--ink-muted)] tabular-nums">
                          #{idx + 1}
                        </span>
                        <div className="min-w-0 space-y-0.5 rounded-[7px] bg-[var(--accent-primary-soft)]/55 px-2 py-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <WarMemberAvatar avatarUrl={left.avatarUrl} name={left.name} size="sm" tone="accent" />
                              <span className="truncate font-medium text-[var(--ink-primary)]">
                                {left.name}
                              </span>
                            </div>
                            <span className="shrink-0 font-mono font-bold text-[var(--accent-primary)] tabular-nums">
                              {formatRankValue(left.value, group.key)}
                            </span>
                          </div>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                            <div
                              className="h-full rounded-full bg-[var(--accent-primary)]"
                              style={{
                                width: `${Math.min(100, (left.value / maxVal) * 100)}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={idx}
                      className="grid grid-cols-[1fr_22px_1fr] items-center gap-1.5 text-[11px]"
                    >
                      {/* Own side */}
                      <div className="min-w-0 space-y-0.5 rounded-[7px] bg-[var(--accent-primary-soft)]/55 px-2 py-1">
                        {left ? (
                          <>
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <WarMemberAvatar avatarUrl={left.avatarUrl} name={left.name} size="sm" tone="accent" />
                                <span className="truncate font-medium text-[var(--ink-primary)]">
                                  {left.name}
                                </span>
                              </div>
                              <span className="shrink-0 font-mono font-bold text-[var(--accent-primary)] tabular-nums">
                                {formatRankValue(left.value, group.key)}
                              </span>
                            </div>
                            <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                              <div
                                className="h-full rounded-full bg-[var(--accent-primary)]"
                                style={{
                                  width: `${Math.min(100, (left.value / maxVal) * 100)}%`,
                                }}
                              />
                            </div>
                          </>
                        ) : (
                          <span className="text-[10px] text-[var(--ink-muted)]">
                            暂无
                          </span>
                        )}
                      </div>

                      <span className="text-center font-mono text-[10px] font-bold text-[var(--ink-muted)] tabular-nums">
                        #{idx + 1}
                      </span>

                      {/* Opponent side */}
                      <div className="min-w-0 space-y-0.5 rounded-[7px] bg-[var(--status-warn-soft)]/60 px-2 py-1">
                        {right ? (
                          <>
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="shrink-0 font-mono font-bold text-[var(--status-warn)] tabular-nums">
                                {formatRankValue(right.value, group.key)}
                              </span>
                              <div className="flex min-w-0 items-center justify-end gap-1.5">
                                <span className="truncate text-right font-medium text-[var(--ink-primary)]">
                                  {right.name}
                                </span>
                                <WarMemberAvatar avatarUrl={right.avatarUrl} name={right.name} size="sm" tone="warn" />
                              </div>
                            </div>
                            <div className="flex h-1 w-full justify-end overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                              <div
                                className="h-full rounded-full bg-[var(--status-warn)]"
                                style={{
                                  width: `${Math.min(100, (right.value / maxVal) * 100)}%`,
                                }}
                              />
                            </div>
                          </>
                        ) : (
                          <span className="block text-right text-[10px] text-[var(--ink-muted)]">
                            暂无
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
