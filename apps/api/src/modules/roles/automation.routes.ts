import { previewExtras } from "../../scheduler/automation/extras.js";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import * as c from "@xyzw/contracts";
import { identity } from "../../plugins/auth.js";
import { conflict, success } from "../../plugins/errorHandler.js";
import { accountRateLimit } from "../../plugins/security.js";
import { response } from "../auth/auth.routes.js";
import type { Db } from "../../db/client.js";
import type { Scheduler } from "../../scheduler/tasks.js";
import type { Definitions } from "../../scheduler/automation/definitions.js";
import { previewTorch } from "../../scheduler/automation/torch.js";
import type { Send } from "../game/actions.js";
import type { Role } from "../../db/schema/roles.js";
import { previewAutomation } from "../../scheduler/automation/runner.js";
import { readAutomation, saveAutomation } from "./automationApproval.js";

export function automationRoutes(
  instance: FastifyInstance,
  db: Db,
  tasks: Scheduler,
  definitions: Definitions,
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const path = "/api/v1/roles/:roleId/settings/automation";
  const params = c.RoleParamsSchema,
    headers = c.CsrfHeaderSchema.loose();
  app.get(
    path,
    {
      config: accountRateLimit(60),
      schema: { params, response: response(c.AutomationApprovalSchema) },
    },
    async (req) =>
      success(
        req,
        readAutomation(db, tasks.role(identity(req).user.id, req.params.roleId))
          .approval,
      ),
  );
  app.put(
    path,
    {
      config: { ...accountRateLimit(15), recheckAfterBody: true },
      schema: {
        params,
        headers,
        body: c.UpdateAutomationApprovalSchema,
        response: response(c.AutomationApprovalSchema),
      },
    },
    async (req) =>
      success(
        req,
        saveAutomation(
          db,
          tasks.role(identity(req).user.id, req.params.roleId),
          req.body,
        ),
      ),
  );
  const inspectConfig = { ...accountRateLimit(10), recheckAfterBody: true };
  async function interactive<T>(
    reply: FastifyReply,
    role: Role,
    work: (send: Send) => Promise<T>,
  ) {
    const controller = new AbortController();
    const cancel = () => {
      if (!reply.raw.writableFinished) controller.abort();
    };
    reply.raw.once("close", cancel);
    try {
      if (reply.raw.destroyed) throw conflict();
      return await tasks.withGame(role, work, controller.signal);
    } finally {
      reply.raw.off("close", cancel);
    }
  }
  app.post(
    path + "/preview",
    {
      config: inspectConfig,
      schema: {
        params,
        headers,
        body: c.AutomationPreviewRequestSchema,
        response: response(c.AutomationPreviewSchema),
      },
    },
    async (req, reply) => {
      const role = tasks.role(identity(req).user.id, req.params.roleId);
      return success(
        req,
        await interactive(reply, role, (send) =>
          previewAutomation(db, role, send, definitions, req.body),
        ),
      );
    },
  );
  app.post(
    path + "/daily-preview",
    {
      config: inspectConfig,
      schema: {
        params,
        headers,
        body: c.DailyExtrasPreviewRequestSchema,
        response: response(c.DailyExtrasPreviewSchema),
      },
    },
    async (req, reply) => {
      const role = tasks.role(identity(req).user.id, req.params.roleId);
      return success(
        req,
        await interactive(reply, role, (send) =>
          previewExtras(db, role, send, definitions, req.body),
        ),
      );
    },
  );
  app.post(
    path + "/torch-preview",
    {
      config: inspectConfig,
      schema: {
        params,
        headers,
        body: c.TorchPreviewRequestSchema,
        response: response(c.TorchPreviewSchema),
      },
    },
    async (req, reply) => {
      const role = tasks.role(identity(req).user.id, req.params.roleId);
      return success(
        req,
        await interactive(reply, role, (send) =>
          previewTorch(db, role, send, definitions, req.body.itemId),
        ),
      );
    },
  );
}
