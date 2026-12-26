import { spawn } from "node:child_process";
import {
  IMAGE_MAX_BYTES,
  IMAGE_RESPONSE_LIMIT,
  IMAGES_MAX_BYTES,
  IMAGES_MAX_COUNT,
} from "../libs/image-limits.js";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import {
  CODEACT_COMMAND_TIMEOUT_MS,
  CODEACT_REQUEST_TIMEOUT_MS,
  CODEACT_SESSION_TTL_MS,
  TELEGRAM_FILE_MAX_BYTES,
  TELEGRAM_FILES_MAX_BYTES,
  TELEGRAM_FILES_MAX_COUNT,
} from "../libs/codeact-limits.js";

const OUTPUT_LIMIT = 24_000;
export const SANDBOX_IMAGE = "nyarbot-codeact:local";

export function sandboxArgs(id: string): string[] {
  return [
    "run",
    "--detach",
    "--rm",
    "--pull=never",
    "--name",
    `nyarbot-codeact-${id}`,
    "--label",
    "nyarbot.codeact=true",
    "--runtime=runsc",
    "--network=none",
    "--read-only",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--user=65534:65534",
    "--memory=2g",
    "--memory-swap=2g",
    "--cpus=1",
    "--pids-limit=64",
    "--ulimit=nofile=256:256",
    "--ulimit=fsize=67108864:67108864",
    "--tmpfs=/work:rw,nosuid,nodev,size=2g,mode=1777",
    "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=64m,mode=1777",
    "--workdir=/work",
    "--env=HOME=/work",
    "--env=OPENBLAS_NUM_THREADS=1",
    "--env=OMP_NUM_THREADS=1",
    SANDBOX_IMAGE,
    "sleep",
    String(CODEACT_SESSION_TTL_MS / 1000),
  ];
}

export async function runDocker(
  args: string[],
  input = "",
  timeoutMs = 30_000,
  outputLimit = OUTPUT_LIMIT,
) {
  return new Promise<{ exitCode: number; stdout: string; stderr: string; truncated: boolean }>(
    (resolve, reject) => {
      const child = spawn("docker", args, {
        stdio: ["pipe", "pipe", "pipe"],
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: process.env.HOME ?? "/" },
      });
      let stdout = "",
        stderr = "",
        size = 0,
        truncated = false,
        timedOut = false;
      const append = (chunk: Buffer, stream: "stdout" | "stderr") => {
        const remaining = Math.max(0, outputLimit - size);
        const text = chunk.subarray(0, remaining).toString();
        size += chunk.length;
        if (stream === "stdout") stdout += text;
        else stderr += text;
        if (size > outputLimit) truncated = true;
      };
      child.stdout.on("data", (chunk: Buffer) => append(chunk, "stdout"));
      child.stderr.on("data", (chunk: Buffer) => append(chunk, "stderr"));
      child.stdin.on("error", () => undefined);
      child.on("error", reject);
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);
      child.on("close", (code) => {
        clearTimeout(timer);
        if (timedOut) reject(new Error("沙盒执行超时，环境已失效"));
        else resolve({ exitCode: code ?? -1, stdout, stderr, truncated });
      });
      child.stdin.end(input);
    },
  );
}

