import test from "node:test";
import assert from "node:assert/strict";
import { checkH5Client } from "@/features/game/h5Client";
import { isDreamDungeonOpen } from "@/features/task-control/constants";

test("checkH5Client distinguishes deployed client, 404, SPA fallback, and invalid content-type", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response("not found", { status: 404 })) as typeof fetch;
    assert.equal(
      await checkH5Client(new AbortController().signal),
      "本站尚未部署 H5 游戏客户端。"
    );

    globalThis.fetch = (async () =>
      new Response("<html><title>xyzw-workbench</title><script></script></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      })) as typeof fetch;
    assert.equal(
      await checkH5Client(new AbortController().signal),
      "本站尚未部署 H5 游戏客户端。"
    );

    globalThis.fetch = (async () =>
      new Response("plain", {
        status: 200,
        headers: { "content-type": "text/plain" },
      })) as typeof fetch;
    assert.equal(
      await checkH5Client(new AbortController().signal),
      "游戏入口文件无效，请检查客户端部署。"
    );

    globalThis.fetch = (async () =>
      new Response("<html><body><canvas id='game'></canvas></body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      })) as typeof fetch;
    assert.equal(await checkH5Client(new AbortController().signal), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("isDreamDungeonOpen follows Shanghai Sun/Mon/Wed/Thu schedule", () => {
  // 2026-12-13 is Sunday, 2026-12-14 is Monday, 2026-12-15 is Tuesday (Shanghai)
  assert.equal(isDreamDungeonOpen(new Date("2026-12-13T12:00:00+08:00")), true);
  assert.equal(isDreamDungeonOpen(new Date("2026-12-14T12:00:00+08:00")), true);
  assert.equal(isDreamDungeonOpen(new Date("2026-12-15T12:00:00+08:00")), false);
  assert.equal(isDreamDungeonOpen(new Date("2026-12-16T12:00:00+08:00")), true);
  assert.equal(isDreamDungeonOpen(new Date("2026-12-17T12:00:00+08:00")), true);
  assert.equal(isDreamDungeonOpen(new Date("2026-12-18T12:00:00+08:00")), false);
  assert.equal(isDreamDungeonOpen(new Date("2026-12-19T12:00:00+08:00")), false);
});
