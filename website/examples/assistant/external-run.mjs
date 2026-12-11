import {
  createNoticeApi,
  createFixtureMcp,
  connectFixtureMcp,
  runMcpAssistant,
} from "./connections.mjs";
import { searchEvidence, executeDataPlan } from "./external-safety.mjs";
import { buildFixtureVisionRequest, mediaEvidence, deliverSpeech } from "./media.mjs";

const [stage, ...flags] = process.argv.slice(2);
if (!["connections", "search", "media", "speech", "execution"].includes(stage) || flags.length) {
  throw new Error(
    "用法：node external-run.mjs connections|search|media|speech|execution；仅离线，拒绝 --live",
  );
}
console.log("离线练习：本地协议、网页和媒体替身；无网络、子进程或真实识别、合成与交付。");
let result;
if (stage === "connections") {
  const transcript = [];
  const exchange = createFixtureMcp("learner-1");
  const client = await connectFixtureMcp(async (wire) => {
    transcript.push({ direction: "request", message: JSON.parse(wire) });
    const response = await exchange(wire);
    if (response !== undefined)
      transcript.push({ direction: "response", message: JSON.parse(response) });
    return response;
  });
  result = {
    direct: createNoticeApi("learner-1").read({ id: "sky" }),
    tools: await client.listTools(),
    viaMcp: await client.readNotice({ id: "sky" }),
    modelLoop: await runMcpAssistant(async (messages) => {
      const result = messages.findLast((item) => item.role === "tool");
      return result
        ? { role: "assistant", content: JSON.parse(result.content).text }
        : {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "notice-1",
                type: "function",
                function: { name: "read_notice", arguments: '{"id":"sky"}' },
              },
            ],
          };
    }, client),
    transcript,
  };
} else if (stage === "search") {
  result = await searchEvidence("观星和烘焙活动安排");
} else if (stage === "media") {
  result = {
    imageRequest: buildFixtureVisionRequest("这张图片里能读出活动日期吗？"),
    evidence: mediaEvidence({
      sourceId: "video-fixture",
      method: "subtitles",
      text: "虚构字幕：这个镜头没有说明活动日期。",
      coverage: "仅预设字幕，不包含画面或声音",
    }),
  };
} else if (stage === "speech") {
  result = await deliverSpeech("活动已取消。", {
    synthesize: async (text) => ({ kind: "fixture-wav", text }),
    encode: async (input) => ({ kind: "fixture-ogg-opus", text: input.text }),
    send: async () => ({ id: "fixture-receipt-1" }),
  });
} else {
  result = { sum: executeDataPlan({ operation: "sum" }, [12, 15, 8]) };
  try {
    executeDataPlan({ operation: "shell", code: "echo unsafe" }, []);
  } catch {
    result.denied = "任意代码计划被拒绝，没有启动进程";
  }
}
console.log(JSON.stringify(result, null, 2));
