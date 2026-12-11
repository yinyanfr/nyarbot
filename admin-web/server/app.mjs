import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { request } from "node:http";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import staticFiles from "@fastify/static";
import Database from "better-sqlite3";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const random = () => randomBytes(32).toString("hex");
const safeEqual = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const sessionName = "__Host-nyar_session";
const challengeName = "__Host-nyar_login";

export function socketRpc(socketPath, keyFile) {
  const key = readFileSync(keyFile, "utf8").trim();
  if (!/^[a-f0-9]{64}$/u.test(key)) throw new Error("Invalid socket key");
  return (data) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          socketPath,
          path: "/rpc",
          method: "POST",
          headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        },
        (res) => {
          const chunks = [];
          let size = 0;
          res.on("data", (chunk) => {
            size += chunk.length;
            if (size > 8 * 1024 * 1024) res.destroy(new Error("Management response too large"));
            else chunks.push(chunk);
          });
          res.on("error", reject);
          res.on("end", () => {
            try {
              const value = JSON.parse(Buffer.concat(chunks).toString());
              if (res.statusCode >= 400)
                reject(fail(res.statusCode, value.error ?? "机器人请求失败"));
              else resolve(value);
            } catch {
              reject(fail(502, "机器人响应无效"));
            }
          });
        },
      );
      req.on("error", () => reject(fail(503, "机器人管理接口暂不可用")));
      req.setTimeout(15_000, () => req.destroy(new Error("Management timeout")));
      req.end(JSON.stringify(data));
    });
}

