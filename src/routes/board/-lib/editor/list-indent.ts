import type { Line, Text } from "@codemirror/state";
import { type Command, EditorView } from "@codemirror/view";

import { LIST_ITEM_RE } from "../markdown/markdown-syntax";
import { cursorOf } from "./list-continue";

// 何も変えないときも Tab / Shift+Tab をブラウザ既定 (次の要素へ) に任せないのは、最後のセクションでは
// フォーカスがページの外 (ブラウザの UI) へ抜けて、Board の onBlur が編集中のまま残してしまうため。
// インデントをスペース 2 つにしないのは、`1.` など幅 3 の記号の項目の下では子の階層に足りないため
// (タブは CommonMark では次の 4 桁区切りまでと数えるので、1 回で子の階層に入る)

const TAB_WIDTH = 4;

export function indentColumns(indent: string, startCol = 0): number {
  let col = startCol;
  for (const ch of indent) col += ch === "\t" ? TAB_WIDTH - (col % TAB_WIDTH) : 1;
  return col;
}

export function coveredLines(view: EditorView): Line[] {
  const { doc } = view.state;
  const lines = new Map<number, Line>();
  for (const range of view.state.selection.ranges) {
    const to = !range.empty && doc.lineAt(range.to).from === range.to ? range.to - 1 : range.to;
    for (let pos = range.from; ;) {
      const line = doc.lineAt(pos);
      lines.set(line.number, line);
      if (line.to >= to) break;
      pos = line.to + 1;
    }
  }
  return [...lines.values()].sort((a, b) => a.from - b.from);
}

// 番号をそのままインデントしないのは、CommonMark では段落 (親項目の本文) を中断して新しいリストを始められる
// 番号付き項目は 1 始まりだけで、(`1. a` の次の `2. b` を Tab した場合など) MarkdownView では入れ子に
// ならず本文の続きになってしまうため。文頭や空行の後で振り直さないのは、`2021. できごと` のような番号を
// ユーザーの内容として保つため (中断する段落が無く、任意の番号で始められる)
function renumberFor(
  doc: Text,
  line: Line,
  indented: ReadonlySet<number>,
  assigned: Map<number, number>,
): { from: number; to: number; insert: string } | null {
  const m = LIST_ITEM_RE.exec(line.text);
  const ordered = m && /^\d+[.)]$/.test(m[2]!);
  if (!m || !ordered) return null;
  const newCol = indentColumns(m[1]!, TAB_WIDTH);
  if (line.number === 1) return null;
  let want = 1;
  for (let n = line.number - 1; n >= 1; n--) {
    const prevLine = doc.line(n).text;
    if (/^[ \t]*$/.test(prevLine)) return null;
    const prev = LIST_ITEM_RE.exec(prevLine);
    if (!prev) break;
    const col = indentColumns(prev[1]!, indented.has(n) ? TAB_WIDTH : 0);
    if (col > newCol) continue;
    if (col === newCol) {
      const num = /^(\d+)[.)]$/.exec(prev[2]!);
      if (num) want = (assigned.get(n) ?? Number(num[1])) + 1;
    }
    break;
  }
  assigned.set(line.number, want);
  const numFrom = line.from + m[1]!.length;
  const numTo = numFrom + m[2]!.length - 1;
  if (doc.sliceString(numFrom, numTo) === String(want)) return null;
  return { from: numFrom, to: numTo, insert: String(want) };
}

export const indentMoreOrInsertTab: Command = (view) => {
  if (view.composing) return true;
  const { state } = view;
  const sel = state.selection.main;
  const hasSelection = state.selection.ranges.some((r) => !r.empty);
  if (!hasSelection && !LIST_ITEM_RE.test(state.doc.lineAt(sel.head).text)) {
    view.dispatch(
      state.update(state.replaceSelection("\t"), { scrollIntoView: true, userEvent: "input" }),
    );
    return true;
  }
  const lines = coveredLines(view);
  const indented = new Set(lines.map((l) => l.number));
  const assigned = new Map<number, number>();
  view.dispatch({
    changes: lines.flatMap((line) => {
      const renumber = renumberFor(state.doc, line, indented, assigned);
      return [{ from: line.from, insert: "\t" }, ...(renumber ? [renumber] : [])];
    }),
    scrollIntoView: true,
    userEvent: "input.indent",
  });
  return true;
};

// 記号の直後のスペースを普通のスペースとして通さないのは、足しても表示が変わらず、通す意味が無いため。
// キーマップにしないのは、仮想キーボードは keydown を出さないことがある (keyCode 229) ため
export const spaceIndentsListItem = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== " " || from !== to) return false;
  const { state } = view;
  if (cursorOf(view) !== from) return false;
  const line = state.doc.lineAt(from);
  const m = LIST_ITEM_RE.exec(line.text);
  if (!m || from !== line.from + m[0].length) return false;
  const renumber = renumberFor(state.doc, line, new Set([line.number]), new Map());
  view.dispatch({
    changes: [{ from: line.from, insert: "\t" }, ...(renumber ? [renumber] : [])],
    scrollIntoView: true,
    userEvent: "input.indent",
  });
  return true;
});

// 戻すときに番号を振り直さないのは、同じリストに続く項目の番号は何でもよく、表示は自動で振られるため。
// 空のセクションで Shift+Tab を飲み込まないのは、前の要素へフォーカスが戻れるようにするため
export const indentLess: Command = (view) => {
  if (view.composing) return true;
  if (view.state.doc.length === 0) return false;
  const changes = coveredLines(view).flatMap((line) => {
    const change = dedentChange(line);
    return change ? [change] : [];
  });
  if (changes.length > 0)
    view.dispatch({ changes, scrollIntoView: true, userEvent: "delete.dedent" });
  return true;
};

export function dedentChange(line: Line): { from: number; to: number } | null {
  const m = /^(?: {0,3}\t| {1,4})/.exec(line.text);
  return m ? { from: line.from, to: line.from + m[0].length } : null;
}
