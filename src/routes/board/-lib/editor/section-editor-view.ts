import {
  deleteCharBackwardStrict,
  history,
  historyKeymap,
  simplifySelection,
  standardKeymap,
} from "@codemirror/commands";
import {
  Annotation,
  EditorSelection,
  EditorState,
  type Extension,
  Prec,
  Transaction,
} from "@codemirror/state";
import {
  EditorView,
  type KeyBinding,
  keymap,
  placeholder as placeholderExt,
} from "@codemirror/view";

import { viewportInsets } from "../viewport";
import { cursorOf, insertNewlineContinueList } from "./list-continue";
import { indentLess, indentMoreOrInsertTab, spaceIndentsListItem } from "./list-indent";
import {
  deleteListMarkerBackward,
  deleteListMarkerForward,
  hashStartsHeading,
  imeHashStartsHeading,
  spaceAfterHashStartsHeading,
} from "./list-markers";
import { minimalChange } from "./minimal-change";
import { sectionMarkdown } from "./section-markdown";

// "none" で CodeMirror にスクロールさせないのは、CodeMirror のスクロールは一気に動き、呼んだ側がカードごと
// 滑らかに動かす前にそこで着いてしまうため
export type CursorPlace = number | "top" | "none" | null;

export type EditAnchor = { pos: number; top: number };

export type EditorCallbacks = {
  onChange(value: string): void;
  onFocus(): void;
  onBlur(anchor: EditAnchor | null): void;
  onArrowUpAtFirstLine(): boolean;
  onArrowDownAtLastLine(): boolean;
  onEscape(): void;
  // 値で受け取らないのは、他のセクションへの入力のたびに変わり、編集していないセクションまで
  // 描き直すことになるため (issue #114)
  getMaxLength(): number;
};

// Board からの同期で入れた変更を文字数上限で弾かないのは、弾くと Board の state と doc が食い違うため
const externalSync = Annotation.define<boolean>();

// 0 にしないのは、同じ行の文字は同じ top になるが、サブピクセルの丸めを見込むため
const SAME_ROW_TOLERANCE = 1;

// 0 にしないのは、画面やソフトキーボードの下端にカーソルが張り付くと、次に書く行が見えないため
const CURSOR_ROOM_LINES = 3;

export function applyFocus(view: EditorView, pos: number, place?: CursorPlace) {
  const at = Math.max(0, Math.min(pos, view.state.doc.length));
  view.focus();
  view.dispatch({ selection: EditorSelection.cursor(at), scrollIntoView: place !== "none" });
  if (place === "none") return;
  // scrollIntoView を次のフレームの計測に任せないのは、遅れてスクロールされると下の keepAt で置き直した位置が
  // 崩れるため。view.measure() を使わないのは公開 API ではないからで、coordsAtPos も保留中の計測をその場で実行する
  view.coordsAtPos(at);
  if (place === undefined || place === null) return;
  // CodeMirror のスクロールだけにしないのは、Markdown 表示からエディタに切り替わると、同じ内容でも高さが変わって
  // 触った場所が画面の中で大きく動くため (#45)
  keepAt(view, at, place);
  // 一度合わせるだけにしないのは、CodeMirror が次のフレームの計測で見積もりの行の高さを本当の高さに直し、
  // 自分のスクロールアンカーに合わせてスクロール位置も動かすため
  requestAnimationFrame(() => {
    if (view.dom.isConnected) keepAt(view, at, place);
  });
}

// CodeMirror の scrollIntoView を使わないのは、見積もりの高さで動いてしまうため
function keepAt(view: EditorView, at: number, place: number | "top") {
  const coords = view.coordsAtPos(at);
  if (!coords) return;
  const band = visibleBand(view);
  // "top" を見えている範囲の上端や中央にしないのは、上に前後の文脈を少し残しつつ、書く場所を広く取るため
  const wanted = place === "top" ? band.top + (band.bottom - band.top) / 4 : place;
  window.scrollBy(0, coords.top - wanted);
  const bottom = wanted + (coords.bottom - coords.top) + view.defaultLineHeight * CURSOR_ROOM_LINES;
  const over = bottom - band.bottom;
  const under = band.top - wanted;
  if (over > 0) window.scrollBy(0, over);
  else if (under > 0) window.scrollBy(0, -under);
}

