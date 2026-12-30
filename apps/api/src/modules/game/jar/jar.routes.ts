import { z } from "zod";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { JarResetRequestSchema, JarStatusSchema, RoleParamsSchema, CsrfHeaderSchema, TaskRunSummarySchema } from "@xyzw/contracts";
import type { Db } from "../../../db/client.js";
import type { Scheduler } from "../../../scheduler/tasks.js";
import { jarStatus } from "../../../scheduler/jar/jarResetStore.js";
import { readJarTimer } from "../../../scheduler/jar/jarReset.js";
import { identity } from "../../../plugins/auth.js";
import { success } from "../../../plugins/errorHandler.js";
import { response } from "../../auth/auth.routes.js";

export function jarRoutes(instance: FastifyInstance, db: Db, tasks: Scheduler) {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const base = "/api/v1/game/roles/:roleId/jar";
  const headers = CsrfHeaderSchema.loose();
  const own = (req: { params: { roleId: string } } & Parameters<typeof identity>[0]) =>
    tasks.role(identity(req).user.id, req.params.roleId);
  app.get(base, { schema: { params: RoleParamsSchema, querystring: z.strictObject({ runId: z.uuid().optional() }),
    response: response(JarStatusSchema) },
    config: { rateLimit: { max: 1800, timeWindow: "1 minute" } } },
  async req => success(req, jarStatus(db, own(req), req.query.runId)));
  app.post(base + "/refresh", { schema: { params: RoleParamsSchema, headers, response: response(JarStatusSchema) },
    config: { recheckAfterBody: true, rateLimit: { max: 12, timeWindow: "1 minute" } } },
  async (req, reply) => {
    const role = own(req), controller = new AbortController();
    const cancel = () => { if (!reply.raw.writableFinished) controller.abort(); };
    reply.raw.once("close", cancel);
    try { await tasks.withGame(role, send => readJarTimer(db, role, send), controller.signal); }
    finally { reply.raw.off("close", cancel); }
    return success(req, jarStatus(db, role));
  });
  app.post(base + "/reset", { schema: { params: RoleParamsSchema, headers, body: JarResetRequestSchema,
    response: response(TaskRunSummarySchema) }, config: { recheckAfterBody: true, rateLimit: { max: 12, timeWindow: "1 minute" } } },
  async req => success(req, TaskRunSummarySchema.parse(tasks.startJarReset(own(req), req.body.requestId))));
}
