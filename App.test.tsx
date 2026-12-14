// App.test.tsx — UI 端到端（无头，按 iOS 行为）
// 覆盖：顶栏/文档/表格渲染、批注面板、版本快照（走 App 自己的编辑器实例）、Markdown 导出
import { expect, open, test } from "nsh/test";

test("顶栏与 Markdown 文档渲染", async () => {
  const app = await open(".");
  expect(app.texts()).toContain("Redline · 未解决批注 0");
  expect(app.texts()).toContain("# Redline 修订稿");
  expect(app.texts()).toContain("| 列A | 列B |"); // TableKit 表格
  expect(app.texts()).toContain("批注"); // InputAccessoryView 工具条
});

test("批注：无选区时提示而非崩溃", async () => {
  const app = await open(".");
  // 未选中文字点批注：显示提示（修复了原来的 TypeError 崩溃）
  await app.press("label:btn-annot");
  await app.waitFor("请先选中文字");
});

test("版本快照走 App 编辑器实例", async () => {
  const app = await open(".");
  await app.press("label:btn-ver");
  await app.waitFor("恢复"); // 快照按钮对 App 自己的编辑器调 getJSON
});

test("Markdown 导出面板", async () => {
  const app = await open(".");
  await app.press("label:btn-export");
  await app.waitFor("Markdown 导出"); // TextView 渲染 getMarkdown()
});
