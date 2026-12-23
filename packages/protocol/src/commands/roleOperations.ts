import { z } from "zod";

const id = z.int().positive();
const heroId = id.min(101).max(599);
const part = id.max(4);
const hero = z.strictObject({ heroId });
const activity = z.strictObject({ actType: z.literal(1) });
const numericUid = z
  .union([id, z.string().regex(/^[1-9]\d{0,18}$/)])
  .transform(String)
  .refine((v) => BigInt(v) <= 9223372036854775807n)
  .transform((v) => (Number.isSafeInteger(Number(v)) ? Number(v) : BigInt(v)));
const levels = z
  .record(
    z
      .string()
      .regex(/^[1-5]\d\d$/)
      .refine((n) => Number(n) >= 101),
    id.max(6000),
  )
  .refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= 5)
  .transform(
    (v) =>
      new Map(Object.entries(v).map(([key, value]) => [Number(key), value])),
  );

// Sync responses are acknowledgements, never evidence of the new game state.
// Strip embedded role data from the command result. Read it independently.
const response = z.object({
  code: z.literal(0).optional(),
  success: z.boolean().optional(),
  ok: z.boolean().optional(),
  error: z.literal("").nullish(),
  cost: z.unknown().optional(),
  reward: z.unknown().optional(),
});
function operation<T extends z.ZodType>(title: string, payload: T) {
  return { title, payload, response };
}
export const roleOperationCommands = {
  artifact_unload: operation("卸下鱼灵", hero),
  book_upgrade: operation("图鉴升星", hero),
  club_replacereward: operation(
    "替换篝火奖池奖励",
    z.strictObject({ rewardIdx: z.int().min(0).max(9) }),
  ),
  equipment_cancelenchant: operation(
    "卸下赐福",
    hero.extend({ part, enchantUId: numericUid }),
  ),
  equipment_changequench: operation("切换装备洗练面", hero.extend({ part })),
  equipment_enchant: operation(
    "装配赐福",
    z
      .strictObject({
        tarHeroId: heroId,
        oriHeroId: heroId,
        oriPart: part,
        oriQuenchId: z.literal([0, 1]),
      })
      .refine((v) => v.tarHeroId !== v.oriHeroId),
  ),
  evotower_buyenergy: operation(
    "购买怪异塔体力",
    z.strictObject({ energy: id.max(9999) }),
  ),
  evotower_claimlegionprivilege: operation(
    "领取怪异塔军团权限",
    z.strictObject({}),
  ),
  evotower_claimtask: operation(
    "领取怪异塔当日任务",
    z.strictObject({ taskId: z.literal([1, 2, 3]) }),
  ),
  hero_batchsetlevel: operation(
    "批量调整武将等级",
    z.strictObject({ levelMap: levels }),
  ),
  hero_exchange: operation(
    "互换武将",
    hero
      .extend({ targetHeroId: heroId })
      .refine((v) => v.heroId !== v.targetHeroId),
  ),
  hero_heroupgradelevel: operation(
    "武将升级",
    hero.extend({ upgradeNum: z.literal([1, 5, 10, 50]) }),
  ),
  hero_heroupgradeorder: operation("武将升阶", hero),
  hero_heroupgradestar: operation("武将升星", hero),
  hero_rebirth: operation("武将重生", hero),
  legion_research: operation(
    "研究俱乐部科技",
    z.strictObject({
      researchId: id
        .min(101)
        .max(614)
        .refine((n) => n % 100 >= 1 && n % 100 <= 14),
      isMax: z.boolean(),
    }),
  ),
  legion_resetresearch: operation(
    "重置职业科技",
    z.strictObject({ advanced: z.literal(false), type: id.max(6) }),
  ),
  mergebox_automergeitem: operation("怪异塔一键合成", activity),
  mergebox_claimcostprogress: operation("领取累计开箱奖励", activity),
  pearl_exchangeskill: operation(
    "交换鱼珠技能",
    z
      .strictObject({ pearlId1: id, pearlId2: id })
      .refine((v) => v.pearlId1 !== v.pearlId2),
  ),
  pearl_replaceskill: operation(
    "替换鱼珠技能",
    z.strictObject({ pearlId: id, skillId: id }),
  ),
  pearl_unloadskill: operation("卸下鱼珠技能", z.strictObject({ pearlId: id })),
  trump_change: operation("切换水晶面", hero),
} as const;
export type RoleOperationCommand = keyof typeof roleOperationCommands;
export type RoleOperationRequest = {
  [K in RoleOperationCommand]: {
    command: K;
    payload: z.input<(typeof roleOperationCommands)[K]["payload"]>;
  };
}[RoleOperationCommand];
export function isRoleOperation(
  command: string,
): command is RoleOperationCommand {
  return Object.hasOwn(roleOperationCommands, command);
}

// Several mutations share one reply name. A bare sync push never proves that
// a pending mutation succeeded, even if only one request happens to be active.
const sync = ["syncresp"];
const reward = ["syncrewardresp", "sync_reward_resp", "syncresp"];
const aliases: Partial<Record<RoleOperationCommand, readonly string[]>> = {
  artifact_unload: sync,
  equipment_changequench: sync,
  equipment_cancelenchant: ["equipment_enchantresp", "equipmentenchantresp"],
  hero_batchsetlevel: ["syncrewardresp", "sync_reward_resp"],
  hero_exchange: reward,
  hero_rebirth: reward,
  hero_heroupgradeorder: sync,
  hero_heroupgradelevel: sync,
  hero_heroupgradestar: sync,
  legion_resetresearch: ["legion_researchresp", "legionresearchresp"],
  trump_change: ["trump_change_resp", "syncresp"],
};
export function matchesOperationReply(
  command: RoleOperationCommand,
  reply: string | undefined,
  numbered: boolean,
) {
  if (!reply) return numbered;
  const name = reply.toLowerCase();
  if (
    name === command + "resp" ||
    name === command.replaceAll("_", "") + "resp"
  )
    return true;
  return numbered && !!aliases[command]?.includes(name);
}
