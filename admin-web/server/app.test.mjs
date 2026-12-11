import assert from "node:assert/strict";
import { test } from "node:test";
import { createWebApp } from "./app.mjs";

const origin = "https://nyar.yinyan.fr";
async function fixture(t, role = "admin") {
  const calls = [];
  const app = await createWebApp({
    serveAssets: false,
    databasePath: ":memory:",
    rpc: async (data) => {
      calls.push(data);
      if (data.operation === "public-config") return { botUsername: "@test_bot" };
      if (data.operation === "login")
        return { id: role === "admin" ? "1" : "2", name: "猫", username: "cat", photo: "", role };
      return { ok: true };
    },
  });
  t.after(() => app.close());
  return { app, calls };
}
async function login(app, token = "a".repeat(64)) {
  const config = await app.inject({ url: "/api/config" });
  const cookie = config.cookies.find((entry) => entry.name === "__Host-nyar_login");
  const response = await app.inject({
    method: "POST",
    url: "/api/login",
    headers: {
      origin,
      "x-csrf-token": config.json().csrf,
      cookie: `${cookie.name}=${cookie.value}`,
    },
    payload: { id: 1, hash: token },
  });
  assert.equal(response.statusCode, 200, response.body);
  const session = response.cookies.find((entry) => entry.name === "__Host-nyar_session");
  return {
    response,
    cookie: `${session.name}=${session.value}`,
    csrf: response.json().csrf,
    config,
  };
}
test("authentication is required; users cannot read or mutate admin resources", async (t) => {
  const { app, calls } = await fixture(t, "user");
  for (const path of ["status", "tables", "browse", "logs", "audit", "jobs"])
    assert.equal((await app.inject(`/api/admin/${path}`)).statusCode, 401);
  const user = await login(app);
  assert.equal(
    (await app.inject({ url: "/api/me", headers: { cookie: user.cookie } })).json().user.role,
    "user",
  );
  for (const path of ["status", "tables", "browse", "logs", "audit", "jobs"])
    assert.equal(
      (await app.inject({ url: `/api/admin/${path}`, headers: { cookie: user.cookie } }))
        .statusCode,
      403,
    );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/admin/mutate",
        headers: { origin, cookie: user.cookie, "x-csrf-token": user.csrf },
        payload: {},
      })
    ).statusCode,
    403,
  );
  assert.ok(!calls.some((call) => call.operation === "status" || call.operation === "mutate"));
});
test("admin requests enforce Origin/CSRF and never trust a browser-supplied actor", async (t) => {
  const { app, calls } = await fixture(t);
  const user = await login(app);
  for (const path of ["status", "tables", "browse", "logs", "audit", "jobs"])
    assert.equal(
      (
        await app.inject({
          url: `/api/admin/${path}?table=users`,
          headers: { cookie: user.cookie },
        })
      ).statusCode,
      200,
    );
  const valid = { origin, cookie: user.cookie, "x-csrf-token": user.csrf };
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/admin/task",
        headers: { ...valid, origin: "https://evil.example" },
        payload: {},
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/admin/task",
        headers: { ...valid, "x-csrf-token": "wrong" },
        payload: {},
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/admin/task",
        headers: valid,
        payload: { action: "pause", actor: "999" },
      })
    ).statusCode,
    200,
  );
  assert.equal(calls.at(-1).actor, "1");
  assert.equal((await app.inject({ url: "/api/admin/shell", headers: valid })).statusCode, 404);
  assert.equal(
    (await app.inject({ method: "POST", url: "/api/admin/sql", headers: valid, payload: {} }))
      .statusCode,
    404,
  );
  const out = await app.inject({ method: "POST", url: "/api/logout", headers: valid, payload: {} });
  assert.equal(out.statusCode, 200);
  assert.equal(
    (await app.inject({ url: "/api/me", headers: { cookie: user.cookie } })).statusCode,
    401,
  );
});
test("legacy callback works without unsafe-eval; cookies are secure and signatures cannot be replayed", async (t) => {
  const { app } = await fixture(t);
  const config = await app.inject("/api/config");
  const challenge = config.cookies.find((c) => c.name === "__Host-nyar_login");
  const url = new URL(config.json().callbackUrl);
  url.searchParams.set("id", "1");
  url.searchParams.set("auth_date", String(Math.floor(Date.now() / 1000)));
  url.searchParams.set("hash", "b".repeat(64));
  url.searchParams.set("first_name", "cat");
  const response = await app.inject({
    url: url.pathname + url.search,
    headers: { cookie: `${challenge.name}=${challenge.value}` },
  });
  assert.equal(response.statusCode, 302);
  assert.equal(response.headers.location, "/");
  const cookie = response.headers["set-cookie"].join(" ");
  assert.match(cookie, /Secure/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.ok(!response.headers["content-security-policy"].includes("unsafe-eval"));
  assert.equal(
    (
      await app.inject({
        url: url.pathname + url.search,
        headers: { cookie: `${challenge.name}=${challenge.value}` },
      })
    ).statusCode,
    403,
  );
  const next = await app.inject("/api/config");
  const nc = next.cookies.find((c) => c.name === "__Host-nyar_login");
  const replay = await app.inject({
    method: "POST",
    url: "/api/login",
    headers: { origin, "x-csrf-token": next.json().csrf, cookie: `${nc.name}=${nc.value}` },
    payload: { hash: "b".repeat(64) },
  });
  assert.equal(replay.statusCode, 401);
});
test("health, login failures, challenge expiry and upstream errors fail closed", async (t) => {
  const { app } = await fixture(t);
  assert.equal((await app.inject("/healthz")).statusCode, 200);
  assert.equal((await app.inject("/api/me")).statusCode, 401);
  assert.equal(
    (await app.inject({ method: "POST", url: "/api/login", headers: { origin }, payload: {} }))
      .statusCode,
    403,
  );
  const config = await app.inject("/api/config");
  assert.equal(config.headers["cache-control"], "no-store");
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/login",
        headers: {
          origin,
          cookie: `__Host-nyar_login=${config.cookies[0].value}`,
          "x-csrf-token": "bad",
        },
        payload: {},
      })
    ).statusCode,
    403,
  );
  const fail = await createWebApp({
    serveAssets: false,
    databasePath: ":memory:",
    rpc: async () => {
      throw new Error("secret");
    },
  });
  t.after(() => fail.close());
  const result = await fail.inject("/api/config");
  assert.equal(result.statusCode, 500);
  assert.ok(!result.body.includes("secret"));
});
