import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEffect } from "solid-js";

// order に配列やオブジェクトを返させないのは、=== で比べるため (文字列などの値にする)
export function useFocusAcrossMoves(order: () => unknown) {
  let last: HTMLElement | null = null;

  createEffect(order, () => {
    const el = last;
    if (!el?.isConnected) return;
    const active = document.activeElement;
    if (active !== el && active !== null && active !== document.body) return;
    const editor = el.closest<HTMLElement>(".cm-editor");
    const view = editor ? EditorView.findFromDOM(editor) : null;
    if (!view) {
      if (active !== el) el.focus({ preventScroll: true });
      return;
    }
    // IME で変換している間にカーソルを置き直さないのは、選択範囲を動かすと変換が切れるため
    if (view.composing) return;
    const { selection, doc } = view.state;
    // エディタに要素の focus() を使わないのは、カーソルが先頭に飛ぶため
    if (active !== el) view.focus();
    // 同じ選択範囲を入れ直すだけにしないのは、動かした要素の中の DOM の選択範囲が崩れたことをエディタはまだ知らず、
    // DOM を書き直さないため (後から届く selectionchange で崩れた選択範囲を読み、カーソルが動く)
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
        last = null;
        return;
      }
      // 行き先が無いときにすぐ忘れないのは、カードが動いてフォーカスが落ちたときは、同じタスクのうちに effect が
      // 戻しているため
      setTimeout(() => {
        if (last === el && document.activeElement !== el && document.hasFocus()) last = null;
      });
    },
  };
}
