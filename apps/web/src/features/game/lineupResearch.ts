import {
  GameOperationSchema,
  type GameOperationReady,
  type LineupReview,
} from "@xyzw/contracts";

export interface LineupResearchCandidate {
  researchId: number;
  currentLevel: number;
  savedLevel: number;
}

export function lineupResearchCandidates(
  review: Pick<LineupReview, "saved" | "current">
): LineupResearchCandidate[] {
  const saved = review.saved.clubTech;
  const current = review.current.clubTech;
  if (!saved || !current) return [];

  const ambiguous = new Set(
    [...Object.keys(saved), ...Object.keys(current)]
      .filter((key) => key !== String(Number(key)))
      .map(Number)
  );
  return Object.entries(saved).flatMap(([key, savedLevel]) => {
    const researchId = Number(key);
    const currentLevel = current[key];
    if (
      ambiguous.has(researchId) ||
      currentLevel === undefined ||
      savedLevel !== currentLevel + 1 ||
      !GameOperationSchema.safeParse({
        kind: "research.upgrade",
        researchId,
        mode: "one",
      }).success
    ) {
      return [];
    }

    return [{ researchId, currentLevel, savedLevel }];
  });
}

export function matchesLineupResearchQuote(
  preview: GameOperationReady,
  candidate: LineupResearchCandidate
): boolean {
  const { operation, changes } = preview;
  const [change] = changes;
  return (
    operation.kind === "research.upgrade" &&
    operation.researchId === candidate.researchId &&
    operation.mode === "one" &&
    changes.length === 1 &&
    change?.key === `research.${candidate.researchId}` &&
    change.before === String(candidate.currentLevel) &&
    change.expected === String(candidate.savedLevel)
  );
}
