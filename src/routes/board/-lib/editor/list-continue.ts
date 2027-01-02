import { insertNewline } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { EditorSelection } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

import { LIST_ITEM_RE } from "../markdown/markdown-syntax";
import { dedentChange } from "./list-indent";

export function cursorOf(view: EditorView): number | null {
  const sel = view.state.selection.main;
  if (view.composing || !sel.empty || view.state.selection.ranges.length > 1) return null;
  return sel.head;
}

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

// チェックボックスを LIST_ITEM_RE に含めないのは、Tab・Backspace など記号だけを見るコマンドの挙動を変えないため
const TASK_BOX_RE = /^\[[ xX]\](?:[ \t]+|$)/;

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
  if (head < line.from + prefixLength) return insertNewline(view);
  if (!line.text.slice(prefixLength).trim()) {
    if (m[1]!.length > 0) {
      view.dispatch({ changes: dedentChange(line)!, userEvent: "delete.dedent" });
      return true;
    }
    // 空行を挟まずにリストを抜けないのは、次に書いた行が Markdown では前の項目の続きになるため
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
