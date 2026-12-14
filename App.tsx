// App.tsx — Redline 批注增强版
// 类 Tiptap 体验：气泡菜单（内联格式化）+ 侧边 gutter（批注标记）+ 线程面板（点高亮开线程）
// + 独特视觉（批注左边框+底色 ≠ 选区高亮）+ 活跃批注重高亮
import { computed, mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import {
  Button,
  RichEditor,
  Sheet,
  TextView,
  command,
  insertTable,
  toggleMark,
} from "nsh/base";
import { InputAccessoryView } from "nsh/mobile";
import { editor } from "./editor";
import {
  addCommentToSelection,
  deriveAnnotations,
  removeAnnotation,
  setAnnotationResolved,
} from "./annotations";
import { getRevisions } from "./editor";

const revision = signal(editor.revision);
editor.on("revision", ({ revision: r }) => revision.set(r));

// 批注列表（从文档派生，单一事实来源）
const annotations = computed(() => deriveAnnotations(editor));
const unresolvedCount = computed(() => annotations().filter((a) => !a.resolved).length);

// 活跃批注（线程打开时高亮）
const activeAnnotationId = signal<string | null>(null);
const activeAnnotation = computed(() =>
  annotations().find((a) => a.id === activeAnnotationId()) ?? null,
);

// 面板开关
const sheet = signal<"" | "annotations" | "revisions" | "versions" | "export" | "thread">("");

// 版本快照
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

// ---- 批注交互 ----

// 选区捕获（点按钮时编辑器已失焦）
const lastSelection = signal<{ from: number; to: number } | null>(null);
editor.on("selectionUpdate", (raw: any) => {
  const sel = raw?.selection ?? raw;
  if (sel && typeof sel.anchor === "number" && typeof sel.head === "number") {
    lastSelection.set({ from: Math.min(sel.anchor, sel.head), to: Math.max(sel.anchor, sel.head) });
  }
});

// 气泡菜单：内联格式化 + 批注
const bubbleMenuOpen = signal(false);
const inSelection = () => {
  revision();
  const sel = lastSelection();
  return sel !== null && sel.to > sel.from;
};

// 打开批注线程（点 gutter 或高亮）
function openThread(id: string) {
  activeAnnotationId.set(id);
  sheet.set("thread");
}

// 批注按钮（气泡菜单 + 工具条共用）
function handleAddComment() {
  const sel = lastSelection();
  if (!sel || sel.to <= sel.from) return;
  addCommentToSelection(editor, sel.from, sel.to, "我");
  sheet.set("annotations");
}

// 活跃批注重高亮（setDecorations）
const decorations = computed(() => {
  const active = activeAnnotation();
  if (!active) return [];
  return [{ from: active.from, to: active.to, kind: "inline" as const, attrs: { class: "ring-2 ring-amber-500 rounded" } }];
});
// 用 effect 把 decorations 推到编辑器
import { effect } from "nsh";
effect(() => {
  revision();
  const d = decorations();
  editor.setDecorations("active-comment", d);
});

// 侧边 gutter：计算每个有批注的段落的 nodeRect → 渲染标记
const gutterAnnotations = computed(() => {
  const anns = annotations();
  const result: { id: string; x: number; y: number; count: number; unresolved: number }[] = [];
  const seen = new Set<string>();
  for (const a of anns) {
    const blockStart = a.from;
    const rect = editor.nodeRect(blockStart) as any;
    if (!rect) continue;
    const key = `${rect.x}-${rect.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const blockAnns = anns.filter(
      (b) => (editor.nodeRect(b.from) as any)?.y === rect.y,
    );
    result.push({
      id: blockAnns[0]?.id ?? a.id,
      x: rect.x - 20,
      y: rect.y + 4,
      count: blockAnns.length,
      unresolved: blockAnns.filter((b) => !b.resolved).length,
    });
  }
  return result;
});

function App() {
  return (
    <Window id="main" title="Redline">
      <View style={{ flex: 1, flexDirection: "column", padding: 12, gap: 8, backgroundColor: "#ffffff" }}>
        {/* 顶栏 */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: 17, fontWeight: "700", flex: 1 }}>
          Redline · 未解决批注 {unresolvedCount()}
        </Text>
        </View>

        {/* 编辑器 + 气泡菜单 + 侧边 gutter */}
        <View style={{ flex: 1, flexDirection: "row" }}>
          {/* 侧边 gutter */}
          <View style={{ width: 20, position: "relative" }}>
            {gutterAnnotations().map((g) => (
              <View
                onPress={() => openThread(g.id)}
                style={{
                  position: "absolute",
                  left: 0,
                  top: g.y,
                  width: 16,
                  height: 16,
                  borderRadius: 8,
                  backgroundColor: g.unresolved > 0 ? "#f59e0b" : "#d1d5db",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 9, color: "#fff", fontWeight: "700" }}>
                  {g.unresolved > 0 ? g.unresolved : ""}
                </Text>
              </View>
            ))}
          </View>

          {/* 编辑器 */}
          <RichEditor
            editor={editor}
            class="flex-1 rounded-lg border border-neutral-200 px-4 py-3"
            classes={{
              marks: {
                comment: "bg-amber-100 border-l-2 border-l-amber-400",
                deleted: "text-gray-400 line-through",
              },
            }}
            styles={{ content: { color: "#1c1c1e" }, root: { backgroundColor: "#ffffff" } }}
            autoCorrect
            autoCapitalize="sentences"
            inputAccessoryViewID="editor-bar"
            bubbleMenu={
              inSelection() ? (
                <View style={{ flexDirection: "row", gap: 4, backgroundColor: "#1c1c1e", borderRadius: 8, padding: 4 }}>
                  <Button onPress={() => editor.run(command("toggleBold"))}>
                    <Text style={{ color: "#fff", fontSize: 14, fontWeight: "700" }}>B</Text>
                  </Button>
                  <Button onPress={() => editor.run(command("toggleItalic"))}>
                    <Text style={{ color: "#fff", fontSize: 14, fontStyle: "italic" }}>I</Text>
                  </Button>
                  <Button onPress={handleAddComment}>
                    <Text style={{ color: "#fff", fontSize: 14 }}>批注</Text>
                  </Button>
                </View>
              ) : undefined
            }
          />
        </View>

        {/* iOS 键盘上方工具条 */}
        <InputAccessoryView nativeID="editor-bar" style={{ backgroundColor: "#f6f8fa", flexDirection: "row", gap: 6, padding: 6 }}>
          <Button onPress={handleAddComment}><Text style={{ fontSize: 14 }}>批注</Text></Button>
          <Button onPress={() => editor.run(command("toggleBold"))}><Text style={{ fontSize: 14, fontWeight: "700" }}>B</Text></Button>
          <Button onPress={() => editor.run(command("toggleItalic"))}><Text style={{ fontSize: 14, fontStyle: "italic" }}>I</Text></Button>
          <Button onPress={() => editor.run(command("toggleHeading", { level: 2 }))}><Text style={{ fontSize: 14 }}>H2</Text></Button>
          <Button onPress={() => editor.run(command("toggleBulletList"))}><Text style={{ fontSize: 14 }}>•</Text></Button>
          <Button onPress={() => editor.run(insertTable({ rows: 3, cols: 3, withHeaderRow: true }))}><Text style={{ fontSize: 14 }}>▦</Text></Button>
        </InputAccessoryView>
      </View>

      {/* 批注线程面板（点高亮/gutter 打开） */}
      <Sheet open={sheet() === "thread"} onOpenChange={(e) => { if (!e.open) { sheet.set(""); activeAnnotationId.set(null); } }}>
        {(() => {
          const a = activeAnnotation();
          if (!a) return <View style={{ padding: 16 }}><Text>无活跃批注</Text></View>;
          return (
            <View style={{ flex: 1, flexDirection: "column", padding: 16, gap: 10 }}>
              <Text style={{ fontSize: 16, fontWeight: "700" }}>批注线程</Text>
              <View style={{ backgroundColor: "#fef3c7", borderRadius: 8, padding: 10, borderLeftWidth: 3, borderLeftColor: "#f59e0b" }}>
                <Text style={{ fontSize: 13, color: "#92400e" }}>「{a.text.slice(0, 60)}{a.text.length > 60 ? "…" : ""}」</Text>
                <Text style={{ fontSize: 11, color: "#a16207", marginTop: 4 }}>— {a.author}{a.resolved ? " · 已解决" : ""}</Text>
              </View>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button onPress={() => setAnnotationResolved(editor, a.from, a.to, !a.resolved)}>
                  {a.resolved ? "重开" : "解决"}
                </Button>
                <Button onPress={() => { removeAnnotation(editor, a.from, a.to); sheet.set(""); activeAnnotationId.set(null); }}>
                  删除批注
                </Button>
              </View>
            </View>
          );
        })()}
      </Sheet>

      {/* 批注列表面板 */}
      <Sheet open={sheet() === "annotations"} onOpenChange={(e) => { if (!e.open) sheet.set(""); }}>
        <View style={{ flex: 1, flexDirection: "column", padding: 16, gap: 8 }}>
          <Text style={{ fontSize: 16, fontWeight: "700" }}>批注（{annotations().length}）</Text>
          {annotations().length === 0 && <Text style={{ color: "#8b949e" }}>还没有批注。选中文字 → 气泡菜单「批注」。</Text>}
          {annotations().map((a) => (
            <View
              onPress={() => openThread(a.id)}
              style={{ borderWidth: 1, borderColor: a.resolved ? "#d1d5db" : "#f59e0b", borderRadius: 8, padding: 10, gap: 4 }}
            >
              <Text style={{ fontSize: 13 }}>「{a.text.slice(0, 40)}{a.text.length > 40 ? "…" : ""}」— {a.author}</Text>
              <Text style={{ fontSize: 11, color: a.resolved ? "#6b7280" : "#92400e" }}>
                {a.resolved ? "✓ 已解决" : "● 待处理"}
              </Text>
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
                <Button onPress={() => {
                  editor.dispatch({ steps: [{ stepType: "removeMark", from: r.from, to: r.from + r.text.length, mark: { type: "deleted" } }] });
                }}>接受</Button>
                <Button onPress={() => editor.insertContent(r.text)}>还原</Button>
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

      {/* Markdown 导出 */}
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
