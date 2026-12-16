import { isDeepStrictEqual } from "node:util";
import type { ApplyLineupRequest, LineupAssetDiff } from "@xyzw/contracts";
import type { Send } from "./actions.js";
import { applyLineup, same } from "./lineups.js";
import { readLineupAssets } from "./lineupAssets.js";
import { reviewLineup, stale, moveKey, type Target } from "./lineupReview.js";

function rowKey(row: LineupAssetDiff) {
  if (row.field === "fish" || row.field === "pearls")
    return moveKey(row.heroId);
  return row.field === "toyId" ? moveKey() : "compare-only";
}

export async function applyReviewedLineup(
  send: Send,
  target: Target,
  input: ApplyLineupRequest,
) {
  const { snapshot } = target;
  const restore = input?.restoreAssets === true;
  const expected = input?.expected;
  if (restore && !expected) throw stale("装配前请先读取目标卡槽并确认当前阵容");
  const read = async () => {
    const observation = await readLineupAssets(send);
    return { state: observation.state, ...reviewLineup(target, observation) };
  };
  const before = restore || input?.preview ? await read() : undefined;
  if (before) {
    if (
      !isDeepStrictEqual(before.review.current, expected) ||
      (input?.preview && input.preview.previewHash !== before.previewHash)
    )
      throw stale("预览后卡槽或资产已变化，请重新预览并确认");
    if (!before.review.canApply)
      throw stale("目标武将缺失或无法核验，不能应用该阵容");
  }
  await applyLineup(send, snapshot, expected, before?.review.active);
  const afterPlacement = async () => {
    const observed = await read();
    if (
      observed.state.active !== snapshot.teamId ||
      !same(observed.review.current, snapshot)
    )
      throw stale("应用期间卡槽或站位已变化，已停止，请重新读取");
    return observed;
  };
  let observed = await afterPlacement();
  const attempted = new Set<string>();
  let failed = false;
  if (restore && before) {
    // A later read may invalidate a planned move but never adds a new one.
    for (const move of before.moves) {
      if (!observed.moves.some((m) => isDeepStrictEqual(m, move))) continue;
      await send(move.command, move.payload);
      attempted.add(move.key);
      observed = await afterPlacement();
      if (
        observed.review.assets.some(
          (r) => attempted.has(rowKey(r)) && r.status !== "matched",
        )
      ) {
        failed = true;
        break;
      }
    }
  }
  const { state, review } = observed;
  for (const row of review.assets) {
    const key = rowKey(row);
    row.attempted = attempted.has(key);
    if (row.status === "matched") continue;
    if (row.attempted) row.reason = "readback_failed";
    else if (row.reason === "ready")
      row.reason = !restore
        ? "not_requested"
        : failed
          ? "stopped"
          : "not_previewed";
    row.operation = "none";
  }
  const assetChecks = review.assets.map((row) => ({
    ...("heroId" in row && { heroId: row.heroId }),
    field: row.field,
    status: row.status,
  }));
  return { ...state, review, assetChecks };
}
