import { randomUUID } from "node:crypto";
import { openDatabase } from "../../db/client.js";
import { roles } from "../../db/schema/roles.js";
import { users } from "../../db/schema/auth.js";
import { iso } from "../../plugins/auth.js";

export function setup() {
  const db = openDatabase(":memory:"),
    id = randomUUID(),
    userId = randomUUID();
  db.insert(users)
    .values({
      id: userId,
      username: "tester",
      usernameKey: "tester",
      passwordHash: randomUUID(),
      email: "one@example.org",
      createdAt: iso(),
    })
    .run();
  db.insert(roles)
    .values({
      id,
      userId,
      name: "A",
      server: "1",
      encrypted: randomUUID(),
      createdAt: iso(),
    })
    .run();
  return { db, id };
}
