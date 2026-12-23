import test from "node:test";
import assert from "node:assert/strict";
import {
  createStubProtocolAdapter,
  type GameProtocolAdapter,
} from "@xyzw/shared";
import { commands, type CommandName } from "@xyzw/protocol";
import * as c from "@xyzw/contracts";
import { fixture, account, key } from "../../test/client.js";

test("lineup restore requires a fresh preview, checks ownership and verifies each move", async (t) => {
  let team: Record<number, number> = { 0: 20, 2: 10, 4: 30 };
  let active = 1,
    owned = false,
    ignore = false;
  const changes: string[] = [];
  const adapter: GameProtocolAdapter = {
    ...createStubProtocolAdapter(),
    getStatus: () => "disconnected",
    async sendCommand(_, request) {
      const { command, payload } = request;
      commands[command as CommandName].payload.parse(payload ?? {});
      let data: unknown = {};
      switch (command) {
        case "presetteam_getinfo":
          data = {
            presetTeamInfo: {
              useTeamId: active,
              presetTeamInfo: {
                1: { teamInfo: {} },
                6: {
                  teamInfo: Object.fromEntries(
                    Object.entries(team).map(([position, id]) => [
                      position,
                      { id },
                    ]),
                  ),
                },
              },
            },
          };
          break;
        case "role_getroleinfo":
          data = {
            role: {
              heroes: owned ? { 10: {}, 20: {}, 30: {} } : { 10: {}, 20: {} },
            },
          };
          break;
        case "presetteam_saveteam":
          changes.push(command);
          active = Number(payload?.teamId);
          break;
        case "hero_gointobattle": {
          changes.push(command);
          if (ignore) break;
          const hero = Number(payload?.heroId),
            slot = Number(payload?.slot);
          const other = Object.keys(team).find((p) => team[Number(p)] === hero);
          const original = team[slot];
          if (other !== undefined) {
            if (original) team[Number(other)] = original;
            else delete team[Number(other)];
          }
          team[slot] = hero;
          break;
        }
        case "hero_gobackbattle":
          changes.push(command);
          delete team[Number(payload?.slot)];
          break;
        default:
          throw new Error("Unexpected command");
      }
      return { ok: true, command, data };
    },
  };
  const client = fixture(t, undefined, { adapter }),
    a = await client(),
    b = await client();
  await a.call("register", 200, account());
  await b.call("register", 200, {
    ...account(),
    username: "Other",
    email: "other@example.org",
  });
  const { id } = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "A", server: "1", rawToken: key() }),
  );
  const path = "/game/roles/" + id + "/lineups";
  const preset = c.CloudLineupSchema.parse(
    await a.call(path, 200, { teamId: 6, name: "test", scenario: "推图" }),
  );
  assert.deepEqual(
    preset.slots.map((s) => s.slot),
    [1, 3, 5],
  );
  const apply = path + "/" + preset.id + "/apply";
  team = { 0: 10, 1: 40, 2: 20 };
  const prepare = async () => {
    const preview = c.LineupPreviewSchema.parse(
      await a.call(path + "/" + preset.id + "/preview", 200, {
        expectedUpdatedAt: preset.updatedAt,
      }),
    );
    return {
      expected: preview.current,
      preview: {
        expectedUpdatedAt: preview.updatedAt,
        previewHash: preview.previewHash,
      },
    };
  };
  const input = await prepare();
  await b.call(apply, 404, input);
  await a.call(apply, 400);
  await a.call(apply, 409, { ...input, expected: preset.snapshot });
  await a.call(apply, 400, {
    ...input,
    expected: {
      teamId: 6,
      heroes: [input.expected.heroes[0], input.expected.heroes[0]],
    },
  });
  await a.call(apply, 409, input);
  assert.equal(changes.length, 0);
  owned = true;
  ignore = true;
  await a.call(apply, 409, await prepare());
  assert.deepEqual(changes, ["presetteam_saveteam", "hero_gointobattle"]);
  ignore = false;
  const applied = c.TeamsSchema.parse(await a.call(apply, 200, await prepare()));
  assert.equal(applied.active, 6);
  assert.deepEqual(applied.items[1], preset.snapshot);
  assert.deepEqual(changes.slice(2), [
    "hero_gointobattle",
    "hero_gointobattle",
    "hero_gobackbattle",
  ]);
  await a.call(apply, 200, await prepare());
  assert.equal(changes.length, 5);
});

