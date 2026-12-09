import type { Command, EditorView } from "@codemirror/view";

import { LIST_MARKER_SOURCE } from "../markdown/markdown-syntax";
import { coveredLines, indentColumns } from "./list-indent";

// 書式のツールバー (SectionToolbar) のボタンが実行するコマンド。キーボードなら記号を打てば済むが、
// スマホでは # や - や Tab を打ちにくいので、押すだけで行の頭の記号を付け替えられるようにする。
// どれもカーソルのある行 (選択していれば、選択が触れている行すべて) に効く

/**
 * 行の頭の記号 (インデント・見出しの # 列・箇条書きの記号) の範囲。
 * 箇条書きの記号は LIST_MARKER_SOURCE から作る (Enter / Tab の編集コマンドや表示と同じ記号だけを記号と見なす)。
 * # だけの行も見出し (表示と同じ。markdown-syntax の HEADING_RE)
 */
const PREFIX_RE = new RegExp(
  String.raw`^([ \t]*)(#{1,6}(?:[ \t]+|$)|(?:${LIST_MARKER_SOURCE})[ \t]+)?`,
);
const HEADING_PREFIX_RE = /^#{1,6}[ \t]*$/;
const BULLET_PREFIX_RE = /^[-+*][ \t]+$/;
const ORDERED_PREFIX_RE = /^\d{1,9}[.)][ \t]+$/;
// タスクの行の頭: 記号 + 空白 + [ ] / [x] / [X] + 空白か行末 (表示の markdown-task-toggle.ts の TASK_ITEM_RE と同じ形)。
// PREFIX_RE に足さないのは、足すと箇条書き・見出しのボタンが [ ] ごと記号として扱い、挙動が変わるため
const TASK_MARKER_SOURCE = String.raw`(?:${LIST_MARKER_SOURCE})[ \t]+\[[ xX]\](?:[ \t]+|$)`;
const TASK_PREFIX_RE = new RegExp(
  String.raw`^([ \t]*)(${TASK_MARKER_SOURCE}|#{1,6}(?:[ \t]+|$)|(?:${LIST_MARKER_SOURCE})[ \t]+)?`,
);
const TASK_MARKER_RE = new RegExp(`^${TASK_MARKER_SOURCE}`);

/**
 * 書式を付ける行: カーソル / 選択が触れている行のうち、空でない行。全部が空なら (空の行にカーソルを置いて押した)、その行。
 * 選択の途中の空行に記号を付けると、空の項目ができて番号もずれ、もう一度押しても外せなくなる (空行は記号の形に合わないため)
 */
function targetLines(view: EditorView) {
  const lines = coveredLines(view);
  const filled = lines.filter((line) => line.text.trim() !== "");
  return filled.length > 0 ? filled : lines;
}

/**
 * 行の頭の記号を付け替える。prefixFor は各行の今の記号 (インデントの後ろの部分) を見て、新しい頭 (インデントを含む) を返す。
 * null を返した行はそのまま。記号の範囲は prefixRe ([1] がインデント、[2] が記号) で決める。
 * カーソルは本文の同じ位置に残す (記号の前に置き去りにしない)
 */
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

/**
 * 見出しにする (level は # の数)。触れている行がどれもその大きさの見出しなら、見出しをやめる。
 * 見出しにする行の箇条書きの記号とインデントは外す (見出しは行頭に書く)
 */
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

/**
 * 箇条書き (bullet は `- `、ordered は `1. ` から順に) にする。触れている行がどれもその種類の箇条書きなら、記号を外す。
 * タスクの行は記号を外すときだけ [ ] も一緒に外す (残すと `[ ] 買う` という本文になる)。
 * インデント (階層) は残し、見出しの # は外す
 */
export function toggleList(kind: "bullet" | "ordered"): Command {
  const re = kind === "bullet" ? BULLET_PREFIX_RE : ORDERED_PREFIX_RE;
  return (view) => {
    const lines = targetLines(view);
    const already = lines.every((line) => re.test(PREFIX_RE.exec(line.text)![2] ?? ""));
    // 付ける・付け替えるときは PREFIX_RE で記号だけを替え、[ ] とチェックの状態は残す
    const prefixRe = already ? TASK_PREFIX_RE : PREFIX_RE;
    // 番号は階層 (インデントの桁。タブと空白が混ざっていても) ごとに数える。浅い階層に戻ったら、それより深い階層は数え直す
    const counts: { columns: number; n: number }[] = [];
    return replacePrefixes(
      view,
      ({ indent, marker }) => {
        // 見出しはインデントしないので、見出しから箇条書きにするときはインデントも無し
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

/**
 * タスク (`- [ ] `) にする。触れている行がどれもタスクなら、記号と [ ] を外す (インデントは残す)。
 * すでにタスクの行はチェックの状態を保つためそのまま。ほかの箇条書きの記号は付け替え、見出しの # は外す
 */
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
      // 見出しはインデントしないので、見出しからタスクにするときはインデントも無し
      return `${HEADING_PREFIX_RE.test(marker) ? "" : indent}- [ ] `;
    },
    TASK_PREFIX_RE,
  );
};
