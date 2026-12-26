import type { ResourceKey } from "../resources.js";

export interface ChestPointRule {
  readonly itemId: 2001 | 2002 | 2003 | 2004;
  readonly key: Extract<
    ResourceKey,
    "wooden-chest" | "bronze-chest" | "golden-chest" | "platinum-chest"
  >;
  readonly name: string;
  readonly unitPoints: number;
  readonly defaultReserve: number;
}

export const CHEST_POINT_RULES: readonly ChestPointRule[] = [
  {
    itemId: 2001,
    key: "wooden-chest",
    name: "木质宝箱",
    unitPoints: 1,
    defaultReserve: 200,
  },
  {
    itemId: 2002,
    key: "bronze-chest",
    name: "青铜宝箱",
    unitPoints: 10,
    defaultReserve: 0,
  },
  {
    itemId: 2003,
    key: "golden-chest",
    name: "黄金宝箱",
    unitPoints: 20,
    defaultReserve: 0,
  },
  {
    itemId: 2004,
    key: "platinum-chest",
    name: "铂金宝箱",
    unitPoints: 50,
    defaultReserve: 0,
  },
] as const;

export interface ChestInventoryInput {
  wooden: number;
  bronze: number;
  gold: number;
  platinum: number;
}

export interface ChestPointPlanStep {
  itemId: 2001 | 2002 | 2003 | 2004;
  key: ChestPointRule["key"];
  name: string;
  count: number;
  unitPoints: number;
  points: number;
}

export interface ChestPointPlanResult {
  feasible: boolean;
  reason: "invalid_target" | "insufficient_points" | null;
  targetPoints: number;
  totalAvailablePoints: number;
  reserveWood: number;
  totalPoints: number;
  waste: number;
  usedReserveWood: boolean;
  steps: ChestPointPlanStep[];
}

function clampSafeInt(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(Math.min(value, Number.MAX_SAFE_INTEGER));
}

interface CandidatePlan {
  counts: [number, number, number, number];
  totalPoints: number;
  waste: number;
  usedReserveWood: boolean;
}

const UNIT_POINTS = [1, 10, 20, 50] as const;
const MAX_WOOD_REMAINDER = 100;

function scoreCandidate(
  counts: [number, number, number, number],
  targetPoints: number,
  woodUsableBeforeReserve: number,
): CandidatePlan | null {
  const totalPoints =
    counts[0] * UNIT_POINTS[0] +
    counts[1] * UNIT_POINTS[1] +
    counts[2] * UNIT_POINTS[2] +
    counts[3] * UNIT_POINTS[3];
  if (totalPoints < targetPoints) return null;
  return {
    counts,
    totalPoints,
    waste: totalPoints - targetPoints,
    usedReserveWood: counts[0] > woodUsableBeforeReserve,
  };
}

function isBetterCandidate(
  candidate: CandidatePlan,
  current: CandidatePlan | null,
): boolean {
  if (!current) return true;
  if (candidate.waste !== current.waste) {
    return candidate.waste < current.waste;
  }
  if (candidate.usedReserveWood !== current.usedReserveWood) {
    return !candidate.usedReserveWood;
  }
  // Prefer using fewer higher-tier chests (more wooden first, less platinum).
  if (candidate.counts[3] !== current.counts[3]) {
    return candidate.counts[3] < current.counts[3];
  }
  if (candidate.counts[2] !== current.counts[2]) {
    return candidate.counts[2] < current.counts[2];
  }
  if (candidate.counts[1] !== current.counts[1]) {
    return candidate.counts[1] < current.counts[1];
  }
  return candidate.counts[0] < current.counts[0];
}

