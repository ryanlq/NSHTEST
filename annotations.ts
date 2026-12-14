// annotations.ts — 批注派生与交互（类 Tiptap 体验）
// 核心：批注有独特视觉（左边框+底色）、气泡菜单、侧边 gutter、线程面板
import type { RichEditorSession } from "nsh/base";
import type { Annotation } from "./editor";

interface PMNode {
  type: string;
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: PMNode[];
}

// 走查文档，收集所有 comment mark → 批注列表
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
            text,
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

// 解决/重开批注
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

// 删除批注（给区间去掉 comment mark）
export function removeAnnotation(
  editor: RichEditorSession,
  from: number,
  to: number,
) {
  editor.dispatch({
    steps: [{ stepType: "removeMark", from, to, mark: { type: "comment" } }],
  });
}

// 给选区添加批注
export function addCommentToSelection(
  editor: RichEditorSession,
  from: number,
  to: number,
  author: string = "我",
): string {
  const id = `c${Date.now()}`;
  editor.dispatch({
    steps: [
      { stepType: "addMark", from, to, mark: { type: "comment", attrs: { id, author } } },
    ],
  });
  return id;
}
