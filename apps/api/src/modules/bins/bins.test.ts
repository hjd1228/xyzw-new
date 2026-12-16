import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as c from "@xyzw/contracts";
import { account, fixture, key } from "../../test/client.js";

test("BIN boundary, paths, CSRF, digest and owner isolation", async (t) => {
  const client = fixture(t),
    a = await client(),
    b = await client();
  const data = Buffer.from([0, 1, 254, 255]);
  async function upload(
    filename: string,
    status: number,
    bytes = data,
    roleId?: string,
    csrf = true,
  ) {
    const payload = Buffer.concat([
      Buffer.from(
        '--test\r\nContent-Disposition: form-data; name="file"; filename="' +
          filename +
          '"\r\nContent-Type: application/octet-stream\r\n\r\n',
      ),
      bytes,
      Buffer.from(
        (roleId
          ? '\r\n--test\r\nContent-Disposition: form-data; name="roleId"\r\n\r\n' +
            roleId
          : "") + "\r\n--test--\r\n",
      ),
    ]);
    const res = await a.app.inject({
      method: "POST",
      url: "/api/v1/bins/upload",
      cookies: a.cookies,
      payload,
      headers: {
        "content-type": "multipart/form-data; boundary=test",
        "x-csrf-token": csrf ? a.token : "",
      },
    });
    assert.equal(
      res.statusCode,
      status,
      filename + " returned " + res.statusCode,
    );
    if (status !== 200)
      assert.ok(c.ApiErrorBodySchema.safeParse(res.json()).success);
    return res.json<{ data: unknown }>().data;
  }
  await upload("anonymous.bin", 401);
  await a.call("register", 200, account());
  await b.call("register", 200, {
    ...account(),
    username: "Second",
    email: "second@example.org",
  });
  const input = { name: "Test", server: "1", rawToken: key() };
  const own = c.RoleSummarySchema.parse(await a.call("/roles", 200, input));
  const other = c.RoleSummarySchema.parse(await b.call("/roles", 200, input));
  await upload("ok.bin", 403, data, undefined, false);
  for (const filename of [
    "../bad.bin",
    "dir\\bad.bin",
    "bad.bin.txt",
    "%2Fbad.bin",
    "/bad.bin",
  ])
    await upload(filename, 400);
  await upload("ok.bin", 404, data, other.id);
  const row = c.BinFileSummarySchema.parse(
    await upload("角色.bin", 200, data, own.id),
  );
  assert.equal(row.sha256, createHash("sha256").update(data).digest("hex"));
  assert.equal(row.roleId, own.id);
  assert.equal(
    c.BinListSchema.parse(await b.call("/bins", 200, undefined, "GET")).items
      .length,
    0,
  );
  const path = "/bins/" + row.id;
  const unlinked = c.BinFileSummarySchema.parse(
    await upload("角色.bin", 200, data),
  );
  await a.call("/bins/" + unlinked.id, 409, { roleId: own.id }, "PATCH");
  await a.call(path, 404, { roleId: other.id }, "PATCH");
  await b.call(path, 404, { roleId: other.id }, "PATCH");
  await a.call(path, 400, {}, "PATCH");
  assert.equal(
    (
      await a.app.inject({
        url: "/api/v1" + path,
        method: "PATCH",
        cookies: a.cookies,
        payload: { roleId: null },
      })
    ).statusCode,
    403,
  );
  const detached = c.BinFileSummarySchema.parse(
    await a.call(path, 200, { roleId: null }, "PATCH"),
  );
  assert.equal(detached.roleId, null);
  assert.equal(detached.roleName, null);
  for (let attempt = 0; attempt < 2; attempt++)
    assert.deepEqual(await a.call(path, 200, { roleId: own.id }, "PATCH"), row);
  await b.call(path + "/download", 404, undefined, "GET");
  await b.call(path, 404, undefined, "DELETE");
  const download = await a.app.inject({
    url: "/api/v1" + path + "/download",
    cookies: a.cookies,
  });
  assert.ok(download.rawPayload.equals(data));
  assert.match(String(download.headers["content-disposition"]), /^attachment/);
  await a.call(path, 200, undefined, "DELETE");
  await a.call(path + "/download", 404, undefined, "GET");
  await upload("limit.bin", 200, Buffer.alloc(c.BIN_MAX_BYTES));
  await upload("over.bin", 413, Buffer.alloc(c.BIN_MAX_BYTES + 1));
});