function solveWithWoodLimit(
  stock: readonly [number, number, number, number],
  woodCap: number,
  targetPoints: number,
  woodUsableBeforeReserve: number,
): CandidatePlan | null {
  const available: [number, number, number, number] = [
    Math.min(stock[0], woodCap),
    stock[1],
    stock[2],
    stock[3],
  ];
  const maxPoints =
    available[0] * UNIT_POINTS[0] +
    available[1] * UNIT_POINTS[1] +
    available[2] * UNIT_POINTS[2] +
    available[3] * UNIT_POINTS[3];
  if (maxPoints < targetPoints) return null;

  // Step 1: Greedy consumption in priority order using batches of 10.
  const greedy: [number, number, number, number] = [0, 0, 0, 0];
  let rem = targetPoints;
  let best: CandidatePlan | null = null;

  for (let i = 0; i < 4; i++) {
    const unit = UNIT_POINTS[i]!;
    const maxBatches = Math.floor(available[i]! / 10);
    if (maxBatches <= 0 || rem <= 0) continue;
    const needBatches = Math.floor(rem / (unit * 10));
    const takeBatches = Math.min(maxBatches, needBatches);
    greedy[i] = takeBatches * 10;
    rem -= greedy[i]! * unit;

    // Candidate: add one more batch of 10 of this chest tier to cross targetPoints.
    if (rem > 0 && takeBatches < maxBatches) {
      const over: [number, number, number, number] = [...greedy];
      over[i] = (takeBatches + 1) * 10;
      const cand = scoreCandidate(over, targetPoints, woodUsableBeforeReserve);
      if (cand && isBetterCandidate(cand, best)) best = cand;
    }
  }

  // Exact hit with pure multiples of 10.
  const exactTen = scoreCandidate([...greedy], targetPoints, woodUsableBeforeReserve);
  if (exactTen && isBetterCandidate(exactTen, best)) best = exactTen;

  // Step 2: Try topping up remaining deficit with wooden chests (single boxes, up to MAX_WOOD_REMAINDER).
  if (rem > 0) {
    const extraWoodAvail = available[0] - greedy[0];
    if (extraWoodAvail >= rem && rem <= MAX_WOOD_REMAINDER) {
      const exactWood: [number, number, number, number] = [...greedy];
      exactWood[0] += rem;
      const cand = scoreCandidate(exactWood, targetPoints, woodUsableBeforeReserve);
      if (cand && isBetterCandidate(cand, best)) best = cand;
    }
  }

  // Step 3: If waste is still > 0, check backing off 10 of a higher tier and filling with bronze/gold/wood.
  if (best && best.waste > 0) {
    for (let i = 3; i >= 1; i--) {
      if (best.counts[i]! < 10) continue;
      const base: [number, number, number, number] = [...best.counts];
      base[i] = base[i]! - 10;
      const deficit =
        targetPoints -
        (base[0] * UNIT_POINTS[0] +
          base[1] * UNIT_POINTS[1] +
          base[2] * UNIT_POINTS[2] +
          base[3] * UNIT_POINTS[3]);
      if (deficit <= 0) {
        const cand = scoreCandidate(base, targetPoints, woodUsableBeforeReserve);
        if (cand && isBetterCandidate(cand, best)) best = cand;
        continue;
      }
      // Try filling deficit using lower tiers greedily in 10s + wood remainder.
      const alt: [number, number, number, number] = [...base];
      let left = deficit;
      for (let j = i - 1; j >= 0; j--) {
        const unit = UNIT_POINTS[j]!;
        const extraBatches = Math.floor((available[j]! - alt[j]!) / 10);
        if (extraBatches <= 0 || left <= 0) continue;
        const need = Math.floor(left / (unit * 10));
        const take = Math.min(extraBatches, need);
        alt[j] = alt[j]! + take * 10;
        left -= take * 10 * unit;
        if (left > 0 && take < extraBatches) {
          const over: [number, number, number, number] = [...alt];
          over[j] = over[j]! + 10;
          const cand = scoreCandidate(over, targetPoints, woodUsableBeforeReserve);
          if (cand && isBetterCandidate(cand, best)) best = cand;
        }
      }
      if (left > 0 && left <= MAX_WOOD_REMAINDER && available[0] - alt[0] >= left) {
        alt[0] += left;
      }
      const cand = scoreCandidate(alt, targetPoints, woodUsableBeforeReserve);
      if (cand && isBetterCandidate(cand, best)) best = cand;
    }
  }

  return best;
}