export function createCodeActBroker(run = runDocker) {
  const sessions = new Map<
    string,
    {
      busy: boolean;
      timer: NodeJS.Timeout;
      closing: boolean;
      retryDelayMs: number;
      importedBytes: number;
      importedFiles: number;
      exportedFiles: number;
      exportedBytes: number;
      destroying?: Promise<void>;
    }
  >();
  let creating = false;
  let stopping = false;
  let creationFinished: Promise<void> = Promise.resolve();
  async function destroy(id: string) {
    const session = sessions.get(id);
    if (!session) return;
    if (session.destroying) return session.destroying;
    session.closing = true;
    clearTimeout(session.timer);
    // Keep the slot occupied until Docker confirms removal.
    session.destroying = (async () => {
      try {
        const result = await run(["rm", "--force", `nyarbot-codeact-${id}`], "", 10_000);
        if (result.exitCode !== 0) {
          // Auto-removal can race with rm. Only confirmed absence releases the slot;
          // "removal already in progress" and daemon failures must keep retrying.
          const state = await run(["inspect", `nyarbot-codeact-${id}`], "", 2_000);
          if (state.exitCode === 0 || !state.stderr.includes("No such object:"))
            throw new Error("沙盒清理失败");
        }
        sessions.delete(id);
      } catch (err) {
        if (!stopping) {
          session.timer = setTimeout(() => {
            void destroy(id).catch(() => undefined);
          }, session.retryDelayMs);
          session.retryDelayMs = Math.min(session.retryDelayMs * 2, 30_000);
        }
        throw err;
      } finally {
        delete session.destroying;
      }
    })();
    return session.destroying;
  }
  async function dispatch(body: Record<string, unknown>) {
    if (stopping) throw new Error("沙盒代理正在关闭");
    if (body.action === "create") {
      if (creating || sessions.size) throw new Error("沙盒正在使用，请稍后重试");
      creating = true;
      const id = randomUUID();
      const timer = setTimeout(() => {
        void destroy(id).catch(() => undefined);
      }, CODEACT_SESSION_TTL_MS);
      sessions.set(id, {
        busy: true,
        timer,
        closing: false,
        retryDelayMs: 1_000,
        importedBytes: 0,
        importedFiles: 0,
        exportedFiles: 0,
        exportedBytes: 0,
      });
      try {
        const work = run(sandboxArgs(id));
        creationFinished = work.then(
          () => undefined,
          () => undefined,
        );
        const result = await work;
        if (result.exitCode !== 0) throw new Error("隔离沙盒启动失败；请检查 runsc 和预构建镜像");
        sessions.get(id)!.busy = false;
        return { id };
      } catch (err) {
        await destroy(id).catch(() => undefined);
        throw err;
      } finally {
        creating = false;
      }
    }
    const id = typeof body.id === "string" ? body.id : "";
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("沙盒已失效");
    if (body.action === "destroy") {
      await destroy(id);
      return { ok: true };
    }
    if (!sessions.has(id)) throw new Error("沙盒已失效");
    if (body.action === "exportImage") {
      const session = sessions.get(id)!;
      if (session.closing || session.busy) throw new Error("沙盒已关闭或正在执行");
      if (
        typeof body.path !== "string" ||
        body.path.length > 1024 ||
        !body.path.startsWith("/work/") ||
        body.path.includes("\0") ||
        body.path
          .slice(6)
          .split("/")
          .some((part) => !part || part === "." || part === "..")
      )
        throw new Error("无效图片路径");
      if (session.exportedFiles >= IMAGES_MAX_COUNT || session.exportedBytes >= IMAGES_MAX_BYTES)
        throw new Error("图片导出预算已用尽");
      session.exportedFiles++;
      session.busy = true;
      try {
        const result = await run(
          [
            "exec",
            "-i",
            `nyarbot-codeact-${id}`,
            "/opt/python/bin/python",
            "-I",
            "/usr/local/bin/export-image",
            body.path,
          ],
          "",
          25_000,
          IMAGE_RESPONSE_LIMIT,
        );
        if (result.exitCode !== 0 || result.truncated) throw new Error("图片导出失败");
        const data = result.stdout.trim();
        if (data.length > IMAGE_RESPONSE_LIMIT || !/^[A-Za-z0-9+/]+={0,2}$/.test(data))
          throw new Error("无效图片数据");
        const bytes = Buffer.from(data, "base64");
        if (
          bytes.length > IMAGE_MAX_BYTES ||
          bytes.toString("base64") !== data ||
          session.exportedBytes + bytes.length > IMAGES_MAX_BYTES
        )
          throw new Error("图片导出超限");
        session.exportedBytes += bytes.length;
        if (session.closing || !sessions.has(id)) throw new Error("沙盒已失效");
        return { data };
      } catch {
        await destroy(id).catch(() => undefined);
        throw new Error("图片导出失败，沙盒已关闭");
      } finally {
        session.busy = false;
      }
    }
    const importing = body.action === "import";
    if (
      !importing &&
      (body.action !== "execute" ||
        typeof body.command !== "string" ||
        !body.command.trim() ||
        Buffer.byteLength(body.command) > 16_000)
    )
      throw new Error("无效执行请求");
    const session = sessions.get(id)!;
    if (session.closing) throw new Error("沙盒已失效，正在清理");
    if (session.busy) throw new Error("沙盒正在执行");
    let data = "";
    let path = "";
    if (importing) {
      if (
        typeof body.data !== "string" ||
        body.data.length > 4 * Math.ceil(TELEGRAM_FILE_MAX_BYTES / 3) ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(body.data)
      )
        throw new Error("无效附件数据");
      const bytes = Buffer.from(body.data, "base64");
      if (bytes.length > TELEGRAM_FILE_MAX_BYTES || bytes.toString("base64") !== body.data)
        throw new Error("无效附件数据");
      if (
        session.importedFiles >= TELEGRAM_FILES_MAX_COUNT ||
        session.importedBytes + bytes.length > TELEGRAM_FILES_MAX_BYTES
      )
        throw new Error("本轮附件预算已用尽");
      session.importedFiles++;
      session.importedBytes += bytes.length;
      data = body.data;
      path = `/work/attachment-${randomUUID()}`;
    }
    session.busy = true;
    try {
      // Model input is stdin, never a host shell command or Docker argument.
      const result = await run(
        importing
          ? [
              "exec",
              "-i",
              `nyarbot-codeact-${id}`,
              "/opt/python/bin/python",
              "-I",
              "-c",
              "import base64,os,sys\np=sys.argv[1]\nb=base64.b64decode(sys.stdin.buffer.read(),validate=True)\nf=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)\nwith os.fdopen(f,'wb') as out: out.write(b)",
              path,
            ]
          : ["exec", "-i", `nyarbot-codeact-${id}`, "sh", "-s"],
        importing ? data : String(body.command),
        importing ? 25_000 : CODEACT_COMMAND_TIMEOUT_MS,
      );
      const state = await run(
        ["inspect", "--format={{.State.Running}}", `nyarbot-codeact-${id}`],
        "",
        2_000,
      ).catch(() => undefined);
      if (
        session.closing ||
        !sessions.has(id) ||
        !state ||
        state.exitCode !== 0 ||
        state.stdout.trim() !== "true"
      )
        throw new Error("沙盒已终止或状态无法确认，环境已失效");
      if (importing) {
        if (result.exitCode !== 0) throw new Error("附件传入沙盒失败");
        return { path };
      }
      return result;
    } catch (err) {
      await destroy(id).catch(() => undefined);
      throw err;
    } finally {
      session.busy = false;
    }
  }
  const server = createServer(async (req, res) => {
    try {
      if (req.method !== "POST" || req.url !== "/") throw new Error("无效请求");
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        const data = Buffer.from(chunk as Uint8Array);
        size += data.length;
        if (size > 4 * Math.ceil(TELEGRAM_FILE_MAX_BYTES / 3) + 20_000) throw new Error("请求过大");
        chunks.push(data);
      }
      const result = await dispatch(
        JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>,
      );
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
    } catch (err) {
      res
        .writeHead(400, { "content-type": "application/json" })
        .end(JSON.stringify({ error: err instanceof Error ? err.message : "沙盒失败" }));
    }
  });
  server.requestTimeout = CODEACT_REQUEST_TIMEOUT_MS + 5_000;
  server.headersTimeout = 5_000;
  server.maxConnections = 16;
  server.keepAliveTimeout = 1_000;
  return {
    server,
    dispatch,
    async close() {
      stopping = true;
      await creationFinished;
      await Promise.all([...sessions.keys()].map(destroy));
    },
  };
}