// ヘッダーの高さを CSS 変数の calc からここで解かないのは、Board が Box の scroll-margin-top に入れている
// 計算済みの値を読むほうが確実なため
function visibleBand(view: EditorView): { top: number; bottom: number } {
  const box = view.dom.closest("[data-section]");
  const header = box ? Number.parseFloat(getComputedStyle(box).scrollMarginTop) || 0 : 0;
  const { top, bottom } = viewportInsets();
  return { top: Math.max(header, top), bottom: window.innerHeight - bottom };
}

export function configExtensions(config: {
  placeholder?: string;
  readOnly: boolean;
  ariaLabel: string;
  describedBy?: string;
}): Extension {
  return [
    config.placeholder !== undefined ? placeholderExt(config.placeholder) : [],
    // CodeMirror の既定 (spellcheck off 等) のままにしないのは、既定はコード向けで、メモは散文のため
    EditorView.contentAttributes.of({
      "aria-label": config.ariaLabel,
      ...(config.describedBy !== undefined ? { "aria-describedby": config.describedBy } : {}),
      spellcheck: "true",
      autocorrect: "on",
      autocapitalize: "sentences",
    }),
    config.readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : [],
  ];
}

// callbacks を値で受け取らないのは、拡張は一度作ったら作り直さないため
export function editorExtensions(config: Extension, callbacks: () => EditorCallbacks): Extension {
  return [
    config,
    sectionMarkdown(),
    history(),
    Prec.highest(keymap.of(boundaryKeymap(callbacks))),
    keymap.of([...standardKeymap, ...historyKeymap]),
    spaceIndentsListItem,
    hashStartsHeading,
    spaceAfterHashStartsHeading,
    imeHashStartsHeading,
    EditorView.lineWrapping,
    // キーボードの高さを bottom に足さないのは、CodeMirror 自身が visualViewport の下端で止まり、二重になるため
    EditorView.scrollMargins.of((view) => ({
      top: visibleBand(view).top,
      bottom: view.defaultLineHeight * CURSOR_ROOM_LINES,
    })),
    // 減る (または同じ長さの) 変更を弾かないのは、IME や取り消しで上限を超えた後に 1 文字ずつ消して戻れるように
    // するため (textarea の maxLength も削除は弾かない)。IME の変換中に弾かないのは、変換が壊れるため (超過分は
    // 保存時の検証で分かる)。既定の優先度にしないのは、transactionFilter は後に登録したものから先に動き、
    // Enter の継続などが足した記号を含めずに長さを判定してしまうため
    Prec.highest(
      EditorState.transactionFilter.of((tr) => {
        if (
          !tr.docChanged ||
          tr.newDoc.length <= callbacks().getMaxLength() ||
          tr.newDoc.length <= tr.startState.doc.length
        )
          return tr;
        if (tr.isUserEvent("input.type.compose") || tr.annotation(externalSync)) return tr;
        return [];
      }),
    ),
    EditorView.updateListener.of((update) => {
      const cb = callbacks();
      if (update.docChanged && !update.transactions.some((tr) => tr.annotation(externalSync))) {
        cb.onChange(update.state.doc.toString());
      }
      if (update.focusChanged) {
        if (update.view.hasFocus) cb.onFocus();
        else cb.onBlur(cursorAnchor(update.view));
      }
    }),
  ];
}

// 全置換にしないのは、履歴 (Ctrl+Z) の位置の対応が崩れるため
export function syncDoc(view: EditorView, value: string) {
  const changes = minimalChange(view.state.doc.toString(), value);
  if (!changes) return;
  view.dispatch({
    changes,
    annotations: [externalSync.of(true), Transaction.addToHistory.of(false)],
  });
}

