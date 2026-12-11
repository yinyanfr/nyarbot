import assert from "node:assert/strict";
export const cases = {
  chat(solve) {
    const history = [{ role: "system", content: "规则" }];
    const result = solve(history, "我叫小林", "你好");
    assert.equal(history.length, 1, "不要修改旧数组");
    assert.deepEqual(result.slice(1), [
      { role: "user", content: "我叫小林" },
      { role: "assistant", content: "你好" },
    ]);
  },
  tool(solve) {
    let calls = 0;
    const execute = (topic) => {
      calls++;
      return topic;
    };
    for (const input of [
      { name: "delete", arguments: "{}" },
      { name: "lookupNote", arguments: '{"topic":1}' },
      { name: "lookupNote", arguments: '{"topic":"观星","owner":"other"}' },
    ])
      assert.throws(() => solve(input, execute));
    assert.equal(calls, 0, "错误参数不能进入执行器");
    assert.equal(solve({ name: "lookupNote", arguments: '{"topic":"观星"}' }, execute), "观星");
  },
  memory(solve) {
    let writes = 0;
    const write = (value) => {
      writes++;
      return value;
    };
    assert.throws(() => solve({ value: "喜欢观星" }, false, write));
    assert.equal(writes, 0);
    assert.deepEqual(solve({ value: "喜欢观星" }, true, write), { value: "喜欢观星" });
    assert.equal(writes, 1);
  },
  retrieval(solve) {
    assert.deepEqual(solve(["A", "B", "C"], ["A", "X"]), { precision: 0.5, recall: 1 / 3 });
    assert.deepEqual(solve(["A"], ["A", "A"]), { precision: 1, recall: 1 });
    assert.deepEqual(solve(["A"], []), { precision: 0, recall: 0 });
  },
};
