import { Layers, Shield, Sparkles, User, Wand2 } from "lucide-react";
import type { CloudLineup, TeamSnapshot } from "@xyzw/contracts";
import {
  formatFishLabel,
  formatHeroLabel,
  formatWeaponLabel,
  getHeroInfo,
  getLineupType,
  getPearlSkillName,
  getPearlSlotColor,
  resolveHeroDisplayName,
  type HeroFaction,
} from "@xyzw/shared";
import { Badge } from "@/components/ui/Badge";
import { getHeroAvatarUrl } from "@/features/game/constants/heroAvatars";
import { resolveSafeAvatarUrl } from "@/features/tokens/roleResourceCache";
import {
  formatPowerCompact,
  formatPowerDisplay,
} from "@/features/game/rankings";
import type { OpponentHero } from "@/features/game/rankings";

interface FactionVisualStyle {
  readonly surface: string;
  readonly border: string;
  readonly monogram: string;
  readonly slotBg: string;
  readonly tag: string;
}

const FACTION_STYLES: Readonly<Record<HeroFaction, FactionVisualStyle>> = {
  魏国: {
    surface: "bg-sky-500/[0.08] dark:bg-sky-400/[0.12]",
    border: "border-sky-500/25 dark:border-sky-400/30",
    monogram: "text-sky-700 dark:text-sky-300",
    slotBg: "bg-sky-600 dark:bg-sky-500 text-white",
    tag: "魏",
  },
  蜀国: {
    surface: "bg-emerald-500/[0.08] dark:bg-emerald-400/[0.12]",
    border: "border-emerald-500/25 dark:border-emerald-400/30",
    monogram: "text-emerald-700 dark:text-emerald-300",
    slotBg: "bg-emerald-600 dark:bg-emerald-500 text-white",
    tag: "蜀",
  },
  吴国: {
    surface: "bg-rose-500/[0.08] dark:bg-rose-400/[0.12]",
    border: "border-rose-500/25 dark:border-rose-400/30",
    monogram: "text-rose-700 dark:text-rose-300",
    slotBg: "bg-rose-600 dark:bg-rose-500 text-white",
    tag: "吴",
  },
  群雄: {
    surface: "bg-amber-500/[0.09] dark:bg-amber-400/[0.13]",
    border: "border-amber-500/30 dark:border-amber-400/35",
    monogram: "text-amber-700 dark:text-amber-300",
    slotBg: "bg-amber-600 dark:bg-amber-500 text-white",
    tag: "群",
  },
};

const NEUTRAL_HERO_STYLE: FactionVisualStyle = {
  surface: "bg-[var(--surface-fill)]/70",
  border: "border-[var(--border-subtle)]",
  monogram: "text-[var(--ink-secondary)]",
  slotBg: "bg-[var(--ink-secondary)] text-white dark:text-black",
  tag: "将",
};

const PEARL_DOT_CLASS: Readonly<Record<string, string>> = {
  white: "bg-zinc-200 ring-1 ring-zinc-400/70 dark:bg-zinc-300",
  green: "bg-emerald-500",
  blue: "bg-sky-500",
  purple: "bg-violet-500",
  orange: "bg-amber-500",
  red: "bg-rose-500",
};

function getHeroMonogram(name: string): string {
  const clean = name.replace(/\s+/g, "").trim();
  if (!clean) return "?";
  if (clean.length <= 2) return clean;
  if (clean.startsWith("司马") || clean.startsWith("诸葛") || clean.startsWith("公孙") || clean.startsWith("夏侯")) {
    return clean.slice(0, 2);
  }
  return clean.slice(0, 2);
}

function getFactionStyle(heroId: number): FactionVisualStyle {
  const info = getHeroInfo(heroId);
  return info ? FACTION_STYLES[info.faction] : NEUTRAL_HERO_STYLE;
}

function getPearlSlotEntries(slotMap: Record<string, number> | undefined) {
  if (!slotMap) return [];
  return Object.entries(slotMap)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([slot, colorId]) => {
      const color = getPearlSlotColor(colorId);
      return {
        slot,
        colorId,
        color,
        dotClass: color ? PEARL_DOT_CLASS[color.value] : "bg-[var(--ink-muted)]/40",
        label: color ? `${slot}:${color.label}(${color.id})` : `${slot}:${colorId}`,
      };
    });
}

