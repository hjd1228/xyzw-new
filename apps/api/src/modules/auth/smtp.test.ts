import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  createServer,
  getCACertificates,
  setDefaultCACertificates,
  type TLSSocket,
} from "node:tls";
import { once } from "node:events";
import { fixture, env, account, key } from "../../test/client.js";

test(
  "SMTPS delivers a reset message and confirmation revokes the old session",
  { timeout: 15000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "xyzw-smtp-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const certPath = join(dir, "cert.pem"),
      keyPath = join(dir, "key.pem");
    const config = join(dir, "openssl.cnf");
    writeFileSync(
      config,
      "[req]\ndistinguished_name=dn\nprompt=no\nx509_extensions=ext\n[dn]\nCN=localhost\n[ext]\nsubjectAltName=IP:127.0.0.1,DNS:localhost\nbasicConstraints=CA:TRUE\n",
    );
    const openssl = spawnSync("openssl", [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-keyout",
      keyPath,
      "-out",
      certPath,
      "-config",
      config,
    ]);
    if (
      openssl.error &&
      "code" in openssl.error &&
      openssl.error.code === "ENOENT"
    )
      return t.skip("OpenSSL CLI unavailable");
    assert.equal(openssl.status, 0, "Could not create test certificate");
    const cert = readFileSync(certPath, "utf8");
    const roots = getCACertificates();
    setDefaultCACertificates([...roots, cert]);
    t.after(() => setDefaultCACertificates(roots));
    const sockets = new Set<TLSSocket>();
    let receive!: (message: string) => void;
    let fail!: (error: Error) => void;
    const mail = new Promise<string>((resolve, reject) => {
      receive = resolve;
      fail = reject;
    });
    const user = account();
    const server = createServer(
      { key: readFileSync(keyPath), cert },
      (socket) => {
        sockets.add(socket);
        socket.on("close", () => sockets.delete(socket));
        socket.on("error", () =>
          fail(new Error("Test SMTPS socket failed")),
        );
        socket.setEncoding("utf8");
        let pending = "",
          data = false,
          recipient = false,
          body = "";
        socket.on("data", (chunk: string) => {
          pending += chunk;
          while (pending.includes("\r\n")) {
            const end = pending.indexOf("\r\n"),
              line = pending.slice(0, end);
            pending = pending.slice(end + 2);
            if (data) {
              if (line !== ".") {
                body += line + "\r\n";
                continue;
              }
              data = false;
              socket.write("250 OK\r\n");
              if (recipient) receive(body);
              else fail(new Error("Unexpected envelope recipient"));
            } else if (line.startsWith("EHLO "))
              socket.write("250 localhost\r\n");
            else if (line.startsWith("MAIL FROM:")) socket.write("250 OK\r\n");
            else if (line.startsWith("RCPT TO:")) {
              recipient = line.includes("<" + user.email + ">");
              socket.write("250 OK\r\n");
            } else if (line === "DATA") {
              data = true;
              socket.write("354 Continue\r\n");
            } else if (line === "QUIT") socket.end("221 Bye\r\n");
            else socket.write("500 Unknown command\r\n");
          }
        });
        socket.write("220 localhost ESMTP\r\n");
      },
    );
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      for (const socket of sockets) socket.destroy();
      server.close();
    });
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const a = await fixture(t, undefined, {
      env: {
        ...env(),
        SMTP_FROM: "service@example.org",
        SMTP_URL: "smtps://127.0.0.1:" + address.port,
      },
    })();
    await a.call("register", 200, user);
    await a.call("password/reset-request", 200, { email: user.email });
    const [headers, body] = (await mail).split("\r\n\r\n");
    assert.ok(headers && body);
    const text = /Content-Transfer-Encoding: base64/i.test(headers)
      ? Buffer.from(body, "base64").toString("utf8")
      : body.replace(/=\r\n/g, "");
    const code = text.match(/\d{8}/)?.[0];
    assert.ok(code, "Missing reset code in mail");
    const newPassword = key() + "z8";
    await a.call("password/reset-confirm", 200, {
      email: user.email,
      code,
      newPassword,
    });
    await a.call("me", 401, undefined, "GET");
    await a.call("login", 200, {
      identifier: user.email,
      password: newPassword,
    });
  },
);
