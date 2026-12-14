// editor.ts — RichEditor 会话工厂（spike 核心）
// 需求覆盖：Markdown 富文本（StarterKit+TableKit+markdown）/ 批注（comment mark）/ 修订（dispatchTransaction 拦截删除）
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
  type RichEditorSession,
} from "nsh/base";

// ---- 批注 mark：attrs 存 id / 作者 / resolved 状态，随文档走 ----
const CommentMark = defineExtension({
  name: "comment",
  priority: 300,
  mark: {
    comment: {
      attrs: { id: {}, author: { default: "我" }, resolved: { default: false } },
    },
  },
});

// ---- 修订 mark：被拦截的删除内容以此 mark 保留在文档中（删除线样式） ----
const DeletedMark = defineExtension({
  name: "deleted",
  priority: 300,
  mark: {
    deleted: {},
  },
});

export type RevisionItem = { id: number; text: string; from: number; at: number };

const revisions: RevisionItem[] = [];
let revisionSeq = 0;

// ProseMirror JSON 文档里取 [from, to) 的纯文本，并判断区间是否跨块
// （doc 级 replace 需要块级内容，段落内 replace 需要行内文本）
function extractRange(
  doc: any,
  from: number,
  to: number,
): { text: string; crossesBlock: boolean } {
  let out = "";
  let pos = 0;
  let crossesBlock = false;
  let blockStarts: number[] = [];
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
        pos += 1; // 块边界占 1 个位置（ProseMirror 位置语义）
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
  const fromBlock = blockAt(from);
  const toBlock = blockAt(Math.max(from, to - 1));
  crossesBlock = fromBlock !== toBlock;
  return { text: out, crossesBlock };
}

// slice 里是否真的插入了文本（空段落不算插入）
function sliceInsertsText(slice: any): boolean {
  const walk = (nodes: any[]): boolean =>
    nodes.some(
      (n) =>
        (n.type === "text" && !!n.text) ||
        (!!n.content && Array.isArray(n.content) && walk(n.content)),
    );
  return !!(slice?.content && Array.isArray(slice.content) && walk(slice.content));
}

// 删除拦截：改写事务，把「纯删除」变成「删除 + 插回带 deleted mark 的原文」，
// 从而文档里保留删除内容（修订追踪的根基）。捕获的信息推给修订面板。
export function installRevisionHook(editor: RichEditorSession) {
  editor.dispatchTransaction = (tr) => {
    const steps: any[] = tr.steps ?? [];
    const rewrites: { from: number; to: number; text: string }[] = [];
    const newSteps = steps.map((s) => {
      if (s?.stepType !== "replace") return s;
      const { from, to } = s;
      if (from >= to) return s; // 纯插入或原位替换，不拦
      if (sliceInsertsText(s.slice)) return s; // 真的插了内容（边删边插），不拦
      const { text, crossesBlock } = extractRange(editor.doc as any, from, to);
      if (!text) return s;
      rewrites.push({ from, to, text });
      const markedText = { type: "text", text, marks: [{ type: "deleted" }] };
      // 纯删除 → 改为「删除 + 插回带 deleted mark 的原文」
      // 跨块用块级内容（包段落），段落内用行内文本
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
    // 注意：applyTransaction 遇到带 id 的事务会按 id 提交原事务、忽略 steps；
    // 所以提交改写后的事务时要传一个全新的（无 id）事务。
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

export function clearRevisions() {
  revisions.length = 0;
}

// ---- 会话单例 ----
export const START_DOC = `# Redline 修订稿

这是 **spike 文档**：左边编辑，右边批注。

- 支持 **Markdown**：\`#\` 标题、\`-\` 列表、\`>\` 引用
- 支持表格（TableKit）：

| 列A | 列B |
| --- | --- |
| 1 | 2 |

> 试试：选中一段文字 → 点「批注」；删掉一段文字 → 修订面板出现。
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
  ],
});

installRevisionHook(editor);

// 给测试/面板用的直接驱动入口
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
    editor.run(chain([toggleMark("comment")]));
  },
  getRevisionCount() {
    return revisions.length;
  },
};
