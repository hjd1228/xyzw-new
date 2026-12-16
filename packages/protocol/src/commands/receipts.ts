import { z } from "zod";

const integer = z.union([
  z.int().nonnegative(),
  z
    .string()
    .regex(/^\d{1,12}$/)
    .transform(Number),
]);
const amount = z
  .union([z.int().positive(), z.bigint().positive(), z.string()])
  .transform(String)
  .pipe(z.string().regex(/^[1-9]\d{0,39}$/));
const line = z
  .object({
    type: integer.pipe(z.int().positive()),
    itemId: integer.optional(),
    value: amount.optional(),
    quantity: amount.optional(),
  })
  .refine(
    (v) =>
      (v.value !== undefined || v.quantity !== undefined) &&
      (v.value === undefined ||
        v.quantity === undefined ||
        v.value === v.quantity) &&
      (v.itemId !== undefined || v.type === 1 || v.type === 2),
  );
const lines = z.array(line).max(100);
function entries(raw: unknown) {
  const parsed = lines.safeParse(raw);
  if (!parsed.success) return null;
  const totals = new Map<
    string,
    { type: number; itemId: number; quantity: string }
  >();
  for (const row of parsed.data) {
    const itemId = row.itemId ?? 0,
      key = row.type + ":" + itemId;
    const quantity = (
      BigInt(totals.get(key)?.quantity ?? 0) +
      BigInt(row.value ?? row.quantity!)
    ).toString();
    if (quantity.length > 40) return null;
    totals.set(key, { type: row.type, itemId, quantity });
  }
  return [...totals.values()];
}

// Only a direct, typed receipt can be associated with this command.
// Do not traverse the role inventory, previews, reward pools or generic price fields.
export function parseReceipt(data: unknown) {
  const root = z
    .object({
      reward: z.unknown().optional(),
      cost: z.unknown().optional(),
      success: z.boolean().optional(),
    })
    .safeParse(data);
  if (!root.success || root.data.success === false)
    return { rewards: null, costs: null };
  return {
    rewards: entries(root.data.reward),
    costs: root.data.success === true ? entries(root.data.cost) : null,
  };
}
