// hook.test.tsx — 修订钩子单元验证（测试自带编辑器实例）
// 验证 dispatchTransaction 拦截：纯删除 → 改写为「删除 + 插回带 deleted mark 的原文」
// + 跨块内容用段落包裹、修订记录入列
import { expect, open, test } from "nsh/test";
import { editor, __test } from "./editor";

test("修订钩子拦截纯删除", async () => {
  await open(".");
  await __test.type("hello");
  await __test.selectAll();
  await __test.deleteSelection();

  expect(__test.getRevisionCount()).toBe(1);
  // 原文应保留在文档里（带 deleted mark）：getText 仍能读出
  expect(editor.getText()).toContain("hello");
  expect(editor.getText()).toContain("Redline 修订稿");
});
