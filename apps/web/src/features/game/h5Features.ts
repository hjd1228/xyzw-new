import type { H5FeatureItem } from "@/features/game/api";

export interface H5ConflictPair {
  a: { id: string; name: string };
  b: { id: string; name: string };
}

function getFeatureName(
  id: string,
  byId: ReadonlyMap<string, H5FeatureItem>
): string {
  return byId.get(id)?.name ?? id;
}

/**
 * Checks whether two feature IDs conflict according to `H5FeaturesSchema.items[].conflictsWith`
 * (checked symmetrically in case either side declares the mutual exclusion).
 */
export function areH5FeaturesConflicting(
  idA: string,
  idB: string,
  features: readonly H5FeatureItem[]
): boolean {
  if (idA === idB) return false;
  const byId = new Map(features.map((item) => [item.id, item]));
  const aConflicts = byId.get(idA)?.conflictsWith ?? [];
  const bConflicts = byId.get(idB)?.conflictsWith ?? [];
  return aConflicts.includes(idB) || bConflicts.includes(idA);
}

/**
 * Finds all conflicting pairs already present among currently enabled preset IDs.
 */
export function findH5PresetConflicts(
  enabledIds: readonly string[],
  features: readonly H5FeatureItem[]
): H5ConflictPair[] {
  const byId = new Map(features.map((item) => [item.id, item]));
  const pairs: H5ConflictPair[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < enabledIds.length; i += 1) {
    const idA = enabledIds[i]!;
    for (let j = i + 1; j < enabledIds.length; j += 1) {
      const idB = enabledIds[j]!;
      const aConflicts = byId.get(idA)?.conflictsWith ?? [];
      const bConflicts = byId.get(idB)?.conflictsWith ?? [];
      if (aConflicts.includes(idB) || bConflicts.includes(idA)) {
        const key = [idA, idB].sort().join("::");
        if (!seen.has(key)) {
          seen.add(key);
          pairs.push({
            a: { id: idA, name: getFeatureName(idA, byId) },
            b: { id: idB, name: getFeatureName(idB, byId) },
          });
        }
      }
    }
  }
  return pairs;
}

/**
 * Checks if adding `candidateId` to `enabledIds` conflicts with any currently enabled feature.
 * Returns the list of conflicting pairs (empty array means safe to add).
 */
export function checkH5FeatureAdditionConflicts(
  candidateId: string,
  enabledIds: readonly string[],
  features: readonly H5FeatureItem[]
): H5ConflictPair[] {
  if (enabledIds.includes(candidateId)) return [];
  const byId = new Map(features.map((item) => [item.id, item]));
  const candidateConflicts = new Set(byId.get(candidateId)?.conflictsWith ?? []);
  const pairs: H5ConflictPair[] = [];

  for (const existingId of enabledIds) {
    const existingConflicts = byId.get(existingId)?.conflictsWith ?? [];
    if (
      candidateConflicts.has(existingId) ||
      existingConflicts.includes(candidateId)
    ) {
      pairs.push({
        a: { id: candidateId, name: getFeatureName(candidateId, byId) },
        b: { id: existingId, name: getFeatureName(existingId, byId) },
      });
    }
  }
  return pairs;
}

export function formatH5ConflictLabel(pair: H5ConflictPair): string {
  const left =
    pair.a.name !== pair.a.id ? `${pair.a.id}（${pair.a.name}）` : pair.a.id;
  const right =
    pair.b.name !== pair.b.id ? `${pair.b.id}（${pair.b.name}）` : pair.b.id;
  return `${left} 与 ${right} 互斥`;
}

export function missingH5Requirements(
  enabledIds: readonly string[],
  features: readonly H5FeatureItem[]
): string[] {
  const enabled = new Set(enabledIds);
  return features.flatMap(({ id, requires }) =>
    enabled.has(id)
      ? (requires ?? []).filter((dependency) => !enabled.has(dependency))
          .map((dependency) => `${id} 需要先启用 ${dependency}`)
      : []
  );
}
