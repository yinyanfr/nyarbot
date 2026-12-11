export function chat(history, user, answer) {
  return [...history, { role: "user", content: user }, { role: "assistant", content: answer }];
}
export function tool(call, execute) {
  if (call.name !== "lookupNote") throw new Error("未知工具");
  const args = JSON.parse(call.arguments);
  if (
    !args ||
    Object.keys(args).join(",") !== "topic" ||
    typeof args.topic !== "string" ||
    !args.topic.trim()
  )
    throw new Error("非法参数");
  return execute(args.topic);
}
export function memory(candidate, confirmed, write) {
  if (confirmed !== true) throw new Error("未确认");
  return write(candidate);
}
export function retrieval(expected, actual) {
  const truth = new Set(expected);
  const found = new Set(actual);
  const hits = [...found].filter((id) => truth.has(id)).length;
  return {
    precision: found.size ? hits / found.size : 0,
    recall: truth.size ? hits / truth.size : 0,
  };
}
