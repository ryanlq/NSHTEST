// App.tsx — Redline spike 入口
// 验证目标：RichEditor(StarterKit+TableKit+markdown) / 批注(comment mark+派生面板) /
// 修订(dispatchTransaction 拦截删除) / 版本快照 / Markdown 导出 / iOS 键盘工具条
import { computed, effect, mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { Button, RichEditor, Sheet, TextView, command, insertTable } from "nsh/base";
import { InputAccessoryView } from "nsh/mobile";
import { editor } from "./editor";
import { deriveAnnotations, setAnnotationResolved } from "./annotations";
import { getRevisions } from "./editor";

const revision = signal(editor.revision);
editor.on("revision", ({ revision: r }) => revision.set(r));

// 临时调试行（定位完删除）
const debugInfo = signal("");

// 批注列表从文档派生（单一事实来源），随 revision 刷新
const annotations = computed(() => deriveAnnotations(editor));
const unresolvedCount = computed(() => annotations().filter((a) => !a.resolved).length);

// 版本快照（JSON 在快照时刻存入，spike 存内存；正式版入库）
type Version = { id: number; at: number; label: string; json: ReturnType<typeof editor.getJSON> };
const versions = signal<Version[]>([]);
let versionSeq = 0;
function snapshot() {
  versions.update((v) => [
    ...v,
    {
      id: ++versionSeq,
      at: Date.now(),
      label: `v${v.length + 1} · ${editor.getMarkdown().slice(0, 24).replace(/\n/g, " ")}`,
      json: editor.getJSON(),
    },
  ]);
}

// 面板开关（移动端 Sheet）
const sheet = signal<"" | "annotations" | "revisions" | "versions" | "export">("");

// 批注创建：给当前选区打 comment mark（作者默认「我」）
// 坑：点按钮时编辑器已失焦，editor.state.selection 可能为 undefined → 必须在
// selectionUpdate 事件里持续捕获选区，按钮点击时读捕获值。
const annotError = signal("");
const lastSelection = signal<{ from: number; to: number } | null>(null);
editor.on("selectionUpdate", (raw: any) => {
  // 事件载荷形状可能与 dispatchTransaction 不同——原样记录，防御性解析
  debugInfo.set(`sel事件 raw=${JSON.stringify(raw).slice(0, 90)}`);
  const sel = raw?.selection ?? raw;
  if (sel && typeof sel.anchor === "number" && typeof sel.head === "number") {
    lastSelection.set({ from: Math.min(sel.anchor, sel.head), to: Math.max(sel.anchor, sel.head) });
  }
});
editor.on("transaction", (raw: any) => {
  const tr = raw?.transaction ?? raw;
  const steps = Array.isArray(tr?.steps) ? tr.steps : [];
  const desc = steps.map((s: any) => `${s.stepType}:${s.from}-${s.to}`).join(",");
  debugInfo.set(`事务 [${desc}] raw=${JSON.stringify(raw).slice(0, 90)}`);
});
function addComment() {
  try {
    const sel = lastSelection() ?? (editor.state as any).selection;
    const from = sel?.from ?? sel?.anchor ?? 0;
    const to = sel?.to ?? sel?.head ?? from;
    if (to <= from) {
      annotError.set("请先选中文字");
      debugInfo.set("批注：无选区");
      return;
    }
    editor.dispatch({
      steps: [
        {
          stepType: "addMark",
          from,
          to,
          mark: { type: "comment", attrs: { id: `c${Date.now()}`, author: "我" } },
        },
      ],
    });
    annotError.set("");
    debugInfo.set(`批注：${from}-${to} ✓`);
  } catch (e: any) {
    annotError.set(String(e).slice(0, 140));
    debugInfo.set("批注：错 " + String(e).slice(0, 60));
  }
  sheet.set("annotations");
}

// 修订：接受 = 去掉 deleted mark（内容留下）；还原 = 把原文插回
function acceptRevision() {
  const revs = getRevisions();
  const last = revs[revs.length - 1];
  if (!last) return;
  editor.dispatch({
    steps: [{ stepType: "removeMark", from: last.from, to: last.from + last.text.length, mark: { type: "deleted" } }],
  });
}
function revertRevision() {
  const revs = getRevisions();
  const last = revs[revs.length - 1];
  if (!last) return;
  editor.insertContent(last.text);
}

function App() {
  return (
    <Window id="main" title="Redline">
      <View style={{ flex: 1, flexDirection: "column", padding: 12, gap: 8, backgroundColor: "#ffffff" }}>
        {/* 顶栏 */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: 17, fontWeight: "700", flex: 1 }}>
            Redline · 未解决批注 {unresolvedCount()}
          </Text>
          {annotError() !== "" && (
            <Text style={{ color: "#d1242f", fontSize: 12 }}>{annotError()}</Text>
          )}
          {/* 临时调试行 */}
          <Text style={{ color: "#8b949e", fontSize: 11 }}>{debugInfo()}</Text>
          <Button accessibilityLabel="btn-annot" onPress={addComment}>批注</Button>
          <Button accessibilityLabel="btn-rev" onPress={() => sheet.set("revisions")}><Text>{`修订 ${getRevisions().length}`}</Text></Button>
          <Button accessibilityLabel="btn-ver" onPress={() => { snapshot(); sheet.set("versions"); }}><Text>{`版本 ${versions().length}`}</Text></Button>
          <Button accessibilityLabel="btn-export" onPress={() => sheet.set("export")}>导出 MD</Button>
        </View>

        {/* 编辑器 */}
        <RichEditor
          editor={editor}
          class="flex-1 rounded-lg border border-neutral-200 px-4 py-3"
          classes={{
            marks: {
              comment: "bg-amber-200",
              deleted: "text-gray-400 line-through",
            },
          }}
          styles={{ content: { color: "#1c1c1e" }, root: { backgroundColor: "#ffffff" } }}
          autoCorrect
          autoCapitalize="sentences"
          inputAccessoryViewID="editor-bar"
        />

        {/* iOS 键盘上方工具条（批注/加粗/斜体/标题/列表/表格） */}
        <InputAccessoryView nativeID="editor-bar" style={{ backgroundColor: "#f6f8fa", flexDirection: "row", gap: 6, padding: 6 }}>
          <Button onPress={addComment}><Text style={{ fontSize: 14 }}>批注</Text></Button>
          <Button onPress={() => editor.run(command("toggleBold"))}><Text style={{ fontSize: 14, fontWeight: "700" }}>B</Text></Button>
          <Button onPress={() => editor.run(command("toggleItalic"))}><Text style={{ fontSize: 14, fontStyle: "italic" }}>I</Text></Button>
          <Button onPress={() => editor.run(command("toggleHeading", { level: 2 }))}><Text style={{ fontSize: 14 }}>H2</Text></Button>
          <Button onPress={() => editor.run(command("toggleBulletList"))}><Text style={{ fontSize: 14 }}>•</Text></Button>
          <Button onPress={() => editor.run(insertTable({ rows: 3, cols: 3, withHeaderRow: true }))}><Text style={{ fontSize: 14 }}>▦</Text></Button>
        </InputAccessoryView>
      </View>

      {/* 批注面板 */}
      <Sheet open={sheet() === "annotations"} onOpenChange={(e) => { if (!e.open) sheet.set(""); }}>
        <View style={{ flex: 1, flexDirection: "column", padding: 16, gap: 8 }}>
          <Text style={{ fontSize: 16, fontWeight: "700" }}>批注（{annotations().length}）</Text>
          {annotations().length === 0 && <Text style={{ color: "#8b949e" }}>还没有批注。选中文字 → 批注。</Text>}
          {annotations().map((a) => (
            <View style={{ borderWidth: 1, borderColor: "#d0d7de", borderRadius: 8, padding: 10, gap: 4 }}>
              <Text style={{ fontSize: 13 }}>「{a.text.slice(0, 40)}{a.text.length > 40 ? "…" : ""}」— {a.author}</Text>
              <Button
                onPress={() => setAnnotationResolved(editor, a.from, a.to, !a.resolved)}
              >
                {a.resolved ? "重开" : "解决"}
              </Button>
            </View>
          ))}
        </View>
      </Sheet>

      {/* 修订面板 */}
      <Sheet open={sheet() === "revisions"} onOpenChange={(e) => { if (!e.open) sheet.set(""); }}>
        <View style={{ flex: 1, flexDirection: "column", padding: 16, gap: 8 }}>
          <Text style={{ fontSize: 16, fontWeight: "700" }}>修订（{getRevisions().length}）</Text>
          {getRevisions().length === 0 && <Text style={{ color: "#8b949e" }}>还没有修订。删掉一段文字试试。</Text>}
          {getRevisions().map((r) => (
            <View style={{ borderWidth: 1, borderColor: "#d0d7de", borderRadius: 8, padding: 10, gap: 4 }}>
              <Text style={{ fontSize: 13, textDecorationLine: "line-through", color: "#8b949e" }}>删除：「{r.text.slice(0, 40)}{r.text.length > 40 ? "…" : ""}」</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button onPress={acceptRevision}>接受</Button>
                <Button onPress={revertRevision}>还原</Button>
              </View>
            </View>
          ))}
        </View>
      </Sheet>

      {/* 版本面板 */}
      <Sheet open={sheet() === "versions"} onOpenChange={(e) => { if (!e.open) sheet.set(""); }}>
        <View style={{ flex: 1, flexDirection: "column", padding: 16, gap: 8 }}>
          <Text style={{ fontSize: 16, fontWeight: "700" }}>版本</Text>
          {versions().map((v) => (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ flex: 1, fontSize: 13 }}>{v.label}</Text>
              <Button onPress={() => editor.setContent(v.json, "json")}>恢复</Button>
            </View>
          ))}
        </View>
      </Sheet>

      {/* Markdown 导出预览 */}
      <Sheet open={sheet() === "export"} onOpenChange={(e) => { if (!e.open) sheet.set(""); }}>
        <View style={{ flex: 1, flexDirection: "column", padding: 16, gap: 8 }}>
          <Text style={{ fontSize: 16, fontWeight: "700" }}>Markdown 导出</Text>
          <TextView markdown={editor.getMarkdown()} class="flex-1 rounded-lg border border-neutral-200 p-3" />
        </View>
      </Sheet>
    </Window>
  );
}

mount(() => <App />);