test("asset snapshots project known fields, preserve positions and verify optional toy and fish changes", async (t) => {
  let toy = 8,
    artifact = 55,
    pearl = 11;
  const writes: string[] = [];
  const adapter: GameProtocolAdapter = {
    ...createStubProtocolAdapter(),
    getStatus: () => "disconnected",
    async sendCommand(_, { command, payload }) {
      commands[command as CommandName].payload.parse(payload ?? {});
      let data: unknown = {};
      if (command === "presetteam_getinfo")
        data = {
          presetTeamInfo: {
            useTeamId: 1,
            presetTeamInfo: {
              1: {
                weapon: { weaponId: toy },
                teamInfo: { 0: { heroId: 123, pearlId: pearl } },
              },
            },
          },
        };
      else if (command === "role_getroleinfo")
        data = {
          role: {
            heroes: {
              123: {
                artifactId: artifact,
                equipment: {
                  1: { level: 10, privateField: "hidden", curEnchantUId: 42 },
                },
              },
            },
            pearlMap: { 11: { skillId: 9, artifactId: pearl ? 55 : 0 } },
            artifactBooks: { 33: { artifactId: 55 } },
            legionResearch: { 2: 12 },
            lordWeapon: { 8: { weaponId: 8 } },
          },
        };
      else if (command === "lordweapon_changedefaultweapon") {
        toy = Number(payload?.weaponId);
        writes.push(command);
      } else if (command === "artifact_load") {
        artifact = Number(payload?.itemId);
        pearl = Number(payload?.pearlId);
        writes.push(command);
      } else throw new Error("Unexpected command");
      return { ok: true, command, data };
    },
  };
  const a = await fixture(t, undefined, { adapter })();
  await a.call("register", 200, account());
  const { id } = c.RoleSummarySchema.parse(
    await a.call("/roles", 200, { name: "A", server: "S", rawToken: key() }),
  );
  const path = "/game/roles/" + id + "/lineups";
  const saved = c.CloudLineupSchema.parse(
    await a.call(path, 200, { teamId: 1, name: "test", scenario: "推图" }),
  );
  assert.equal(saved.snapshot?.heroes[0]?.fish, 33);
  assert.equal(saved.snapshot?.heroes[0]?.enchant?.[1], 42);
  assert.ok(!JSON.stringify(saved).includes("hidden"));
  const apply = path + "/" + saved.id + "/apply";
  toy = 1;
  artifact = 0;
  pearl = 0;
  const preview = c.LineupPreviewSchema.parse(
    await a.call(path + "/" + saved.id + "/preview", 200, {
      expectedUpdatedAt: saved.updatedAt,
    }),
  );
  const input = {
    expected: preview.current,
    preview: {
      expectedUpdatedAt: preview.updatedAt,
      previewHash: preview.previewHash,
    },
  };
  const before = c.TeamsSchema.parse(await a.call(apply, 200, input));
  assert.ok(before.assetChecks?.some((a) => a.status === "different"));
  assert.equal(writes.length, 0);
  const restored = c.TeamsSchema.parse(
    await a.call(apply, 200, {
      ...input,
      restoreAssets: true,
    }),
  );
  assert.deepEqual(writes, ["lordweapon_changedefaultweapon", "artifact_load"]);
  assert.equal(restored.assetChecks?.length, 6);
  assert.ok(restored.assetChecks?.every((a) => a.status === "matched"));
});
