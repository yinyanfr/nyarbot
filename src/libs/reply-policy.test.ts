import assert from "node:assert/strict";
import test from "node:test";
import { requiresTextReply } from "./reply-policy.js";

test("serious requests and agent attempts require text, unlike casual stickers or memory writes", () => {
  for (const text of ["不许只发一个表情，认真回答", "不要只发贴图", "不许敷衍", "请详细解释"])
    assert.equal(requiresTextReply(text), true);
  for (const tool of [
    "webSearch",
    "codeact",
    "fetchTelegramFile",
    "recallMemory",
    "searchEvents",
    "searchConcepts",
    "fetchUrlContent",
    "readVideo",
    "describeTelegramMedia",
    "startSubagent",
  ])
    assert.equal(requiresTextReply("看看这个", [tool]), true);
  assert.equal(requiresTextReply("哈哈", ["sendSticker", "saveMemory", "writeDiary"]), false);
  assert.equal(
    requiresTextReply(
      "<current_turn><text>哈哈</text><reply_to>认真回答</reply_to></current_turn>",
    ),
    false,
  );
  assert.equal(requiresTextReply("哈哈<reply_to>认真回答</reply_to>"), false);
});
