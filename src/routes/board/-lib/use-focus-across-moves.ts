import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEffect } from "solid-js";

/**
 * 並び (order が返す値。=== で比べるので、文字列などの値にする) が変わってカードが DOM の中で動いても、
 * その中にあったフォーカスを残す。
 * ピンを押したときや 0 時を過ぎたとき、カードは棚と板の間を移る。<For> は要素を作り直さずに動かすが、
 * ブラウザは動かした要素からフォーカスを外す (body に落ちる)。そこで、動く前にフォーカスのあった要素へ戻す。
 * エディタ (CodeMirror) は EditorView.focus で戻す: 要素に focus() するだけだと、カーソルが先頭に飛ぶ。
 * 返すハンドラは、カードを並べる要素の onFocusIn / onFocusOut に付ける
 */
export function useFocusAcrossMoves(order: () => unknown) {
  // 並べる要素の中で、最後にフォーカスのあった要素。外へ移ったら (動いたせいでなく) 忘れる
  let last: HTMLElement | null = null;

  createEffect(order, () => {
    const el = last;
    if (!el?.isConnected) return;
    const active = document.activeElement;
    // 別の場所にフォーカスがあれば取らない (動いて落ちたときは body になる)
    if (active !== el && active !== null && active !== document.body) return;
    const editor = el.closest<HTMLElement>(".cm-editor");
    const view = editor ? EditorView.findFromDOM(editor) : null;
    if (!view) {
      if (active !== el) el.focus({ preventScroll: true });
      return;
    }
    // カーソルも置き直す: 動かした要素の中にあった DOM の選択範囲は崩れ、エディタは後から届く selectionchange で
    // それを読んでカーソルを動かす。崩れたことをエディタはまだ知らず、同じ選択範囲を入れ直しても DOM を書き直さないので、
    // いったん別の位置に置いてから戻し、DOM の選択範囲を書き直させる
    // IME で変換している間は触らない (選択範囲を動かすと変換が切れる)
    if (view.composing) return;
    const { selection, doc } = view.state;
    if (active !== el) view.focus();
    const elsewhere = selection.main.head === 0 ? doc.length : 0;
    if (elsewhere !== selection.main.head) {
      view.dispatch({ selection: EditorSelection.cursor(elsewhere) });
      view.dispatch({ selection });
    }
  });

  return {
    onFocusIn: (e: FocusEvent) => {
      last = e.target as HTMLElement;
    },
    onFocusOut: (e: FocusEvent) => {
      const el = e.target as HTMLElement;
      if (e.relatedTarget !== null) {
        // 移った先が並べる要素の中なら、onFocusIn がその要素を覚え直す
        last = null;
        return;
      }
      // 行き先が無い: 余白を押した、ウィンドウを離れた、または動いて落ちた。動いて落ちたときは、同じタスクのうちに
      // 上の effect が戻しているので、少し待ってからまだ落ちたままのときだけ忘れる
      setTimeout(() => {
        if (last === el && document.activeElement !== el && document.hasFocus()) last = null;
      });
    },
  };
}
