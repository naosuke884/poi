import type { MarkdownPass, MdElement, MdRoot } from "./markdown-tree";

export const TRAILING_BLANK_LINES = "[data-trailing-blank-lines]";

// 数を data-blank-lines だけで渡さず CSS 変数でも渡すのは、attr() で数値を読めるのがまだ一部のブラウザだけなため
export const addBlankLines: MarkdownPass = (tree, source) => {
  const lineOf = lineCounter(source);
  const visit = (node: MdRoot | MdElement) => {
    let prevEndLine: number | undefined = node.type === "root" ? 0 : undefined;
    for (const child of node.children) {
      if (child.type !== "element") continue;
      const start = child.from === undefined ? undefined : lineOf(child.from);
      if (start !== undefined && prevEndLine !== undefined && start - prevEndLine > 1) {
        const count = start - prevEndLine - 1;
        child.attrs["data-blank-lines"] = count;
        child.attrs.style = `--blank-lines: ${count}`;
      }
      prevEndLine = child.to === undefined ? undefined : lineOf(child.to);
      visit(child);
    }
  };
  visit(tree);
  const lastEnd = tree.children.at(-1)?.to;
  if (lastEnd === undefined) return;
  const count = lineOf(tree.to) - lineOf(lastEnd);
  if (count > 0) {
    tree.children.push({
      type: "element",
      tag: "div",
      attrs: {
        "data-trailing-blank-lines": count,
        "data-pos": `${lastEnd + 1}-${tree.to}`,
        style: `--blank-lines: ${count}`,
        "aria-hidden": "true",
      },
      children: [],
    });
  }
};

function lineCounter(source: string): (offset: number) => number {
  const starts = [0];
  for (let i = source.indexOf("\n"); i >= 0; i = source.indexOf("\n", i + 1)) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}
