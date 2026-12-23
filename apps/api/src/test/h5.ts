import assert from "node:assert/strict";
import { BinFileSummarySchema } from "@xyzw/contracts";
import { bon, pack } from "@xyzw/protocol";
import type { fixture } from "./client.js";

export type H5TestClient = Awaited<ReturnType<ReturnType<typeof fixture>>>;
export const h5Login = (roleId = "r1") => JSON.stringify({ roleId });
export const h5File = (
  roleId = "r1",
  serverId = 28,
  extra: Record<string, unknown> = {},
) =>
  pack(bon.encode({ platform: "hortor", serverId, roleId, ...extra }), false);

export async function uploadH5File(
  a: H5TestClient,
  roleId: string | null,
  bytes: Buffer = h5File(),
) {
  const res = await a.app.inject({
    method: "POST",
    url: "/api/v1/bins/upload",
    cookies: a.cookies,
    headers: {
      "content-type": "multipart/form-data; boundary=h5test",
      "x-csrf-token": a.token,
    },
    payload: Buffer.concat([
      Buffer.from(
        '--h5test\r\nContent-Disposition: form-data; name="file"; filename="test.bin"\r\n\r\n',
      ),
      bytes,
      Buffer.from(
        (roleId
          ? '\r\n--h5test\r\nContent-Disposition: form-data; name="roleId"\r\n\r\n' +
            roleId
          : "") + "\r\n--h5test--\r\n",
      ),
    ]),
  });
  assert.equal(res.statusCode, 200);
  return BinFileSummarySchema.parse(res.json().data).id;
}
