import { z } from "zod";

export const gameId = z
  .union([z.int().positive(), z.bigint().positive(), z.string()])
  .transform(String)
  .pipe(z.string().regex(/^[1-9]\d{0,31}$/));
export const gamePower = z
  .union([z.int().nonnegative(), z.bigint().nonnegative(), z.string()])
  .transform(String)
  .pipe(z.string().regex(/^\d{1,40}$/));
export const gameText = z
  .string()
  .trim()
  .max(100)
  .regex(/^[^\p{Cc}]*$/u)
  .nullish()
  .transform((v) => v || null);
export const gameCount = z.union([
  z.int().nonnegative(),
  z
    .string()
    .regex(/^\d{1,16}$/)
    .transform(Number)
    .pipe(z.int().nonnegative()),
]);
export const gameTime = z
  .union([
    z.date().transform((v) => v.getTime()),
    gameCount.transform((v) => (v < 1e12 ? v * 1000 : v)),
  ])
  .pipe(z.int().positive().max(253402300799999));
export const gameMap = z.record(z.string(), z.unknown());

export function sameValue<T extends string | number>(
  ...values: (T | null | undefined)[]
) {
  const known = new Set(values.filter((v): v is T => v != null));
  if (known.size > 1) throw new Error("Conflicting game fields");
  return [...known][0] ?? null;
}

// Do not recursively pick a list from an unrelated embedded object.
export function readField(
  data: unknown,
  keys: string[],
  containers = ["data", "info"],
) {
  const root = gameMap.parse(data);
  const sources = [
    root,
    ...containers.flatMap((key) =>
      root[key] == null ? [] : [gameMap.parse(root[key])],
    ),
  ];
  const matches = sources.flatMap((source) =>
    keys.flatMap((k) => (source[k] == null ? [] : [source[k]])),
  );
  if (matches.length > 1) throw new Error("Ambiguous game reply");
  return matches[0];
}

export function boundedRows<T extends z.ZodType>(schema: T, max: number) {
  return z.union([
    z.array(schema).max(max),
    z
      .record(z.string().max(128), schema)
      .refine((map) => Object.keys(map).length <= max)
      .transform(Object.values),
  ]);
}
