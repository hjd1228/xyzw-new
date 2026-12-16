import { z } from "zod";
import type { Send } from "../game/actions.js";
import { secureTransport, type WechatTransport } from "../wechat/transport.js";

const version = z.object({
  dataBundleVer: z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/),
});
const positive = z.int().min(1).max(100000);
const definition = z.object({
  id: positive,
  completeCondition: positive,
  completeValue: positive,
});
const rows = z.array(definition).min(1).max(256);
const definitions = z.object({
  DailyTaskConf: z.union([
    rows,
    z
      .record(z.string().regex(/^[1-9]\d{0,5}$/), definition)
      .refine((v) =>
        Object.entries(v).every(([id, row]) => String(row.id) === id),
      )
      .transform(Object.values)
      .pipe(rows),
  ]),
});
const host = "xxz-xyzw-res.hortorgames.com";
async function read(ver: string, transport: WechatTransport) {
  const response = await transport({
    url: new URL(`https://${host}/data/${ver}/config.json`),
    allowHosts: [host],
    timeoutMs: 10000,
    maxBytes: 16 * 1024 * 1024,
    redirects: 0,
  });
  if (response.status !== 200) throw Error("Daily definitions unavailable");
  const { DailyTaskConf: tasks } = definitions.parse(
    JSON.parse(response.body.toString("utf8")),
  );
  if (
    new Set(tasks.map((row) => row.id)).size !== tasks.length ||
    new Set(tasks.map((row) => row.completeCondition)).size !== tasks.length
  )
    throw Error("Ambiguous daily definitions");
  return new Map(tasks.map((row) => [row.completeCondition, row]));
}
export function dailyDefinitions(transport: WechatTransport = secureTransport) {
  let cached: { version: string; pending: ReturnType<typeof read> } | undefined;
  return async (send: Send) => {
    const ver = version.safeParse(await send("system_getdatabundlever")).data
      ?.dataBundleVer;
    if (!ver) return null;
    if (cached?.version !== ver)
      cached = { version: ver, pending: read(ver, transport) };
    const target = cached;
    try {
      return { version: ver, rows: await target.pending };
    } catch {
      if (cached === target) cached = undefined;
      return null;
    }
  };
}
export type DailyDefinitions = Awaited<
  ReturnType<ReturnType<typeof dailyDefinitions>>
>;
