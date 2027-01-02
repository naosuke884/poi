import type { Command, EditorView } from "@codemirror/view";

import { LIST_MARKER_SOURCE } from "../markdown/markdown-syntax";
import { coveredLines, indentColumns } from "./list-indent";

// 箇条書きの記号をここで書き直さず LIST_MARKER_SOURCE から作るのは、Enter / Tab の編集コマンドや表示と
// 違う記号まで記号と見なさないため
const PREFIX_RE = new RegExp(
  String.raw`^([ \t]*)(#{1,6}(?:[ \t]+|$)|(?:${LIST_MARKER_SOURCE})[ \t]+)?`,
);
const HEADING_PREFIX_RE = /^#{1,6}[ \t]*$/;
const BULLET_PREFIX_RE = /^[-+*][ \t]+$/;
const ORDERED_PREFIX_RE = /^\d{1,9}[.)][ \t]+$/;
// タスクの [ ] を PREFIX_RE に足さないのは、足すと箇条書き・見出しのボタンが [ ] ごと記号として扱い、挙動が変わるため
const TASK_MARKER_SOURCE = String.raw`(?:${LIST_MARKER_SOURCE})[ \t]+\[[ xX]\](?:[ \t]+|$)`;
const TASK_PREFIX_RE = new RegExp(
  String.raw`^([ \t]*)(${TASK_MARKER_SOURCE}|#{1,6}(?:[ \t]+|$)|(?:${LIST_MARKER_SOURCE})[ \t]+)?`,
);
const TASK_MARKER_RE = new RegExp(`^${TASK_MARKER_SOURCE}`);

// 選択の途中の空行に記号を付けないのは、空の項目ができて番号もずれ、もう一度押しても外せなくなる
// (空行は記号の形に合わない) ため
function targetLines(view: EditorView) {
  const lines = coveredLines(view);
  const filled = lines.filter((line) => line.text.trim() !== "");
  return filled.length > 0 ? filled : lines;
}

function replacePrefixes(
  view: EditorView,
  prefixFor: (line: { indent: string; marker: string }) => string | null,
  prefixRe: RegExp = PREFIX_RE,
): boolean {
  if (view.composing) return true;
  const { state } = view;
  const lines = targetLines(view);
  const changes = state.changes(
    lines.flatMap((line) => {
      const m = prefixRe.exec(line.text)!;
      const [whole, indent = "", marker = ""] = m;
      const insert = prefixFor({ indent, marker });
      if (insert === null) return [];
      return [{ from: line.from, to: line.from + whole.length, insert }];
    }),
  );
  view.dispatch({
    changes,
    selection: state.selection.map(changes, 1),
    scrollIntoView: true,
    userEvent: "input.format",
  });
  return true;
}

export function toggleHeading(level: number): Command {
  const mark = `${"#".repeat(level)} `;
  return (view) => {
    const lines = targetLines(view);
    const already = lines.every((line) => {
      const marker = PREFIX_RE.exec(line.text)![2] ?? "";
      return marker.trimEnd() === mark.trimEnd();
    });
    return replacePrefixes(view, () => (already ? "" : mark));
  };
}

export function toggleList(kind: "bullet" | "ordered"): Command {
  const re = kind === "bullet" ? BULLET_PREFIX_RE : ORDERED_PREFIX_RE;
  return (view) => {
    const lines = targetLines(view);
    const already = lines.every((line) => re.test(PREFIX_RE.exec(line.text)![2] ?? ""));
    // 外すときに [ ] を残さないのは `[ ] 買う` という本文になるから、付け替えるときに [ ] ごと替えないのは
    // チェックの状態を消さないため
    const prefixRe = already ? TASK_PREFIX_RE : PREFIX_RE;
    const counts: { columns: number; n: number }[] = [];
    return replacePrefixes(
      view,
      ({ indent, marker }) => {
        const keep = HEADING_PREFIX_RE.test(marker) ? "" : indent;
        if (already) return keep;
        if (kind === "bullet") return `${keep}- `;
        const columns = indentColumns(keep);
        while (counts.length > 0 && counts.at(-1)!.columns > columns) counts.pop();
        const level = counts.at(-1);
        if (level?.columns === columns) level.n++;
        else counts.push({ columns, n: 1 });
        return `${keep}${counts.at(-1)!.n}. `;
      },
      prefixRe,
    );
  };
}

export const toggleTask: Command = (view) => {
  const lines = targetLines(view);
  const already = lines.every((line) =>
    TASK_MARKER_RE.test(TASK_PREFIX_RE.exec(line.text)![2] ?? ""),
  );
  return replacePrefixes(
    view,
    ({ indent, marker }) => {
      if (already) return indent;
      if (TASK_MARKER_RE.test(marker)) return null;
      return `${HEADING_PREFIX_RE.test(marker) ? "" : indent}- [ ] `;
    },
    TASK_PREFIX_RE,
  );
};
