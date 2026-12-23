import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import * as c from "@xyzw/contracts";
import { accountRateLimit } from "../../plugins/security.js";
import {
  ApiError,
  conflict,
  missing,
  success,
} from "../../plugins/errorHandler.js";
import { response } from "../auth/auth.routes.js";
import { AssetFailure } from "./files.js";
import { detectKtx2Encoder, type Ktx2Runner, type Ktx2ToolName } from "./ktx2Transcode.js";
import { GameAssetStore, emptyAssetState } from "./store.js";

const unavailable = () =>
  new ApiError(503, "INTERNAL_ERROR", "共享资源存储暂不可用");
function managed<T>(fn: () => T) {
  try {
    return fn();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof AssetFailure) {
      if (error.reason === "unapproved") throw missing();
      if (error.reason === "storage" || error.reason === "capacity")
        throw unavailable();
      throw conflict();
    }
    throw unavailable();
  }
}

export function gameAssetRoutes(
  instance: FastifyInstance,
  root: string | undefined,
  activeWindows: () => boolean,
  options: {
    remoteSyncEnabled?: boolean;
    ktx2Encoder?: Ktx2ToolName | null;
    remoteFetch?: typeof fetch;
    ktx2Runner?: Ktx2Runner;
  } = {},
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  function open() {
    if (!root) return;
    try {
      return new GameAssetStore(root, {
        activeWindows,
        remoteSyncEnabled: options.remoteSyncEnabled,
        ktx2Encoder: options.ktx2Encoder,
        remoteFetch: options.remoteFetch,
        ktx2Runner: options.ktx2Runner,
      });
    } catch {
      // Do not take down account, lease or game routes with the optional store.
      instance.log.error("共享资源目录不可用，已停止资源映射");
      return;
    }
  }
  const store = open();
  if (store) {
    app.addHook("onClose", async () => store.close());
    if (options.ktx2Encoder === undefined) {
      void detectKtx2Encoder()
        .then((probe) => store.setKtx2Encoder(probe.tool))
        .catch(() => {});
    }
  }
  const service = () => {
    if (!store) throw unavailable();
    return store;
  };
  const admin = "/api/v1/admin/game-assets";
  const config = { admin: true, auditRead: true, ...accountRateLimit(60) };
  const write = {
    admin: true,
    recheckAfterBody: true,
    ...accountRateLimit(10),
  };
  const headers = c.CsrfHeaderSchema.loose();
  const empty = z.strictObject({});

  app.get(
    "/api/v1/game-assets/index",
    {
      config: { public: true },
      schema: {
        querystring: c.GameAssetTargetSchema,
        response: response(c.GameAssetIndexSchema),
      },
    },
    async (req) => {
      const index = managed(() => store?.select(req.query));
      if (!index) throw missing();
      return success(req, index);
    },
  );
  // Nginx discards client headers and sends the bytes from its internal alias.
  // Never proxy object bodies, read an upstream URL, or establish a session.
  app.get(
    "/game-assets/objects/:prefix/:file",
    {
      config: { public: true, rateLimit: false },
      schema: { hide: true },
    },
    async (req, reply) => {
      const parsed = c.GameAssetObjectParamsSchema.safeParse(req.params);
      if (!parsed.success) throw missing();
      const { prefix, file } = parsed.data;
      const suffix = prefix + "/" + file;
      if (req.raw.url !== "/game-assets/objects/" + suffix) throw missing();
      const found = managed(() => store?.allowObject(prefix, file));
      if (!found) throw missing();
      // X-Accel-Redirect preserves upstream Cache-Control even when hidden.
      // Only the successful internal static location supplies the object TTL.
      return reply
        .removeHeader("Cache-Control")
        .header(
          "X-Accel-Redirect",
          "/_xyzw-assets/" + found.maxAge + "/" + suffix,
        )
        .send();
    },
  );

  app.get(
    admin,
    {
      config,
      schema: {
        querystring: empty,
        response: response(c.GameAssetStateSchema),
      },
    },
    async (req) =>
      success(
        req,
        managed(() => (root ? service().state() : emptyAssetState())),
      ),
  );
  app.get(
    admin + "/diff",
    {
      config,
      schema: {
        querystring: c.GameAssetReleaseParamsSchema,
        response: response(c.GameAssetDiffSchema),
      },
    },
    async (req) =>
      success(
        req,
        managed(() => service().diff(req.query.releaseId)),
      ),
  );
  app.get(
    admin + "/jobs/:jobId",
    {
      config,
      schema: {
        params: c.GameAssetJobParamsSchema,
        querystring: empty,
        response: response(c.GameAssetJobSchema),
      },
    },
    async (req) => {
      const job = managed(() => service().catalog.job(req.params.jobId));
      if (!job) throw missing();
      return success(req, job);
    },
  );
  app.get(
    admin + "/upstream",
    {
      config: { admin: true, auditRead: true, ...accountRateLimit(10) },
      schema: {
        querystring: empty,
        response: response(c.GameAssetUpstreamSchema),
      },
    },
    async (req) => {
      try {
        return success(req, await service().inspectUpstream());
      } catch (error) {
        if (error instanceof ApiError) throw error;
        if (error instanceof AssetFailure) {
          if (error.reason === "storage" || error.reason === "capacity")
            throw unavailable();
          throw conflict();
        }
        throw unavailable();
      }
    },
  );
  app.post(
    admin + "/sync",
    {
      config: { admin: true, recheckAfterBody: true, ...accountRateLimit(5) },
      schema: {
        headers,
        querystring: empty,
        body: c.GameAssetRemoteSyncRequestSchema,
        response: response(c.GameAssetJobSchema),
      },
    },
    async (req) => {
      const reviewer = req.actorId
        ? `admin-${req.actorId.slice(0, 12)}`
        : "admin-web";
      return success(
        req,
        managed(() => service().startRemoteSync(req.body, reviewer, req.id)),
      );
    },
  );
  app.post(
    admin + "/imports",
    {
      config: write,
      schema: {
        headers,
        querystring: empty,
        body: c.GameAssetImportSchema,
        response: response(c.GameAssetJobSchema),
      },
    },
    async (req) =>
      success(
        req,
        managed(() => service().start("import", req.body.sourceId, req.id)),
      ),
  );
  app.post(
    admin + "/verify",
    {
      config: write,
      schema: {
        headers,
        querystring: empty,
        body: c.GameAssetVerifySchema,
        response: response(c.GameAssetJobSchema),
      },
    },
    async (req) =>
      success(
        req,
        managed(() =>
          service().start(
            req.body.repair ? "repair" : "verify",
            req.body.releaseId,
            req.id,
          ),
        ),
      ),
  );
  app.post(
    admin + "/jobs/cancel",
    {
      config: write,
      schema: {
        headers,
        querystring: empty,
        body: c.GameAssetJobParamsSchema,
        response: response(c.GameAssetJobSchema),
      },
    },
    async (req) =>
      success(
        req,
        managed(() => service().catalog.cancel(req.body.jobId, req.id)),
      ),
  );
  for (const op of ["publish", "revoke"] as const) {
    app.post(
      admin + "/" + op,
      {
        config: write,
        schema: {
          headers,
          querystring: empty,
          body: c.GameAssetChangeSchema,
          response: response(c.GameAssetStateSchema),
        },
      },
      async (req) =>
        success(
          req,
          managed(() =>
            service().change(
              req.body.revision,
              { op, releaseId: req.body.releaseId },
              req.id,
            ),
          ),
        ),
    );
  }
  app.post(
    admin + "/rollback",
    {
      config: write,
      schema: {
        headers,
        querystring: empty,
        body: c.GameAssetRevisionSchema,
        response: response(c.GameAssetStateSchema),
      },
    },
    async (req) =>
      success(
        req,
        managed(() =>
          service().change(req.body.revision, { op: "rollback" }, req.id),
        ),
      ),
  );
  app.post(
    admin + "/mapping",
    {
      config: write,
      schema: {
        headers,
        querystring: empty,
        body: c.GameAssetMappingSchema,
        response: response(c.GameAssetStateSchema),
      },
    },
    async (req) =>
      success(
        req,
        managed(() =>
          service().change(
            req.body.revision,
            {
              op: "mapping",
              enabled: req.body.enabled,
              variantsEnabled: req.body.variantsEnabled,
            },
            req.id,
          ),
        ),
      ),
  );
  app.get(
    admin + "/cleanup",
    {
      config,
      schema: {
        querystring: empty,
        response: response(c.GameAssetCleanupSchema),
      },
    },
    async (req) =>
      success(
        req,
        managed(() => service().preview()),
      ),
  );
  app.post(
    admin + "/cleanup",
    {
      config: write,
      schema: {
        headers,
        querystring: empty,
        body: c.GameAssetCleanupRequestSchema,
        response: response(c.GameAssetCleanupSchema),
      },
    },
    async (req) =>
      success(
        req,
        managed(() => service().cleanup(req.body.planId, req.id)),
      ),
  );
}
