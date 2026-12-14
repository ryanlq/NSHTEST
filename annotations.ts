// annotations.ts — 从文档 JSON 里走查 comment mark，派生批注列表（单一事实来源）
import type { RichEditorSession } from "nsh/base";

export type Annotation = {
  id: string;
  text: string;
  author: string;
  resolved: boolean;
  from: number;
  to: number;
};

interface PMNode {
  type: string;
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: PMNode[];
}

// 走查文档，收集所有 comment mark 的区间与 attrs
export function deriveAnnotations(editor: RichEditorSession): Annotation[] {
  const doc = editor.doc as unknown as { content?: PMNode[] } | null;
  const out: Annotation[] = [];
  let pos = 0;
  const walk = (nodes: PMNode[]) => {
    for (const n of nodes) {
      if (n.type === "text") {
        const text = n.text ?? "";
        const comments = (n.marks ?? []).filter((m) => m.type === "comment");
        for (const m of comments) {
          const attrs = m.attrs ?? {};
          out.push({
            id: String(attrs.id ?? out.length),
            text: text,
            author: String(attrs.author ?? "我"),
            resolved: Boolean(attrs.resolved),
            from: pos,
            to: pos + text.length,
          });
        }
        pos += text.length;
      } else if (n.content) {
        walk(n.content);
      }
    }
  };
  walk(doc?.content ?? []);
  return out;
}

// 解决/重开批注：用 addMark 步骤给区间内已有 comment mark 改 resolved attrs
// （addMark 对已带该 mark 的节点是更新 attrs，不是重复叠加）
export function setAnnotationResolved(
  editor: RichEditorSession,
  from: number,
  to: number,
  resolved: boolean,
) {
  editor.dispatch({
    steps: [{ stepType: "addMark", from, to, mark: { type: "comment", attrs: { resolved } } }],
  });
}
