/** Tools that create an obligation to deliver a result, including failed attempts. */
const AGENT_TOOLS = new Set([
  "webSearch",
  "fetchUrlContent",
  "readVideo",
  "describeTelegramMedia",
  "fetchTelegramFile",
  "codeact",
  "search_images",
  "send_images",
  "recallMemory",
  "searchEvents",
  "searchConcepts",
  "startSubagent",
]);

export const INCOMPLETE_TASK_REPLY =
  "本轮未能生成最终文字答案，任务尚未完成；不能仅凭已经调用工具就宣称完成。这次回复生成失败了，不用贴图代替回答。";

export function requiresTextReply(text: string, toolNames: readonly string[] = []): boolean {
  const currentText = text.startsWith("<current_turn>")
    ? (/<text>([\s\S]*?)<\/text>/u.exec(text)?.[1] ?? "")
    : text.replace(/<reply_to>[\s\S]*?<\/reply_to>/gu, "");
  return (
    /认真(?:回答|回复|分析|解释)|详细(?:回答|说明|解释|分析)|不(?:许|要|能).{0,8}(?:敷衍|只发.{0,6}(?:表情|贴图|贴纸))/u.test(
      currentText,
    ) || toolNames.some((name) => AGENT_TOOLS.has(name))
  );
}
