import type { Api } from "grammy";
import type { Message } from "grammy/types";
import { logger } from "../libs/logger.js";
import { telegramSignal } from "../libs/abort.js";

/** Anti-harassment exemption only; never use this to authorize admin commands. */
export function createRuntimeAdminResolver(
  api: Pick<Api, "getChatAdministrators">,
  options: { groupId: string; adminUid: string; now?: () => number },
): (message: Message) => Promise<boolean> {
  const now = options.now ?? Date.now;
  let expiresAt = 0;
  let administrators = new Set<string>();
  let unavailable = false;
  let pending: Promise<void> | undefined;

  return async (message) => {
    if (String(message.chat.id) !== options.groupId) return false;
    if (message.sender_chat) {
      // Telegram's anonymous group admins send as the group itself.
      return String(message.sender_chat.id) === options.groupId;
    }
    if (!message.from || message.from.is_bot) return false;
    if (String(message.from.id) === options.adminUid) return true;
    if (now() >= expiresAt) {
      pending ??= (async () => {
        try {
          const members = await api.getChatAdministrators(
            options.groupId,
            telegramSignal(AbortSignal.timeout(3_000)),
          );
          administrators = new Set(members.map((member) => String(member.user.id)));
          unavailable = false;
          expiresAt = now() + 60_000;
        } catch (err) {
          // A temporary lookup failure must not accidentally silence an admin.
          // This bypasses only abuse detection, not any privileged operation.
          unavailable = true;
          expiresAt = now() + 15_000;
          logger.warn({ err }, "runtime admin lookup unavailable; skipping harassment gate");
        }
      })();
      try {
        await pending;
      } finally {
        pending = undefined;
      }
    }
    return unavailable || administrators.has(String(message.from.id));
  };
}