export async function createWebApp({
  rpc,
  databasePath = "data/web.sqlite",
  origin = "https://nyar.yinyan.fr",
  assets = path.resolve(import.meta.dirname, "../dist"),
  serveAssets = true,
} = {}) {
  if (!rpc) throw new Error("Missing management RPC");
  if (databasePath !== ":memory:")
    mkdirSync(path.dirname(databasePath), { recursive: true, mode: 0o700 });
  const db = new Database(databasePath);
  db.pragma("journal_mode=WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions(
      id TEXT PRIMARY KEY, profile TEXT NOT NULL, csrf TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS challenges(
      id TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS used_logins(hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
  `);
  const app = Fastify({
    logger: false,
    bodyLimit: 64_000,
    requestTimeout: 20_000,
    // The only published port is loopback; Nginx overwrites X-Forwarded-For.
    trustProxy: 1,
  });
  await app.register(cookie);
  await app.register(helmet, {
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "https://telegram.org"],
        frameSrc: ["https://oauth.telegram.org"],
        imgSrc: ["'self'", "data:", "https:"],
        mediaSrc: ["'self'", "blob:", "data:"],
        // Ant Design uses runtime style elements; no inline scripts are permitted.
        styleSrc: ["'self'", "'unsafe-inline'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
  });
  await app.register(rateLimit, { max: 180, timeWindow: "1 minute" });
  const cookieOptions = {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "lax",
  };
  app.addHook("onRequest", async (req, reply) => {
    if (!req.url.startsWith("/api/")) return;
    reply.header("cache-control", "no-store");
    reply.header("vary", "Cookie");
    if (!["GET", "HEAD"].includes(req.method) && req.headers.origin !== origin)
      throw fail(403, "请求来源无效");
  });
  function session(req) {
    const value = req.cookies[sessionName];
    const row = value
      ? db.prepare("SELECT * FROM sessions WHERE id=? AND expires>?").get(hash(value), Date.now())
      : undefined;
    if (!row) throw fail(401, "请先登录");
    return { ...row, user: JSON.parse(row.profile) };
  }
  function csrf(req, row) {
    if (!safeEqual(req.headers["x-csrf-token"], row.csrf))
      throw fail(403, "请求校验失败，请刷新页面");
  }
  function admin(req) {
    const row = session(req);
    if (row.user.role !== "admin") throw fail(403, "仅管理员可访问");
    return row;
  }
  app.get("/healthz", async () => ({ ok: true }));
  app.get(
    "/api/config",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (_req, reply) => {
      const config = await rpc({ operation: "public-config" });
      const challenge = random();
      const token = random();
      db.prepare("DELETE FROM challenges WHERE expires<?").run(Date.now());
      db.prepare("DELETE FROM sessions WHERE expires<?").run(Date.now());
      db.prepare("DELETE FROM used_logins WHERE expires<?").run(Date.now());
      db.prepare("INSERT INTO challenges VALUES(?,?,?)").run(
        hash(challenge),
        token,
        Date.now() + 300_000,
      );
      reply.setCookie(challengeName, challenge, { ...cookieOptions, maxAge: 300 });
      return {
        botUsername: config.botUsername.replace(/^@/u, ""),
        csrf: token,
        callbackUrl: `${origin}/api/telegram/callback?state=${token}`,
      };
    },
  );
  async function login(req, reply, data, csrfToken) {
    const challenge = req.cookies[challengeName];
    const row = challenge
      ? db
          .prepare("SELECT * FROM challenges WHERE id=? AND expires>?")
          .get(hash(challenge), Date.now())
      : undefined;
    if (!row) throw fail(403, "登录已过期，请刷新页面");
    if (!safeEqual(csrfToken, row.csrf)) throw fail(403, "请求校验失败，请刷新页面");
    // Consume before async verification so parallel requests cannot share a challenge.
    db.prepare("DELETE FROM challenges WHERE id=?").run(row.id);
    const loginHash = data?.hash;
    if (typeof loginHash !== "string" || !/^[a-f0-9]{64}$/u.test(loginHash))
      throw fail(400, "登录数据无效");
    if (
      db.prepare("SELECT 1 FROM used_logins WHERE hash=? AND expires>?").get(loginHash, Date.now())
    )
      throw fail(401, "请重新通过 Telegram 登录");
    const user = await rpc({ operation: "login", data });
    if (!user || !/^\d+$/u.test(user.id) || !["admin", "user"].includes(user.role))
      throw fail(502, "登录响应无效");
    const sid = random();
    const token = random();
    db.transaction(() => {
      db.prepare("INSERT INTO used_logins VALUES(?,?)").run(loginHash, Date.now() + 360_000);
      const old = req.cookies[sessionName];
      if (old) db.prepare("DELETE FROM sessions WHERE id=?").run(hash(old));
      db.prepare("INSERT INTO sessions VALUES(?,?,?,?)").run(
        hash(sid),
        JSON.stringify(user),
        token,
        Date.now() + 8 * 3600_000,
      );
    })();
    reply.clearCookie(challengeName, cookieOptions);
    reply.setCookie(sessionName, sid, { ...cookieOptions, maxAge: 8 * 3600 });
    return { user, csrf: token };
  }
  app.post(
    "/api/login",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      return login(req, reply, req.body, req.headers["x-csrf-token"]);
    },
  );
  app.get(
    "/api/telegram/callback",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const { state, ...data } = req.query;
      if (typeof data.id === "string") data.id = Number(data.id);
      if (typeof data.auth_date === "string") data.auth_date = Number(data.auth_date);
      await login(req, reply, data, state);
      return reply.redirect("/");
    },
  );
  app.get("/api/me", async (req) => {
    const row = session(req);
    return { user: row.user, csrf: row.csrf };
  });
  app.post("/api/logout", async (req, reply) => {
    const row = session(req);
    csrf(req, row);
    db.prepare("DELETE FROM sessions WHERE id=?").run(row.id);
    reply.clearCookie(sessionName, cookieOptions);
    return { ok: true };
  });
  app.get("/api/admin/:operation", async (req) => {
    const row = admin(req);
    const operation = req.params.operation;
    if (!["status", "tables", "browse", "logs", "audit", "jobs", "job"].includes(operation))
      throw fail(404, "接口不存在");
    return rpc({
      operation,
      actor: row.user.id,
      table: req.query.table,
      after: req.query.after,
      id: req.query.id,
      query: new URLSearchParams(req.query).toString(),
    });
  });
  app.post(
    "/api/admin/:operation",
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (req) => {
      const row = admin(req);
      csrf(req, row);
      const operation = req.params.operation;
      if (!["mutate", "task"].includes(operation)) throw fail(404, "接口不存在");
      return rpc({ operation, actor: row.user.id, data: req.body });
    },
  );
  if (serveAssets) {
    await app.register(staticFiles, {
      root: assets,
      wildcard: false,
      index: false,
      dotfiles: "deny",
      maxAge: "1y",
      immutable: true,
    });
    app.setNotFoundHandler((req, reply) => {
      if (
        req.url.startsWith("/api/") ||
        req.method !== "GET" ||
        path.extname(req.url.split("?")[0])
      ) {
        return reply.code(404).send({ error: "接口不存在" });
      }
      return reply
        .header("cache-control", "no-store")
        .sendFile("index.html", { maxAge: 0, immutable: false });
    });
  }
  app.setErrorHandler((err, _req, reply) => {
    const code = err.statusCode >= 400 && err.statusCode <= 599 ? err.statusCode : 500;
    reply.code(code).send({ error: code >= 500 ? "服务暂不可用，请稍后重试" : err.message });
  });
  app.addHook("onClose", async () => {
    db.close();
  });
  return app;
}
