import { EditorSelection, type Extension, type SelectionRange } from "@codemirror/state";
import { type Command, EditorView } from "@codemirror/view";

import { LIST_ITEM_RE, LIST_MARKER_SOURCE } from "../markdown/markdown-syntax";
import { cursorOf } from "./list-continue";
import { dedentChange } from "./list-indent";

// inputHandler (hashStartsHeading / spaceAfterHashStartsHeading) だけに任せないのは、スマホの IME は半角 # も
// composition を通り、そこに届かないため (#46)。compositionend ですぐ直さないのは、CodeMirror 自身の確定処理と
// 重ならないようにするため
export const imeHashStartsHeading: Extension = EditorView.domEventHandlers({
  compositionend(_event, view) {
    setTimeout(() => {
      if (view.composing) return;
      const line = view.state.doc.lineAt(view.state.selection.main.head);
      const hashFix = hashHeadingFix(line.text, line.from);
      if (hashFix) view.dispatch({ ...hashFix, scrollIntoView: true, userEvent: "input" });
    });
  },
});

const EMPTY_ITEM_HASH_RE = new RegExp(String.raw`^[ \t]*(?:${LIST_MARKER_SOURCE})[ \t]+([#＃]+)$`);
const ITEM_HASH_SPACE_RE = new RegExp(
  String.raw`^[ \t]*(?:${LIST_MARKER_SOURCE})[ \t]+([#＃]{1,6})(?![#＃])[ \t　]`,
);
const HASH_RUN_RE = /^( {0,3})([#＃]+)$/;

// # の後ろに空白を挟まず本文がある形まで直さないのは、普通の文中の # まで変えないため
function hashHeadingFix(
  text: string,
  from: number,
): { changes: { from: number; to: number; insert: string }; selection?: SelectionRange } | null {
  const item = EMPTY_ITEM_HASH_RE.exec(text);
  if (item) {
    const hashes = "#".repeat(item[1]!.length);
    return {
      changes: { from, to: from + text.length, insert: hashes },
      selection: EditorSelection.cursor(from + hashes.length),
    };
  }
  const space = ITEM_HASH_SPACE_RE.exec(text);
  if (space) {
    return {
      changes: { from, to: from + space[0].length, insert: `${"#".repeat(space[1]!.length)} ` },
    };
  }
  const run = HASH_RUN_RE.exec(text);
  if (run && run[2]!.includes("＃")) {
    const indent = run[1]!.length;
    const hashes = "#".repeat(run[2]!.length);
    return {
      changes: { from: from + indent, to: from + text.length, insert: hashes },
      selection: EditorSelection.cursor(from + indent + hashes.length),
    };
  }
  return null;
}

// インデントを残さないのは、見出しは階層に属さない (インデントしても表示は同じ見出しになるだけ) ため。
// キーマップにしないのは、spaceIndentsListItem と同じく仮想キーボードが keydown を出さないことがあるため
export const hashStartsHeading = EditorView.inputHandler.of((view, from, to, text) => {
  if ((text !== "#" && text !== "＃") || from !== to) return false;
  const { state } = view;
  if (cursorOf(view) !== from) return false;
  const line = state.doc.lineAt(from);
  const m = LIST_ITEM_RE.exec(line.text);
  if (!m || m[0].length !== line.length || from !== line.to) return false;
  view.dispatch({
    changes: { from: line.from, to: line.to, insert: "#" },
    selection: EditorSelection.cursor(line.from + 1),
    scrollIntoView: true,
    userEvent: "input.type",
  });
  return true;
});

export const spaceAfterHashStartsHeading = EditorView.inputHandler.of((view, from, to, text) => {
  if ((text !== " " && text !== "　") || from !== to) return false;
  const { state } = view;
  if (cursorOf(view) !== from) return false;
  const line = state.doc.lineAt(from);
  const m = LIST_ITEM_RE.exec(line.text);
  if (!m) return false;
  const run = /^[#＃]{1,6}(?![#＃])/.exec(line.text.slice(m[0].length));
  if (!run || from !== line.from + m[0].length + run[0].length) return false;
  const heading = `${"#".repeat(run[0].length)} `;
  view.dispatch({
    changes: { from: line.from, to: from, insert: heading },
    selection: EditorSelection.cursor(line.from + heading.length),
    scrollIntoView: true,
    userEvent: "input.type",
  });
  return true;
});

export const deleteListMarkerBackward: Command = (view) => {
  const head = cursorOf(view);
  if (head === null) return false;
  const line = view.state.doc.lineAt(head);
  const m = LIST_ITEM_RE.exec(line.text);
  if (!m) return false;
  const markerEnd = line.from + m[0].length;
  if (head === 0 || head > markerEnd) return false;
  if (m[1]!.length > 0) {
    view.dispatch({
      changes: dedentChange(line)!,
      scrollIntoView: true,
      userEvent: "delete.dedent",
    });
    return true;
  }
  view.dispatch({
    changes: { from: line.from, to: markerEnd },
    selection: EditorSelection.cursor(line.from),
    scrollIntoView: true,
    userEvent: "delete",
  });
  return true;
};

// 改行だけを消さないのは、次の項目の記号が本文の途中に残るため
export const deleteListMarkerForward: Command = (view) => {
  const head = cursorOf(view);
  if (head === null) return false;
  const { state } = view;
  const line = state.doc.lineAt(head);
  if (head !== line.to || line.number === state.doc.lines) return false;
  const next = state.doc.line(line.number + 1);
  const m = LIST_ITEM_RE.exec(next.text);
  if (!m) return false;
  view.dispatch({
    changes: { from: line.to, to: next.from + m[0].length },
    scrollIntoView: true,
    userEvent: "delete",
  });
  return true;
};
