import { LIST_MARKER_SOURCE } from "./markdown-syntax";

/**
 * Markdown 表示のチェックボックス (GFM の `- [ ]` / `- [x]`) を押したときの、元テキストの書き換え。
 * チェックボックス (input) には元テキストの位置が付かない (GFM が項目から作る要素なので) ので、
 * それを含む項目 (li) の data-pos (rehypeSourcePositions) の先頭、つまり記号の位置から `[ ]` を探す
 */

// 項目の先頭: インデント + 記号 + 空白 (または改行と次の行の字下げ・引用の >) + [ ] / [x] / [X]。
// [1] が括弧の中の 1 文字
const TASK_ITEM_RE = new RegExp(
  String.raw`^[ \t]*(?:${LIST_MARKER_SOURCE})(?:[ \t]+|[ \t]*\r?\n[ \t>]*)\[([ xX])\]`,
);

/** チェックボックスの項目が始まる元テキストの位置 (項目の data-pos が無い・壊れているときは null) */
export function taskItemStart(checkbox: Element): number | null {
  const start = Number.parseInt(
    checkbox.closest("li[data-pos]")?.getAttribute("data-pos") ?? "",
    10,
  );
  return Number.isNaN(start) ? null : start;
}

/**
 * 元テキスト source の itemStart (taskItemStart) から始まる項目のチェックボックスを checked にした元テキスト。
 * そこにチェックボックスが無い (表示の後に内容が変わった) か、すでに checked なら null
 */
export function setTaskChecked(source: string, itemStart: number, checked: boolean): string | null {
  const m = TASK_ITEM_RE.exec(source.slice(itemStart));
  if (!m) return null;
  if ((m[1] !== " ") === checked) return null;
  const at = itemStart + m[0].length - 2;
  return source.slice(0, at) + (checked ? "x" : " ") + source.slice(at + 1);
}
