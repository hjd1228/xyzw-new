import { z } from "zod";
import {
  HeroEquipmentSchema,
  TeamSnapshotSchema,
  TeamsSchema,
} from "@xyzw/contracts";
import type { Send } from "./actions.js";
import { teams } from "./lineups.js";

const id = z.int().positive();
const map = <S extends z.ZodType>(value: S) =>
  z
    .record(z.string().regex(/^(0|[1-9]\d{0,15})$/), value)
    .refine((r) => Object.keys(r).length <= 2048);
const item = z.object({
  heroId: id.optional(),
  artifactId: z.int().optional(),
  equipment: z.unknown().optional(),
  equips: z.unknown().optional(),
});
const profile = z.object({
  role: z.object({
    heroes: map(item)
      .refine((rows) =>
        Object.entries(rows).every(
          ([key, h]) =>
            id.safeParse(Number(key)).success &&
            (h.heroId === undefined || String(h.heroId) === key),
        ),
      )
      .optional()
      .catch(undefined),
    lordWeapon: map(z.object({ weaponId: id }))
      .optional()
      .catch(undefined),
    artifactBooks: map(z.object({ artifactId: z.int().optional() }))
      .optional()
      .catch(undefined),
    pearlMap: map(
      z.object({
        skillId: z.int().nonnegative().optional(),
        slotMap: TeamSnapshotSchema.shape.clubTech.catch(undefined),
        artifactId: z.int().optional(),
      }),
    )
      .optional()
      .catch(undefined),
    legionResearch: TeamSnapshotSchema.shape.clubTech.catch(undefined),
  }),
});
const slots = z.object({
  presetTeamInfo: z.object({
    presetTeamInfo: map(
      z.object({
        weapon: z
          .object({ weaponId: z.int().min(-1) })
          .optional()
          .catch(undefined),
        teamInfo: map(
          z
            .object({ pearlId: z.int().min(-1).optional().catch(undefined) })
            .catch({}),
        ),
      }),
    ),
  }),
});
const enchantments = map(
  z.object({ curEnchantUId: z.int().positive().optional().catch(undefined) }),
);
export async function readLineupAssets(send: Send) {
  const info = await send("presetteam_getinfo");
  const state = teams(info);
  const slotInfo = slots.safeParse(info).data?.presetTeamInfo.presetTeamInfo;
  const role = profile.safeParse(await send("role_getroleinfo")).data?.role;
  const books = new Map<number, number | null>();
  for (const [key, book] of Object.entries(role?.artifactBooks ?? {})) {
    const fish = id.safeParse(Number(key)).data;
    if (fish && book.artifactId && book.artifactId > 0)
      books.set(book.artifactId, books.has(book.artifactId) ? null : fish);
  }
  const holders = new Map<number, number[]>();
  for (const [key, hero] of Object.entries(role?.heroes ?? {})) {
    if (!hero.artifactId || hero.artifactId < 1) continue;
    const owners = holders.get(hero.artifactId) ?? [];
    owners.push(Number(key));
    holders.set(hero.artifactId, owners);
  }
  function heroAssets(heroId: number) {
    const hero = role?.heroes?.[heroId];
    const equipment = hero?.equipment ?? hero?.equips;
    const projected = HeroEquipmentSchema.safeParse(equipment).data;
    const equip = Object.fromEntries(
      Object.entries(projected ?? {}).filter(
        ([, part]) => Object.keys(part).length,
      ),
    );
    const parts = enchantments.safeParse(equipment).data;
    const active = Object.entries(parts ?? {}).flatMap(([part, e]) =>
      e.curEnchantUId ? [[part, e.curEnchantUId]] : [],
    );
    const fish = hero?.artifactId && books.get(hero.artifactId);
    return {
      ...(Object.keys(equip).length && { equip }),
      ...(active.length && { enchant: Object.fromEntries(active) }),
      ...(fish && { fish }),
    };
  }
  for (const team of state.items) {
    const slot = slotInfo?.[team.teamId];
    if (slot?.weapon && slot.weapon.weaponId > 0)
      team.toyId = slot.weapon.weaponId;
    if (role?.legionResearch) team.clubTech = role.legionResearch;
    for (const h of team.heroes) {
      Object.assign(h, heroAssets(h.heroId));
      const pearl = slot?.teamInfo[h.position]?.pearlId;
      if (pearl && pearl > 0) {
        const metadata = role?.pearlMap?.[pearl];
        h.pearls = {
          id: pearl,
          ...(metadata?.skillId !== undefined && { skillId: metadata.skillId }),
          ...(metadata?.slotMap && { slotMap: metadata.slotMap }),
        };
      }
    }
  }
  return {
    state: TeamsSchema.parse(state),
    role,
    books,
    holders,
    heroAssets,
    slotInfo,
  };
}
export type LineupObservation = Awaited<ReturnType<typeof readLineupAssets>>;
export async function currentLineups(send: Send) {
  return (await readLineupAssets(send)).state;
}
