import { execFileSync } from "node:child_process";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

// Only tracked sources and built workspace dist. No local files or node_modules.
const sha = process.env.GITHUB_SHA ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)) throw new Error("invalid release SHA");
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
function walk(path: string) {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) throw new Error("release cannot contain symbolic links");
  if (stat.isDirectory()) for (const name of readdirSync(path)) walk(join(path, name));
  else if (stat.isFile()) files.push(path);
  else throw new Error("release cannot contain special files");
}
for (const path of ["apps/api/dist", "apps/web/dist", "packages/shared/dist", "packages/contracts/dist", "packages/protocol/dist"]) walk(path);
for (const path of files) {
  if (path.includes("\n") || path.includes("\\") || path.startsWith("-") || lstatSync(path).isSymbolicLink()) throw new Error("unsafe release path");
  if (/(?:^|\/)(?:node_modules|\.git|data|backups?|logs|build)(?:\/|$)/.test(path)) throw new Error("private release path");
  if (/(?:^|\/)\.env(?:\.|$)/.test(path) && path !== "apps/api/.env.example") throw new Error("private environment file");
}
const output = resolve(process.argv[2] ?? "deploy/build/deployment.tar.gz");
mkdirSync(dirname(output), { recursive: true });
const staging = mkdtempSync(join(dirname(output), ".bundle-"));
try {
  for (const path of new Set(files)) {
    const target = join(staging, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(path, target);
  }
  writeFileSync(join(staging, "release.json"), JSON.stringify({ sha }) + "\n", { flag: "wx" });
  // Both GNU/BSD tar use a single root; no order-dependent -C and -T behavior.
  execFileSync("tar", ["-czf", output, "-C", staging, "--null", "-T", "-"], {
    input: [...new Set(files), "release.json"].join("\0") + "\0",
    env: { ...process.env, COPYFILE_DISABLE: "1" },
  });
} finally { rmSync(staging, { recursive: true, force: true }); }
console.log("Created deployment artifact for " + sha);
