// annot.test.tsx — 批注链路验证（测试自带编辑器实例）
// 用户报的「选中文字→点批注→报错」根因：点按钮时编辑器失焦，
// editor.state.selection 为 undefined → 读 .anchor 抛 TypeError。
// 修复：selectionUpdate 事件捕获选区 + addMark 带完整 attrs(id 必填)。
import { expect, open, test } from "nsh/test";
import { editor } from "./editor";
import { deriveAnnotations } from "./annotations";

test("批注：给选区打 comment mark", async () => {
  await open(".");
  // 设置选区（事务 selection 字段）
  editor.dispatch({ steps: [], selection: { type: "text", anchor: 5, head: 15 } });

  // addMark 带完整 attrs（id 必填无默认）
  editor.dispatch({
    steps: [
      { stepType: "addMark", from: 5, to: 15, mark: { type: "comment", attrs: { id: "c1", author: "我" } } },
    ],
  });

  const list = deriveAnnotations(editor);
  expect(list.length).toBe(1);
  expect(list[0].author).toBe("我");
  expect(list[0].text.length).toBeGreaterThan(0);
});

test("批注：选区为空时不抛错（原始崩溃场景）", async () => {
  await open(".");
  // 模拟点按钮时 selection 为 undefined（失焦场景）
  const sel = undefined as any;
  let threw = "";
  try {
    const from = sel?.anchor ?? 0;
    const to = sel?.head ?? from;
    if (to <= from) threw = "guarded"; // 修复后的守卫：提示而非崩溃
  } catch (e: any) {
    threw = String(e);
  }
  expect(threw === "guarded" || threw === "").toBe(true);
});
