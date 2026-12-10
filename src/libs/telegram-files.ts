import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";
import type { Message } from "grammy/types";
import { readResponseWithSizeLimit } from "@ai-sdk/provider-utils";
import config from "../configs/env.js";

import { TELEGRAM_FILE_MAX_BYTES } from "./codeact-limits.js";

export interface TelegramAttachment {
  fileId: string;
  type: string;
  filename?: string;
  size?: number;
}

export interface TelegramFileAccess {
  attachments: { ref: string; type: string; filename?: string; size?: number }[];
  fetch: (ref: string, signal?: AbortSignal) => Promise<Buffer>;
}

/** Only actual Telegram fields, never file IDs parsed from text. */
export function messageAttachments(message: Message): TelegramAttachment[] {
  const result: TelegramAttachment[] = [];
  const items = [
    ["image", message.photo?.at(-1)],
    ["document", message.document],
    ["video", message.video],
    ["animation", message.animation],
    ["audio", message.audio],
    ["voice", message.voice],
    ["video_note", message.video_note],
  ] as const;
  for (const [type, file] of items) {
    if (!file) continue;
    result.push({
      fileId: file.file_id,
      type,
      ...("file_name" in file && file.file_name ? { filename: file.file_name } : {}),
      ...(file.file_size != null ? { size: file.file_size } : {}),
    });
  }
  return result;
}

/** Captures a per-turn capability, exposing no token, file ID or local path to the model. */
export function createTelegramFileAccess(
  files: TelegramAttachment[],
  resolve: (fileId: string, signal?: AbortSignal) => Promise<Buffer>,
): TelegramFileAccess {
  const unique = [...new Map(files.map((file) => [file.fileId, file])).values()].slice(0, 10);
  const allowed = new Map(unique.map((file, i) => [`attachment-${i + 1}`, file]));
  return {
    attachments: [...allowed].map(([ref, file]) => ({
      ref,
      type: file.type,
      ...(file.filename ? { filename: file.filename.slice(0, 200) } : {}),
      ...(file.size != null ? { size: file.size } : {}),
    })),
    async fetch(ref, signal) {
      signal?.throwIfAborted();
      const file = allowed.get(ref);
      if (!file) throw new Error("附件引用不属于本轮可用文件");
      if (file.size != null && file.size > TELEGRAM_FILE_MAX_BYTES)
        throw new Error("附件超过 20 MiB 限制");
      const bytes = await resolve(file.fileId, signal);
      if (bytes.length > TELEGRAM_FILE_MAX_BYTES) throw new Error("附件超过 20 MiB 限制");
      signal?.throwIfAborted();
      return bytes;
    },
  };
}

export interface TelegramFileReaderDependencies {
  fetch: typeof fetch;
  botApiKey: string;
  apiRoot: string;
  localFileDirectory?: string;
}

export function createTelegramFileReader(dependencies: TelegramFileReaderDependencies) {
  return async (filePath: string, callerSignal?: AbortSignal): Promise<Buffer> => {
    const timeout = AbortSignal.timeout(15_000);
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
    try {
      signal.throwIfAborted();
      if (isAbsolute(filePath)) {
        if (!dependencies.localFileDirectory) throw new Error("Local files disabled");
        const root = await realpath(`${dependencies.localFileDirectory}/${dependencies.botApiKey}`);
        const path = await realpath(filePath);
        const child = relative(root, path);
        if (!child || child === ".." || child.startsWith(`..${sep}`) || isAbsolute(child))
          throw new Error("Outside bot subtree");
        const handle = await open(
          path,
          constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
        );
        try {
          const stat = await handle.stat();
          if (!stat.isFile() || stat.size > TELEGRAM_FILE_MAX_BYTES)
            throw new Error("Invalid file");
          const bytes = Buffer.alloc(TELEGRAM_FILE_MAX_BYTES + 1);
          let size = 0;
          while (size < bytes.length) {
            signal.throwIfAborted();
            const read = await handle.read(bytes, size, bytes.length - size, null);
            if (!read.bytesRead) break;
            size += read.bytesRead;
          }
          if (size > TELEGRAM_FILE_MAX_BYTES) throw new Error("File too large");
          signal.throwIfAborted();
          return bytes.subarray(0, size);
        } finally {
          await handle.close();
        }
      }
      // Reject traversal, URL components and redirects; only the configured API may be used.
      if (
        !/^[a-zA-Z0-9_/-]+(?:\.[a-zA-Z0-9]+)?$/.test(filePath) ||
        filePath.split("/").some((part) => !part || part === "." || part === "..")
      )
        throw new Error("Invalid Telegram file path");
      const url = `${dependencies.apiRoot.replace(/\/+$/, "")}/file/bot${dependencies.botApiKey}/${filePath}`;
      const response = await dependencies.fetch(url, { signal, redirect: "error" });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error("Download failed");
      }
      return Buffer.from(
        await readResponseWithSizeLimit({
          response,
          url,
          maxBytes: TELEGRAM_FILE_MAX_BYTES,
        }),
      );
    } catch {
      // Telegram paths and HTTP errors may contain the token. Never forward or log them.
      throw new Error("Telegram 附件读取失败、已取消或超过 20 MiB 限制");
    }
  };
}

export const readTelegramFile = createTelegramFileReader({
  fetch: globalThis.fetch,
  botApiKey: config.botApiKey,
  apiRoot: config.telegramApiRoot,
  ...(config.telegramLocalFileDirectory
    ? { localFileDirectory: config.telegramLocalFileDirectory }
    : {}),
});

export function createTelegramFileResolver(
  getFile: (
    fileId: string,
    signal?: AbortSignal,
  ) => Promise<{ file_path?: string; file_size?: number }>,
  read = readTelegramFile,
) {
  return async (fileId: string, signal?: AbortSignal): Promise<Buffer> => {
    try {
      const timeout = AbortSignal.timeout(20_000);
      const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      requestSignal.throwIfAborted();
      const file = await getFile(fileId, requestSignal);
      if (!file.file_path || (file.file_size != null && file.file_size > TELEGRAM_FILE_MAX_BYTES))
        throw new Error("Invalid file");
      return await read(file.file_path, requestSignal);
    } catch {
      throw new Error("Telegram 附件获取失败、已取消或超过 20 MiB 限制");
    }
  };
}