function getFormationPositions(
  heroes: TeamSnapshot["heroes"]
): number[] {
  const usesZeroBase =
    heroes.some((h) => h.position === 0) ||
    !heroes.some((h) => h.position === 5);
  const base = usesZeroBase ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5];
  const extras = heroes
    .map((h) => h.position)
    .filter((pos) => !base.includes(pos))
    .sort((a, b) => a - b);
  return [...base, ...extras];
}

export interface TeamFormationGridProps {
  snapshot: TeamSnapshot;
  compact?: boolean;
}

/**
 * 5-column hero formation grid + companion strip (toy, archetype, club tech)
 * built natively with Tailwind CSS v4 and XYZW semantic tokens (Light & Dark).
 */
export function TeamFormationGrid({
  snapshot,
  compact = false,
}: TeamFormationGridProps) {
  const heroByPosition = new Map(snapshot.heroes.map((h) => [h.position, h]));
  const positions = getFormationPositions(snapshot.heroes);
  const lineupType =
    snapshot.heroes.length > 0 ? getLineupType(snapshot.heroes) : "其他";
  const clubTechCount = snapshot.clubTech
    ? Object.keys(snapshot.clubTech).length
    : 0;
  const equipCount = snapshot.heroes.filter(
    (h) => h.equip && Object.keys(h.equip).length > 0
  ).length;
  const enchantCount = snapshot.heroes.filter(
    (h) => h.enchant && Object.keys(h.enchant).length > 0
  ).length;

  return (
    <div className="min-w-0 max-w-full space-y-2.5">
      {/* 5 Hero Formation Cards — 1:1 Monster lineup-formation */}
      <div
        aria-label="武将阵容"
        className="grid min-w-0 grid-cols-5 items-start gap-[6px]"
      >
        {positions.map((pos, index) => {
          const displaySlotNumber =
            positions[0] === 0 ? pos + 1 : pos > 0 ? pos : index + 1;
          const hero = heroByPosition.get(pos);
          if (!hero) {
            return (
              <div
                key={`empty-${pos}`}
                className="grid min-w-0 gap-[5px] text-center"
              >
                <div className="relative grid aspect-square w-full place-items-center overflow-hidden rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-canvas)]">
                  <span className="absolute top-0 left-0 rounded-br-[5px] bg-[var(--accent-primary)] px-[4px] py-[1px] text-[9px] leading-[14px] text-white tabular-nums">
                    {displaySlotNumber}号
                  </span>
                  <User
                    aria-hidden="true"
                    className="h-5 w-5 text-[var(--ink-muted)]"
                  />
                </div>
                <span className="w-full truncate text-[12px] font-semibold leading-[16px] text-[var(--ink-muted)]">
                  空位
                </span>
              </div>
            );
          }

          const info = getHeroInfo(hero.heroId);
          const style = getFactionStyle(hero.heroId);
          const displayName = info?.name ?? `武将 #${hero.heroId}`;
          const avatarUrl = getHeroAvatarUrl(hero.heroId);
          const fishName = hero.fish
            ? formatFishLabel(hero.fish, { includeId: false })
            : null;
          const pearlSkillName =
            hero.pearls?.skillId !== undefined
              ? getPearlSkillName(hero.pearls.skillId)
              : null;
          const slotDots = getPearlSlotEntries(hero.pearls?.slotMap);

          return (
            <div
              key={`${pos}-${hero.heroId}`}
              className="grid min-w-0 gap-[5px] text-center"
            >
              <div
                title={formatHeroLabel(hero.heroId)}
                className="relative grid aspect-square w-full place-items-center overflow-hidden rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-tinted)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-canvas)]"
              >
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={displayName}
                    loading="lazy"
                    className="h-full w-full object-contain p-[4px]"
                  />
                ) : (
                  <span
                    className={`select-none tracking-tight font-bold ${
                      compact ? "text-[13px] sm:text-[15px]" : "text-[14px] sm:text-[16px]"
                    } ${style.monogram}`}
                  >
                    {getHeroMonogram(displayName)}
                  </span>
                )}
                <span className="absolute top-0 left-0 rounded-br-[5px] bg-[var(--accent-primary)] px-[4px] py-[1px] text-[9px] leading-[14px] text-white tabular-nums">
                  {displaySlotNumber}号
                </span>
                <span className="absolute inset-x-0 bottom-0 bg-[rgba(22,47,35,0.78)] px-[2px] py-[1px] font-mono text-[9.5px] leading-[14px] text-white tabular-nums">
                  #{hero.heroId}
                </span>
              </div>

              <div className="w-full min-w-0 space-y-0.5">
                <div
                  className="truncate text-[12px] font-semibold leading-[16px] text-[var(--ink-primary)] dark:text-[var(--ink-primary)]"
                  title={formatHeroLabel(hero.heroId)}
                >
                  {displayName}
                </div>

                {(fishName || hero.pearls) && (
                  <div className="space-y-0.5 text-[11px] leading-[15px] text-[var(--ink-muted)] dark:text-[var(--ink-muted)]">
                    <div
                      className="truncate"
                      title={
                        [
                          hero.fish ? formatFishLabel(hero.fish) : null,
                          hero.pearls
                            ? `鱼珠 #${hero.pearls.id}${
                                hero.pearls.skillId !== undefined
                                  ? ` · ${pearlSkillName ?? hero.pearls.skillId}`
                                  : ""
                              }`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || undefined
                      }
                    >
                      {[
                        fishName,
                        hero.pearls
                          ? (pearlSkillName ?? `珠#${hero.pearls.id}`)
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    {slotDots.length > 0 && (
                      <div className="flex flex-wrap items-center justify-center gap-0.5">
                        <span
                          className="inline-flex items-center gap-0.5"
                          aria-label={`鱼珠洗练 ${slotDots.map((d) => d.label).join(" ")}`}
                        >
                          {slotDots.map((dot) => (
                            <span
                              key={dot.slot}
                              title={dot.label}
                              className={`inline-block h-1.5 w-1.5 rounded-full ${dot.dotClass}`}
                            />
                          ))}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Companion Strip: 1:1 Monster lineup-formation__companions */}
      <div className="grid min-w-0 grid-cols-2 gap-[8px]">
        <div className="flex min-w-0 items-center gap-[7px] rounded-[12px] bg-[var(--surface-canvas)] p-[8px] dark:bg-[var(--surface-canvas)]/80">
          <div className="grid h-[34px] w-[30px] shrink-0 place-items-center text-[var(--accent-primary)]">
            <Wand2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="grid min-w-0 flex-1 gap-[2px] text-[11px] leading-[15px] text-[var(--ink-secondary)] dark:text-[var(--ink-primary)]">
            <span className="text-[10px] text-[var(--ink-muted)]">主公玩具</span>
            <strong className="truncate font-semibold">
              {snapshot.toyId !== undefined
                ? formatWeaponLabel(snapshot.toyId)
                : "未记录"}
            </strong>
          </div>
        </div>

        <div className="flex min-w-0 items-center gap-[7px] rounded-[12px] bg-[var(--surface-canvas)] p-[8px] dark:bg-[var(--surface-canvas)]/80">
          <div className="grid h-[34px] w-[30px] shrink-0 place-items-center text-[var(--accent-primary)]">
            {lineupType !== "其他" ? (
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Layers className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div className="grid min-w-0 flex-1 gap-[2px] text-[11px] leading-[15px] text-[var(--ink-secondary)] dark:text-[var(--ink-primary)]">
            <span className="text-[10px] text-[var(--ink-muted)]">流派与养成</span>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <strong className="font-semibold">
                {lineupType !== "其他" ? `${lineupType}队` : "常规阵容"}
              </strong>
              {clubTechCount > 0 && (
                <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                  科技 {clubTechCount}
                </span>
              )}
              {equipCount > 0 && (
                <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                  装备 {equipCount}
                </span>
              )}
              {enchantCount > 0 && (
                <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                  赐福 {enchantCount}
                </span>
              )}
              {clubTechCount === 0 && equipCount === 0 && enchantCount === 0 && (
                <span className="text-[10px] text-[var(--ink-muted)]">仅站位快照</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Compact 5-column slot preview for manual draft lineups that have no game snapshot.
 */
export function DraftSlotsGrid({
  slots,
}: {
  slots: CloudLineup["slots"];
}) {
  if (slots.length === 0) {
    return (
      <div className="rounded-[10px] border border-dashed border-[var(--border-subtle)] px-3 py-2 text-[11px] text-[var(--ink-muted)]">
        未填写手工槽位记录
      </div>
    );
  }
  return (
    <div className="grid min-w-0 grid-cols-2 gap-1.5 sm:grid-cols-5">
      {slots.map((slot) => {
        const numericId = /^\d+$/.test(slot.heroName.trim())
          ? Number(slot.heroName.trim())
          : null;
        const resolvedName =
          numericId !== null
            ? resolveHeroDisplayName(numericId, slot.heroName)
            : slot.heroName;
        return (
          <div
            key={`${slot.slot}-${slot.heroName}`}
            className="min-w-0 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)]/70 px-2.5 py-1.5 text-center"
          >
            <div className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
              #{slot.slot} · {slot.roleTag}
            </div>
            <div className="mt-0.5 truncate text-[12px] font-semibold text-[var(--ink-primary)]">
              {resolvedName}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface OpponentFormationBoardProps {
  targetId: number;
  verified: boolean;
  heroes: readonly OpponentHero[];
  compact?: boolean;
}

/**
 * Tactical Front/Back lane formation board for opponent lookups (slot 1–2 Front, 3–5 Back).
 */
export function OpponentFormationBoard({
  targetId,
  verified,
  heroes,
  compact = false,
}: OpponentFormationBoardProps) {
  const lineupType = heroes.length > 0 ? getLineupType(heroes) : "其他";
  const frontHeroes = heroes
    .filter((h) => h.slot === 1 || h.slot === 2)
    .sort((a, b) => a.slot - b.slot);
  const backHeroes = heroes
    .filter((h) => h.slot >= 3 && h.slot <= 5)
    .sort((a, b) => a.slot - b.slot);
  const extraHeroes = heroes
    .filter((h) => h.slot < 1 || h.slot > 5)
    .sort((a, b) => a.slot - b.slot);

  const renderHeroTile = (hero: OpponentHero) => {
    const style = getFactionStyle(hero.heroId);
    const displayName = resolveHeroDisplayName(hero.heroId, hero.name);
    const shortName = resolveHeroDisplayName(hero.heroId, hero.name, {
      includeId: false,
    });
    const avatarUrl = getHeroAvatarUrl(hero.heroId);
    return (
      <div
        key={`${hero.slot}-${hero.heroId}`}
        title={displayName}
        className="flex min-w-0 flex-col items-center gap-1 rounded-[10px] border border-[var(--status-danger)]/30 bg-white/95 px-2 py-2 text-center shadow-[0_1px_3px_rgba(220,91,102,0.06)] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]"
      >
        <span className="max-w-full truncate text-[11px] font-bold text-[var(--ink-secondary)] dark:text-[var(--ink-primary)]">
          {shortName}
        </span>
        <div
          className={`relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border ${
            avatarUrl
              ? "border-[var(--border-subtle)] bg-[var(--surface-tinted)] dark:border-[var(--border-subtle)]"
              : `${style.surface} ${style.border}`
          }`}
        >
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={shortName}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <span className={`text-[13px] font-bold ${style.monogram}`}>
              {getHeroMonogram(shortName)}
            </span>
          )}
          <span className="absolute right-0.5 bottom-0.5 rounded-full bg-[var(--status-danger)] px-1 py-0 font-mono text-[8px] font-bold leading-[12px] text-white tabular-nums">
            {hero.slot}号
          </span>
        </div>
        <div className="font-mono text-[10px] leading-tight text-[var(--ink-secondary)] tabular-nums dark:text-[var(--ink-muted)]">
          {hero.level !== undefined ? `Lv.${hero.level}` : `ID ${hero.heroId}`}
        </div>
      </div>
    );
  };

  return (
    <div className="min-w-0 max-w-full space-y-2.5 rounded-[14px] border border-[var(--border-strong)] bg-[var(--surface-tinted)] p-3 text-[12px] dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[11px] border border-[var(--status-danger)]/30 bg-gradient-to-b from-[var(--status-danger-soft)] to-white px-3 py-2 dark:border-[var(--status-danger)]/30 dark:bg-[var(--status-danger-soft)]/25">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--status-danger)] text-[10px] font-bold text-white">
            敌
          </span>
          <span className="font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
            对手 ID{" "}
            <code className="font-mono tabular-nums">{targetId}</code> 出战阵容
          </span>
          {lineupType !== "其他" && (
            <span className="rounded-full bg-[var(--status-danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-danger)] dark:bg-[var(--status-danger-soft)] dark:text-[var(--status-danger)]">
              流派：{lineupType}
            </span>
          )}
        </div>
        {verified ? (
          <Badge tone="ok" className="font-mono text-[10px]">
            已核实目标 ID {targetId}
          </Badge>
        ) : (
          <Badge tone="warn" className="font-mono text-[10px]">
            未核实目标身份
          </Badge>
        )}
      </div>

      {heroes.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-[var(--border-strong)] px-3 py-4 text-center text-[11px] text-[var(--ink-muted)] dark:border-[var(--border-subtle)]">
          对手 ID {targetId} 暂无出战武将
        </div>
      ) : (
        <div
          className={`grid min-w-0 gap-2.5 rounded-[12px] bg-gradient-to-r from-[rgba(220,91,102,0.08)] to-[rgba(220,91,102,0.03)] p-2.5 ${
            compact ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 sm:grid-cols-2"
          }`}
        >
          {/* Front row (slots 1–2) */}
          <div className="min-w-0 space-y-1.5">
            <div className="text-center text-[10px] font-semibold text-[var(--ink-muted)]">
              前排（1–2 号位）
            </div>
            {frontHeroes.length === 0 ? (
              <div className="rounded-[9px] border border-dashed border-[var(--status-danger)]/30 py-4 text-center text-[11px] text-[var(--ink-muted)]">
                暂无前排武将
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {frontHeroes.map(renderHeroTile)}
              </div>
            )}
          </div>

          {/* Back row (slots 3–5) */}
          <div className="min-w-0 space-y-1.5">
            <div className="text-center text-[10px] font-semibold text-[var(--ink-muted)]">
              后排（3–5 号位）
            </div>
            {backHeroes.length === 0 ? (
              <div className="rounded-[9px] border border-dashed border-[var(--status-danger)]/30 py-4 text-center text-[11px] text-[var(--ink-muted)]">
                暂无后排武将
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {backHeroes.map(renderHeroTile)}
              </div>
            )}
          </div>

          {extraHeroes.length > 0 && (
            <div className="grid min-w-0 grid-cols-3 gap-1.5 sm:col-span-2">
              {extraHeroes.map(renderHeroTile)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 5-column hero portrait grid for unordered hero ID lists (e.g. Salt War real-time lineup).
 * Explicitly avoids fabricating front/back lanes when slot positions are unknown.
 */
export function UnorderedHeroGrid({
  heroIds,
}: {
  heroIds: readonly number[];
}) {
  const lineupType = heroIds.length > 0 ? getLineupType(heroIds) : "其他";
  return (
    <div className="min-w-0 max-w-full space-y-2">
      {lineupType !== "其他" && (
        <div className="flex items-center gap-1.5">
          <Badge tone="neutral" className="text-[11px]">
            <Shield className="h-3 w-3" aria-hidden="true" />
            流派：{lineupType}
          </Badge>
        </div>
      )}
      <div className="grid min-w-0 grid-cols-5 gap-1.5 sm:gap-2">
        {heroIds.map((heroId) => {
          const info = getHeroInfo(heroId);
          const style = getFactionStyle(heroId);
          const shortName = info?.name ?? `武将 #${heroId}`;
          const avatarUrl = getHeroAvatarUrl(heroId);
          return (
            <div
              key={heroId}
              title={formatHeroLabel(heroId)}
              className="flex min-w-0 flex-col items-center gap-1 text-center"
            >
              <div
                className={`relative flex aspect-square w-full flex-col items-center justify-center overflow-hidden rounded-[11px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] ${
                  avatarUrl ? "" : `${style.surface} ${style.border}`
                }`}
              >
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={shortName}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className={`text-[13px] font-bold sm:text-[15px] ${style.monogram}`}>
                    {getHeroMonogram(shortName)}
                  </span>
                )}
                <span className="absolute inset-x-0 bottom-0 bg-[var(--ink-primary)]/78 px-1 py-0.5 font-mono text-[9px] font-medium leading-[12px] text-white/95 tabular-nums">
                  #{heroId}
                </span>
              </div>
              <span className="w-full truncate text-[11px] font-semibold leading-[15px] text-[var(--ink-primary)]">
                {shortName}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface SparringFormationHero {
  slot: number;
  heroId: number;
  name?: string | null;
  level?: number;
}

/**
 * 1:1 Monster 5v5 Sparring Formation Arena (Left Emerald Self vs Right Crimson Opponent,
 * with mirrored Back 3 / Front 2 lanes and centered vertical 对/阵 badge).
 */
export function SparringFormationArena({
  selfHeroes,
  opponentHeroes,
}: {
  selfHeroes: readonly SparringFormationHero[];
  opponentHeroes: readonly SparringFormationHero[];
}) {
  const splitLanes = (heroes: readonly SparringFormationHero[]) => {
    const front = heroes.filter((h) => h.slot === 1 || h.slot === 2);
    const back = heroes.filter((h) => h.slot >= 3 && h.slot <= 5);
    return { front, back };
  };

  const selfLanes = splitLanes(selfHeroes);
  const oppLanes = splitLanes(opponentHeroes);

  const renderCard = (
    hero: SparringFormationHero,
    side: "self" | "opponent"
  ) => {
    const style = getFactionStyle(hero.heroId);
    const shortName = resolveHeroDisplayName(hero.heroId, hero.name ?? undefined, {
      includeId: false,
    });
    const avatarUrl = getHeroAvatarUrl(hero.heroId);
    const isSelf = side === "self";

    return (
      <div
        key={`${side}-${hero.slot}-${hero.heroId}`}
        title={formatHeroLabel(hero.heroId)}
        className="flex min-w-0 flex-col items-center gap-0.5 text-center"
      >
        <span className="max-w-full truncate text-[10px] font-bold text-[var(--ink-secondary)] dark:text-[var(--ink-primary)]">
          {shortName}
        </span>
        <div
          className={`relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border bg-white dark:bg-[var(--surface-panel)] ${
            avatarUrl
              ? isSelf
                ? "border-[var(--border-strong)] dark:border-[var(--accent-primary)]/40"
                : "border-[var(--status-danger)]/30 dark:border-[var(--status-danger)]/40"
              : `${style.surface} ${style.border}`
          }`}
        >
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={shortName}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <span className={`text-[12px] font-bold ${style.monogram}`}>
              {getHeroMonogram(shortName)}
            </span>
          )}
          <span
            className={`absolute right-0.5 bottom-0.5 rounded-full px-1 py-0 font-mono text-[8px] font-bold leading-[12px] text-white tabular-nums ${
              isSelf ? "bg-[var(--accent-primary)]" : "bg-[var(--status-danger)]"
            }`}
          >
            {hero.slot}号
          </span>
        </div>
        {hero.level !== undefined && (
          <span className="font-mono text-[9px] leading-tight text-[var(--ink-secondary)] tabular-nums dark:text-[var(--ink-muted)]">
            Lv.{hero.level}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="relative grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_22px_minmax(0,1fr)] items-stretch">
      {/* Left: Self Emerald Arena (Back 3 | Front 2) */}
      <div className="grid grid-cols-2 gap-2 rounded-[12px] bg-gradient-to-r from-[rgba(44,154,115,0.03)] to-[rgba(44,154,115,0.10)] p-2.5 dark:bg-[var(--accent-primary-soft)]/20">
        {selfHeroes.length === 0 ? (
          <div className="col-span-2 flex min-h-[120px] items-center justify-center text-[11px] text-[var(--ink-secondary)] dark:text-[var(--ink-muted)]">
            尚未取得己方实时阵容
          </div>
        ) : (
          <>
            <div className="flex flex-col items-center justify-center gap-2">
              <span className="text-[10px] font-semibold text-[var(--ink-secondary)]">后排</span>
              <div className="flex flex-col items-center gap-2">
                {selfLanes.back.map((h) => renderCard(h, "self"))}
              </div>
            </div>
            <div className="flex flex-col items-center justify-center gap-2">
              <span className="text-[10px] font-semibold text-[var(--ink-secondary)]">前排</span>
              <div className="flex flex-col items-center gap-2">
                {selfLanes.front.map((h) => renderCard(h, "self"))}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Center vertical 对/阵 Pill */}
      <div className="hidden sm:flex items-center justify-center">
        <div className="flex flex-col items-center gap-0.5 rounded-full bg-[var(--ink-muted)] px-1 py-2 text-[10px] font-bold leading-none text-white shadow-xs">
          <span>对</span>
          <span>阵</span>
        </div>
      </div>

      {/* Right: Opponent Crimson Arena (Front 2 | Back 3) */}
      <div className="grid grid-cols-2 gap-2 rounded-[12px] bg-gradient-to-r from-[rgba(220,91,102,0.10)] to-[rgba(220,91,102,0.03)] p-2.5 dark:bg-[var(--status-danger-soft)]/20">
        {opponentHeroes.length === 0 ? (
          <div className="col-span-2 flex min-h-[120px] items-center justify-center text-[11px] text-[var(--ink-muted)] dark:text-[var(--ink-muted)]">
            点击「查询对手」查看敌方阵容
          </div>
        ) : (
          <>
            <div className="flex flex-col items-center justify-center gap-2">
              <span className="text-[10px] font-semibold text-[var(--ink-muted)]">前排</span>
              <div className="flex flex-col items-center gap-2">
                {oppLanes.front.map((h) => renderCard(h, "opponent"))}
              </div>
            </div>
            <div className="flex flex-col items-center justify-center gap-2">
              <span className="text-[10px] font-semibold text-[var(--ink-muted)]">后排</span>
              <div className="flex flex-col items-center gap-2">
                {oppLanes.back.map((h) => renderCard(h, "opponent"))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Pre-duel Unified Monster Sparring Card (Screenshot 1):
 * Top Self (Emerald) VS Opponent (Crimson) header + 5v5 Formation Arena inside one card.
 */
export function SparringPreviewArenaCard({
  selfRole,
  opponent,
  selfHeroes,
  opponentHeroes,
  opponentVerified,
}: {
  selfRole: {
    name: string;
    server?: string | null;
    gameRoleId?: string | null;
    avatarUrl?: string | null;
    power?: string | number | null;
  };
  opponent: {
    targetId: number;
    name?: string | null;
    server?: string | null;
    avatarUrl?: string | null;
    power?: string | number | null;
  };
  selfHeroes: readonly SparringFormationHero[];
  opponentHeroes: readonly SparringFormationHero[];
  opponentVerified: boolean;
}) {
  const selfSafeAvatar = resolveSafeAvatarUrl(selfRole.avatarUrl);
  const oppSafeAvatar = resolveSafeAvatarUrl(opponent.avatarUrl);
  const oppLineupType =
    opponentHeroes.length > 0
      ? getLineupType(opponentHeroes.map((h) => h.heroId))
      : "其他";
  const selfLineupType =
    selfHeroes.length > 0
      ? getLineupType(selfHeroes.map((h) => h.heroId))
      : "其他";
  const oppName = opponent.name ?? `对手 ${opponent.targetId}`;

  return (
    <div className="min-w-0 max-w-full space-y-2.5 rounded-[14px] border border-[var(--border-strong)] bg-white p-3 dark:border-[var(--border-subtle)] dark:bg-[var(--surface-panel)]">
      <div className="grid grid-cols-1 items-stretch gap-2 sm:grid-cols-[minmax(0,1fr)_34px_minmax(0,1fr)]">
        {/* Self Side */}
        <div className="min-w-0 rounded-[12px] border border-[var(--border-strong)] bg-gradient-to-b from-[var(--accent-primary-soft)] to-white p-3 space-y-2 dark:border-[var(--accent-primary)]/30 dark:bg-[var(--accent-primary-soft)]/30">
          <div className="flex items-center gap-2.5">
            {selfSafeAvatar ? (
              <img
                src={selfSafeAvatar}
                alt={selfRole.name}
                className="h-9 w-9 shrink-0 rounded-full border border-[var(--border-strong)] object-cover"
              />
            ) : (
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[13px] font-bold text-white">
                {selfRole.name.slice(0, 1)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-[10px] font-bold text-[var(--accent-primary)] dark:text-[var(--accent-primary)]">
                己方{selfLineupType !== "其他" ? ` · ${selfLineupType}` : ""}
              </div>
              <div className="truncate text-[14px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
                {selfRole.name}
              </div>
              <div className="truncate font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                {selfRole.server ?? "未知区服"}
                {selfRole.gameRoleId ? ` · ID ${selfRole.gameRoleId}` : ""}
              </div>
            </div>
          </div>
          {selfRole.power !== undefined && selfRole.power !== null && (
            <div
              className="border-t border-[var(--border-strong)] pt-1.5 text-[11px] dark:border-[var(--border-subtle)]"
              title={formatPowerDisplay(String(selfRole.power))}
            >
              <span className="text-[var(--ink-secondary)]">战力 </span>
              <span className="font-mono font-bold text-[var(--accent-primary)] tabular-nums dark:text-[var(--accent-primary)]">
                {formatPowerCompact(selfRole.power)}
              </span>
            </div>
          )}
        </div>

        {/* Center VS */}
        <div className="flex items-center justify-center">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[var(--status-warn)] to-[var(--status-danger)] font-mono text-[11px] font-black text-white shadow-[0_4px_10px_rgba(216,79,97,0.28)] ring-2 ring-white dark:ring-[var(--surface-panel)]">
            VS
          </span>
        </div>

        {/* Opponent Side */}
        <div className="min-w-0 rounded-[12px] border border-[var(--status-danger)]/30 bg-gradient-to-b from-[var(--status-danger-soft)] to-white p-3 space-y-2 dark:border-[var(--status-danger)]/30 dark:bg-[var(--status-danger-soft)]/30">
          <div className="flex items-center justify-end gap-2.5 text-right">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[10px] font-bold text-[var(--status-danger)] dark:text-[var(--status-danger)]">
                敌方{oppLineupType !== "其他" ? ` · ${oppLineupType}` : ""}
              </div>
              <div className="truncate text-[14px] font-bold text-[var(--ink-primary)] dark:text-[var(--ink-primary)]">
                {oppName}
              </div>
              <div className="truncate font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                {opponent.server ? `${opponent.server} · ` : ""}ID{" "}
                {opponent.targetId}
              </div>
            </div>
            {oppSafeAvatar ? (
              <img
                src={oppSafeAvatar}
                alt={oppName}
                className="h-9 w-9 shrink-0 rounded-full border border-[var(--status-danger)]/30 object-cover"
              />
            ) : (
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--status-danger)] text-[13px] font-bold text-white">
                {oppName.slice(0, 1)}
              </span>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-[var(--status-danger)]/30 pt-1.5 text-[11px] dark:border-[var(--border-subtle)]">
            {opponent.power !== undefined && opponent.power !== null ? (
              <span title={formatPowerDisplay(String(opponent.power))}>
                <span className="text-[var(--ink-muted)]">战力 </span>
                <span className="font-mono font-bold text-[var(--status-danger)] tabular-nums dark:text-[var(--status-danger)]">
                  {formatPowerCompact(opponent.power)}
                </span>
              </span>
            ) : (
              <span />
            )}
            <Badge tone={opponentVerified ? "ok" : "warn"} className="text-[10px]">
              {opponentVerified ? "已核实" : "未核实目标身份"}
            </Badge>
          </div>
        </div>
      </div>

      <SparringFormationArena
        selfHeroes={selfHeroes}
        opponentHeroes={opponentHeroes}
      />
    </div>
  );
}
