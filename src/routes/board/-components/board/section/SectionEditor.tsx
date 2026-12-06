import { Compartment, EditorState } from "@codemirror/state";
import { type Command, EditorView } from "@codemirror/view";
import { createEffect, createMemo, createUniqueId, onSettled, Show, untrack } from "solid-js";

import {
  applyFocus,
  configExtensions,
  type CursorPlace,
  type EditorCallbacks,
  editorExtensions,
  followCursorAboveKeyboard,
  syncDoc,
} from "../../../-lib/editor/section-editor-view";

import classes from "./SectionEditor.module.css";

export type SectionEditorHandle = {
  /**
   * フォーカスしてカーソルを pos に置く (doc の長さで clamp)。カーソルが見えるように同期的にスクロールする。
   * place でカーソルを画面のどこに置くか指定する
   */
  focus(pos: number, place?: CursorPlace): void;
  /** エディタにコマンドを実行させる (書式のツールバーのボタン)。エディタがまだ無ければ何もしない */
  run(command: Command): void;
};

type Props = EditorCallbacks & {
  value: string;
  /** 複数行なら \n 区切り */
  placeholder?: string;
  readOnly?: boolean;
  /** 読み上げの名前 (「セクション 3」)。操作の説明は入れない (フォーカスのたびに読まれる) */
  "aria-label": string;
  /** 読み上げ用の補足説明 (操作の案内など)。hidden の要素に置いて aria-describedby で参照する */
  description?: string;
  /**
   * エディタの操作口を受け取る (エディタを作った後に一度だけ呼ぶ)。
   * Ref<SectionEditorHandle> にしないのは、Ref は関数でない値も許すので、ここから呼べないため
   */
  ref?: (handle: SectionEditorHandle) => void;
};

/**
 * 編集中セクションのエディタ (CodeMirror 6)。Board が編集中の 1 セクションだけこれで表示する。
 * テキストは常に Markdown ソースそのもので、見出し・記号・URL は装飾するだけ (src/routes/board/-lib/editor/section-markdown.ts)。
 * 箇条書きは Enter で項目を続け、空の項目の Enter でリストを抜ける (src/routes/board/-lib/editor/list-continue.ts)。
 * Textarea 譲りの使い勝手も保つ: 散文向けの spellcheck / 自動大文字化、文字数上限、複数行のプレースホルダ。
 * セクションの境界 (先頭で Backspace / 末尾で Delete / 最初の行で ↑ / 最後の行で ↓) はキー処理を横取りして
 * Board のコールバックに渡す。Board 側は textarea の selectionStart などに依存しない。
 * Tab / Shift+Tab はインデント操作 (src/routes/board/-lib/editor/list-indent.ts)、Esc は編集をやめる (blur)
 */
export function SectionEditor(props: Props) {
  const descriptionId = createUniqueId();
  let host!: HTMLDivElement;
  let view: EditorView | undefined;
  const configCompartment = new Compartment();
  // 設定はそれぞれ memo に通してから使う。props を直に読むと、Board の sections のように値の変わらない
  // 入れ替わりまで追ってしまい (placeholder は sections().length から作る)、入力のたびに全エディタで
  // Compartment を組み直すことになる。memo なら値が同じときに下の effect まで届かない
  const placeholder = createMemo(() => props.placeholder);
  const readOnly = createMemo(() => props.readOnly ?? false);
  const ariaLabel = createMemo(() => props["aria-label"]);
  const hasDescription = createMemo(() => props.description !== undefined);
  const config = () =>
    configExtensions({
      placeholder: placeholder(),
      readOnly: readOnly(),
      ariaLabel: ariaLabel(),
      describedBy: hasDescription() ? descriptionId : undefined,
    });

  // マウント時に一度だけ作る。props の変化は下の effect と Compartment で反映する。
  // コールバックは呼ぶときに props から読むので、いつも最新のものを呼ぶ
  onSettled(() => {
    const created = new EditorView({
      state: EditorState.create({
        doc: untrack(() => props.value),
        extensions: editorExtensions(configCompartment.of(untrack(config)), () => props),
      }),
      parent: host,
    });
    view = created;
    props.ref?.({
      focus(pos, place) {
        if (view) applyFocus(view, pos, place);
      },
      run(command) {
        if (view) command(view);
      },
    });
    const stopFollowing = followCursorAboveKeyboard(host, () => view ?? null);
    return () => {
      stopFollowing();
      created.destroy();
      view = undefined;
    };
  });

  // value の同期。カーソルを置く側 (useSectionFocus の focus。結合や元に戻すも update の後にこれを呼ぶ) は
  // 置く前に flush() し、そこでこの effect が先に走るので、focus の時点で doc は新しい値になっている
  // (この順序に依存している)
  createEffect(
    () => props.value,
    (value) => {
      if (view) syncDoc(view, value);
    },
  );

  createEffect(config, (extension) => {
    view?.dispatch({ effects: configCompartment.reconfigure(extension) });
  });

  return (
    <>
      <div ref={host} class={classes.root} />
      {/* 名前 (aria-label) に詰めると毎回読まれるので、説明はここに置いて参照する (#127)。
          hidden でも aria-describedby からは読まれる。hidden にしておけば、文書を順に読んだときに
          エディタの後で説明がもう一度読まれることもない */}
      <Show when={props.description !== undefined}>
        <div hidden id={descriptionId}>
          {props.description}
        </div>
      </Show>
    </>
  );
}
