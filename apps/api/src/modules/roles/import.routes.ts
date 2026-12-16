import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { and, asc, eq, isNull, lte } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import * as c from "@xyzw/contracts";
import { H5_BIN_MAX_BYTES } from "@xyzw/protocol";
import type { GameProtocolAdapter } from "@xyzw/shared";
import type { Env } from "../../config/env.js";
import type { Db } from "../../db/client.js";
import { roles as roleTable, type Role } from "../../db/schema/roles.js";
import { bindings, scannedRoles } from "../../db/schema/game.js";
import { bins } from "../../db/schema/workbench.js";
import type { Scheduler } from "../../scheduler/tasks.js";
import { identity, iso, type Sessions } from "../../plugins/auth.js";
import {
  ApiError,
  success,
  missing,
  conflict,
} from "../../plugins/errorHandler.js";
import { response } from "../auth/auth.routes.js";
import { upload, multipartOptions } from "../bins/bins.routes.js";
import multipart from "@fastify/multipart";
import { seal, unseal, sealBytes, unsealBytes } from "../auth/crypto.js";
import { h5Identity } from "../game/h5Bin.js";
import { paused, readSettings } from "./settings.js";
import {
  AccountExchangeError,
  accountBin,
  createQrCode,
  currentGameProfile,
  exchangeLogin,
  GameResponseError,
  listGameRoles,
  pollQrCode,
  roleLoginToken,
  type DirectRole,
} from "../wechat/direct.js";
import {
  binMetadata,
  accountDigest,
  linkRoleFile,
  matchingRoleFiles,
  recordScanIdentity,
  sameImportedRole,
  saveScannedBin,
} from "../wechat/roleFiles.js";
import { secureTransport, type WechatTransport } from "../wechat/transport.js";
import {
  checkHost,
  validated,
  unavailable,
  upstreamError,
  type Exchange,
} from "./remote.js";

