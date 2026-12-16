import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import * as c from "@xyzw/contracts";
import { identity } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errorHandler.js";
import type { Scheduler } from "../../scheduler/tasks.js";

// The reference H5 shell expects a { success, data } body and reads the
// session cookie whose name it sends in X-H5-Cookie. Responses are therefore
// not wrapped in the workbench API envelope.
const envelope = <T extends z.ZodTypeAny>(schema: T) => ({
  200: schema,
  "4xx": c.ApiErrorBodySchema,
  "5xx": c.ApiErrorBodySchema,
});

function secretOf(cookies: Record<string, string | undefined>, name: string) {
  const secret = cookies[name];
  if (!secret) throw new ApiError(401, "UNAUTHORIZED", "请重新打开游戏");
  return secret;
}

export function h5AuthRoutes(instance: FastifyInstance, tasks: Scheduler) {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const config = { rateLimit: { max: 12, timeWindow: "1 minute" } };
  app.get(
    "/api/h5/sessions/context",
    {
      config,
      schema: {
        headers: c.H5RuntimeHeadersSchema,
        response: envelope(c.H5AuthContextSchema),
      },
    },
    async (req) => {
      const name = req.headers["x-h5-cookie"];
      return {
        success: true as const,
        data: tasks.h5AuthContext(
          identity(req).session.family,
          name,
          secretOf(req.cookies, name),
          req.headers["x-h5-device"],
        ),
      };
    },
  );
  app.post(
    "/api/h5/sessions/heartbeat",
    {
      config,
      schema: {
        headers: c.H5RuntimeHeadersSchema,
        body: z.strictObject({}),
        response: envelope(c.H5AuthHeartbeatSchema),
      },
    },
    async (req) => {
      const name = req.headers["x-h5-cookie"];
      return {
        success: true as const,
        data: tasks.h5Heartbeat(
          identity(req).session.family,
          name,
          secretOf(req.cookies, name),
          req.headers["x-h5-device"],
        ),
      };
    },
  );
  app.get(
    "/api/h5/features/:name/bundle",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
      schema: {
        params: c.H5BundleParamsSchema,
        produces: ["text/javascript"],
        response: {
          200: {
            description: "已审核脚本",
            content: { "text/javascript": { schema: c.H5BundleSchema } },
          },
          "4xx": c.ApiErrorBodySchema,
          "5xx": c.ApiErrorBodySchema,
        },
      },
    },
    async (req, reply) => {
      if (!tasks.publishedBundle(req.params.name))
        throw new ApiError(404, "RESOURCE_NOT_FOUND", "H5 功能脚本未启用");
      const headers = c.H5RuntimeHeadersSchema.parse(req.headers);
      const cookieName = headers["x-h5-cookie"];
      const body = tasks.h5Bundle(
        req.params.name,
        identity(req).session.family,
        cookieName,
        secretOf(req.cookies, cookieName),
        headers["x-h5-device"],
      );
      return reply
        .header("Cache-Control", "private, no-store")
        .type("text/javascript; charset=utf-8")
        .send(body);
    },
  );
}
