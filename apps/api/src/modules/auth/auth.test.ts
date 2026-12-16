import test from "node:test";
import assert from "node:assert/strict";
import { TOTP } from "otpauth";
import * as c from "@xyzw/contracts";
import { readEnv } from "../../config/env.js";
import { fixture, env, account, issueInvite, key } from "../../test/client.js";
import { buildApp } from "../../app.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../../db/client.js";
import { auditLogs } from "../../db/schema/auth.js";

test("production cookie attributes and migration across restart", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "xyzw-test-"));
  const config = {
    ...env(),
    NODE_ENV: "production",
    CORS_ORIGINS: "https://example.org",
    DB_PATH: join(dir, "test.sqlite"),
  };
  assert.equal(readEnv(config).TASK_CRON_ENABLED, false);
  assert.equal(
    readEnv({ ...config, TASK_CRON_ENABLED: "true" }).TASK_CRON_ENABLED,
    true,
  );
  const initialDb = openDatabase(config.DB_PATH);
  let app = buildApp({ env: config, db: initialDb });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const csrf = await app.inject("/api/v1/auth/csrf");
  const cookies: Record<string, string> = {};
  for (const cookie of csrf.cookies) cookies[cookie.name] = cookie.value;
  const registered = await app.inject({
    url: "/api/v1/auth/register",
    method: "POST",
    payload: {
      ...account(),
      inviteCode: issueInvite(initialDb, config.JWT_REFRESH_SECRET),
    },
    cookies,
    headers: { "x-csrf-token": csrf.json().data.csrfToken },
  });
  assert.equal(registered.statusCode, 200);
  assert.equal(registered.cookies.length, 2);
  for (const cookie of registered.cookies) {
    assert.ok(
      cookie.secure &&
        cookie.httpOnly &&
        cookie.sameSite === "Lax" &&
        cookie.path === "/",
    );
    cookies[cookie.name] = cookie.value;
  }
  await app.close();
  const db = openDatabase(config.DB_PATH);
  try {
    const log = db.select().from(auditLogs).get();
    assert.equal(log?.action, "POST /api/v1/auth/register");
    assert.equal(log?.status, 200);
    assert.ok(log?.userId);
  } finally {
    db.$client.close();
  }
  app = buildApp({ env: config });
  assert.equal(
    (await app.inject({ url: "/api/v1/auth/me", cookies })).statusCode,
    200,
  );
});

test("strict config rejects invalid keys, origins and production defaults", () => {
  for (const changes of [
    { CSRF_SECRET: "short" },
    { CORS_ORIGINS: "*" },
    { TOKEN_ENCRYPTION_KEY: "bad" },
    { NODE_ENV: "production" },
    { PORT: "0" },
  ])
    assert.throws(() => readEnv({ ...env(), ...changes }));
});
test("OpenAPI, CORS, CSRF, unauthorized, invalid payloads and rate limiting", async (t) => {
  const { app, call, cookies, token } = await fixture(t)();
  await call("me", 401, undefined, "GET");
  await call("mfa/setup", 401);
  const spec = await app.inject("/api/v1/openapi.json");
  assert.equal(spec.statusCode, 200);
  assert.equal(
    Object.keys(spec.json().paths).filter((p) => p.startsWith("/api/v1/auth/"))
      .length,
    14,
  );
  const url = "/api/v1/auth/register";
  const registration = spec.json().paths[url].post.requestBody;
  assert.ok(
    registration.content["application/json"].schema.required.includes("inviteCode"),
  );
  for (const headers of [
    {},
    { "x-csrf-token": key() },
    { "x-csrf-token": token, origin: "https://other.example" },
  ]) {
    const r = await app.inject({
      url,
      method: "POST",
      headers,
      cookies,
      payload: {},
    });
    assert.equal(r.statusCode, 403);
    assert.ok(c.ApiErrorBodySchema.safeParse(r.json()).success);
    assert.equal(r.headers["access-control-allow-origin"], undefined);
  }
  const preflight = await app.inject({
    url,
    method: "OPTIONS",
    headers: {
      origin: "http://localhost:5173",
      "access-control-request-method": "POST",
    },
  });
  assert.equal(
    preflight.headers["access-control-allow-origin"],
    "http://localhost:5173",
  );
  await call("login", 400, {});
  for (let i = 0; i < 3; i++)
    await call("password/reset-request", 503, { email: account().email });
  await call("password/reset-request", 429, { email: account().email });
});
test("registration requires an invite even when a referral is supplied", async (t) => {
  const { call } = await fixture(t)();
  const input = account();
  for (const fields of [
    {},
    { referralCode: "someone" },
    { inviteCode: "    " },
    { inviteCode: " abc " },
    { inviteCode: "a".repeat(65) },
  ]) {
    await call("/auth/register", 400, { ...input, ...fields });
  }
  await call("me", 401, undefined, "GET");
});

