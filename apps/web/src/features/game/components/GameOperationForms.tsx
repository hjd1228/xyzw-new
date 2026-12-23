import { useId, useMemo, useState, type FormEvent } from "react";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import {
  GameOperationSchema,
  type GameOperation,
  type GameOperationKind,
  type GameOperationOptions,
} from "@xyzw/contracts";
import {
  formatHeroLabel,
  formatLegionTechLabel,
  formatPearlSkillLabel,
  LEGION_TECH_TYPE_NAME,
  type LegionTechTypeId,
} from "@xyzw/shared";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  EQUIPMENT_PART_LABELS,
  GAME_OPERATION_RISK_META,
  getGameOperationDescriptor,
  HERO_UPGRADE_LEVEL_OPTIONS,
  TOWER_TASK_OPTIONS,
  type CampPoolOperationOption,
  type GameOperationOptionSection,
  type HeroOperationOption,
  type PearlOperationOption,
  type ResearchOperationOption,
} from "@/features/game/gameOperations";
import type { LineupResearchCandidate } from "@/features/game/lineupResearch";

export interface GameOperationFormProps {
  kind: GameOperationKind;
  lineupResearch?: LineupResearchCandidate;
  options: Partial<Record<GameOperationOptionSection, GameOperationOptions>>;
  optionsLoading: GameOperationOptionSection | null;
  previewLoading: boolean;
  disabled?: boolean;
  onLoadOptions: (section: GameOperationOptionSection) => void;
  onDraftChange: (operation: GameOperation | null) => void;
  onRequestPreview: (operation: GameOperation) => void;
}

function parseStrictInt(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < min || n > max) return null;
  return n;
}

function formatHeroOptionLabel(hero: HeroOperationOption): string {
  const parts: string[] = [formatHeroLabel(hero.heroId)];
  if (hero.level !== null) parts.push(`Lv.${hero.level}`);
  if (hero.order !== null) parts.push(`${hero.order}阶`);
  if (hero.star !== null) parts.push(`${hero.star}星`);
  if (hero.bookStar !== null) parts.push(`图鉴${hero.bookStar}星`);
  if (hero.deployed === true) parts.push("在阵");
  else if (hero.deployed === false) parts.push("已下阵");
  if (hero.artifactId !== null && hero.artifactId > 0) {
    parts.push(`鱼灵#${hero.artifactId}`);
  }
  if (hero.pearlId !== null && hero.pearlId > 0) {
    parts.push(`鱼珠#${hero.pearlId}`);
  }
  return parts.join(" · ");
}

function formatPearlOptionLabel(pearl: PearlOperationOption): string {
  const skill =
    pearl.skillId > 0
      ? formatPearlSkillLabel(pearl.skillId)
      : "无技能";
  const bind =
    pearl.artifactId === null
      ? "绑定未知"
      : pearl.artifactId > 0
        ? `绑定鱼灵#${pearl.artifactId}`
        : "未绑定鱼灵";
  return `鱼珠 #${pearl.pearlId} · ${skill} · ${bind}`;
}

function formatCampPoolItemLabel(item: CampPoolOperationOption): string {
  return `第 ${item.index + 1} 格 (index ${item.index}) · type ${item.type} · 物品 #${item.itemId} × ${item.quantity}`;
}

interface LevelRowDraft {
  rowKey: number;
  heroId: string;
  level: string;
}