// focus 時のスクロール (applyFocus) だけにしないのは、ソフトキーボードは focus より後に開き、その裏に
// 隠れることがあるため (#45)。画面が広がるとき (キーボードが閉じるとき) に動かさないのは、読んでいる場所を
// 勝手にずらさないため。指やホイールでスクロールし始めた後も追わないのは、スマホではスクロール中も
// アドレスバーの伸縮やパンで visual viewport が動き、そのたびにカーソルへ引き戻されて他の場所を読めないため (#137)
export function followCursorAboveKeyboard(
  host: HTMLElement,
  view: () => EditorView | null,
): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  let hidden = viewportInsets().bottom;
  let follow = true;
  const onResize = () => {
    const { bottom } = viewportInsets();
    const grew = bottom > hidden + 1;
    hidden = bottom;
    const current = view();
    if (grew && follow && current?.hasFocus) {
      current.dispatch({ scrollIntoView: true });
    }
  };
  const arm = () => {
    follow = true;
  };
  const disarm = () => {
    follow = false;
  };
  const armOn = ["focusin", "click", "beforeinput"] as const;
  const disarmOn = ["touchmove", "wheel"] as const;
  vv.addEventListener("resize", onResize);
  for (const type of armOn) host.addEventListener(type, arm);
  for (const type of disarmOn) window.addEventListener(type, disarm, { passive: true });
  return () => {
    vv.removeEventListener("resize", onResize);
    for (const type of armOn) host.removeEventListener(type, arm);
    for (const type of disarmOn) window.removeEventListener(type, disarm);
  };
}

function cursorAnchor(view: EditorView): EditAnchor | null {
  const pos = view.state.selection.main.head;
  const coords = view.coordsAtPos(pos);
  return coords ? { pos, top: coords.top } : null;
}

function sameVisualRow(view: EditorView, a: number, b: number, forward: boolean): boolean | null {
  // assoc が 0 (クリックや handle.focus で置いたカーソル) のときを移動方向の側 (↓ は次の行側、↑ は前の行側)
  // 以外で解決しないのは、@codemirror/commands の moveVertically と解決がずれると、↓ を 2 回押さないと
  // 次のセクションへ行けないため
  const ca = view.coordsAtPos(a, view.state.selection.main.assoc || (forward ? 1 : -1));
  const cb = view.coordsAtPos(b);
  if (!ca || !cb) return null;
  return Math.abs(ca.top - cb.top) <= SAME_ROW_TOLERANCE;
}

function boundaryKeymap(callbacks: () => EditorCallbacks): KeyBinding[] {
  const backspace = (view: EditorView) => {
    if (view.composing) return false;
    // 先頭で前のセクションと結合しないのは、押し間違いでセクションが消え、タグと期限も片方のものに
    // なるため (消すのは × ボタンだけ)。false を返さないのは、CodeMirror の既定の削除を走らせないため
    if (cursorOf(view) === 0) return true;
    // deleteCharBackward にしないのは、行頭の空白をインデント単位でまとめて消さず、Textarea と同じく 1 文字ずつにするため
    return deleteListMarkerBackward(view) || deleteCharBackwardStrict(view);
  };
  return [
    // shift を省かないのは、standardKeymap は shift にも deleteCharBackward を割り当てていて、付けないとそちらの
    // インデント単位の削除に落ちるため
    { key: "Backspace", run: backspace, shift: backspace },
    {
      key: "Delete",
      run(view) {
        // 末尾で次のセクションと結合しないのは、押し間違いでセクションが消え、タグと期限も片方のものになるため
        if (cursorOf(view) === view.state.doc.length) return true;
        return deleteListMarkerForward(view);
      },
    },
    {
      key: "ArrowUp",
      run(view) {
        const head = cursorOf(view);
        if (head === null) return false;
        const first =
          sameVisualRow(view, head, 0, false) ?? view.state.doc.lineAt(head).number === 1;
        return first && callbacks().onArrowUpAtFirstLine();
      },
    },
    {
      key: "ArrowDown",
      run(view) {
        const head = cursorOf(view);
        if (head === null) return false;
        const { doc } = view.state;
        const last =
          sameVisualRow(view, head, doc.length, true) ?? doc.lineAt(head).number === doc.lines;
        return last && callbacks().onArrowDownAtLastLine();
      },
    },
    { key: "Enter", run: insertNewlineContinueList },
    { key: "Tab", run: indentMoreOrInsertTab, shift: indentLess },
    // 選択があるときの 1 回目の Esc でいきなり抜けないのは、選択とカーソル位置を失うため (多くのエディタと同じ)。
    // IME 変換中の Esc で抜けないのは、それが変換の取り消しだから
    {
      key: "Escape",
      run(view) {
        if (view.composing) return false;
        if (simplifySelection(view)) return true;
        view.contentDOM.blur();
        callbacks().onEscape();
        return true;
      },
    },
  ];
}
