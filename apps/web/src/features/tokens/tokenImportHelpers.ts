import {
  CreateRoleRequestSchema,
  ImportUrlSchema,
  type CreateRoleRequest,
  type RoleSummary,
} from "@xyzw/contracts";

export interface DecodedTokenPreview {
  validBase64: boolean;
  roleId?: string;
  server?: string;
  rawLength: number;
}

export interface PendingBinUpload {
  id: string;
  file: File;
  roleId: string;
  status: "pending" | "uploading" | "done" | "error" | "cancelled";
  message?: string;
}

export function inspectBase64Token(raw: string): DecodedTokenPreview {
  const trimmed = raw.trim();
  if (!trimmed) return { validBase64: false, rawLength: 0 };
  try {
    const decoded = atob(trimmed.replace(/-/g, "+").replace(/_/g, "/"));
    const json: unknown = JSON.parse(decoded);
    if (json && typeof json === "object") {
      const rec = json as Record<string, unknown>;
      return {
        validBase64: true,
        roleId: typeof rec.roleId === "string" ? rec.roleId : undefined,
        server:
          typeof rec.server === "string"
            ? rec.server
            : typeof rec.serverId === "number"
              ? `S${rec.serverId}`
              : undefined,
        rawLength: trimmed.length,
      };
    }
  } catch {
    // Non-JSON base64 or opaque game token string is also allowed
  }
  return { validBase64: false, rawLength: trimmed.length };
}

export function parseUrlTokenSource(rawUrl: string): {
  valid: boolean;
  host?: string;
  token?: string;
  server?: string;
  name?: string;
  isInsecureHttp?: boolean;
  canUseProxy?: boolean;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { valid: false };
  try {
    const parsed = new URL(trimmed);
    const token =
      parsed.searchParams.get("token") ??
      parsed.searchParams.get("roleToken") ??
      parsed.searchParams.get("base64Token") ??
      undefined;
    const server =
      parsed.searchParams.get("server") ??
      parsed.searchParams.get("area") ??
      undefined;
    const name = parsed.searchParams.get("name") ?? undefined;
    const proxyCheck = ImportUrlSchema.safeParse({ url: trimmed });
    return {
      valid: true,
      host: parsed.host,
      token,
      server,
      name,
      isInsecureHttp: parsed.protocol === "http:",
      canUseProxy: proxyCheck.success,
    };
  } catch {
    return { valid: false, error: "请输入完整有效的 https:// 链接" };
  }
}

export function parseBatchLines(raw: string): {
  valid: CreateRoleRequest[];
  errors: string[];
} {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: [], errors: [] };

  if (trimmed.startsWith("[")) {
    try {
      const arr: unknown = JSON.parse(trimmed);
      if (!Array.isArray(arr)) {
        return { valid: [], errors: ["JSON 根节点必须为数组"] };
      }
      const valid: CreateRoleRequest[] = [];
      const errors: string[] = [];
      arr.forEach((item, idx) => {
        const res = CreateRoleRequestSchema.safeParse(item);
        if (res.success) valid.push(res.data);
        else
          errors.push(
            `第 ${idx + 1} 项：${res.error.issues[0]?.message ?? "格式无效"}`
          );
      });
      return { valid, errors };
    } catch {
      return { valid: [], errors: ["JSON 解析失败，请检查语法"] };
    }
  }

  const valid: CreateRoleRequest[] = [];
  const errors: string[] = [];
  trimmed.split(/\r?\n/).forEach((line, idx) => {
    const clean = line.trim();
    if (!clean || clean.startsWith("#")) return;
    const parts = clean.split("|").map((p) => p.trim());
    if (parts.length < 3) {
      errors.push(`第 ${idx + 1} 行：请使用「角色名|区服|Token」格式`);
      return;
    }
    const res = CreateRoleRequestSchema.safeParse({
      name: parts[0],
      server: parts[1],
      rawToken: parts.slice(2).join("|"),
      autoTaskEnabled: true,
    });
    if (res.success) valid.push(res.data);
    else
      errors.push(
        `第 ${idx + 1} 行：${res.error.issues[0]?.message ?? "字段无效"}`
      );
  });
  return { valid, errors };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function guessRoleIdFromFilename(
  filename: string,
  roles: RoleSummary[]
): string {
  if (roles.length === 0) return "";
  const stem = filename.replace(/\.bin$/i, "").toLowerCase();
  const matched = roles.filter(
    (role) =>
      stem.includes(role.name.toLowerCase()) ||
      (role.server.length >= 2 &&
        stem.includes(role.server.toLowerCase()) &&
        stem.includes(role.name.toLowerCase()))
  );
  return matched.length === 1 ? matched[0]!.id : "";
}
