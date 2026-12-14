// editor.ts — RichEditor 会话工厂（批注增强版）
// 核心改进：comment mark 带 id/author/resolved + 独特视觉（左边框+底色+下划线）
// bubbleMenu 内联格式化 + contentLayer 侧边 gutter + setDecorations 活跃高亮
import {
  StarterKit,
  TableKit,
  createRichEditor,
  defineExtension,
  history,
  inputRules,
  keymap,
  markdown,
  markdownRules,
  starterKeymap,
  baseKeymap,
  toggleMark,
  chain,
  command,
  RichEditorPlugin,
  type RichEditorSession,
} from "nsh/base";

// ---- 批注 mark：attrs 存 id/author/resolved，独特视觉样式 ----
const CommentMark = defineExtension({
  name: "comment",
  priority: 300,
  mark: {
    comment: {
      attrs: {
        id: { default: null },
        author: { default: "我" },
        resolved: { default: false },
      },
    },
  },
});

// ---- 修订 mark：被拦截的删除内容保留（删除线样式） ----
const DeletedMark = defineExtension({
  name: "deleted",
  priority: 300,
  mark: {
    deleted: {},
  },
});

export type Annotation = {
  id: string;
  text: string;
  author: string;
  resolved: boolean;
  from: number;
  to: number;
};

export type RevisionItem = { id: number; text: string; from: number; at: number };

const revisions: RevisionItem[] = [];
let revisionSeq = 0;

// ProseMirror JSON 文档里取 [from, to) 的纯文本 + 是否跨块
function extractRange(doc: any, from: number, to: number): { text: string; crossesBlock: boolean } {
  let out = "";
  let pos = 0;
  let crossesBlock = false;
  const blockStarts: number[] = [];
  const blockAt = (p: number) => {
    for (let i = blockStarts.length - 1; i >= 0; i--) if (p >= blockStarts[i]) return i;
    return 0;
  };
  const walkBlocks = (nodes: any[]) => {
    for (const n of nodes) {
      blockStarts.push(pos);
      if (n.type === "text") {
        const text: string = n.text ?? "";
        if (pos + text.length > from && pos < to) {
          const s = Math.max(0, from - pos);
          const e = Math.min(text.length, to - pos);
          out += text.slice(s, e);
        }
        pos += text.length;
      } else if (n.content) {
        walk(n.content);
        pos += 1;
      }
    }
  };
  const walk = (nodes: any[]) => {
    for (const n of nodes) {
      if (n.type === "text") {
        const text: string = n.text ?? "";
        if (pos + text.length > from && pos < to) {
          const s = Math.max(0, from - pos);
          const e = Math.min(text.length, to - pos);
          out += text.slice(s, e);
        }
        pos += text.length;
      } else if (n.content) {
        walk(n.content);
      }
    }
  };
  walkBlocks(doc?.content ?? []);
  crossesBlock = blockAt(from) !== blockAt(Math.max(from, to - 1));
  return { text: out, crossesBlock };
}

function sliceInsertsText(slice: any): boolean {
  const walk = (nodes: any[]): boolean =>
    nodes.some(
      (n) =>
        (n.type === "text" && !!n.text) ||
        (!!n.content && Array.isArray(n.content) && walk(n.content)),
    );
  return !!(slice?.content && Array.isArray(slice.content) && walk(slice.content));
}

// 修订拦截钩子
export function installRevisionHook(editor: RichEditorSession) {
  editor.dispatchTransaction = (tr) => {
    const steps: any[] = tr.steps ?? [];
    const rewrites: { from: number; to: number; text: string }[] = [];
    const newSteps = steps.map((s) => {
      if (s?.stepType !== "replace") return s;
      const { from, to } = s;
      if (from >= to) return s;
      if (sliceInsertsText(s.slice)) return s;
      const { text, crossesBlock } = extractRange(editor.doc as any, from, to);
      if (!text) return s;
      rewrites.push({ from, to, text });
      const markedText = { type: "text", text, marks: [{ type: "deleted" }] };
      return {
        stepType: "replace",
        from,
        to,
        slice: {
          content: crossesBlock
            ? [{ type: "paragraph", content: [markedText] }]
            : [markedText],
        },
      };
    });
    if (rewrites.length === 0) {
      editor.applyTransaction(tr);
      return;
    }
    editor.applyTransaction({
      steps: newSteps,
      selection: tr.selection,
      storedMarks: tr.storedMarks,
      origin: "plugin:revision",
      meta: { ...(tr.meta ?? {}), revisionIntercepted: true },
    });
    for (const rw of rewrites) {
      revisions.push({ id: ++revisionSeq, text: rw.text, from: rw.from, at: Date.now() });
    }
  };
}

export function getRevisions(): RevisionItem[] {
  return revisions;
}

export const START_DOC = `# Redline 修订稿

这是 **spike 文档**：左边编辑，右边批注。

- 支持 **Markdown**：\`#\` 标题、\`-\` 列表、\`>\` 引用
- 支持表格（TableKit）：

| 列A | 列B |
| --- | --- |
| 1 | 2 |

> 试试：选中一段文字 → 气泡菜单「批注」；删掉一段文字 → 修订面板出现。
`;

export const editor: RichEditorSession = createRichEditor({
  extensions: [StarterKit, TableKit, CommentMark, DeletedMark],
  content: START_DOC,
  plugins: [
    keymap({ "Mod-b": toggleMark("bold"), "Mod-i": toggleMark("italic") }),
    starterKeymap(),
    baseKeymap(),
    inputRules(markdownRules()),
    markdown(),
    // setDecorations 需要先注册同 key 的 plugin
    new RichEditorPlugin("active-comment").filterTransaction(() => true),
  ],
});

installRevisionHook(editor);

// 测试驱动入口
export const __test = {
  async type(text: string) {
    editor.insertContent(text);
  },
  async selectAll() {
    editor.run(command("selectAll"));
  },
  async deleteSelection() {
    editor.run(command("deleteSelection"));
  },
  async toggleComment() {
    const sel = (editor.state as any).selection;
    editor.dispatch({
      steps: [
        {
          stepType: "addMark",
          from: sel?.anchor ?? 0,
          to: sel?.head ?? 0,
          mark: { type: "comment", attrs: { id: `c${Date.now()}`, author: "我" } },
        },
      ],
    });
  },
  getRevisionCount() {
    return revisions.length;
  },
};
