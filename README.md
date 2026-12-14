# Redline — NSH 富文本 spike（Markdown · 批注 · 修订）

验证 **Native Shell (NSH)** 做「Markdown 富文本 + 批注 + 修订」iOS App 的可行性。
对应需求：Markdown 足够（不要 Word）、批注（annotations）、修订（revisions）。

## 需求 → 实现映射

| 需求 | 实现 | 验证点 |
|---|---|---|
| Markdown 富文本 | `RichEditor` + StarterKit + TableKit + markdown 插件（边打边转、GFM 表格、代码块高亮） | 编辑器内打 `#`、`-`、``` ` 观察转换；插入表格 |
| 批注 | 自定义 `comment` mark（attrs: id/author/resolved）随文档走；`annotations.ts` 走查文档 JSON 派生列表；解决/重开 = addMark 改 attrs | 选中文字 → 批注；面板列出、解决 |
| 修订 | `dispatchTransaction` 拦截：纯删除步骤改写为「删除 + 插回带 `deleted` mark 的原文」，文档保留删除内容；修订面板接受/还原 | 删一段文字 → 修订面板出现删除记录 |
| 版本历史 | `getJSON()` 快照 + `setContent(json, "json")` 恢复 | 版本按钮 → 恢复 |
| Markdown 导出 | `getMarkdown()` → TextView 预览 | 导出 MD 面板 |
| iOS 交互 | `inputAccessoryViewID` 键盘上方工具条（批注/B/I/H2/列表/表格） | 真机：键盘上方工具条随键盘出现 |

## 运行

```sh
# Windows / Linux / macOS 通用（TSX app 只需要 nsh）
nsh run .                # 桌面预览（本机验证用）
nsh run . --target web    # 浏览器（首次会自动下载 web 运行时）
nsh test .                # 无头测试（默认 iOS 行为）
nsh check .               # 类型检查
```

iOS（**需要 macOS + Xcode**）：

```sh
nsh run . --target ios-simulator   # 模拟器
nsh package . --target ios         # 出 .ipa
```

## Spike 实测结果（Windows，2026-12）

- [x] `nsh init/check/test` 全绿；App bundle 成功（~18KB bytecode）
- [x] RichEditor + StarterKit + TableKit + markdown：文档与 GFM 表格正常渲染
- [x] **修订钩子**：dispatchTransaction 拦截纯删除 → 改写事务（插回带 deleted mark 原文，跨块用段落包裹）→ 修订记录入列（hook.test 通过）
- [x] 批注面板打开（comment mark 派生列表）
- [x] 版本快照走 App 自己的编辑器实例（getJSON/setContent）
- [x] Markdown 导出面板（TextView 渲染 getMarkdown）
- [x] InputAccessoryView 工具条进入视图树（批注/B/I/H2/•/▦）
- [x] web 目标可构建可服务（http://127.0.0.1:8790）
- [x] **浏览器 E2E（ego-browser 实测）**：页面加载/文档+表格渲染、文字颜色修复生效（#1c1c1e）、批注/版本/导出/修订四个面板点击可用、编辑器内打字生效（文本进文档）
- [ ] 修订钩子的键盘全选删除链路：web 目标上 Ctrl+A 选中的是隐藏 textarea 而非文档（web 输入代理限制）；钩子本身由 hook.test.tsx 验证，真机走系统编辑菜单删除
- [ ] iOS 真机交互（长按选词/系统编辑菜单/触控板光标）——需 Mac，见下方清单

### 踩坑记录（给下一个接手的）

1. **`applyTransaction` 按 `id` 提交原事务**：`dispatchTransaction` 收到的事务带 `id`（编辑器排队中的原事务），`applyTransaction(tr)` 会按 id 提交原事务、**忽略你改的 steps**。提交改写后的事务必须传全新对象（不带 id）。
2. **纯删除的 slice 不是空的**：删除步骤的 `slice.content` 里常有一个空段落节点，要靠「slice 里有没有真文本」判断是否纯删除。
3. **跨块替换必须包段落**：doc 级 replace 的 slice.content 必须是块节点（paragraph），段落内 replace 才能用裸 text 节点。
4. **测试与 App 是两个引擎实例**：测试文件里 import 的 editor 是幻影实例，改不动 App 的屏幕。编辑器逻辑用自带实例单测（hook.test.tsx），UI 走 app.press 端到端。
5. **`app.waitFor` 是精确匹配**整段文本；`label:` 选择器匹配 `accessibilityLabel`（按钮文字子节点不算）。
6. **点批注崩溃（用户实测发现）**：点按钮时编辑器已失焦，`editor.state.selection` 为 undefined，读 `.anchor` 直接 TypeError。修复：`selectionUpdate` 事件里持续捕获选区到 signal，按钮点击读捕获值；无选区时显示「请先选中文字」提示而非崩溃。另 addMark 的 attrs 必须带 schema 必填的 `id`（无默认值）。

## iOS 真机验收清单（spike 通过标准）

- [ ] 长按选词、拖动选择柄、系统编辑菜单（Copy/Cut/Paste/Select All）正常
- [ ] 键盘上方工具条随键盘出现/消失，按钮可格式化
- [ ] iOS 17+ 键盘触控板（长按空格）移动光标
- [ ] 选中文字 → 批注 → 批注高亮 + 面板出现 → 解决后样式变化
- [ ] 删除文字 → 修订面板出现删除记录 → 接受/还原
- [ ] 语音朗读/VoiceOver 能读出批注高亮区（accessibility 走系统文本视图）

## 已知限制（spike 阶段）

1. **位置映射**：批注的 resolve 与修订的 revert 用的是拦截时刻的 from/to；之后文档再编辑，位置会漂移。
   正式版需要相对位置/ID 锚定（NSH 文档未暴露 StepMap API，需向官方确认或自建映射）。
2. 边删边插的复杂 replace 步骤不拦截（只拦纯删除）。
3. 批注列表从文档 JSON 实时派生（单一事实来源），大文档每次 revision 全量走查——量大时需增量。
4. 版本快照存内存，正式版入库（SQLite/DocDB）。
5. 修订只演示「删除追踪」；插入追踪（inserted mark）同理可加，未含在 spike 内。

## 结构

- `App.tsx` — 入口与界面（顶栏 / 编辑器 / InputAccessoryView / 四个 Sheet）
- `editor.ts` — RichEditor 会话：自定义 schema marks + dispatchTransaction 修订钩子 + 测试驱动入口
- `annotations.ts` — 批注派生与解决
