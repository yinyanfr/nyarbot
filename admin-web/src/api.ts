export interface User {
  id: string;
  name: string;
  username: string;
  photo: string;
  role: "admin" | "user";
}
export interface Session {
  user: User;
  csrf: string;
}
let csrf = "";
export function setCsrf(value: string) {
  csrf = value;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    credentials: "same-origin",
    ...(data !== undefined
      ? {
          method: "POST",
          headers: { "content-type": "application/json", "x-csrf-token": csrf },
          body: JSON.stringify(data),
        }
      : {}),
  });
  const value = await response.json();
  if (!response.ok) throw new ApiError(response.status, value.error ?? "请求失败");
  return value as T;
}
export const stamp = (value: unknown) => {
  if (typeof value !== "number") return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    dateStyle: "short",
    timeStyle: "medium",
  }).format(value);
};
export const pretty = (value: unknown) => JSON.stringify(value, null, 2);
