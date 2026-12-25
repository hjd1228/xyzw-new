import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import test from "node:test";
import WebSocket, { WebSocketServer } from "ws";
import { bon } from "../bon/codec.js";
import { parseSalt, parseClubAnnouncement } from "../commands/reports.js";
import { createClient } from "./client.js";
import { decodeFrame, encodeFrame } from "./frame.js";

test(
  "loopback WSS separates role, lineup and report replies and rejects bad frames",
  {
    timeout: 15000,
  },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "xyzw-wss-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const conf = join(dir, "openssl.cnf");
    const certPath = join(dir, "cert.pem");
    const keyPath = join(dir, "key.pem");
    writeFileSync(
      conf,
      [
        "[req]",
        "distinguished_name=dn",
        "prompt=no",
        "x509_extensions=ext",
        "[dn]",
        "CN=localhost",
        "[ext]",
        "subjectAltName=IP:127.0.0.1",
      ].join("\n"),
    );
    const generated = spawnSync("openssl", [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-keyout",
      keyPath,
      "-out",
      certPath,
      "-config",
      conf,
    ]);
    if (
      generated.error &&
      "code" in generated.error &&
      generated.error.code === "ENOENT"
    )
      return t.skip("OpenSSL CLI unavailable");
    assert.equal(generated.status, 0);
    const cert = readFileSync(certPath);
    const server = createServer({ cert, key: readFileSync(keyPath) });
    const wss = new WebSocketServer({ server });
    t.after(() => {
      for (const peer of wss.clients) peer.terminate();
      wss.close();
      server.close();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const client = createClient(
      {
        endpoint: "wss://game.example.org/ws",
        allowedHosts: ["game.example.org"],
        commandTimeoutMs: 2000,
      },
      () => new WebSocket("wss://127.0.0.1:" + address.port, { ca: cert }),
    );
    const role = {
      roleId: 123,
      name: "test",
      diamond: 46,
      gold: 12,
      items: { 1016: { num: 8 } },
    };
    const presetTeamInfo = {
      useTeamId: 1,
      presetTeamInfo: { 1: { teamInfo: { 0: 101 } } },
    };
    const seen: string[] = [];
    wss.on("connection", (peer) => {
      peer.on("message", (bytes) => {
        assert.ok(Buffer.isBuffer(bytes));
        const { cmd, seq } = decodeFrame(bytes, 4096);
        assert.ok(cmd);
        seen.push(cmd);
        const reply = (name: string, data: object, resp?: number) =>
          peer.send(
            encodeFrame({
              cmd: name,
              body: bon.encode(data),
              ...(resp ? { resp } : {}),
            }),
          );
        switch (cmd) {
          case "role_getroleinfo":
            reply("PresetTeam_GetInfoResp", { presetTeamInfo }, seq);
            reply("Role_GetRoleInfoResp", { role }, seq);
            break;
          case "presetteam_getinfo":
            reply("PresetTeam_GetInfoResp", { presetTeamInfo });
            break;
          case "legionwar_getdetails":
            reply("LegionWar_GetDetailsResp", {
              roleDetailsList: [{ roleId: 123, winCnt: 2 }],
            });
            break;
          case "legion_getinfobyid":
            reply("LegionGetInfoByIdResp", {
              legionData: { id: 7, announcement: "龍盟" },
            });
            break;
          case "arena_startarea":
          case "arena_getareatarget":
          case "arena_getbattlerecord":
          case "role_gettargetteam":
          case "arena_getarearank":
          case "rank_getserverrank":
          case "legion_getarearank":
          case "legionwar_getgoldmonthwarrank":
          case "evotower_getlegionjoinmembers":
          case "legion_getinfo":
          case "fight_startpvp":
            reply(
              cmd === "legion_getinfo"
                ? "legion_getinforresp"
                : cmd.replaceAll("_", "") + "resp",
              { board: cmd },
            );
            break;
          case "evotower_getinfo":
            reply("EvoTowerInfoResp", { level: 2 });
            break;
          case "item_batchclaimboxpointreward":
            reply("Item_OpenBoxResp", { reward: [] }, seq);
            break;
          case "study_startgame":
            reply("StudyResp", { questionList: [] });
            break;
          case "mergebox_getinfo":
            reply("MergeBoxInfoResp", { level: 3 });
            break;
          case "club_getinfo":
            peer.send(Buffer.from([0, 1]));
            break;
          default:
            assert.fail("Unexpected command");
        }
      });
    });
    await client.connect("test", randomUUID());
    t.after(() => client.disconnect("test"));
    const send = (command: string, payload = {}) =>
      client.sendCommand("test", { command, payload });
    assert.deepEqual((await send("role_getroleinfo")).data, { role });
    assert.deepEqual((await send("presetteam_getinfo")).data, {
      presetTeamInfo,
    });
    const report = await send("legionwar_getdetails", { date: "2026/12/12" });
    assert.equal(parseSalt(report.data).kills, 2);
    const club = await send("legion_getinfobyid", { legionId: "7" });
    assert.equal(parseClubAnnouncement(club.data, "7").announcement, "龍盟");
    assert.deepEqual((await send("evotower_getinfo")).data, { level: 2 });
    assert.deepEqual((await send("item_batchclaimboxpointreward")).data, {
      reward: [],
    });
    assert.deepEqual((await send("study_startgame")).data, {
      questionList: [],
    });
    assert.deepEqual((await send("mergebox_getinfo", { actType: 1 })).data, {
      level: 3,
    });
    for (const [cmd, payload] of [
      ["arena_startarea", {}],
      ["arena_getareatarget", { refresh: true }],
      ["arena_getbattlerecord", {}],
      ["role_gettargetteam", { targetId: 2 }],
      ["arena_getarearank", { rankType: 0 }],
      ["arena_getarearank", { rankType: 1 }],
      ["rank_getserverrank", {}],
      ["legion_getarearank", {}],
      ["legionwar_getgoldmonthwarrank", { startRank: 101, endRank: 200 }],
      ["evotower_getlegionjoinmembers", {}],
      ["legion_getinfo", {}],
      ["fight_startpvp", { targetId: 2, battleVersion: 7 }],
    ] as const)
      assert.deepEqual((await send(cmd, payload)).data, { board: cmd });
    assert.equal((await send("club_getinfo")).errorMessage, "游戏回包解析失败");
    assert.equal(client.getStatus("test"), "disconnected");
    assert.equal(seen.length, 21);
  },
);
