import { z } from "zod";

const uint = z.union([
  z.int().nonnegative(),
  z
    .string()
    .regex(/^\d{1,16}$/)
    .transform(Number)
    .pipe(z.int().nonnegative()),
]);
const timestamp = z
  .union([
    uint.transform((v) => (v < 1_000_000_000_000 ? v * 1000 : v)),
    z.date().transform((v) => v.getTime()),
  ])
  .pipe(z.int().nonnegative());
const timeKey = "artifact:normal:lottery:time";
const countKey = "ar:normal:lo:cnt";
const stats = z.object({
  [timeKey]: timestamp.optional(),
  [countKey]: uint.optional(),
});
const state = z.object({
  role: z.object({
    statistics: stats.optional(),
    stat: stats.optional(),
    statisticsTime: stats.pick({ [timeKey]: true }).optional(),
  }),
});

// Return only evidence present in the role response. A missing timestamp or
// counter must not manufacture a new day's allowance.
export function parseFishingCounters(data: unknown) {
  const role = state.safeParse(data).data?.role;
  if (!role) return null;
  const times = new Set(
    [
      role.statistics?.[timeKey],
      role.stat?.[timeKey],
      role.statisticsTime?.[timeKey],
    ].filter((v) => v !== undefined),
  );
  const counts = new Set(
    [role.statistics?.[countKey], role.stat?.[countKey]].filter(
      (v) => v !== undefined,
    ),
  );
  if (times.size !== 1 || counts.size !== 1) return null;
  return { lastAt: [...times][0]!, used: [...counts][0]! };
}
