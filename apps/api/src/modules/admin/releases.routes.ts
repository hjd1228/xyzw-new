import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import * as c from "@xyzw/contracts";
import type { Db } from "../../db/client.js";
import { users } from "../../db/schema/auth.js";
import { notifications, releases } from "../../db/schema/persistence.js";
import { identity, iso } from "../../plugins/auth.js";
import { success, missing } from "../../plugins/errorHandler.js";
import { response } from "../auth/auth.routes.js";
import type { Hub } from "../../realtime/hub.js";

export function releaseRoutes(instance: FastifyInstance, db: Db, hub: Hub) {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const headers = c.CsrfHeaderSchema.loose();
  for (const name of ["announcements", "changelogs"]) {
    app.get(
      "/api/v1/system/" + name,
      {
        config: { public: true },
        schema: { response: response(c.ChangelogListSchema) },
      },
      async (req) => {
        const items = db
          .select()
          .from(releases)
          .where(
            name === "announcements" ? eq(releases.announce, true) : undefined,
          )
          .orderBy(desc(releases.publishedAt))
          .limit(100)
          .all();
        return success(req, c.ChangelogListSchema.parse({ items }));
      },
    );
  }
  app.post(
    "/api/v1/admin/changelog/broadcast",
    {
      config: { admin: true, rateLimit: { max: 5, timeWindow: "1 minute" } },
      schema: {
        headers,
        body: c.BroadcastRequestSchema,
        response: response(c.ChangelogEntrySchema),
      },
    },
    async (req) => {
      const { announce = true, ...content } = req.body;
      const entry = { ...content, id: randomUUID(), publishedAt: iso() };
      db.transaction(() => {
        db.insert(releases)
          .values({ ...entry, announce })
          .run();
        const recipients = db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.status, "active"))
          .all();
        for (let i = 0; i < recipients.length; i += 500)
          db.insert(notifications)
            .values(
              recipients
                .slice(i, i + 500)
                .map(({ id }) => ({ userId: id, releaseId: entry.id })),
            )
            .run();
      });
      hub.notify(entry.id, entry.title, entry.publishedAt);
      return success(req, entry);
    },
  );
  const path = "/api/v1/account/notifications";
  function list(owner: string, id?: string) {
    return db
      .select({ release: releases, readAt: notifications.readAt })
      .from(notifications)
      .innerJoin(releases, eq(releases.id, notifications.releaseId))
      .where(
        and(
          eq(notifications.userId, owner),
          id ? eq(notifications.releaseId, id) : undefined,
        ),
      )
      .orderBy(desc(releases.publishedAt))
      .limit(100)
      .all()
      .map(({ release, readAt }) =>
        c.NotificationSchema.parse({ ...release, readAt }),
      );
  }
  app.get(
    path,
    { schema: { response: response(c.NotificationListSchema) } },
    async (req) => success(req, { items: list(identity(req).user.id) }),
  );
  app.post(
    path + "/:id/read",
    {
      schema: {
        headers,
        params: c.NotificationParamsSchema,
        response: response(c.NotificationSchema),
      },
    },
    async (req) => {
      const owner = identity(req).user.id,
        id = req.params.id;
      db.update(notifications)
        .set({ readAt: iso() })
        .where(
          and(
            eq(notifications.userId, owner),
            eq(notifications.releaseId, id),
            isNull(notifications.readAt),
          ),
        )
        .run();
      const [item] = list(owner, id);
      if (!item) throw missing();
      return success(req, item);
    },
  );
}
