import assert from "node:assert/strict";
import test from "node:test";
import type { Api } from "grammy";
import type { Message } from "grammy/types";
import { createRuntimeAdminResolver } from "./runtime-admin.js";

function message(id = 2, senderChatId?: number): Message {
  return {
    message_id: 1,
    date: 1,
    chat: { id: -100, type: "supergroup", title: "group" },
    from: { id, is_bot: false, first_name: "user" },
    ...(senderChatId !== undefined
      ? { sender_chat: { id: senderChatId, type: "supergroup", title: "sender" } }
      : {}),
    text: "@cat",
  };
}

test("configured admin and anonymous group admins are exempt without API requests", async () => {
  const resolver = createRuntimeAdminResolver(
    {
      getChatAdministrators: async () => {
        throw new Error("should not call");
      },
    },
    { groupId: "-100", adminUid: "1" },
  );
  assert.equal(await resolver(message(1)), true);
  assert.equal(await resolver(message(1087968824, -100)), true);
  assert.equal(await resolver(message(1, -200)), false);
  assert.equal(
    await resolver({ ...message(1), chat: { id: -200, type: "group", title: "other" } }),
    false,
  );
});

test("only Telegram-verified admins are exempt; concurrent lookups share a short cache", async () => {
  let calls = 0;
  let now = 1_000;
  let ids = [2, 3];
  const api = {
    getChatAdministrators: async () => {
      calls++;
      return ids.map((id) => ({
        status: id === 2 ? "creator" : "administrator",
        user: { id, is_bot: false, first_name: "admin" },
      }));
    },
  } as unknown as Pick<Api, "getChatAdministrators">;
  const resolver = createRuntimeAdminResolver(api, {
    groupId: "-100",
    adminUid: "1",
    now: () => now,
  });
  assert.deepEqual(await Promise.all([resolver(message(2)), resolver(message(3))]), [true, true]);
  assert.equal(calls, 1);
  assert.equal(await resolver(message(4)), false);
  assert.equal(
    await resolver({ ...message(4), from: { ...message(4).from!, first_name: "admin" } }),
    false,
  );
  assert.equal(
    await resolver({ ...message(2), from: { ...message(2).from!, is_bot: true } }),
    false,
  );
  ids = [3];
  now += 60_001;
  assert.equal(await resolver(message(2)), false);
  assert.equal(calls, 2);
});

test("lookup failure temporarily skips only harassment checks and retries after backoff", async () => {
  let now = 1_000;
  let calls = 0;
  const resolver = createRuntimeAdminResolver(
    {
      getChatAdministrators: async () => {
        if (++calls === 1) throw new Error("unavailable");
        return [];
      },
    },
    { groupId: "-100", adminUid: "1", now: () => now },
  );
  assert.equal(await resolver(message(2)), true);
  assert.equal(await resolver(message(3)), true);
  assert.equal(calls, 1);
  now += 15_001;
  assert.equal(await resolver(message(2)), false);
  assert.equal(calls, 2);
});
