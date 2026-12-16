import Fastify from "fastify";
import swagger from "@fastify/swagger";
import websocket from "@fastify/websocket";
import type { GameProtocolAdapter } from "@xyzw/shared";
import { createHub } from "./realtime/hub.js";
import { installMaintenance } from "./plugins/maintenance.js";
import { createScheduler } from "./scheduler/tasks.js";
import { taskRoutes } from "./modules/task-control/tasks.routes.js";
import {
  serializerCompiler,
  validatorCompiler,
  jsonSchemaTransform,
} from "fastify-type-provider-zod";
import {
  H5FeaturesSchema,
  SystemHealthSchema,
  ProtocolStatusSchema,
} from "@xyzw/contracts";
import { createGameProtocolAdapter, battlefieldHost } from "@xyzw/protocol";
import { roleRoutes } from "./modules/roles/roles.routes.js";
import { exchange, type Exchange } from "./modules/roles/remote.js";
import { settingsRoutes } from "./modules/roles/settings.routes.js";
import { gameRoutes } from "./modules/game/game.routes.js";
import { h5AuthRoutes } from "./modules/game/h5Auth.routes.js";
import { secureTransport } from "./modules/wechat/transport.js";
import { accountRoutes } from "./modules/account/account.routes.js";
import { binRoutes } from "./modules/bins/bins.routes.js";
import { adminRoutes } from "./modules/admin/admin.routes.js";
import { releaseRoutes } from "./modules/admin/releases.routes.js";
import { randomUUID } from "node:crypto";
import { lte } from "drizzle-orm";
import { readEnv } from "./config/env.js";
import { gameData } from "./config/gameData.js";
import { openDatabase, type Db } from "./db/client.js";
import { challenges, sessions, resets } from "./db/schema/auth.js";
import { createSessions, iso } from "./plugins/auth.js";
import { installErrors, success } from "./plugins/errorHandler.js";
import { installSecurity } from "./plugins/security.js";
import { authRoutes, response } from "./modules/auth/auth.routes.js";
import { smtp, type Deliver } from "./modules/auth/passwordReset.service.js";

export function buildApp(
  options: {
    env?: NodeJS.ProcessEnv;
    db?: Db;
    deliver?: Deliver;
    adapter?: GameProtocolAdapter;
    exchange?: Exchange;
    wechatTransport?: typeof secureTransport;
    dailyConfigTransport?: typeof secureTransport;
  } = {},
) {
  const env = readEnv(options.env);
  const assets = gameData(env);
  const adapter =
    options.adapter ??
    createGameProtocolAdapter({
      endpoint: env.GAME_WS_ENDPOINT,
      allowedHosts: env.GAME_WS_ALLOWED_HOSTS,
    });
  const protocolStatus = env.GAME_WS_ENDPOINT ? "ready" : "unconfigured";
  const db = options.db ?? openDatabase(env.DB_PATH);
  const auth = createSessions(db, env);
  const app = Fastify({
    bodyLimit: 65536,
    logController: new Fastify.LogController({ disableRequestLogging: true }),
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    logger: {
      level: env.LOG_LEVEL,
      redact: [
        "req.headers.cookie",
        "req.headers.authorization",
        "busboyOptions.headers",
        "req.body",
        "res.headers",
        "password",
        "token",
        "rawToken",
        "secret",
      ],
      serializers: {
        req: (req) => ({ method: req.method }),
        err: () => ({ type: "Error", message: "请求失败", stack: "" }),
      },
    },
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  installErrors(app);
  const cleanup = setInterval(() => {
    for (const table of [sessions, challenges, resets])
      db.delete(table).where(lte(table.expiresAt, iso())).run();
  }, 3600000).unref();
  app.addHook("onClose", async () => {
    clearInterval(cleanup);
    db.$client.close();
  });
  app.register(websocket, {
    options: { maxPayload: 4096, perMessageDeflate: false },
  });
  app.register(async (api) => {
    const csrf = await installSecurity(api, db, env, auth);
    await api.register(swagger, {
      openapi: { openapi: "3.1.0", info: { title: "XYZW", version: "3.0.0" } },
      transform: jsonSchemaTransform,
    });
    const readMaintenance = installMaintenance(api, db);
    const hub = createHub(api, db);
    const tasks = createScheduler(
      api,
      db,
      hub,
      adapter,
      env.TOKEN_ENCRYPTION_KEY,
      () => readMaintenance().enabled,
      env.TASK_CRON_ENABLED,
      assets,
      !!env.GAME_WS_ALLOWED_HOSTS?.includes(battlefieldHost),
    );
    taskRoutes(api, db, tasks, options.dailyConfigTransport);
    settingsRoutes(api, db, tasks);
    gameRoutes(api, db, tasks, {
      secureCookies: env.NODE_ENV === "production",
    });
    api.get(
      "/api/v1/game/h5/features",
      { schema: { response: response(H5FeaturesSchema) } },
      async (req) => success(req, { items: assets.features }),
    );
    h5AuthRoutes(api, tasks);
    accountRoutes(api, db, tasks, hub, () => readMaintenance().enabled, {
      gameConfigured: !!env.GAME_WS_ENDPOINT,
      smtpConfigured: !!env.SMTP_URL,
      authorizationConfigured:
        !!env.AUTHORIZED_GAME_ORIGIN || env.WECHAT_DIRECT_SCAN,
      importConfigured: !!env.IMPORT_ALLOWED_HOSTS?.length,
    });
    releaseRoutes(api, db, hub);
    adminRoutes(
      api,
      db,
      env.JWT_REFRESH_SECRET,
      auth,
      tasks,
      hub,
      readMaintenance,
    );
    api.addHook("onResponse", async (req) => {
      if (
        req.method === "POST" &&
        req.routeOptions.url?.startsWith("/api/v1/auth/")
      )
        hub.revalidate();
    });
    api.register(
      async (routes) =>
        authRoutes(routes, db, env, auth, csrf, options.deliver ?? smtp(env)),
      { prefix: "/api/v1/auth" },
    );
    api.get(
      "/api/v1/system/health",
      {
        config: { public: true },
        schema: { response: response(SystemHealthSchema) },
      },
      async (req) =>
        success(req, {
          status: "ok",
          version: "3.0.0",
          protocolStatus,
          maintenanceMode: readMaintenance().enabled,
          uptimeSeconds: Math.floor(process.uptime()),
        }),
    );
    api.get(
      "/api/v1/game/protocol/status",
      { schema: { response: response(ProtocolStatusSchema) } },
      async (req) =>
        success(req, {
          status: protocolStatus,
          adapterName: adapter.adapterName,
        }),
    );
    roleRoutes(
      api,
      db,
      env,
      adapter,
      tasks,
      auth,
      options.exchange ?? exchange,
      options.wechatTransport ?? secureTransport,
    );
    api.register(async (child) =>
      binRoutes(child, db, env.TOKEN_ENCRYPTION_KEY, auth),
    );
    if (env.NODE_ENV !== "production")
      api.get(
        "/api/v1/openapi.json",
        { config: { public: true }, schema: { hide: true } },
        async () => api.swagger(),
      );
  });
  return app;
}
