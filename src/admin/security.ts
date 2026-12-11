import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export class AdminError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function verifyTelegramLogin(input: unknown, token: string, now = Date.now()) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new AdminError(400, "无效登录数据");
  const data = input as Record<string, unknown>;
  const allowed = new Set([
    "id",
    "first_name",
    "last_name",
    "username",
    "photo_url",
    "auth_date",
    "hash",
  ]);
  if (Object.keys(data).some((key) => !allowed.has(key))) throw new AdminError(400, "未知登录字段");
  if (
    !Number.isSafeInteger(data.id) ||
    Number(data.id) <= 0 ||
    !Number.isSafeInteger(data.auth_date) ||
    Number(data.auth_date) * 1000 < now - 300_000 ||
    Number(data.auth_date) * 1000 > now + 30_000 ||
    typeof data.first_name !== "string" ||
    typeof data.hash !== "string" ||
    !/^[a-f0-9]{64}$/u.test(data.hash) ||
    Object.entries(data).some(
      ([, value]) => !["number", "string"].includes(typeof value) || String(value).length > 2048,
    )
  )
    throw new AdminError(401, "登录签名或时间无效");
  const check = Object.entries(data)
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => a.localeCompare(b, "en"))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secret = createHash("sha256").update(token).digest();
  const expected = createHmac("sha256", secret).update(check).digest();
  if (!timingSafeEqual(expected, Buffer.from(data.hash, "hex")))
    throw new AdminError(401, "登录签名无效");
  return {
    id: String(data.id),
    name: data.first_name.slice(0, 100),
    username: typeof data.username === "string" ? data.username.slice(0, 100) : "",
    photo:
      typeof data.photo_url === "string" && data.photo_url.startsWith("https://")
        ? data.photo_url
        : "",
  };
}

export function revision(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
