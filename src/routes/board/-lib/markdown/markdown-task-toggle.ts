import { LIST_MARKER_SOURCE } from "./markdown-syntax";

const TASK_ITEM_RE = new RegExp(
  String.raw`^[ \t]*(?:${LIST_MARKER_SOURCE})(?:[ \t]+|[ \t]*\r?\n[ \t>]*)\[([ xX])\]`,
);

// チェックボックス (input) の data-pos を使わないのは、表示が項目から作る要素なので元テキストの位置が付かないため
export function taskItemStart(checkbox: Element): number | null {
  const start = Number.parseInt(
    checkbox.closest("li[data-pos]")?.getAttribute("data-pos") ?? "",
    10,
  );
  return Number.isNaN(start) ? null : start;
}

export function setTaskChecked(source: string, itemStart: number, checked: boolean): string | null {
  const m = TASK_ITEM_RE.exec(source.slice(itemStart));
  if (!m) return null;
  if ((m[1] !== " ") === checked) return null;
  const at = itemStart + m[0].length - 2;
  return source.slice(0, at) + (checked ? "x" : " ") + source.slice(at + 1);
}
