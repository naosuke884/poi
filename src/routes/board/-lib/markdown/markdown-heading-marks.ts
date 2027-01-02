import type { MarkdownPass, MdElement, MdRoot } from "./markdown-tree";

const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

export const addHeadingMarks: MarkdownPass = (tree, source) => {
  const visit = (node: MdRoot | MdElement) => {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (HEADINGS.has(child.tag)) {
        const mark = headingMark(source, child);
        if (mark) child.attrs["data-heading-mark"] = mark;
      } else {
        visit(child);
      }
    }
  };
  visit(tree);
};

// 箇条書きの中の見出し (`- ## 見出し`) などに付けないのは、表示でも行頭の記号の分の字下げがあるため
function headingMark(source: string, heading: MdElement): string | undefined {
  const { from, to } = heading;
  if (from === undefined || to === undefined) return undefined;
  const lineStart = source.lastIndexOf("\n", from - 1) + 1;
  if (source.slice(lineStart, from).trim() !== "") return undefined;
  const marks = /^#{1,6}[ \t]*/.exec(source.slice(from, to))?.[0];
  return marks ? source.slice(lineStart, from + marks.length) : undefined;
}