export function GameOperationForm({
  kind,
  lineupResearch,
  options,
  optionsLoading,
  previewLoading,
  disabled = false,
  onLoadOptions,
  onDraftChange,
  onRequestPreview,
}: GameOperationFormProps) {
  const formId = useId();
  const descriptor = getGameOperationDescriptor(kind);
  const riskMeta = GAME_OPERATION_RISK_META[descriptor.risk];
  const section = lineupResearch ? null : descriptor.optionSection;

  const heroesOpt =
    options.heroes?.section === "heroes" ? options.heroes : null;
  const pearlsOpt =
    options.pearls?.section === "pearls" ? options.pearls : null;
  const researchOpt =
    options.research?.section === "research" ? options.research : null;
  const campOpt = options.camp?.section === "camp" ? options.camp : null;

  const heroItems = heroesOpt?.items ?? [];
  const pearlItems = pearlsOpt?.items ?? [];
  const storedSkills = pearlsOpt?.storedSkills ?? null;
  const researchItems = researchOpt?.items ?? [];
  const campItems = campOpt?.items ?? [];

  // Shared controlled inputs (reset naturally when key={kind} is used by parent)
  const [heroIdText, setHeroIdText] = useState("");
  const [targetHeroIdText, setTargetHeroIdText] = useState("");
  const [upgradeLevels, setUpgradeLevels] = useState<1 | 5 | 10 | 50>(1);
  const [setLevelRows, setSetLevelRows] = useState<LevelRowDraft[]>([
    { rowKey: 1, heroId: "", level: "" },
  ]);
  const [equipPart, setEquipPart] = useState<1 | 2 | 3 | 4>(1);
  const [equipFace, setEquipFace] = useState<0 | 1>(0);
  const [pearlIdText, setPearlIdText] = useState("");
  const [targetPearlIdText, setTargetPearlIdText] = useState("");
  const [skillIdText, setSkillIdText] = useState("");
  const [researchIdText, setResearchIdText] = useState("");
  const [researchMode, setResearchMode] = useState<"one" | "max">("one");
  const [resetTechTypeText, setResetTechTypeText] = useState("");
  const [campIndexText, setCampIndexText] = useState("");
  const [towerEnergyText, setTowerEnergyText] = useState("");
  const [towerTaskId, setTowerTaskId] = useState<1 | 2 | 3>(1);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedSourceHero = useMemo(() => {
    const id = parseStrictInt(heroIdText, 101, 599);
    if (id === null) return null;
    return heroItems.find((h) => h.heroId === id) ?? null;
  }, [heroIdText, heroItems]);

  const selectedEquipEntry = useMemo(() => {
    return (
      selectedSourceHero?.equipment?.find((eq) => eq.part === equipPart) ?? null
    );
  }, [selectedSourceHero, equipPart]);

  // Group research items strictly by the server-returned `type` (never infer from researchId prefix!)
  const researchGroupsByType = useMemo(() => {
    const map = new Map<number, ResearchOperationOption[]>();
    for (const item of researchItems) {
      const bucket = map.get(item.type) ?? [];
      bucket.push(item);
      map.set(item.type, bucket);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [researchItems]);

  const notifyEdited = () => {
    setFormError(null);
    onDraftChange(null);
  };

  const buildOperation = ():
    | { ok: true; operation: GameOperation }
    | { ok: false; error: string } => {
    let candidate: unknown;
    switch (kind) {
      case "book.upgrade":
      case "hero.upgradeOrder":
      case "hero.upgradeStar":
      case "hero.rebirth":
      case "artifact.unload":
      case "crystal.switch": {
        const heroId = parseStrictInt(heroIdText, 101, 599);
        if (heroId === null) {
          return { ok: false, error: "请选择或输入有效的武将编号（101–599）。" };
        }
        if (kind === "hero.rebirth") {
          const found = heroItems.find((h) => h.heroId === heroId);
          if (found?.deployed === true) {
            return {
              ok: false,
              error: "武将重生仅支持已下阵武将，请先选择已下阵武将。",
            };
          }
        }
        candidate = { kind, heroId };
        break;
      }
      case "hero.upgradeLevel": {
        const heroId = parseStrictInt(heroIdText, 101, 599);
        if (heroId === null) {
          return { ok: false, error: "请选择或输入有效的武将编号（101–599）。" };
        }
        candidate = { kind, heroId, levels: upgradeLevels };
        break;
      }
      case "hero.setLevels": {
        const parsedRows: Array<{ heroId: number; level: number }> = [];
        const seen = new Set<number>();
        for (let i = 0; i < setLevelRows.length; i += 1) {
          const row = setLevelRows[i]!;
          const heroId = parseStrictInt(row.heroId, 101, 599);
          const level = parseStrictInt(row.level, 1, 6000);
          if (heroId === null) {
            return {
              ok: false,
              error: `第 ${i + 1} 行武将编号无效（须为 101–599 的整数）。`,
            };
          }
          if (level === null) {
            return {
              ok: false,
              error: `第 ${i + 1} 行目标等级无效（须为 1–6000 的整数）。`,
            };
          }
          if (seen.has(heroId)) {
            return {
              ok: false,
              error: `批量调级不能重复选择同一武将（${formatHeroLabel(heroId)}）。`,
            };
          }
          seen.add(heroId);
          parsedRows.push({ heroId, level });
        }
        if (parsedRows.length < 1 || parsedRows.length > 5) {
          return { ok: false, error: "批量调级需指定 1 至 5 名不同在阵武将。" };
        }
        candidate = { kind, levels: parsedRows };
        break;
      }
      case "hero.exchange": {
        const heroId = parseStrictInt(heroIdText, 101, 599);
        const targetHeroId = parseStrictInt(targetHeroIdText, 101, 599);
        if (heroId === null || targetHeroId === null) {
          return {
            ok: false,
            error: "请选择或输入两名有效的互换武将编号（101–599）。",
          };
        }
        if (heroId === targetHeroId) {
          return { ok: false, error: "互换的两名武将不能相同。" };
        }
        candidate = { kind, heroId, targetHeroId };
        break;
      }
      case "equipment.cancelEnchant": {
        const heroId = parseStrictInt(heroIdText, 101, 599);
        if (heroId === null) {
          return { ok: false, error: "请选择赐福来源武将（101–599）。" };
        }
        candidate = { kind, heroId, part: equipPart, face: equipFace };
        break;
      }
      case "equipment.enchant": {
        const heroId = parseStrictInt(heroIdText, 101, 599);
        const targetHeroId = parseStrictInt(targetHeroIdText, 101, 599);
        if (heroId === null || targetHeroId === null) {
          return {
            ok: false,
            error: "请选择赐福来源武将和目标武将（101–599）。",
          };
        }
        if (heroId === targetHeroId) {
          return { ok: false, error: "赐福来源武将与目标武将不能相同。" };
        }
        candidate = {
          kind,
          heroId,
          targetHeroId,
          part: equipPart,
          face: equipFace,
        };
        break;
      }
      case "equipment.switchQuench": {
        const heroId = parseStrictInt(heroIdText, 101, 599);
        if (heroId === null) {
          return { ok: false, error: "请选择武将编号（101–599）。" };
        }
        candidate = { kind, heroId, part: equipPart };
        break;
      }
      case "pearl.exchangeSkill": {
        const pearlId = parseStrictInt(pearlIdText, 1, Number.MAX_SAFE_INTEGER);
        const targetPearlId = parseStrictInt(
          targetPearlIdText,
          1,
          Number.MAX_SAFE_INTEGER
        );
        if (pearlId === null || targetPearlId === null) {
          return { ok: false, error: "请选择两颗有效的鱼珠编号。" };
        }
        if (pearlId === targetPearlId) {
          return { ok: false, error: "交换技能的两颗鱼珠不能相同。" };
        }
        candidate = { kind, pearlId, targetPearlId };
        break;
      }
      case "pearl.replaceSkill": {
        const pearlId = parseStrictInt(pearlIdText, 1, Number.MAX_SAFE_INTEGER);
        const skillId = parseStrictInt(skillIdText, 1, Number.MAX_SAFE_INTEGER);
        if (pearlId === null) {
          return { ok: false, error: "请选择目标鱼珠编号。" };
        }
        if (skillId === null) {
          return { ok: false, error: "请选择或输入有效的库存技能编号。" };
        }
        candidate = { kind, pearlId, skillId };
        break;
      }
      case "pearl.unloadSkill": {
        const pearlId = parseStrictInt(pearlIdText, 1, Number.MAX_SAFE_INTEGER);
        if (pearlId === null) {
          return { ok: false, error: "请选择目标鱼珠编号。" };
        }
        candidate = { kind, pearlId };
        break;
      }
      case "research.upgrade": {
        if (lineupResearch) {
          candidate = { kind, researchId: lineupResearch.researchId, mode: "one" };
          break;
        }
        const researchId = parseStrictInt(researchIdText, 101, 614);
        if (
          researchId === null ||
          researchId % 100 < 1 ||
          researchId % 100 > 14
        ) {
          return {
            ok: false,
            error: "请选择有效的俱乐部科技节点（101–614，末两位 01–14）。",
          };
        }
        candidate = { kind, researchId, mode: researchMode };
        break;
      }
      case "research.reset": {
        const type = parseStrictInt(resetTechTypeText, 1, 6);
        if (type === null) {
          return {
            ok: false,
            error: "请先加载科技候选并选择服务端返回的科技职业分类（1–6）。",
          };
        }
        candidate = { kind, type };
        break;
      }
      case "camp.replaceReward": {
        const index = parseStrictInt(campIndexText, 0, 9);
        if (index === null) {
          return {
            ok: false,
            error: "请选择要替换的奖池格子（0–9，对应界面第 1–10 格）。",
          };
        }
        candidate = { kind, index };
        break;
      }
      case "tower.buyEnergy": {
        const energy = parseStrictInt(towerEnergyText, 1, 9999);
        if (energy === null) {
          return {
            ok: false,
            error: "请输入要购买的怪异塔体力数量（1–9999 的正整数）。",
          };
        }
        candidate = { kind, energy };
        break;
      }
      case "tower.claimTask":
        candidate = { kind, taskId: towerTaskId };
        break;
      case "tower.claimPrivilege":
      case "merge.auto":
      case "merge.claimCost":
        candidate = { kind };
        break;
    }

    const parsed = GameOperationSchema.safeParse(candidate);
    if (!parsed.success) {
      return {
        ok: false,
        error: "所填操作参数不符合共享契约要求，请检查后再生成预览。",
      };
    }
    return { ok: true, operation: parsed.data };
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const built = buildOperation();
    if (!built.ok) {
      setFormError(built.error);
      return;
    }
    setFormError(null);
    onRequestPreview(built.operation);
  };

  const sectionLabels: Record<GameOperationOptionSection, string> = {
    heroes: "武将与装备候选",
    pearls: "鱼珠与库存技能候选",
    research: "俱乐部科技候选",
    camp: "篝火奖池候选",
  };

  const selectClass =
    "min-h-[40px] w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 text-[13px] text-[var(--ink-primary)] focus:border-[var(--accent-primary)] focus:outline-none";

  // Check if hero.setLevels mixes upgrade and downgrade relative to loaded hero options
  const setLevelDirectionHint = useMemo(() => {
    if (kind !== "hero.setLevels" || heroItems.length === 0) return null;
    let hasUp = false;
    let hasDown = false;
    for (const row of setLevelRows) {
      const id = parseStrictInt(row.heroId, 101, 599);
      const target = parseStrictInt(row.level, 1, 6000);
      if (id === null || target === null) continue;
      const cur = heroItems.find((h) => h.heroId === id)?.level;
      if (typeof cur === "number") {
        if (target > cur) hasUp = true;
        if (target < cur) hasDown = true;
      }
    }
    if (hasUp && hasDown) {
      return "当前列表同时包含升级与降级目标，建议升级与降级分开预览并确认。";
    }
    return null;
  }, [kind, heroItems, setLevelRows]);

  const rebirthHeroes =
    kind === "hero.rebirth"
      ? heroItems.filter((h) => h.deployed !== true)
      : heroItems;

  return (
    <form
      onSubmit={handleSubmit}
      aria-labelledby={`${formId}-title`}
      className="space-y-3.5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h4
              id={`${formId}-title`}
              className="text-[14px] font-semibold text-[var(--ink-primary)]"
            >
              {descriptor.title}
            </h4>
            <Badge tone={riskMeta.badgeTone}>{riskMeta.label}</Badge>
            <span className="font-mono text-[11px] text-[var(--ink-muted)]">
              {kind}
            </span>
          </div>
          <p className="text-[12px] leading-5 text-[var(--ink-secondary)]">
            {descriptor.notice}
          </p>
        </div>

        {section && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={disabled || optionsLoading !== null || previewLoading}
            onClick={() => onLoadOptions(section)}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${optionsLoading === section ? "animate-spin" : ""}`}
            />
            {optionsLoading === section
              ? "读取候选中..."
              : options[section]
                ? `刷新${sectionLabels[section]}`
                : `加载${sectionLabels[section]}`}
          </Button>
        )}
      </div>

      {/* Candidate load status hint */}
      {section && (
        <div className="rounded-[10px] bg-[var(--surface-fill)]/45 px-3 py-2 text-[11px] text-[var(--ink-secondary)]">
          {options[section] ? (
            <span>
              已加载{sectionLabels[section]}（游戏角色 ID{" "}
              <strong className="font-mono text-[var(--ink-primary)]">
                {options[section]!.gameRoleId}
              </strong>
              ，共 {options[section]!.items.length} 条；候选读取不会签发确认号）。
            </span>
          ) : (
            <span>
              点击「加载{sectionLabels[section]}
              」按需联网读取候选对象（不会自动轮询，可能影响当前在线游戏连接），也可核对后直接选择参数预览。
            </span>
          )}
        </div>
      )}

      {/* Specific fields by kind */}
      {(kind === "book.upgrade" ||
        kind === "hero.upgradeLevel" ||
        kind === "hero.upgradeOrder" ||
        kind === "hero.upgradeStar" ||
        kind === "hero.rebirth" ||
        kind === "artifact.unload" ||
        kind === "crystal.switch") && (
        <div className="space-y-3">
          <div className="space-y-1">
            <label
              htmlFor={`${formId}-hero`}
              className="block text-[12px] font-medium text-[var(--ink-primary)]"
            >
              {kind === "hero.rebirth" ? "目标武将（仅限已下阵武将）" : "目标武将"}
            </label>
            {rebirthHeroes.length > 0 ? (
              <select
                id={`${formId}-hero`}
                value={heroIdText}
                onChange={(e) => {
                  setHeroIdText(e.target.value);
                  notifyEdited();
                }}
                className={selectClass}
              >
                <option value="">请选择武将</option>
                {rebirthHeroes.map((h) => (
                  <option key={h.heroId} value={String(h.heroId)}>
                    {formatHeroOptionLabel(h)}
                    {kind === "crystal.switch" && h.crystals
                      ? ` · 水晶双面 [${h.crystals[0]} / ${h.crystals[1]}]`
                      : ""}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                id={`${formId}-hero`}
                inputMode="numeric"
                className="font-mono"
                value={heroIdText}
                onChange={(e) => {
                  setHeroIdText(e.target.value);
                  notifyEdited();
                }}
                placeholder="输入武将编号 101–599，或先点击上方「加载武将与装备候选」"
              />
            )}
          </div>

          {kind === "book.upgrade" && (
            <p className="text-[11px] text-[var(--ink-muted)]">
              每次仅提升 1 级图鉴星级；图鉴积分奖励请另走已有领取入口。
            </p>
          )}
          {kind === "hero.rebirth" && (
            <Alert tone="warn">
              武将重生将把已下阵武将重置至 1 级 0 阶，不承诺返还或自动恢复装备与养成材料。
            </Alert>
          )}
          {kind === "artifact.unload" && (
            <p className="text-[11px] text-[var(--ink-muted)]">
              卸下鱼灵时，配套关联的鱼珠可能一并卸下，请以预览变化为准。
            </p>
          )}
          {kind === "crystal.switch" && (
            <p className="text-[11px] text-[var(--ink-muted)]">
              仅在已解锁的水晶双面间切换，不会购买水晶槽或洗练属性。
            </p>
          )}

          {kind === "hero.upgradeLevel" && (
            <fieldset className="space-y-1.5">
              <legend className="text-[12px] font-medium text-[var(--ink-primary)]">
                升级级数（不自动跨阶）
              </legend>
              <div className="flex flex-wrap gap-2">
                {HERO_UPGRADE_LEVEL_OPTIONS.map((lv) => {
                  const radioId = `${formId}-lv-${lv}`;
                  return (
                    <label
                      key={lv}
                      htmlFor={radioId}
                      className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[10px] border px-3 py-1.5 font-mono text-[12px] transition-colors ${
                        upgradeLevels === lv
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--ink-primary)]"
                      }`}
                    >
                      <input
                        id={radioId}
                        type="radio"
                        name={`${formId}-levels`}
                        checked={upgradeLevels === lv}
                        onChange={() => {
                          setUpgradeLevels(lv);
                          notifyEdited();
                        }}
                        className="accent-[var(--accent-primary)]"
                      />
                      <span>+{lv} 级</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
        </div>
      )}

      {kind === "hero.setLevels" && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--ink-primary)]">
              在阵武将目标等级列表（1–5 名不同武将，目标 1–6000）
            </span>
            {setLevelRows.length < 5 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSetLevelRows((prev) => [
                    ...prev,
                    { rowKey: Date.now() + prev.length, heroId: "", level: "" },
                  ]);
                  notifyEdited();
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                添加武将
              </Button>
            )}
          </div>
          <div className="space-y-2">
            {setLevelRows.map((row, idx) => (
              <div
                key={row.rowKey}
                className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px_auto] sm:items-end"
              >
                <div className="space-y-1">
                  <label
                    htmlFor={`${formId}-row-hero-${row.rowKey}`}
                    className="block text-[11px] text-[var(--ink-secondary)]"
                  >
                    第 {idx + 1} 名武将
                  </label>
                  {heroItems.length > 0 ? (
                    <select
                      id={`${formId}-row-hero-${row.rowKey}`}
                      value={row.heroId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSetLevelRows((prev) =>
                          prev.map((r) =>
                            r.rowKey === row.rowKey ? { ...r, heroId: val } : r
                          )
                        );
                        notifyEdited();
                      }}
                      className={selectClass}
                    >
                      <option value="">选择在阵武将</option>
                      {heroItems
                        .filter((h) => h.deployed !== false)
                        .map((h) => (
                          <option key={h.heroId} value={String(h.heroId)}>
                            {formatHeroOptionLabel(h)}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <Input
                      id={`${formId}-row-hero-${row.rowKey}`}
                      inputMode="numeric"
                      className="font-mono"
                      placeholder="武将 ID (101–599)"
                      value={row.heroId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSetLevelRows((prev) =>
                          prev.map((r) =>
                            r.rowKey === row.rowKey ? { ...r, heroId: val } : r
                          )
                        );
                        notifyEdited();
                      }}
                    />
                  )}
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor={`${formId}-row-lv-${row.rowKey}`}
                    className="block text-[11px] text-[var(--ink-secondary)]"
                  >
                    目标等级 (1–6000)
                  </label>
                  <Input
                    id={`${formId}-row-lv-${row.rowKey}`}
                    inputMode="numeric"
                    className="font-mono"
                    placeholder="例如 4000"
                    value={row.level}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSetLevelRows((prev) =>
                        prev.map((r) =>
                          r.rowKey === row.rowKey ? { ...r, level: val } : r
                        )
                      );
                      notifyEdited();
                    }}
                  />
                </div>
                {setLevelRows.length > 1 && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`移除第 ${idx + 1} 行武将`}
                    onClick={() => {
                      setSetLevelRows((prev) =>
                        prev.filter((r) => r.rowKey !== row.rowKey)
                      );
                      notifyEdited();
                    }}
                  >
                    <Trash2 className="h-4 w-4 text-[var(--ink-muted)]" />
                  </Button>
                )}
              </div>
            ))}
          </div>
          {setLevelDirectionHint && (
            <Alert tone="warn">{setLevelDirectionHint}</Alert>
          )}
        </div>
      )}

      {(kind === "hero.exchange" || kind === "equipment.enchant") && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label
              htmlFor={`${formId}-src-hero`}
              className="block text-[12px] font-medium text-[var(--ink-primary)]"
            >
              {kind === "hero.exchange" ? "武将 A（源武将）" : "赐福来源武将"}
            </label>
            {heroItems.length > 0 ? (
              <select
                id={`${formId}-src-hero`}
                value={heroIdText}
                onChange={(e) => {
                  setHeroIdText(e.target.value);
                  notifyEdited();
                }}
                className={selectClass}
              >
                <option value="">请选择来源武将</option>
                {heroItems.map((h) => (
                  <option key={h.heroId} value={String(h.heroId)}>
                    {formatHeroOptionLabel(h)}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                id={`${formId}-src-hero`}
                inputMode="numeric"
                className="font-mono"
                value={heroIdText}
                onChange={(e) => {
                  setHeroIdText(e.target.value);
                  notifyEdited();
                }}
                placeholder="武将 ID (101–599)"
              />
            )}
          </div>
          <div className="space-y-1">
            <label
              htmlFor={`${formId}-dst-hero`}
              className="block text-[12px] font-medium text-[var(--ink-primary)]"
            >
              {kind === "hero.exchange" ? "武将 B（目标武将）" : "赐福目标武将"}
            </label>
            {heroItems.length > 0 ? (
              <select
                id={`${formId}-dst-hero`}
                value={targetHeroIdText}
                onChange={(e) => {
                  setTargetHeroIdText(e.target.value);
                  notifyEdited();
                }}
                className={selectClass}
              >
                <option value="">请选择目标武将</option>
                {heroItems.map((h) => (
                  <option key={h.heroId} value={String(h.heroId)}>
                    {formatHeroOptionLabel(h)}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                id={`${formId}-dst-hero`}
                inputMode="numeric"
                className="font-mono"
                value={targetHeroIdText}
                onChange={(e) => {
                  setTargetHeroIdText(e.target.value);
                  notifyEdited();
                }}
                placeholder="目标武将 ID (101–599)"
              />
            )}
          </div>
        </div>
      )}

      {(kind === "equipment.cancelEnchant" ||
        kind === "equipment.switchQuench") && (
        <div className="space-y-1">
          <label
            htmlFor={`${formId}-eq-hero`}
            className="block text-[12px] font-medium text-[var(--ink-primary)]"
          >
            {kind === "equipment.cancelEnchant" ? "赐福来源武将" : "目标武将"}
          </label>
          {heroItems.length > 0 ? (
            <select
              id={`${formId}-eq-hero`}
              value={heroIdText}
              onChange={(e) => {
                setHeroIdText(e.target.value);
                notifyEdited();
              }}
              className={selectClass}
            >
              <option value="">请选择武将</option>
              {heroItems.map((h) => (
                <option key={h.heroId} value={String(h.heroId)}>
                  {formatHeroOptionLabel(h)}
                </option>
              ))}
            </select>
          ) : (
            <Input
              id={`${formId}-eq-hero`}
              inputMode="numeric"
              className="font-mono"
              value={heroIdText}
              onChange={(e) => {
                setHeroIdText(e.target.value);
                notifyEdited();
              }}
              placeholder="武将 ID (101–599)"
            />
          )}
        </div>
      )}

      {(kind === "equipment.cancelEnchant" ||
        kind === "equipment.enchant" ||
        kind === "equipment.switchQuench") && (
        <div className="grid gap-3 sm:grid-cols-2">
          <fieldset className="space-y-1.5">
            <legend className="text-[12px] font-medium text-[var(--ink-primary)]">
              装备部位（1–4）
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {([1, 2, 3, 4] as const).map((part) => {
                const rid = `${formId}-part-${part}`;
                const eq = selectedSourceHero?.equipment?.find(
                  (e) => e.part === part
                );
                return (
                  <label
                    key={part}
                    htmlFor={rid}
                    className={`inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-[9px] border px-2.5 py-1 text-[11px] ${
                      equipPart === part
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--ink-primary)]"
                    }`}
                  >
                    <input
                      id={rid}
                      type="radio"
                      name={`${formId}-part`}
                      checked={equipPart === part}
                      onChange={() => {
                        setEquipPart(part);
                        notifyEdited();
                      }}
                      className="accent-[var(--accent-primary)]"
                    />
                    <span>
                      {EQUIPMENT_PART_LABELS[part]}
                      {eq?.activeFace !== null && eq?.activeFace !== undefined
                        ? ` · 当前面${eq.activeFace}`
                        : ""}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {(kind === "equipment.cancelEnchant" ||
            kind === "equipment.enchant") && (
            <fieldset className="space-y-1.5">
              <legend className="text-[12px] font-medium text-[var(--ink-primary)]">
                来源洗练面（0 / 1）
              </legend>
              <div className="flex flex-wrap gap-2">
                {([0, 1] as const).map((faceVal) => {
                  const rid = `${formId}-face-${faceVal}`;
                  const faceMeta = selectedEquipEntry?.faces.find(
                    (f) => f.face === faceVal
                  );
                  const grantedText =
                    faceMeta === undefined
                      ? ""
                      : faceMeta.granted === true
                        ? "（已赐福）"
                        : faceMeta.granted === false
                          ? "（未赐福）"
                          : "（赐福未知）";
                  return (
                    <label
                      key={faceVal}
                      htmlFor={rid}
                      className={`inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-[9px] border px-3 py-1 text-[12px] ${
                        equipFace === faceVal
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--ink-primary)]"
                      }`}
                    >
                      <input
                        id={rid}
                        type="radio"
                        name={`${formId}-face`}
                        checked={equipFace === faceVal}
                        onChange={() => {
                          setEquipFace(faceVal);
                          notifyEdited();
                        }}
                        className="accent-[var(--accent-primary)]"
                      />
                      <span>
                        面 {faceVal}
                        {grantedText}
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] text-[var(--ink-muted)]">
                装备实例号由服务端核对；装配目标固定为目标武将同部位当前面，不会自动解除已有占用。
              </p>
            </fieldset>
          )}
        </div>
      )}

      {(kind === "pearl.exchangeSkill" ||
        kind === "pearl.replaceSkill" ||
        kind === "pearl.unloadSkill") && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor={`${formId}-pearl`}
                className="block text-[12px] font-medium text-[var(--ink-primary)]"
              >
                {kind === "pearl.exchangeSkill" ? "鱼珠 A" : "目标鱼珠"}
              </label>
              {pearlItems.length > 0 ? (
                <select
                  id={`${formId}-pearl`}
                  value={pearlIdText}
                  onChange={(e) => {
                    setPearlIdText(e.target.value);
                    notifyEdited();
                  }}
                  className={selectClass}
                >
                  <option value="">请选择鱼珠</option>
                  {pearlItems.map((p) => (
                    <option key={p.pearlId} value={String(p.pearlId)}>
                      {formatPearlOptionLabel(p)}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  id={`${formId}-pearl`}
                  inputMode="numeric"
                  className="font-mono"
                  value={pearlIdText}
                  onChange={(e) => {
                    setPearlIdText(e.target.value);
                    notifyEdited();
                  }}
                  placeholder="输入鱼珠编号，或先加载鱼珠候选"
                />
              )}
            </div>

            {kind === "pearl.exchangeSkill" && (
              <div className="space-y-1">
                <label
                  htmlFor={`${formId}-target-pearl`}
                  className="block text-[12px] font-medium text-[var(--ink-primary)]"
                >
                  鱼珠 B（目标鱼珠）
                </label>
                {pearlItems.length > 0 ? (
                  <select
                    id={`${formId}-target-pearl`}
                    value={targetPearlIdText}
                    onChange={(e) => {
                      setTargetPearlIdText(e.target.value);
                      notifyEdited();
                    }}
                    className={selectClass}
                  >
                    <option value="">请选择另一颗鱼珠</option>
                    {pearlItems.map((p) => (
                      <option key={p.pearlId} value={String(p.pearlId)}>
                        {formatPearlOptionLabel(p)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    id={`${formId}-target-pearl`}
                    inputMode="numeric"
                    className="font-mono"
                    value={targetPearlIdText}
                    onChange={(e) => {
                      setTargetPearlIdText(e.target.value);
                      notifyEdited();
                    }}
                    placeholder="输入另一颗鱼珠编号"
                  />
                )}
              </div>
            )}

            {kind === "pearl.replaceSkill" && (
              <div className="space-y-1">
                <label
                  htmlFor={`${formId}-skill`}
                  className="block text-[12px] font-medium text-[var(--ink-primary)]"
                >
                  替换目标库存技能（消耗 1 份）
                </label>
                {pearlsOpt && storedSkills === null ? (
                  <div className="space-y-1.5">
                    <Alert tone="warn">
                      当前缺少库存技能证据（storedSkills 为 null），无法确认剩余份数；仍可输入编号后以服务端预览核验为准。
                    </Alert>
                    <Input
                      id={`${formId}-skill`}
                      inputMode="numeric"
                      className="font-mono"
                      value={skillIdText}
                      onChange={(e) => {
                        setSkillIdText(e.target.value);
                        notifyEdited();
                      }}
                      placeholder="输入技能编号"
                    />
                  </div>
                ) : storedSkills && storedSkills.length === 0 ? (
                  <Alert tone="info">
                    当前角色库存中没有剩余可用鱼珠技能（storedSkills 为空数组）。
                  </Alert>
                ) : storedSkills && storedSkills.length > 0 ? (
                  <select
                    id={`${formId}-skill`}
                    value={skillIdText}
                    onChange={(e) => {
                      setSkillIdText(e.target.value);
                      notifyEdited();
                    }}
                    className={selectClass}
                  >
                    <option value="">请选择库存技能</option>
                    {storedSkills.map((s) => (
                      <option key={s.skillId} value={String(s.skillId)}>
                        {formatPearlSkillLabel(s.skillId)} · 库存 {s.count} 份
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    id={`${formId}-skill`}
                    inputMode="numeric"
                    className="font-mono"
                    value={skillIdText}
                    onChange={(e) => {
                      setSkillIdText(e.target.value);
                      notifyEdited();
                    }}
                    placeholder="先加载鱼珠候选或输入技能编号"
                  />
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {kind === "research.upgrade" && lineupResearch && (
        <p className="text-[12px] text-[var(--ink-primary)]">
          {formatLegionTechLabel(lineupResearch.researchId)} · 升一级 · Lv.{lineupResearch.currentLevel} → Lv.{lineupResearch.savedLevel}
        </p>
      )}

      {kind === "research.upgrade" && !lineupResearch && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label
              htmlFor={`${formId}-research`}
              className="block text-[12px] font-medium text-[var(--ink-primary)]"
            >
              俱乐部科技节点
            </label>
            {researchItems.length > 0 ? (
              <select
                id={`${formId}-research`}
                value={researchIdText}
                onChange={(e) => {
                  setResearchIdText(e.target.value);
                  notifyEdited();
                }}
                className={selectClass}
              >
                <option value="">请选择科技节点</option>
                {researchItems.map((item) => {
                  const typeName =
                    LEGION_TECH_TYPE_NAME[item.type as LegionTechTypeId] ??
                    `职业${item.type}`;
                  return (
                    <option key={item.researchId} value={String(item.researchId)}>
                      [{typeName}/type={item.type}]{" "}
                      {formatLegionTechLabel(item.researchId)} · Lv.{item.level}/
                      {item.maxLevel}
                    </option>
                  );
                })}
              </select>
            ) : (
              <Input
                id={`${formId}-research`}
                inputMode="numeric"
                className="font-mono"
                value={researchIdText}
                onChange={(e) => {
                  setResearchIdText(e.target.value);
                  notifyEdited();
                }}
                placeholder="输入科技编号 (101–614) 或先加载候选"
              />
            )}
          </div>

          <fieldset className="space-y-1.5">
            <legend className="text-[12px] font-medium text-[var(--ink-primary)]">
              研究模式（不足时不降档）
            </legend>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { value: "one" as const, label: "升一级 (one)" },
                  { value: "max" as const, label: "升满 (max)" },
                ] as const
              ).map((opt) => {
                const rid = `${formId}-rmode-${opt.value}`;
                return (
                  <label
                    key={opt.value}
                    htmlFor={rid}
                    className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[10px] border px-3 py-1.5 text-[12px] ${
                      researchMode === opt.value
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--ink-primary)]"
                    }`}
                  >
                    <input
                      id={rid}
                      type="radio"
                      name={`${formId}-rmode`}
                      checked={researchMode === opt.value}
                      onChange={() => {
                        setResearchMode(opt.value);
                        notifyEdited();
                      }}
                      className="accent-[var(--accent-primary)]"
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </div>
      )}

      {kind === "research.reset" && (
        <div className="space-y-2.5">
          <div className="space-y-1">
            <label
              htmlFor={`${formId}-rtype`}
              className="block text-[12px] font-medium text-[var(--ink-primary)]"
            >
              重置科技职业分类（严格使用服务端配置返回的 type，禁止从编号首位推断）
            </label>
            {researchGroupsByType.length > 0 ? (
              <select
                id={`${formId}-rtype`}
                value={resetTechTypeText}
                onChange={(e) => {
                  setResetTechTypeText(e.target.value);
                  notifyEdited();
                }}
                className={selectClass}
              >
                <option value="">请选择待重置的科技职业分类</option>
                {researchGroupsByType.map(([type, rows]) => {
                  const nonZero = rows.filter((r) => r.level > 0);
                  const typeLabel =
                    LEGION_TECH_TYPE_NAME[type as LegionTechTypeId] ??
                    `职业 #${type}`;
                  return (
                    <option key={type} value={String(type)}>
                      type={type}（{typeLabel}）· 已升级 {nonZero.length} /{" "}
                      {rows.length} 项科技
                    </option>
                  );
                })}
              </select>
            ) : (
              <Alert tone="warn">
                请先点击右上角「加载俱乐部科技候选」，再按服务端返回的{" "}
                <code className="font-mono">type</code> 映射选择重置职业（不从科技编号首位猜测）。
              </Alert>
            )}
          </div>

          {resetTechTypeText && researchGroupsByType.length > 0 && (() => {
            const matched = researchGroupsByType.find(
              ([t]) => String(t) === resetTechTypeText
            );
            if (!matched) return null;
            const [, rows] = matched;
            return (
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-2.5 text-[11px] space-y-1">
                <div className="font-semibold text-[var(--ink-primary)]">
                  该分类下受影响科技（共 {rows.length} 项，其中已升{" "}
                  {rows.filter((r) => r.level > 0).length} 项）：
                </div>
                <div className="flex flex-wrap gap-1.5 font-mono tabular-nums">
                  {rows.map((r) => (
                    <Badge
                      key={r.researchId}
                      tone={r.level > 0 ? "warn" : "neutral"}
                    >
                      {formatLegionTechLabel(r.researchId, { includeId: false })}{" "}
                      Lv.{r.level}/{r.maxLevel}
                    </Badge>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {kind === "camp.replaceReward" && (
        <div className="space-y-2">
          <div className="space-y-1">
            <label
              htmlFor={`${formId}-camp-slot`}
              className="block text-[12px] font-medium text-[var(--ink-primary)]"
            >
              选择替换的奖池格（界面显示 1–10 格，传参保持 0–9 index）
            </label>
            {campItems.length > 0 ? (
              <select
                id={`${formId}-camp-slot`}
                value={campIndexText}
                onChange={(e) => {
                  setCampIndexText(e.target.value);
                  notifyEdited();
                }}
                className={selectClass}
              >
                <option value="">请选择要替换的一格</option>
                {campItems.map((slot) => (
                  <option key={slot.index} value={String(slot.index)}>
                    {formatCampPoolItemLabel(slot)}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                id={`${formId}-camp-slot`}
                inputMode="numeric"
                className="font-mono"
                value={campIndexText}
                onChange={(e) => {
                  setCampIndexText(e.target.value);
                  notifyEdited();
                }}
                placeholder="请先加载篝火奖池候选，或输入 0–9 的格位 index"
              />
            )}
          </div>
          {campOpt && (
            <div className="font-mono text-[11px] text-[var(--ink-muted)]">
              当前期数 {campOpt.phase} · 宝箱 ID #{campOpt.boxId} · 替换结果随机，仅替换选中一格，替换与抽奖分开。
            </div>
          )}
        </div>
      )}

      {kind === "tower.buyEnergy" && (
        <div className="space-y-1">
          <label
            htmlFor={`${formId}-energy`}
            className="block text-[12px] font-medium text-[var(--ink-primary)]"
          >
            购买体力数量（正整数 1–9999，费用由服务端实时报价）
          </label>
          <Input
            id={`${formId}-energy`}
            inputMode="numeric"
            className="max-w-[240px] font-mono"
            value={towerEnergyText}
            onChange={(e) => {
              setTowerEnergyText(e.target.value);
              notifyEdited();
            }}
            placeholder="请输入购买数量（例如 1）"
          />
          <p className="text-[11px] text-[var(--ink-muted)]">
            默认不预填大额数量，生成预览后展示服务端实时单价与总费用。
          </p>
        </div>
      )}

      {kind === "tower.claimTask" && (
        <fieldset className="space-y-1.5">
          <legend className="text-[12px] font-medium text-[var(--ink-primary)]">
            选择怪异塔当日挑战任务（1–3，当天达标且未领取方可确认）
          </legend>
          <div className="flex flex-wrap gap-2">
            {TOWER_TASK_OPTIONS.map((opt) => {
              const rid = `${formId}-task-${opt.taskId}`;
              return (
                <label
                  key={opt.taskId}
                  htmlFor={rid}
                  className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[10px] border px-3 py-1.5 text-[12px] ${
                    towerTaskId === opt.taskId
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--ink-primary)]"
                  }`}
                >
                  <input
                    id={rid}
                    type="radio"
                    name={`${formId}-tower-task`}
                    checked={towerTaskId === opt.taskId}
                    onChange={() => {
                      setTowerTaskId(opt.taskId);
                      notifyEdited();
                    }}
                    className="accent-[var(--accent-primary)]"
                  />
                  <span>{opt.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      {(kind === "tower.claimPrivilege" ||
        kind === "merge.auto" ||
        kind === "merge.claimCost") && (
        <div className="rounded-[10px] bg-[var(--surface-fill)]/40 px-3 py-2 text-[12px] text-[var(--ink-secondary)]">
          无需额外输入参数，直接点击「生成操作预览」由服务端核验当前资格与预期变化。
        </div>
      )}

      {formError && (
        <Alert tone="danger">
          <span>{formError}</span>
        </Alert>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-[11px] text-[var(--ink-muted)]">
          预览仅做只读核验并签发最长 120 秒确认号，不会执行任何写入。
        </span>
        <Button
          type="submit"
          size="sm"
          disabled={disabled || previewLoading || optionsLoading !== null}
        >
          {previewLoading ? "正在生成预览..." : "生成操作预览"}
        </Button>
      </div>
    </form>
  );
}