/**
 * Compute an optimal chest-opening plan reaching at least `targetPoints`.
 * Priority: Wood (reserving `reserveWood` first) -> Bronze -> Gold -> Platinum.
 * Prefers multiples of 10, allows up to 100 single wooden chests to minimize waste,
 * and breaks through `reserveWood` only when strictly required to reach the target.
 */
export function planChestsByPoints(
  inventory: ChestInventoryInput,
  targetPointsInput: number,
  options: { reserveWood?: number } = {},
): ChestPointPlanResult {
  const targetPoints = Math.floor(targetPointsInput);
  const reserveWood = clampSafeInt(options.reserveWood ?? 200);
  const stock: [number, number, number, number] = [
    clampSafeInt(inventory.wooden),
    clampSafeInt(inventory.bronze),
    clampSafeInt(inventory.gold),
    clampSafeInt(inventory.platinum),
  ];
  const totalAvailablePoints =
    stock[0] * UNIT_POINTS[0] +
    stock[1] * UNIT_POINTS[1] +
    stock[2] * UNIT_POINTS[2] +
    stock[3] * UNIT_POINTS[3];

  if (!Number.isSafeInteger(targetPoints) || targetPoints < 1) {
    return {
      feasible: false,
      reason: "invalid_target",
      targetPoints: Math.max(0, Number.isFinite(targetPoints) ? targetPoints : 0),
      totalAvailablePoints,
      reserveWood,
      totalPoints: 0,
      waste: 0,
      usedReserveWood: false,
      steps: [],
    };
  }

  if (totalAvailablePoints < targetPoints) {
    return {
      feasible: false,
      reason: "insufficient_points",
      targetPoints,
      totalAvailablePoints,
      reserveWood,
      totalPoints: 0,
      waste: 0,
      usedReserveWood: false,
      steps: [],
    };
  }

  const woodUsableBeforeReserve = Math.max(0, stock[0] - reserveWood);
  // First pass: strictly preserve reserved wood.
  let chosen = solveWithWoodLimit(
    stock,
    woodUsableBeforeReserve,
    targetPoints,
    woodUsableBeforeReserve,
  );
  // If we cannot reach exact zero waste without touching reserve, compare with allowing reserve wood.
  if (!chosen || chosen.waste > 0) {
    const withReserve = solveWithWoodLimit(
      stock,
      stock[0],
      targetPoints,
      woodUsableBeforeReserve,
    );
    if (
      withReserve &&
      (!chosen || (chosen.waste > 0 && withReserve.waste < chosen.waste))
    ) {
      chosen = withReserve;
    }
  }

  if (!chosen) {
    return {
      feasible: false,
      reason: "insufficient_points",
      targetPoints,
      totalAvailablePoints,
      reserveWood,
      totalPoints: 0,
      waste: 0,
      usedReserveWood: false,
      steps: [],
    };
  }

  const steps: ChestPointPlanStep[] = [];
  for (let i = 0; i < 4; i++) {
    const count = chosen.counts[i]!;
    if (count <= 0) continue;
    const rule = CHEST_POINT_RULES[i]!;
    steps.push({
      itemId: rule.itemId,
      key: rule.key,
      name: rule.name,
      count,
      unitPoints: rule.unitPoints,
      points: count * rule.unitPoints,
    });
  }

  return {
    feasible: true,
    reason: null,
    targetPoints,
    totalAvailablePoints,
    reserveWood,
    totalPoints: chosen.totalPoints,
    waste: chosen.waste,
    usedReserveWood: chosen.usedReserveWood,
    steps,
  };
}
