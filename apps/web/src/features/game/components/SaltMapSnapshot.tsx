import { useMemo, useState } from "react";
import { ImageDown } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { exportSaltMapPng } from "@/features/game/reportCanvasExport";
import {
  aggregateBuildingsByClub,
  computeSaltMapBounds,
  parseSaltBuildingCoords,
  type SaltBuilding,
  type SaltMapData,
} from "@/features/game/saltMapUtils";
import {
  ALLIANCE_BADGE_CLASS,
  SALT_SCORE_PART_FIELDS,
  formatAllianceHint,
} from "@/features/game/warAnalytics";

export type { SaltMapData };

const CLUB_PALETTE = [
  "#006EE6", // System Blue
  "#FF9500", // System Orange
  "#34C759", // System Green
  "#AF52DE", // System Purple
  "#FF2D55", // System Pink
  "#00B8D9", // System Teal
  "#5856D6", // System Indigo
  "#E5A400", // Amber
] as const;

const NEUTRAL_COLOR = "#8E8E93";

interface SaltMapSnapshotProps {
  saltMap: SaltMapData;
}

export function SaltMapSnapshot({ saltMap }: SaltMapSnapshotProps) {
  const [selectedClubId, setSelectedClubId] = useState<string | null>(null);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(
    null
  );

  const sortedClubs = useMemo(
    () => [...saltMap.clubs].sort((a, b) => b.score - a.score),
    [saltMap.clubs]
  );

  const clubColorMap = useMemo(() => {
    const map = new Map<string, string>();
    sortedClubs.forEach((club, idx) => {
      map.set(club.id, CLUB_PALETTE[idx % CLUB_PALETTE.length]!);
    });
    return map;
  }, [sortedClubs]);

  const clubNameMap = useMemo(
    () => new Map(saltMap.clubs.map((c) => [c.id, c.name])),
    [saltMap.clubs]
  );

  const buildingStatsByClub = useMemo(
    () => aggregateBuildingsByClub(saltMap.buildings),
    [saltMap.buildings]
  );

  const positionedBuildings = useMemo(() => {
    return saltMap.buildings.map((b) => ({
      ...b,
      ...parseSaltBuildingCoords(b.id),
    }));
  }, [saltMap.buildings]);

  const bounds = useMemo(
    () => computeSaltMapBounds(positionedBuildings),
    [positionedBuildings]
  );

  const selectedBuilding: SaltBuilding | null = useMemo(() => {
    if (!selectedBuildingId) return null;
    return saltMap.buildings.find((b) => b.id === selectedBuildingId) ?? null;
  }, [saltMap.buildings, selectedBuildingId]);

  const visibleBuildings = useMemo(() => {
    if (!selectedClubId) return positionedBuildings;
    return positionedBuildings.filter((b) => b.clubId === selectedClubId);
  }, [positionedBuildings, selectedClubId]);

  const svgWidth = 640;
  const svgHeight = 360;
  const mapX = (x: number) =>
    ((x - bounds.minX) / bounds.width) * (svgWidth - 40) + 20;
  const mapY = (y: number) =>
    ((y - bounds.minY) / bounds.height) * (svgHeight - 40) + 20;

  return (
    <div className="space-y-4">
      {/* Club Scoreboard & Filter */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <span className="font-semibold text-[var(--ink-primary)]">
            参战军团统计（点击军团筛选地图建筑）
          </span>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              {saltMap.clubs.length} 军团 · {saltMap.buildings.length} 座建筑
            </span>
            {selectedClubId && (
              <button
                type="button"
                onClick={() => setSelectedClubId(null)}
                className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                显示全部
              </button>
            )}
          </div>
        </div>

        {sortedClubs.length === 0 ? (
          <div className="rounded-[12px] bg-[var(--surface-fill)]/45 p-3 text-center text-[12px] text-[var(--ink-muted)]">
            暂无军团聚合统计
          </div>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {sortedClubs.map((club) => {
              const color = clubColorMap.get(club.id) ?? NEUTRAL_COLOR;
              const stats = buildingStatsByClub.get(club.id);
              const active = selectedClubId === club.id;
              const allianceMeta = club.alliance
                ? formatAllianceHint(club.alliance)
                : null;
              return (
                <button
                  key={club.id}
                  type="button"
                  onClick={() =>
                    setSelectedClubId((prev) =>
                      prev === club.id ? null : club.id
                    )
                  }
                  className={`min-w-0 rounded-[12px] border p-3 text-left transition-colors cursor-pointer ${
                    active
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/35"
                      : "border-[var(--border-subtle)] bg-[var(--surface-fill)]/35 hover:bg-[var(--surface-fill)]/55"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      <span className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                        {club.name}
                      </span>
                    </div>
                    <Badge
                      tone="accent"
                      className="shrink-0 font-mono tabular-nums"
                    >
                      {club.score.toLocaleString()} 分
                    </Badge>
                  </div>
                  {allianceMeta && (
                    <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1">
                      <Badge
                        tone={allianceMeta.tone}
                        className={ALLIANCE_BADGE_CLASS}
                      >
                        {allianceMeta.label}
                      </Badge>
                      <span className="shrink-0 font-mono text-[10px] text-[var(--ink-muted)]">
                        ID {club.id}
                      </span>
                    </div>
                  )}
                  <div className="mt-2 grid grid-cols-4 gap-1 font-mono text-[10px] text-[var(--ink-secondary)] tabular-nums">
                    <div>击杀 {club.kills}</div>
                    <div>在线 {club.online}/{club.participants}</div>
                    <div>复活 {club.revives}</div>
                    <div>建筑 {stats?.count ?? 0}</div>
                  </div>
                  <div className="mt-2 border-t border-[var(--border-subtle)]/70 pt-1.5">
                    {club.scoreParts ? (
                      <div className="flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[10px] text-[var(--ink-secondary)] tabular-nums">
                        {SALT_SCORE_PART_FIELDS.map((part) => (
                          <span key={part.key}>
                            {part.label} {club.scoreParts![part.key]}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[10px] text-[var(--ink-muted)]">
                        分项积分：未知
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Coordinate SVG Map Snapshot */}
      <div className="overflow-hidden rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3.5 py-2 text-[12px]">
          <span className="font-semibold text-[var(--ink-primary)]">
            战场建筑坐标快照
          </span>
          <div className="flex items-center gap-2">
            <span className="hidden text-[11px] text-[var(--ink-muted)] sm:inline">
              点击任意建筑节点查看坐标、归属、积分与耐久
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={positionedBuildings.length === 0}
              onClick={() => exportSaltMapPng(saltMap)}
            >
              <ImageDown className="h-3.5 w-3.5" />
              导出高清地图
            </Button>
          </div>
        </div>

        {positionedBuildings.length === 0 ? (
          <div className="p-8 text-center text-[12px] text-[var(--ink-muted)]">
            当前快照无建筑坐标数据
          </div>
        ) : (
          <div className="p-2">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              role="img"
              aria-label="盐场战场建筑坐标分布图"
              className="h-[260px] w-full rounded-[10px] bg-[var(--surface-panel)] sm:h-[320px]"
            >
              {/* Subtle reference grid */}
              {[0.25, 0.5, 0.75].map((ratio) => (
                <g key={ratio} opacity={0.14}>
                  <line
                    x1={svgWidth * ratio}
                    y1={12}
                    x2={svgWidth * ratio}
                    y2={svgHeight - 12}
                    stroke="currentColor"
                    strokeDasharray="3 4"
                  />
                  <line
                    x1={12}
                    y1={svgHeight * ratio}
                    x2={svgWidth - 12}
                    y2={svgHeight * ratio}
                    stroke="currentColor"
                    strokeDasharray="3 4"
                  />
                </g>
              ))}

              {positionedBuildings.map((b) => {
                const cx = mapX(b.x);
                const cy = mapY(b.y);
                const color = b.clubId
                  ? (clubColorMap.get(b.clubId) ?? NEUTRAL_COLOR)
                  : NEUTRAL_COLOR;
                const dimmed =
                  selectedClubId !== null && b.clubId !== selectedClubId;
                const isSelected = selectedBuildingId === b.id;
                const radius = b.point >= 100 ? 7.5 : b.point >= 30 ? 6 : 4.5;

                return (
                  <g
                    key={b.id}
                    opacity={dimmed ? 0.18 : 0.92}
                    onClick={() => setSelectedBuildingId(b.id)}
                    style={{ cursor: "pointer" }}
                  >
                    {isSelected && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={radius + 4}
                        fill="none"
                        stroke={color}
                        strokeWidth={2}
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={radius}
                      fill={color}
                      stroke="var(--surface-panel)"
                      strokeWidth={1.2}
                    >
                      <title>
                        {`坐标 ${b.id} | 类型 ${b.type} | 积分 ${b.point} | ${
                          b.clubId
                            ? (clubNameMap.get(b.clubId) ?? `军团 ${b.clubId}`)
                            : "中立"
                        }${
                          b.hp !== undefined && b.maxHp !== undefined
                            ? ` | HP ${b.hp}/${b.maxHp}`
                            : ""
                        }`}
                      </title>
                    </circle>
                  </g>
                );
              })}
            </svg>
          </div>
        )}

        {/* Selected building inspector */}
        {selectedBuilding && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3.5 py-2.5 text-[12px]">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent" className="font-mono">
                坐标 {selectedBuilding.id}
              </Badge>
              <span className="font-medium text-[var(--ink-primary)]">
                {selectedBuilding.clubId
                  ? (clubNameMap.get(selectedBuilding.clubId) ??
                    `军团 ${selectedBuilding.clubId}`)
                  : "中立建筑"}
              </span>
              <span className="font-mono text-[11px] text-[var(--ink-secondary)] tabular-nums">
                类型 #{selectedBuilding.type} · 积分 {selectedBuilding.point}
                {selectedBuilding.hp !== undefined
                  ? ` · 耐久 ${selectedBuilding.hp}${
                      selectedBuilding.maxHp !== undefined
                        ? ` / ${selectedBuilding.maxHp}`
                        : ""
                    }`
                  : ""}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedBuildingId(null)}
              className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              关闭详情
            </button>
          </div>
        )}
      </div>

      {/* Building compact table (filtered by selected club) */}
      {visibleBuildings.length > 0 && (
        <div className="overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)]">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-fill)]/40 px-3 py-2 text-[12px]">
            <span className="font-semibold text-[var(--ink-primary)]">
              建筑明细列表
              {selectedClubId
                ? ` · ${clubNameMap.get(selectedClubId) ?? selectedClubId}`
                : ""}
            </span>
            <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
              显示前 {Math.min(visibleBuildings.length, 60)} / {visibleBuildings.length} 座
            </span>
          </div>
          <div className="max-h-48 overflow-auto">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead className="sticky top-0 bg-[var(--surface-panel)] text-[11px] text-[var(--ink-muted)]">
                <tr className="border-b border-[var(--border-subtle)]">
                  <th className="px-3 py-1.5 font-medium">坐标</th>
                  <th className="px-3 py-1.5 font-medium">类型</th>
                  <th className="px-3 py-1.5 font-medium">归属军团</th>
                  <th className="px-3 py-1.5 text-right font-medium">积分</th>
                  <th className="px-3 py-1.5 text-right font-medium">耐久</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                {visibleBuildings.slice(0, 60).map((b) => (
                  <tr
                    key={b.id}
                    onClick={() => setSelectedBuildingId(b.id)}
                    className={`cursor-pointer ${
                      selectedBuildingId === b.id
                        ? "bg-[var(--accent-primary-soft)]/35"
                        : "hover:bg-[var(--surface-fill)]/35"
                    }`}
                  >
                    <td className="px-3 py-1.5 text-[var(--ink-primary)]">
                      {b.id}
                    </td>
                    <td className="px-3 py-1.5 text-[var(--ink-secondary)]">
                      #{b.type}
                    </td>
                    <td className="px-3 py-1.5 font-sans text-[var(--ink-primary)]">
                      {b.clubId
                        ? (clubNameMap.get(b.clubId) ?? `军团 ${b.clubId}`)
                        : "中立"}
                    </td>
                    <td className="px-3 py-1.5 text-right font-semibold text-[var(--accent-primary)]">
                      {b.point}
                    </td>
                    <td className="px-3 py-1.5 text-right text-[var(--ink-secondary)]">
                      {b.hp !== undefined
                        ? `${b.hp}${b.maxHp !== undefined ? `/${b.maxHp}` : ""}`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
