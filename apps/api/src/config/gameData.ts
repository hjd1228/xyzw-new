import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { H5FeatureIdSchema, H5BundleSchema } from "@xyzw/contracts";
import { z } from "zod";
import type { Env } from "./env.js";

function read(path: string, limit: number) {
  const file = statSync(path);
  if (!file.isFile() || !file.size || file.size > limit)
    throw new Error("游戏配置文件大小无效");
  return readFileSync(path);
}
const manifest = z.record(
  H5FeatureIdSchema,
  z.union([
    z.string().regex(/^[0-9a-f]{64}$/),
    z.strictObject({
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      name: z.string().trim().min(1).max(64),
      category: z.string().trim().min(1).max(32),
      version: z.string().trim().min(1).max(64).optional(),
    }),
  ]),
);
const questions = z
  .array(
    z.object({ name: z.string().trim().max(512), value: z.literal([1, 2]) }),
  )
  .max(10000);
export const questionKey = (name: string) =>
  name.replace(/\s+/g, "").toLowerCase();
export function gameData(
  env: Pick<Env, "H5_FEATURE_MANIFEST" | "STUDY_ANSWERS_PATH">,
) {
  const features: {
    id: string;
    name: string;
    category: string;
    version?: string;
    published: boolean;
  }[] = [];
  const bundles = new Map<string, string>();
  const answers = new Map<string, number>();
  try {
    if (env.H5_FEATURE_MANIFEST) {
      const path = env.H5_FEATURE_MANIFEST;
      const approved = manifest.parse(
        JSON.parse(read(path, 8192).toString("utf8")),
      );
      for (const [id, entry] of Object.entries(approved)) {
        const digest = typeof entry === "string" ? entry : entry.sha256;
        features.push({
          id,
          name: typeof entry === "string" ? id : entry.name,
          category: typeof entry === "string" ? id.charAt(0) : entry.category,
          version: typeof entry === "string" ? undefined : entry.version,
          published: true,
        });
        const name = id + ".js";
        const bytes = read(join(dirname(path), name), 512 * 1024);
        if (createHash("sha256").update(bytes).digest("hex") !== digest)
          throw new Error("Digest mismatch");
        bundles.set(
          name,
          H5BundleSchema.parse(
            new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(
              bytes,
            ),
          ),
        );
      }
    }
    if (env.STUDY_ANSWERS_PATH) {
      const rows = questions.parse(
        JSON.parse(read(env.STUDY_ANSWERS_PATH, 2097152).toString("utf8")),
      );
      for (const { name, value } of rows) {
        if (!name) continue;
        const key = questionKey(name);
        answers.set(
          key,
          answers.has(key) && answers.get(key) !== value ? 0 : value,
        );
      }
    }
  } catch {
    throw new Error("请检查 H5 功能清单、脚本摘要和答题文件配置");
  }
  return { bundles, answers, features };
}