test("register, rotate and revoke one family, then logout all devices", async (t) => {
  const client = fixture(t),
    a = await client(),
    b = await client(),
    input = account();
  const data = c.RegisterResponseSchema.parse(
    await a.call("register", 200, input),
  );
  assert.equal(data.user.username, input.username);
  await a.call("register", 409, input);
  const login = { identifier: input.email, password: input.password };
  await b.call("login", 401, { ...login, password: key() });
  assert.equal(
    c.LoginResponseSchema.parse(await b.call("login", 200, login)).status,
    "authenticated",
  );
  const old = { ...a.cookies };
  await a.call("refresh");
  assert.ok(old.xyzw_refresh !== a.cookies.xyzw_refresh);
  await a.call("me", 200, undefined, "GET");
  const fresh = { ...a.cookies };
  Object.assign(a.cookies, old);
  await a.call("me", 401, undefined, "GET");
  await a.call("refresh", 401);
  Object.assign(a.cookies, fresh);
  await a.call("me", 401, undefined, "GET");
  await a.call("refresh", 401);
  await b.call("me", 200, undefined, "GET");
  await a.call("login", 200, login);
  await b.call("logout-all");
  await a.call("me", 401, undefined, "GET");
  await a.call("login", 200, login);
  await a.call("logout");
  await a.call("me", 401, undefined, "GET");
});
test("MFA consumes each step, challenge and recovery code once, reset revokes sessions", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const client = fixture(t),
    a = await client(),
    b = await client(),
    input = account();
  await a.call("register", 200, input);
  const login = { identifier: input.username, password: input.password };
  const setup = c.MfaSetupResponseSchema.parse(await a.call("mfa/setup"));
  const totp = new TOTP({ secret: setup.secret });
  const totpCode = totp.generate();
  const { recoveryCodes } = c.MfaConfirmSetupResponseSchema.parse(
    await a.call("mfa/confirm", 200, { totpCode }),
  );
  await a.call("mfa/setup", 409);
  async function challenge() {
    const d = c.LoginResponseSchema.parse(await b.call("login", 200, login));
    assert.equal(d.status, "mfa_required");
    return d.mfaChallengeToken;
  }
  const verify = "mfa/verify-login";
  const body = {
    method: "totp",
    mfaChallengeToken: await challenge(),
    code: totpCode,
  };
  await b.call("me", 401, undefined, "GET");
  await b.call(verify, 401, body);
  t.mock.timers.tick(30000);
  await b.call(verify, 200, { ...body, code: totp.generate() });
  t.mock.timers.tick(30000);
  await b.call(verify, 401, { ...body, code: totp.generate() });
  const recovery = { method: "recovery_code", code: recoveryCodes[0] };
  await b.call(verify, 200, {
    ...recovery,
    mfaChallengeToken: await challenge(),
  });
  await b.call(verify, 401, {
    ...recovery,
    mfaChallengeToken: await challenge(),
  });
  await b.call("mfa/reset", 401, { ...login, recoveryCode: recoveryCodes[0] });
  await b.call("mfa/reset", 200, { ...login, recoveryCode: recoveryCodes[1] });
  await a.call("me", 401, undefined, "GET");
  await b.call("me", 401, undefined, "GET");
  await b.call("login", 200, login);
  const second = new TOTP({
    secret: c.MfaSetupResponseSchema.parse(await b.call("mfa/setup")).secret,
  });
  await b.call("mfa/confirm", 200, { totpCode: second.generate() });
  t.mock.timers.tick(30000);
  await b.call("mfa/disable", 200, {
    password: input.password,
    totpCode: second.generate(),
  });
  assert.equal(
    c.AuthUserSchema.parse(await b.call("me", 200, undefined, "GET"))
      .mfaEnabled,
    false,
  );
});
test("reset request does not disclose account existence, code is single use", async (t) => {
  let code = "";
  const { call } = await fixture(t, async (_, value) => {
    code = value;
  })();
  const input = account(),
    email = input.email;
  await call("register", 200, input);
  const a = await call("password/reset-request", 200, {
    email: "unknown@example.org",
  });
  assert.deepEqual(await call("password/reset-request", 200, { email }), a);
  assert.ok(code.length >= 6);
  const payload = { email, code, newPassword: key() + "a1" };
  await call("password/reset-confirm", 401, { ...payload, code: "invalid" });
  await call("password/reset-confirm", 200, payload);
  await call("password/reset-confirm", 401, payload);
  await call("me", 401, undefined, "GET");
  await call("login", 200, {
    identifier: email,
    password: payload.newPassword,
  });
});