const external = c.CreateRoleRequestSchema.omit({
  autoTaskEnabled: true,
}).strict();
const grant = z.string().min(16).max(4096);
const binding = z.strictObject({
  grant,
  id: c.AuthorizedRoleSchema.shape.id,
  origin: z.url(),
});
type Scan = {
  session: string;
  expiresAt: string;
  mode: "proxy" | "direct";
  handle?: string;
  uuid?: string;
  busy: boolean;
  approved: boolean;
  failure?: string;
  preview?: {
    uploadToken: string;
    roleId: string;
    filename: string;
    encrypted: Buffer;
  };
  direct?: {
    combUser: Record<string, unknown>;
    roles: Map<string, DirectRole>;
  };
};
export function importRoutes(
  instance: FastifyInstance,
  db: Db,
  env: Env,
  adapter: GameProtocolAdapter,
  tasks: Scheduler,
  auth: Sessions,
  exchange: Exchange,
  wechatTransport: WechatTransport,
  insert: (owner: string, input: c.CreateRoleRequest) => Role | undefined,
  summary: (role: Role) => c.RoleSummary,
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const headers = c.CsrfHeaderSchema.loose(),
    config = { rateLimit: { max: 5, timeWindow: "1 minute" } };
  app.post(
    "/api/v1/roles/import-url-proxy",
    {
      config,
      schema: {
        headers,
        body: c.ImportUrlSchema,
        response: response(c.RoleSummarySchema),
      },
    },
    async (req) => {
      if (!env.IMPORT_ALLOWED_HOSTS) throw unavailable();
      const url = new URL(req.body.url);
      checkHost(url, env.IMPORT_ALLOWED_HOSTS);
      const remote = await validated(exchange(url), external);
      const row = insert(auth.current(req).user.id, {
        ...remote,
        name: req.body.name ?? remote.name,
        server: req.body.server ?? remote.server,
      });
      if (!row) throw conflict();
      tasks.roleChanged(row);
      return success(req, summary(row));
    },
  );
  function fitName(label: string, suffix = "") {
    const tail = suffix.slice(-48).replace(/^[\uDC00-\uDFFF]/u, "");
    return (
      label
        .trim()
        .slice(0, 64 - tail.length)
        .replace(/[\uD800-\uDBFF]$/u, "")
        .trimEnd() + tail
    );
  }
  const scans = new Map<string, Scan>();
  const base = "/api/v1/wechat-proxy",
    byId = base + "/:scanId",
    params = c.ScanParamsSchema;
  const origin = env.AUTHORIZED_GAME_ORIGIN;
  // A configured authorization service stays authoritative. Otherwise the
  // built-in WeChat/Hortor scan chain handles the flow directly.
  const directScan = !origin && env.WECHAT_DIRECT_SCAN;
  app.get(
    base + "/availability",
    { schema: { response: response(c.WechatAvailabilitySchema) } },
    async (req) =>
      success(req, {
        configured: (!!origin && !!env.AUTHORIZED_GAME_KEY) || directScan,
      }),
  );
  function provider<S extends z.ZodType>(
    path: string,
    body: object,
    schema: S,
  ) {
    if (!origin || !env.AUTHORIZED_GAME_KEY) throw unavailable();
    const url = new URL(path, origin);
    checkHost(url, [new URL(origin).hostname]);
    return validated(exchange(url, body, env.AUTHORIZED_GAME_KEY), schema);
  }
  function sameOrigin(value: string) {
    const url = new URL(value);
    return (
      url.origin === origin &&
      !url.username &&
      !url.password &&
      !url.hash &&
      !url.search
    );
  }
  const cleanup = setInterval(() => {
    for (const [id, s] of scans) if (s.expiresAt <= iso()) scans.delete(id);
  }, 30000).unref();
  app.addHook("onClose", async () => {
    clearInterval(cleanup);
    scans.clear();
  });
  app.post(
    base + "/qrconnect",
    { config, schema: { headers, response: response(c.ScanStartSchema) } },
    async (req) => {
      const session = identity(req).session.id;
      if (scans.size >= 1000) throw conflict();
      if (directScan) {
        const qr = await createQrCode(wechatTransport);
        const scanId = randomUUID(),
          expiresAt = iso(Date.now() + 180000);
        for (const [id, s] of scans)
          if (s.session === session) scans.delete(id);
        scans.set(scanId, {
          session,
          expiresAt,
          mode: "direct",
          uuid: qr.uuid,
          busy: false,
          approved: false,
        });
        return success(req, { scanId, qrUrl: qr.qrUrl, expiresAt });
      }
      const row = await provider(
        "/wechat/qr",
        {},
        z.strictObject({
          handle: grant,
          qrUrl: z.url().refine(sameOrigin),
          expiresAt: z.iso.datetime(),
        }),
      );
      auth.current(req);
      const scanId = randomUUID(),
        expiresAt = iso(
          Math.min(Date.parse(row.expiresAt), Date.now() + 180000),
        );
      if (expiresAt <= iso()) throw upstreamError();
      for (const [id, s] of scans) if (s.session === session) scans.delete(id);
      scans.set(scanId, {
        session,
        expiresAt,
        mode: "proxy",
        handle: row.handle,
        busy: false,
        approved: false,
      });
      return success(req, { scanId, qrUrl: row.qrUrl, expiresAt });
    },
  );
  function scan(req: FastifyRequest, id: string) {
    const row = scans.get(id);
    if (!row || row.session !== auth.current(req).session.id) throw missing();
    if (row.expiresAt <= iso()) throw conflict();
    return row;
  }
  app.get(
    byId + "/status",
    {
      config: { rateLimit: { max: 45, timeWindow: "1 minute" } },
      schema: { params, response: response(c.ScanStatusSchema) },
    },
    async (req) => {
      const id = req.params.scanId;
      const row = scan(req, id);
      if (row.approved) return success(req, { status: "approved" as const });
      if (row.failure) throw new ApiError(502, "PROTOCOL_ERROR", row.failure);
      if (row.busy) return success(req, { status: "pending" as const });
      row.busy = true;
      try {
        if (row.mode === "direct") {
          if (!row.uuid) throw upstreamError();
          // The WeChat endpoint long-polls. A timeout means "still waiting",
          // not an upstream failure, so the client can poll again.
          let poll: Awaited<ReturnType<typeof pollQrCode>>;
          try {
            poll = await pollQrCode(wechatTransport, row.uuid);
          } catch {
            return success(req, { status: "pending" as const });
          }
          if (poll.status === "expired") {
            scans.delete(id);
            return success(req, { status: "expired" as const });
          }
          if (poll.status === "pending")
            return success(req, { status: "pending" as const });
          const fail = (message: string): never => {
            row.failure = message;
            throw new ApiError(502, "PROTOCOL_ERROR", message);
          };
          const combUser = await exchangeLogin(
            wechatTransport,
            poll.code,
          ).catch((error: unknown) =>
            fail(
              error instanceof AccountExchangeError
                ? error.message
                : "微信授权换取游戏账号失败，请重新扫码。",
            ),
          );
          const roles = await listGameRoles(wechatTransport, combUser).catch(
            (error: unknown) =>
              fail(
                error instanceof GameResponseError
                  ? "读取角色列表失败。" + error.message
                  : "微信授权已完成，读取游戏角色列表失败，请稍后重新扫码。",
              ),
          );
          const current = scan(req, id);
          current.direct = {
            combUser,
            roles: new Map(roles.map((item) => [item.id, item])),
          };
          current.approved = true;
          return success(req, { status: "approved" as const });
        }
        const result = await provider(
          "/wechat/status",
          { handle: row.handle },
          c.ScanStatusSchema,
        );
        scan(req, id);
        if (result.status === "expired") scans.delete(id);
        if (result.status === "approved") row.approved = true;
        return success(req, result);
      } finally {
        row.busy = false;
      }
    },
  );
  const approved = async (req: FastifyRequest, id: string) => {
    const row = scan(req, id);
    if (!row.approved) throw conflict();
    const data = await provider(
      "/wechat/roles",
      { handle: row.handle },
      c.AuthorizedRolesSchema.extend({ grant }),
    );
    scan(req, id);
    return data;
  };
  app.get(
    byId + "/roles",
    { config, schema: { params, response: response(c.AuthorizedRolesSchema) } },
    async (req) => {
      const row = scan(req, req.params.scanId);
      let items: z.infer<typeof c.AuthorizedRolesSchema>["items"];
      if (row.mode === "direct") {
        if (!row.approved || !row.direct) throw conflict();
        const roster = [...row.direct.roles.values()];
        items = roster.map(({ id, name, server, serverId, power }) => ({
          id,
          name,
          server,
          ...(power !== undefined ? { power } : {}),
          ...(serverId >= 1_000_000 ||
          roster.some((r) => r.server === server && r.id !== id)
            ? { slot: Math.floor(serverId / 1_000_000) }
            : {}),
        }));
      } else {
        items = (await approved(req, req.params.scanId)).items;
      }
      items.sort((a, b) => (b.power ?? -1) - (a.power ?? -1));
      return success(req, { items });
    },
  );
  async function authorize(
    data: z.infer<typeof c.AuthorizedRolesSchema> & { grant: string },
    ids: string[],
    template: string,
  ) {
    const selected = ids.map((id) => {
      const role = data.items.find((r) => r.id === id);
      if (!role) throw conflict();
      return role;
    });
    const result = await provider(
      "/roles/authorize",
      { grant: data.grant, ids },
      z.strictObject({
        items: z
          .array(
            z.strictObject({
              id: c.AuthorizedRoleSchema.shape.id,
              rawToken: external.shape.rawToken,
            }),
          )
          .max(100),
      }),
    );
    if (!origin) throw unavailable();
    const issued = new Map(result.items.map((r) => [r.id, r.rawToken]));
    if (issued.size !== ids.length || result.items.length !== ids.length)
      throw upstreamError();
    return selected.map(({ id, server, name, power }) => {
      const rawToken = issued.get(id);
      if (!rawToken) throw upstreamError();
      const label = template.replace(/\{(server|name)\}/g, (_, key: string) =>
        key === "server" ? server : name,
      );
      return {
        id,
        power,
        input: external.parse({ name: fitName(label), server, rawToken }),
        bind: { grant: data.grant, origin: origin! },
      };
    });
  }
  type Entry = {
    id: string;
    input: c.CreateRoleRequest;
    avatarUrl?: string | null;
    power?: number | null;
    upload?: { filename: string; bytes: Buffer };
    bind?: { grant: string; origin: string };
    bin?: Buffer;
  };
  function checkRoleAvailable(owner: string, gameRoleId: string) {
    const existing = db
      .select({ role: roleTable })
      .from(roleTable)
      .innerJoin(scannedRoles, eq(scannedRoles.roleId, roleTable.id))
      .where(
        and(
          eq(roleTable.userId, owner),
          isNull(roleTable.deletedAt),
          eq(scannedRoles.gameRoleId, gameRoleId),
        ),
      )
      .all();
    if (existing.some(({ role }) => tasks.h5State(role) !== "ready"))
      throw conflict();
  }

  function hasMatchingLinkedBin(key: string, role: Role) {
    const linked = and(eq(bins.userId, role.userId), eq(bins.roleId, role.id));
    const files = db
      .select({ id: bins.id, size: bins.sizeBytes })
      .from(bins)
      .where(and(linked, lte(bins.sizeBytes, H5_BIN_MAX_BYTES)))
      .orderBy(asc(isNull(bins.scanGameRoleId)), bins.id)
      .limit(100)
      .all();
    let remaining = H5_BIN_MAX_BYTES;
    for (const { id, size } of files) {
      if (size > remaining) continue;
      remaining -= size;
      if (h5Identity(db, key, role, { binId: id }).state === "matched")
        return true;
    }
    return false;
  }

  // Provider selection IDs are scoped to the issuing origin and grant, not game role IDs.
  function providerRoles(owner: string, grant: string) {
    const matches = new Map<string, string>();
    const candidates = db
      .select({ id: roleTable.id, encrypted: bindings.encrypted })
      .from(bindings)
      .innerJoin(roleTable, eq(roleTable.id, bindings.roleId))
      .where(and(eq(roleTable.userId, owner), isNull(roleTable.deletedAt)))
      .all();
    for (const candidate of candidates) {
      const linked = binding.parse(
        JSON.parse(
          unseal(
            env.TOKEN_ENCRYPTION_KEY,
            "binding:" + owner + ":" + candidate.id,
            candidate.encrypted,
          ),
        ),
      );
      if (linked.origin !== origin || linked.grant !== grant) continue;
      if (matches.has(linked.id)) throw conflict();
      matches.set(linked.id, candidate.id);
    }
    return matches;
  }
  function save(owner: string, entries: Entry[], direct?: Scan["direct"]) {
    const rows = db.transaction(
      () => {
        const key = env.TOKEN_ENCRYPTION_KEY;
        const files = direct
          ? matchingRoleFiles(db, key, owner, direct)
          : undefined;
        const account = direct
          ? accountDigest(key, owner, direct.combUser.uid)
          : null;
        const active = and(
          eq(roleTable.userId, owner),
          isNull(roleTable.deletedAt),
        );
        const existing = db
          .select({
            id: roleTable.id,
            server: roleTable.server,
            name: roleTable.name,
            gameRoleId: roleTable.gameRoleId,
          })
          .from(roleTable)
          .where(active)
          .all();
        const names = new Set(
          existing.map((r) => JSON.stringify([r.server, r.name])),
        );
        const issued = entries[0]?.bind;
        const linked = issued ? providerRoles(owner, issued.grant) : undefined;
        return entries.flatMap(
          ({ id, input, bind, avatarUrl, bin, power, upload }) => {
            const selected = direct?.roles.get(id);
            const providerRole = linked?.get(id);
            const previous = selected
              ? sameImportedRole(db, key, owner, input, selected, account)
              : providerRole
                ? tasks.role(owner, providerRole)
                : undefined;
            if (
              selected &&
              !previous &&
              existing.some((r) => r.gameRoleId === id)
            )
              throw conflict();
            let name = input.name;
            for (
              let index = 1;
              names.has(JSON.stringify([input.server, name]));
              index++
            ) {
              name = fitName(
                input.name,
                selected
                  ? ` · ${id.slice(-32)}${index === 1 ? "" : `-${index}`}`
                  : ` · ${index + 1}`,
              );
            }
            const role = previous
              ? undefined
              : insert(owner, { ...input, name });
            const target = previous ?? role;
            if (!target) throw conflict();
            names.add(JSON.stringify([target.server, target.name]));
            if (selected || Number.isSafeInteger(power))
              db.update(roleTable)
                .set({
                  gameRoleId: selected?.id,
                  power:
                    Number.isSafeInteger(power) && power != null && power >= 0
                      ? power
                      : undefined,
                  avatarUrl: avatarUrl ?? undefined,
                })
                .where(and(active, eq(roleTable.id, target.id)))
                .run();
            if (direct && selected && bin) {
              const unique =
                [...direct.roles.values()].filter(
                  (candidate) => candidate.serverId === selected.serverId,
                ).length === 1;
              recordScanIdentity(db, target, selected, unique ? account : null);
              if (!hasMatchingLinkedBin(key, target)) {
                if (upload) {
                  const fileId = randomUUID();
                  db.insert(bins)
                    .values({
                      id: fileId,
                      userId: owner,
                      roleId: target.id,
                      filename: upload.filename,
                      sizeBytes: upload.bytes.length,
                      sha256: createHash("sha256")
                        .update(upload.bytes)
                        .digest("hex"),
                      uploadedAt: iso(),
                      encrypted: sealBytes(
                        key,
                        "bin:" + owner + ":" + fileId,
                        upload.bytes,
                      ),
                      ...binMetadata(key, owner, upload.bytes),
                    })
                    .run();
                  if (
                    h5Identity(db, key, target, { binId: fileId }).state !==
                    "matched"
                  )
                    throw conflict();
                } else if (!linkRoleFile(db, target, files?.get(id)))
                  saveScannedBin(db, key, target, selected.id, bin);
              }
            }
            if (!role) return [];
            if (bind) {
              const encrypted = seal(
                env.TOKEN_ENCRYPTION_KEY,
                "binding:" + owner + ":" + role.id,
                JSON.stringify({ grant: bind.grant, id, origin: bind.origin }),
              );
              db.insert(bindings).values({ roleId: role.id, encrypted }).run();
            }
            return [role];
          },
        );
      },
      { behavior: "immediate" },
    );
    rows.forEach(tasks.roleChanged);
    return rows.map(summary);
  }
  async function directEntries(
    req: FastifyRequest,
    id: string,
    ids: string[],
    template: string,
    buffers: Buffer[],
  ) {
    const account = scan(req, id).direct;
    if (!account) throw conflict();
    const selected = ids.map((roleId) => {
      const role = account.roles.get(roleId);
      if (!role) throw conflict();
      return role;
    });
    const entries: Entry[] = [];
    for (const role of selected) {
      scan(req, id);
      let avatarUrl: string | null = null;
      const bin = accountBin(account.combUser, role.serverId);
      buffers.push(bin);
      const rawToken = await roleLoginToken(
        wechatTransport,
        bin,
        role.serverId,
        role.id,
        async (login, returnedId) => {
          if (returnedId && account.roles.has(returnedId)) return returnedId;
          scan(req, id);
          checkRoleAvailable(identity(req).user.id, role.id);
          const profile = await currentGameProfile(adapter, login);
          avatarUrl = profile?.avatarUrl ?? null;
          return profile?.gameRoleId;
        },
      );
      const label = template.replace(/\{(server|name)\}/g, (_, key: string) =>
        key === "server" ? role.server : role.name,
      );
      const sameName = [...account.roles.values()].some(
        (other) =>
          other.server === role.server &&
          other.name === role.name &&
          other.id !== role.id,
      );
      const suffix = sameName ? " · " + role.id : "";
      entries.push({
        id: role.id,
        avatarUrl,
        power: role.power,
        bin,
        input: external.parse({
          name: fitName(label, suffix),
          server: role.server,
          rawToken,
        }),
      });
    }
    scan(req, id);
    return entries;
  }
  function freshDirect(req: FastifyRequest) {
    const session = auth.current(req).session.id;
    return [...scans].find(
      ([, row]) =>
        row.session === session &&
        row.approved &&
        row.direct &&
        row.expiresAt > iso(),
    );
  }
  const importBin = "/api/v1/roles/import-bin";
  app.register(async (child) => {
    await child.register(multipart, multipartOptions);
    child.withTypeProvider<ZodTypeProvider>().post(
      importBin + "/preview",
      {
        config,
        schema: {
          headers,
          consumes: ["multipart/form-data"],
          response: response(c.BinImportPreviewSchema),
        },
      },
      async (req) => {
        const { bytes, filename, roleId } = await upload(req);
        try {
          const key = env.TOKEN_ENCRYPTION_KEY,
            owner = auth.current(req).user.id;
          const meta = binMetadata(key, owner, bytes);
          if (roleId || !meta.fileServerId || !meta.fileAccount)
            throw new ApiError(
              400,
              "VALIDATION_ERROR",
              "无法识别 BIN 的账号和区服",
            );
          const row = freshDirect(req)?.[1];
          if (
            !row?.direct ||
            row.busy ||
            meta.fileAccount !==
              accountDigest(key, owner, row.direct.combUser.uid)
          )
            throw new ApiError(
              409,
              "CONFLICT",
              "请先用同一账号扫码确认，再预览 BIN",
            );
          const matches = [...row.direct.roles.values()].filter(
            (r) =>
              r.serverId === meta.fileServerId &&
              (!meta.declaredRoleId || meta.declaredRoleId === r.id),
          );
          const role = matches[0];
          if (!role || matches.length !== 1) throw conflict();
          const total = [...scans.values()].reduce(
            (n, r) => n + (r.preview?.encrypted.length ?? 0),
            0,
          );
          if (total + bytes.length > 32 * 1024 * 1024)
            throw new ApiError(429, "RATE_LIMITED", "预览繁忙，请稍后重试");
          const uploadToken = randomUUID();
          row.preview = {
            uploadToken,
            roleId: role.id,
            filename,
            encrypted: sealBytes(
              key,
              "preview:" + owner + ":" + uploadToken,
              bytes,
            ),
          };
          return success(req, {
            uploadToken,
            expiresAt: row.expiresAt,
            items: [
              {
                id: role.id,
                name: role.name,
                server: role.server,
                power: role.power,
                slot: Math.floor(role.serverId / 1_000_000),
              },
            ],
          });
        } finally {
          bytes.fill(0);
        }
      },
    );
  });
  app.post(
    importBin,
    {
      config,
      schema: {
        headers,
        body: c.BinImportRequestSchema,
        response: response(c.BatchImportRolesResponseSchema),
      },
    },
    async (req) => {
      const pair = freshDirect(req);
      if (!pair) throw conflict();
      const [id, row] = pair,
        preview = row.preview;
      if (
        row.busy ||
        !preview ||
        preview.uploadToken !== req.body.uploadToken ||
        req.body.ids.length !== 1 ||
        req.body.ids[0] !== preview.roleId
      )
        throw conflict();
      const owner = identity(req).user.id,
        buffers: Buffer[] = [];
      row.busy = true;
      try {
        const entries = await directEntries(
          req,
          id,
          req.body.ids,
          req.body.template,
          buffers,
        );
        const bytes = unsealBytes(
          env.TOKEN_ENCRYPTION_KEY,
          "preview:" + owner + ":" + preview.uploadToken,
          preview.encrypted,
        );
        buffers.push(bytes);
        entries[0]!.upload = { bytes, filename: preview.filename };
        const items = save(owner, entries, row.direct);
        scans.delete(id);
        return success(req, {
          items,
          importedCount: items.length,
          skippedCount: entries.length - items.length,
        });
      } finally {
        buffers.forEach((b) => b.fill(0));
        row.busy = false;
      }
    },
  );
  app.post(
    byId + "/import",
    {
      config,
      schema: {
        headers,
        params,
        body: c.ScanImportSchema,
        response: response(c.BatchImportRolesResponseSchema),
      },
    },
    async (req) => {
      const id = req.params.scanId,
        row = scan(req, id);
      if (row.busy) throw conflict();
      row.busy = true;
      const buffers: Buffer[] = [];
      try {
        let entries: Entry[];
        if (row.mode === "direct") {
          if (!row.approved || !row.direct) throw conflict();
          entries = await directEntries(
            req,
            id,
            req.body.ids,
            req.body.template,
            buffers,
          );
        } else {
          const data = await approved(req, id);
          entries = await authorize(data, req.body.ids, req.body.template);
          scan(req, id);
        }
        const items = save(identity(req).user.id, entries, row.direct);
        if (row.direct) row.direct = undefined;
        scans.delete(id);
        return success(req, {
          items,
          importedCount: items.length,
          skippedCount: entries.length - items.length,
        });
      } finally {
        for (const bin of buffers) bin.fill(0);
        row.busy = false;
      }
    },
  );
  const roleBase = "/api/v1/game/roles/:roleId",
    roleParams = c.RoleParamsSchema;
  function bindingFor(owner: string, id: string) {
    const row = db.select().from(bindings).where(eq(bindings.roleId, id)).get();
    if (!row) return;
    const account = binding.parse(
      JSON.parse(
        unseal(
          env.TOKEN_ENCRYPTION_KEY,
          "binding:" + owner + ":" + id,
          row.encrypted,
        ),
      ),
    );
    return account.origin === origin ? account : undefined;
  }
  function bound(req: FastifyRequest, id: string) {
    const owner = auth.current(req).user.id;
    const role = tasks.role(owner, id);
    if (!origin) throw unavailable();
    if (paused(readSettings(db, role))) throw conflict();
    const account = bindingFor(owner, id);
    if (!account) throw conflict();
    return { account, owner };
  }
  function directServers(req: FastifyRequest, id: string) {
    const owner = auth.current(req).user.id;
    const current = tasks.role(owner, id);
    const scanRow = db
      .select()
      .from(scannedRoles)
      .where(eq(scannedRoles.roleId, id))
      .get();
    if (!scanRow) return;
    if (
      !directScan ||
      !scanRow.accountDigest ||
      paused(readSettings(db, current))
    )
      throw conflict();
    const rows = db
      .select({
        role: roleTable,
        id: scannedRoles.gameRoleId,
        serverId: scannedRoles.serverId,
      })
      .from(roleTable)
      .innerJoin(scannedRoles, eq(roleTable.id, scannedRoles.roleId))
      .where(
        and(
          eq(roleTable.userId, owner),
          isNull(roleTable.deletedAt),
          eq(scannedRoles.accountDigest, scanRow.accountDigest),
        ),
      )
      .limit(101)
      .all();
    if (rows.length > 100) throw conflict();
    const pair = freshDirect(req);
    const live = pair?.[1].direct;
    const approved =
      live &&
      accountDigest(env.TOKEN_ENCRYPTION_KEY, owner, live.combUser.uid) ===
        scanRow.accountDigest &&
      live.roles.get(scanRow.gameRoleId)?.serverId === scanRow.serverId
        ? pair
        : undefined;
    const items = approved
      ? [...approved[1].direct!.roles.values()].map((r) => ({
          id: r.id,
          server: r.server,
          name: r.name,
          power: r.power,
          slot: Math.floor(r.serverId / 1_000_000),
        }))
      : rows.map(({ role, id, serverId }) => ({
          id,
          server: role.server,
          name: role.name,
          power: role.power,
          slot: Math.floor(serverId / 1_000_000),
        }));
    return { owner, rows, approved, items };
  }
  const servers = (account: z.infer<typeof binding>) =>
    provider("/roles/list", { grant: account.grant }, c.AuthorizedRolesSchema);
  app.get(
    roleBase + "/servers",
    {
      config,
      schema: {
        params: roleParams,
        response: response(c.AuthorizedRolesSchema),
      },
    },
    async (req) => {
      const direct = directServers(req, req.params.roleId);
      return success(
        req,
        direct
          ? { items: direct.items }
          : await servers(bound(req, req.params.roleId).account),
      );
    },
  );
  app.post(
    roleBase + "/switch",
    {
      config,
      schema: {
        params: roleParams,
        headers,
        body: c.SwitchServerSchema,
        response: response(c.RoleSummarySchema),
      },
    },
    async (req) => {
      const direct = directServers(req, req.params.roleId);
      if (direct) {
        if (!direct.items.some((r) => r.id === req.body.id))
          throw new ApiError(409, "CONFLICT", "目标不可用，请重新扫码");
        const match = direct.rows.find((r) => r.id === req.body.id);
        if (match) {
          if (paused(readSettings(db, match.role))) throw conflict();
          return success(req, summary(match.role));
        }
        if (!direct.approved) throw conflict();
        const [scanId, row] = direct.approved;
        if (row.busy) throw conflict();
        const buffers: Buffer[] = [];
        row.busy = true;
        try {
          const entries = await directEntries(
            req,
            scanId,
            [req.body.id],
            "{server}-{name}",
            buffers,
          );
          if (directServers(req, req.params.roleId)?.approved?.[0] !== scanId)
            throw conflict();
          const [created] = save(direct.owner, entries, row.direct);
          if (!created) throw conflict();
          scans.delete(scanId);
          return success(req, created);
        } finally {
          buffers.forEach((b) => b.fill(0));
          row.busy = false;
        }
      }
      const { account, owner } = bound(req, req.params.roleId);
      const roles = await servers(account);
      bound(req, req.params.roleId);
      if (!roles.items.some((r) => r.id === req.body.id)) throw conflict();
      const existing = providerRoles(owner, account.grant).get(req.body.id);
      if (existing) {
        bound(req, existing);
        return success(req, summary(tasks.role(owner, existing)));
      }
      const entries = await authorize(
        { ...roles, grant: account.grant },
        [req.body.id],
        "{server}-{name}",
      );
      bound(req, req.params.roleId);
      const [row] = save(owner, entries);
      if (!row) throw conflict();
      return success(req, row);
    },
  );
}
