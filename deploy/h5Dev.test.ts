import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  readFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { bundledH5, localH5, mountH5 } from "./h5Dev.ts";

const internal = [
  "assets/internal/config.json",
  "assets/internal/index.js",
  "assets/internal/import/09/0967b326a.1f618.json",
  "assets/internal/native/02/0275e94c-56a7-410f-bd1a-fc7483f7d14a.cea68.png",
];
const sdk = "src/assets/launcher/common/libs/platform/hortor/HSDK.turnpass.min";

test("H5 development mount serves one complete client layout with its platform and login helpers", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "h5-assets-"));
  const mount = mountH5(root);
  const server = createServer((req, res) =>
    mount(req, res, () => res.writeHead(404).end()),
  );
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const base = "http://127.0.0.1:" + addr.port + "/game/";
  const put = (name: string) => {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "/* test */");
  };
  for (const name of [
    ...internal,
    "style-mobile.1777a.css",
    "splash.85cfd.png",
    "src/settings.da7ef.js",
    "game-defines.a175e.js",
    "main.2a00e.js",
    "cocos2d-js-min.a5841.js",
    sdk + ".b480c.js",
    "patch.decrypted_readable.js",
    "sh1.js",
    // These belong to the other shell and must never be mixed in.
    "local-bootstrap.js",
    "patch.js",
    "platform-mock.js",
  ])
    put(name);
  const entry = () => fetch(base + "index.html");
  const oldPage = await entry();
  assert.equal(oldPage.status, 200);
  const oldHtml = await oldPage.text();
  const csp = oldPage.headers.get("content-security-policy") ?? "";
  assert.match(csp, /frame-ancestors 'self'/);
  assert.doesNotMatch(csp, /sandbox/);
  assert.match(csp, /connect-src 'self' https:\/\/xxz-xyzw\.hortorgames\.com /);
  assert.match(csp, /wss:\/\/xxz-xyzw\.hortorgames\.com/);
  assert.match(csp, /https:\/\/comb-platform\.hortorgames\.com/);
  assert.match(oldHtml, /patch\.decrypted_readable\.js/);
  assert.match(oldHtml, /main\.2a00e\.js/);
  assert.match(oldHtml, /bridge\.js/);
  assert.doesNotMatch(oldHtml, /sh1\.js/);
  assert.doesNotMatch(oldHtml, /\{\{/);

  // The new engine layout replaces every script and resource name.
  for (const name of [
    "assets/main.js",
    "assets/shell.css",
    "assets/cocos2d-js-min.js",
    "cocos-settings.js",
    "game-defines.js",
    sdk + ".js",
    "platform-mock.js",
    "sh1-bridge.js",
  ])
    put(name);
  const page = await entry();
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /assets\/main\.js/);
  assert.match(html, /platform-mock\.js/);
  assert.doesNotMatch(html, /sh1-bridge\.js/);
  assert.doesNotMatch(html, /\{\{|main\.2a00e|patch\.decrypted_readable/);
  for (const [, file] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    assert.equal((await fetch(base + file + "?v=1")).status, 200, file);
  }
  for (const name of [
    "main.2a00e.js",
    "local-bootstrap.js",
    "patch.js",
    "patch.decrypted_readable.js",
    "sh1.js",
  ]) {
    assert.equal((await fetch(base + name)).status, 404, name);
  }

  // A layout is all-or-nothing: one missing platform file closes the mount.
  rmSync(join(root, "platform-mock.js"));
  assert.equal((await entry()).status, 404);
  put("platform-mock.js");

  const bridge = await (await fetch(base + "bridge.js")).text();
  assert.match(bridge, /"sh1-bridge\.js"/);

  await t.test(
    "an embedded client contacts its parent and keeps storage local",
    () => {
      const origin = new URL(base).origin;
      const requests: string[] = [];
      const parent = {
        postMessage(message: { type: string }, target: string) {
          assert.equal(target, origin);
          requests.push(message.type);
        },
      };
      const sandbox = {
        origin,
        location: { origin },
        parent,
        opener: { postMessage: () => assert.fail("unexpected popup message") },
        localStorage: {},
        sessionStorage: {},
        setInterval: () => 1,
        addEventListener: () => {},
      };
      const nativeStorage = sandbox.localStorage;
      runInNewContext("globalThis.window = globalThis;\n" + bridge, sandbox);
      assert.ok(requests.includes("xyfb-h5-session-request"));
      assert.notEqual(sandbox.localStorage, nativeStorage);
      assert.notEqual(sandbox.localStorage, sandbox.sessionStorage);
    },
  );

  await t.test(
    "a launch without a workbench session never loads the account picker",
    async () => {
      const nativeLocalStorage = {};
      const nativeSessionStorage = {};
      const urlOrigin = new URL(base).origin;
      for (const origin of ["null", urlOrigin]) {
        const sandbox = {
          origin,
          location: { origin: urlOrigin },
          get localStorage() {
            if (origin === "null")
              throw new DOMException("Blocked", "SecurityError");
            return nativeLocalStorage;
          },
          get sessionStorage() {
            if (origin === "null")
              throw new DOMException("Blocked", "SecurityError");
            return nativeSessionStorage;
          },
          document: { createElement: () => assert.fail("unexpected script") },
        };
        const [local, session, ready]: [Storage, Storage, Promise<boolean>] =
          runInNewContext(
            "globalThis.window = globalThis;\n" +
              bridge +
              ";\n[window.localStorage, window.sessionStorage, window.__xyzwH5Ready]",
            sandbox,
          );
        assert.equal(await ready, false);
        if (origin === "null") {
          local.setItem("h5-test", "local");
          session.setItem("h5-test", "session");
          assert.equal(local.getItem("h5-test"), "local");
          assert.equal(session.getItem("h5-test"), "session");
        } else {
          assert.equal(local, nativeLocalStorage);
          assert.equal(session, nativeSessionStorage);
        }
      }
    },
  );

  assert.equal(
    (await fetch(base + "index.html", { method: "POST" })).status,
    405,
  );
  rmSync(join(root, "assets/main.js"));
  symlinkSync(join(root, "platform-mock.js"), join(root, "assets/main.js"));
  assert.equal((await entry()).status, 404);
});

test("the packaged game and local server use the same complete project assets", async (t) => {
  const files = bundledH5();
  const server = createServer((req, res) =>
    localH5(req, res, () => res.writeHead(404).end()),
  );
  t.after(() => {
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const base = "http://127.0.0.1:" + addr.port + "/game/";
  const html = String(files.get("index.html"));
  assert.doesNotMatch(html, /\{\{|file:\/\/|h5-client\.path/);
  for (const [, name] of html.matchAll(/(?:src|href)="([^"]+)"/g))
    assert.ok(name && files.has(name));
  assert.ok(files.has("bridge.js") && files.has("preview.js"));
  const nginx = readFileSync(
    new URL("./nginx/xyzw.conf", import.meta.url),
    "utf8",
  );
  for (const [name, bytes] of files) {
    const response = await fetch(base + name);
    assert.equal(response.status, 200, name);
    if (name === "index.html") {
      const policy = response.headers.get("content-security-policy");
      assert.ok(policy && nginx.includes(policy));
      assert.ok(!nginx.split("location ^~ /game/")[0]?.includes("unsafe-eval"));
    }
    assert.ok(
      Buffer.from(await response.arrayBuffer()).equals(Buffer.from(bytes)),
      name,
    );
  }
  for (const name of [
    "index.html.bak",
    "h5-client.path",
    "diagnose_require.js",
    "multi-game.html",
  ])
    assert.equal((await fetch(base + name)).status, 404);
});
