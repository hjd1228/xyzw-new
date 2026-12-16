import { z } from "zod";
import {
  CreateTaskTemplateSchema,
  GameModuleKeySchema,
  RoleSettingValuesSchema,
  type CreateTaskTemplate,
  type RoleSettingValues,
  type RoleTaskTemplate,
} from "@xyzw/contracts";
import type { GameModuleKey } from "@xyzw/shared";
import { UNIMPLEMENTED_SETTINGS_MAP } from "@/features/role-settings/support";

export type { CreateTaskTemplate, RoleTaskTemplate };

const LEGACY_STORAGE_KEY = "xyzw.role-task-templates.v1";

const LegacyScheduleSchema = z.object({
  cronExpression: z.string().trim().min(9).max(64),
  enabledModules: z.array(GameModuleKeySchema),
});

const LegacyLocalTemplateSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(48),
  values: z.record(z.string(), z.unknown()),
  schedule: LegacyScheduleSchema.optional(),
  updatedAt: z.string().optional(),
});

export interface LegacyLocalTemplate {
  localId: string;
  name: string;
  values: Partial<RoleSettingValues>;
  schedule?: TemplateScheduleSnapshot;
  updatedAt?: string;
}

export type TemplateScheduleSnapshot = {
  cronExpression: string;
  enabledModules: GameModuleKey[];
};

const PartialRoleValuesSchema = RoleSettingValuesSchema.partial();

export function pickValidRoleSettingValues(
  raw: Record<string, unknown>
): Partial<RoleSettingValues> {
  const result: Record<string, unknown> = {};
  const shape = RoleSettingValuesSchema.shape;
  for (const [key, val] of Object.entries(raw)) {
    if (Object.hasOwn(shape, key)) {
      result[key] = val;
    }
  }
  const parsed = PartialRoleValuesSchema.safeParse(result);
  if (!parsed.success) return {};
  // Strip any keys not present in the original input (Zod v4 default protection)
  const clean: Partial<RoleSettingValues> = {};
  for (const key of Object.keys(result) as Array<keyof RoleSettingValues>) {
    if (key in parsed.data && parsed.data[key] !== undefined) {
      (clean as Record<string, unknown>)[key] = parsed.data[key];
    }
  }
  return clean;
}

export function normalizeTemplateSchedule(
  schedule?: TemplateScheduleSnapshot | null
): TemplateScheduleSnapshot | undefined {
  if (!schedule) return undefined;
  const cronExpression = schedule.cronExpression.trim();
  const enabledModules = Array.from(new Set(schedule.enabledModules)).slice(0, 7);
  return { cronExpression, enabledModules };
}

export function toCreateTaskTemplatePayload(input: {
  name: string;
  values: Partial<RoleSettingValues>;
  schedule?: TemplateScheduleSnapshot | null;
}): CreateTaskTemplate | null {
  const cleanValues = pickValidRoleSettingValues(
    input.values as Record<string, unknown>
  );
  const candidate = {
    name: input.name.trim(),
    values: cleanValues,
    ...(input.schedule
      ? { schedule: normalizeTemplateSchedule(input.schedule) }
      : {}),
  };
  const parsed = CreateTaskTemplateSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function loadLegacyLocalTemplates(): LegacyLocalTemplate[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const items: LegacyLocalTemplate[] = [];
    for (const entry of data) {
      const parsed = LegacyLocalTemplateSchema.safeParse(entry);
      if (!parsed.success) continue;
      const validValues = pickValidRoleSettingValues(parsed.data.values);
      if (Object.keys(validValues).length === 0) continue;
      items.push({
        localId: parsed.data.id,
        name: parsed.data.name,
        values: validValues,
        schedule: normalizeTemplateSchedule(parsed.data.schedule),
        updatedAt: parsed.data.updatedAt,
      });
    }
    return items;
  } catch {
    return [];
  }
}

export function removeLegacyLocalTemplates(localIds: readonly string[]): void {
  if (localIds.length === 0) return;
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return;
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return;
    const removeSet = new Set(localIds);
    const remaining = data.filter(
      (entry) =>
        !(
          typeof entry === "object" &&
          entry !== null &&
          "id" in entry &&
          typeof (entry as { id?: unknown }).id === "string" &&
          removeSet.has((entry as { id: string }).id)
        )
    );
    if (remaining.length === 0) {
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } else {
      window.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(remaining));
    }
  } catch {
    // Ignore storage restriction errors.
  }
}

export function summarizeTemplateValues(
  values: Partial<RoleSettingValues>
): { executableSwitches: number; unimplementedSwitches: number } {
  let executableSwitches = 0;
  let unimplementedSwitches = 0;
  for (const [key, val] of Object.entries(values)) {
    if (val !== true) continue;
    if (UNIMPLEMENTED_SETTINGS_MAP[key]) {
      unimplementedSwitches += 1;
    } else {
      executableSwitches += 1;
    }
  }
  return { executableSwitches, unimplementedSwitches };
}

export function parseImportedTemplatesJson(raw: string): {
  templates: CreateTaskTemplate[];
  error?: string;
} {
  try {
    const data: unknown = JSON.parse(raw);
    const list = Array.isArray(data) ? data : [data];
    const valid: CreateTaskTemplate[] = [];
    for (const item of list) {
      if (typeof item !== "object" || item === null) continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.name !== "string" || typeof rec.values !== "object" || rec.values === null) {
        continue;
      }
      const rawSchedule =
        typeof rec.schedule === "object" && rec.schedule !== null
          ? (rec.schedule as TemplateScheduleSnapshot)
          : undefined;
      const payload = toCreateTaskTemplatePayload({
        name: rec.name,
        values: rec.values as Partial<RoleSettingValues>,
        schedule: rawSchedule,
      });
      if (payload) {
        valid.push(payload);
      }
    }
    if (valid.length === 0) {
      return { templates: [], error: "未识别到符合当前契约的任务模板 JSON（需包含 name 与至少一项有效设置 values）。" };
    }
    return { templates: valid };
  } catch {
    return { templates: [], error: "JSON 格式无效，请检查内容后重试。" };
  }
}
