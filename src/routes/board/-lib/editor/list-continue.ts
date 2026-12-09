import { insertNewline } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { EditorSelection } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

import { LIST_ITEM_RE } from "../markdown/markdown-syntax";
import { dedentChange } from "./list-indent";

/** 選択が無い (カーソルだけ) なら head。IME 変換中・選択あり・複数カーソルは null */
export function cursorOf(view: EditorView): number | null {
  const sel = view.state.selection.main;
  if (view.composing || !sel.empty || view.state.selection.ranges.length > 1) return null;
  return sel.head;
}

/** pos が ``` のコードブロックの中か (コードの `- ` は箇条書きではない) */
function inFencedCode(view: EditorView, pos: number): boolean {
  const tree = syntaxTree(view.state);
  for (
    let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, -1);
    node;
    node = node.parent
  )
    if (node.name === "FencedCode") return true;
  return false;
}

// 記号の後ろのチェックボックス: [ ] / [x] / [X] + 空白か行末 (format-commands の TASK_MARKER_SOURCE と同じ形)。
// LIST_ITEM_RE に含めないのは、Tab・Backspace など記号だけを見るコマンドの挙動を変えないため
const TASK_BOX_RE = /^\[[ xX]\](?:[ \t]+|$)/;

/**
 * Enter で箇条書きを同じ階層で続ける。
 * - 項目の途中 (記号より後ろ) で Enter → 同じインデント + 同じ記号 (番号付きは +1) を次の行に足す
 * - タスクの行 (記号の後ろに [ ] / [x]) では、次の行にも未チェックの `[ ] ` を足す。
 *   [ ] の後ろの空白より前で Enter したときは普通の改行
 * - 空の項目 (空のタスクも含む) で Enter → インデントがあれば 1 段戻す。いちばん外なら記号を消し、空行を挟んでリストを抜ける
 *   (空行を挟まないと、次に書いた行が Markdown では前の項目の続きになる)
 * - それ以外 (リスト外・記号より前・選択あり・IME 変換中) → 普通の改行 (insertNewline)
 * Shift+Enter は SectionEditor が insertNewline のままにしているので、項目の中で
 * 続きの行を書きたいときの逃げ道になる
 */
export const insertNewlineContinueList: Command = (view) => {
  const { state } = view;
  const head = cursorOf(view);
  if (head === null) return insertNewline(view);
  const line = state.doc.lineAt(head);
  if (inFencedCode(view, head)) return insertNewline(view);
  const m = LIST_ITEM_RE.exec(line.text);
  if (!m) return insertNewline(view);
  const task = TASK_BOX_RE.exec(line.text.slice(m[0].length));
  const prefixLength = m[0].length + (task ? task[0].length : 0);
  // インデントや記号 (タスクなら [ ] まで) の途中にカーソルがあるときは項目の継続にしない
  if (head < line.from + prefixLength) return insertNewline(view);
  if (!line.text.slice(prefixLength).trim()) {
    if (m[1]!.length > 0) {
      // 空の項目でインデントがあれば 1 段戻す
      view.dispatch({ changes: dedentChange(line)!, userEvent: "delete.dedent" });
      return true;
    }
    // いちばん外の空の項目: 記号を消し、前の行が空でなければ空行を 1 つ挟んでリストを抜ける
    const needsBlankLine = line.number > 1 && state.doc.line(line.number - 1).text.trim() !== "";
    const insert = needsBlankLine ? state.lineBreak : "";
    view.dispatch({
      changes: { from: line.from, to: line.to, insert },
      selection: EditorSelection.cursor(line.from + insert.length),
      scrollIntoView: true,
      userEvent: "input",
    });
    return true;
  }
  const ordered = /^(\d+)([.)])$/.exec(m[2]);
  const marker = ordered ? `${Number(ordered[1]) + 1}${ordered[2]}` : m[2];
  view.dispatch(
    state.update(
      state.replaceSelection(state.lineBreak + m[1] + marker + m[3] + (task ? "[ ] " : "")),
      {
        scrollIntoView: true,
        userEvent: "input",
      },
    ),
  );
  return true;
};
