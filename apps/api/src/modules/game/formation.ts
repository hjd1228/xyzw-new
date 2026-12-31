import { z } from "zod";
import { TeamIdSchema } from "@xyzw/contracts";
import { parseLineupSlots } from "@xyzw/protocol";
import { GameFailure } from "../../scheduler/gameFailure.js";
import type { Send } from "./actions.js";

const team = z.object({
  presetTeamInfo: z.object({
    useTeamId: TeamIdSchema,
    unlockTeamCnt: z.int().min(0).max(10).optional(),
    unlockedTeamCnt: z.int().min(0).max(10).optional(),
    presetTeamInfo: z.unknown().optional(),
  }),
});
export class FormationUnconfirmed extends Error {}
// Only a preflight failure or a proven unchanged/restored original lineup
// can be isolated from other daily tasks.
export class FormationSkipped extends FormationUnconfirmed {}
const declined = z.object({ success: z.literal(false) });

export async function formation<T>(
  send: Send,
  target: string | number,
  work: () => Promise<T>,
  beforeSwitch?: () => void,
  restoreAfter = true,
) {
  const requested = TeamIdSchema.parse(Number(target));
  const raw = await send("presetteam_getinfo");
  const info = team.parse(raw).presetTeamInfo;
  const previous = info.useTeamId;
  if (previous !== requested) {
    const exceedsLimit = [info.unlockTeamCnt, info.unlockedTeamCnt].some(n => n !== undefined && requested > n);
    let unavailable = exceedsLimit;
    if (!unavailable && info.presetTeamInfo !== undefined) {
      try {
        unavailable = !parseLineupSlots(raw).items.some(slot => slot.teamId === requested && slot.heroes.length > 0);
      } catch {
        throw new FormationSkipped("无法核对阵容 " + requested + " 的配置，未切换也未发起挑战");
      }
    }
    if (unavailable) throw new FormationSkipped("阵容 " + requested + " 未解锁、为空或不可用，未切换也未发起挑战");
  }
  if (previous === requested) return work();

  const read = async () => team.parse(await send("presetteam_getinfo")).presetTeamInfo.useTeamId;
  const detail = (error: unknown) => error instanceof GameFailure ? "（" + error.message + "）" : "";
  async function change(teamId: number) {
    const reply = await send("presetteam_saveteam", { teamId });
    if (declined.safeParse(reply).success)
      throw new GameFailure("游戏服务拒绝请求（操作未成功）", true);
  }
  async function restore() {
    let failure: unknown;
    try {
      await change(previous);
    } catch (error) {
      failure = error;
      // A lost restore reply cannot prove it failed. Read once; never replay.
    }
    try {
      if (await read() === previous) return;
    } catch (error) {
      failure ??= error;
    }
    throw new FormationUnconfirmed("原阵容 " + previous + " 恢复结果未确认" + detail(failure) + "，未重发恢复指令");
  }

  const switchFailure = (error?: unknown) => new FormationUnconfirmed(
    "切换到阵容 " + requested + " 的结果未确认" + detail(error) + "，未重发切换或发起挑战",
  );

  beforeSwitch?.();
  try {
    await change(requested);
  } catch (error) {
    const explicit = error instanceof GameFailure && error.rejected;
    const actual = await read().catch(() => undefined);
    if (actual === requested) {
      await restore();
      throw new FormationSkipped("切换阵容 " + requested + " 回执异常，已回读确认恢复原阵容，本项未发起挑战");
    }
    if (explicit && actual === previous)
      throw new FormationSkipped("游戏拒绝切换到阵容 " + requested + detail(error) + "，已回读确认原阵容未变，本项未发起挑战");
    throw switchFailure(error);
  }
  const actual = await read().catch(error => { throw switchFailure(error); });
  if (actual !== requested)
    throw switchFailure();
  try {
    return await work();
  } finally {
    if (restoreAfter) await restore();
  }
}
