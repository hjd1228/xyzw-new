import test from "node:test";
import assert from "node:assert/strict";
import { CreateTaskTemplateSchema } from "@xyzw/contracts";
import {
  loadLegacyLocalTemplates,
  parseImportedTemplatesJson,
  pickValidRoleSettingValues,
  removeLegacyLocalTemplates,
  summarizeTemplateValues,
  toCreateTaskTemplatePayload,
} from "@/features/task-control/templates";

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: mockStorage },
  });
  return {
    store,
    restore: () => {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: originalWindow,
      });
    },
  };
}

test("pickValidRoleSettingValues strips unknown keys without injecting Zod defaults", () => {
  const picked = pickValidRoleSettingValues({
    "daily.claimHangup": true,
    "club.saltWarSignup": true,
    "unknown.legacyKey": true,
  });

  assert.deepEqual(picked, {
    "daily.claimHangup": true,
    "club.saltWarSignup": true,
  });
  assert.equal(Object.keys(picked).length, 2);
});

test("toCreateTaskTemplatePayload produces strict contract payload with deduplicated modules", () => {
  const payload = toCreateTaskTemplatePayload({
    name: "  主力日清  ",
    values: { "daily.claimHangup": true, "dungeon.dreamAutoClear": true },
    schedule: {
      cronExpression: " 0 8 * * * ",
      enabledModules: ["daily-tasks", "daily-tasks", "camp-challenge"],
    },
  });

  assert.ok(payload);
  assert.equal(CreateTaskTemplateSchema.safeParse(payload).success, true);
  assert.equal(payload.name, "主力日清");
  assert.deepEqual(payload.schedule?.enabledModules, [
    "daily-tasks",
    "camp-challenge",
  ]);
  assert.equal("id" in payload, false);
  assert.equal("updatedAt" in payload, false);

  // Reject empty values
  assert.equal(
    toCreateTaskTemplatePayload({ name: "空模板", values: {} }),
    null
  );
});

test("parseImportedTemplatesJson strips client ids and summarizes executable vs unimplemented switches", () => {
  const raw = JSON.stringify([
    {
      id: "legacy-client-id-1",
      name: "日常 + 梦境",
      values: {
        "club.saltWarSignup": true,
        "dungeon.dreamAutoClear": true,
        "treasure.buyPack1": true,
      },
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ]);

  const { templates, error } = parseImportedTemplatesJson(raw);
  assert.equal(error, undefined);
  assert.equal(templates.length, 1);
  assert.equal("id" in templates[0]!, false);

  const summary = summarizeTemplateValues(templates[0]!.values);
  assert.deepEqual(summary, {
    executableSwitches: 2,
    unimplementedSwitches: 1,
  });

  assert.ok(parseImportedTemplatesJson("{broken").error);
  assert.ok(parseImportedTemplatesJson("[]").error);
});

test("legacy local template helpers load valid entries and remove only selected migrated ids", () => {
  const env = installMockLocalStorage();
  try {
    env.store.set(
      "xyzw.role-task-templates.v1",
      JSON.stringify([
        {
          id: "tpl_1",
          name: "本地模板A",
          values: { "daily.claimHangup": true },
        },
        {
          id: "tpl_2",
          name: "本地模板B",
          values: { "living.weeklyQuiz": true },
          schedule: { cronExpression: "0 9 * * *", enabledModules: ["daily-tasks"] },
        },
        {
          id: "tpl_invalid",
          name: "无效模板",
          values: {},
        },
      ])
    );

    const loaded = loadLegacyLocalTemplates();
    assert.equal(loaded.length, 2);
    assert.deepEqual(
      loaded.map((t) => t.localId),
      ["tpl_1", "tpl_2"]
    );

    removeLegacyLocalTemplates(["tpl_1"]);
    const remaining = loadLegacyLocalTemplates();
    assert.deepEqual(
      remaining.map((t) => t.localId),
      ["tpl_2"]
    );

    removeLegacyLocalTemplates(["tpl_2"]);
    assert.equal(loadLegacyLocalTemplates().length, 0);
  } finally {
    env.restore();
  }
});
