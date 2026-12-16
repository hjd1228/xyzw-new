import { ArenaAvoidSchema, type ArenaAvoid } from "@xyzw/contracts";

export const PRESET_LINEUP_TYPES = [
  "吕布",
  "司马懿",
  "孙策",
  "周瑜",
  "姜维",
  "关羽",
  "诸葛亮",
  "核爆",
  "肉队",
] as const;

export function parseIntList(raw: string): {
  values: number[];
  invalid: string[];
} {
  const tokens = raw
    .split(/[\s,，;；]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const values: number[] = [];
  const invalid: string[] = [];
  const seen = new Set<number>();
  for (const token of tokens) {
    if (!/^\d+$/.test(token)) {
      invalid.push(token);
      continue;
    }
    const n = Number(token);
    if (!Number.isSafeInteger(n) || n <= 0) {
      invalid.push(token);
      continue;
    }
    if (!seen.has(n)) {
      seen.add(n);
      values.push(n);
    }
  }
  return { values, invalid };
}

export interface ArenaAvoidInput {
  roleIdsText: string;
  heroIdsText: string;
  selectedLineupTypes: readonly string[];
  customLineupTypesText: string;
}

export function summarizeArenaAvoidInput(input: ArenaAvoidInput): {
  roles: number;
  heroes: number;
  lineups: number;
  total: number;
} {
  const roles = parseIntList(input.roleIdsText).values.length;
  const heroes = parseIntList(input.heroIdsText).values.length;
  const custom = input.customLineupTypesText
    .split(/[,，;；\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const lineups = new Set([...input.selectedLineupTypes, ...custom]).size;
  return { roles, heroes, lineups, total: roles + heroes + lineups };
}

export function buildArenaAvoid(input: ArenaAvoidInput): {
  avoid?: ArenaAvoid;
  error?: string;
} {
  const parsedRoles = parseIntList(input.roleIdsText);
  if (parsedRoles.invalid.length > 0) {
    return {
      error: `避战对手 ID 格式无效：${parsedRoles.invalid.slice(0, 3).join("、")}`,
    };
  }
  if (parsedRoles.values.length > 100) {
    return { error: "避战对手 ID 最多填写 100 个。" };
  }

  const parsedHeroes = parseIntList(input.heroIdsText);
  if (parsedHeroes.invalid.length > 0) {
    return {
      error: `避战武将 ID 格式无效：${parsedHeroes.invalid.slice(0, 3).join("、")}`,
    };
  }
  const outOfRangeHero = parsedHeroes.values.find(
    (id) => id < 101 || id > 599
  );
  if (outOfRangeHero !== undefined) {
    return {
      error: `避战武将 ID「${outOfRangeHero}」超出有效范围（101–599）。`,
    };
  }
  if (parsedHeroes.values.length > 50) {
    return { error: "避战武将 ID 最多填写 50 个。" };
  }

  const customTypes = input.customLineupTypesText
    .split(/[,，;；\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const lineupTypes = Array.from(
    new Set([...input.selectedLineupTypes, ...customTypes])
  );
  if (lineupTypes.length > 32) {
    return { error: "避战流派类型最多设置 32 项。" };
  }
  if (lineupTypes.some((t) => t.length > 48)) {
    return { error: "单个流派名称长度不能超过 48 字。" };
  }

  if (
    parsedRoles.values.length === 0 &&
    parsedHeroes.values.length === 0 &&
    lineupTypes.length === 0
  ) {
    return {};
  }

  const candidate: ArenaAvoid = {
    ...(parsedRoles.values.length > 0 ? { roleIds: parsedRoles.values } : {}),
    ...(parsedHeroes.values.length > 0 ? { heroIds: parsedHeroes.values } : {}),
    ...(lineupTypes.length > 0 ? { lineupTypes } : {}),
  };

  const validated = ArenaAvoidSchema.safeParse(candidate);
  if (!validated.success) {
    return { error: "避战过滤条件不符合契约，请检查输入。" };
  }
  return { avoid: validated.data };
}
