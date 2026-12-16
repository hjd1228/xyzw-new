export const h5ClientPath =
  (import.meta.env?.BASE_URL ?? "/") + "game/index.html";

const missing = "本站尚未部署 H5 游戏客户端。";
const invalid = "游戏入口文件无效，请检查客户端部署。";
const failed = "暂时无法读取游戏入口，请稍后重新检查。";

// Never execute the client or acquire a role lease during this check.
export async function checkH5Client(signal: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(h5ClientPath, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    if (res.status === 404) return missing;
    if (!res.ok) return failed;
    if (!res.headers.get("content-type")?.startsWith("text/html")) return invalid;
    const html = await res.text();
    // A hosting provider may rewrite unknown routes to the workbench's SPA.
    if (html.includes("xyzw-workbench")) return missing;
    return /<(?:canvas|script)\b/i.test(html) ? null : invalid;
  } catch (error) {
    if (signal.aborted) throw error;
    return failed;
  }
}
