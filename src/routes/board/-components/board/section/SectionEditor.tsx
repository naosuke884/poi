import { Compartment, EditorState } from "@codemirror/state";
import { type Command, EditorView } from "@codemirror/view";
import {
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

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
  ref?: Ref<SectionEditorHandle>;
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
export function SectionEditor({
  value,
  onChange,
  onFocus,
  onBlur,
  onBackspaceAtStart,
  onDeleteAtEnd,
  onArrowUpAtFirstLine,
  onArrowDownAtLastLine,
  onEscape,
  getMaxLength,
  placeholder,
  readOnly = false,
  "aria-label": ariaLabel,
  description,
  ref,
}: Props) {
  const descriptionId = useId();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  // 最後に頼まれたフォーカス位置。StrictMode (開発時のみ) は新しくマウントした layout effect を破棄→再実行するので、
  // Board がフォーカスした直後に view を作り直すことになる (Textarea は DOM が残るので困らなかった)。
  // 作り直した view にも同じフォーカス (位置とスクロール先) を引き継ぐ (blur で消す。作り直し時にしか使わない)
  const wantFocusRef = useRef<{ pos: number; place?: CursorPlace } | null>(null);
  // コールバックは最新の props を呼ぶ (拡張は一度作ったら作り直さない)
  const callbacks: EditorCallbacks = {
    onChange,
    onFocus,
    onBlur(anchor) {
      wantFocusRef.current = null;
      onBlur(anchor);
    },
    onBackspaceAtStart,
    onDeleteAtEnd,
    onArrowUpAtFirstLine,
    onArrowDownAtLastLine,
    onEscape,
    getMaxLength,
  };
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;
  const [configCompartment] = useState(() => new Compartment());
  const config = () =>
    configExtensions({
      placeholder,
      readOnly,
      ariaLabel,
      describedBy: description !== undefined ? descriptionId : undefined,
    });

  useImperativeHandle(
    ref,
    () => ({
      focus(pos, place) {
        wantFocusRef.current = { pos, place };
        if (viewRef.current) applyFocus(viewRef.current, pos, place);
      },
      run(command) {
        if (viewRef.current) command(viewRef.current);
      },
    }),
    [],
  );

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new EditorView({
      state: EditorState.create({
        doc: value,
        extensions: editorExtensions(configCompartment.of(config()), () => callbacksRef.current),
      }),
      parent: host,
    });
    viewRef.current = view;
    // StrictMode の作り直し (上記) でフォーカスが失われないように、頼まれていたフォーカスを新しい view に適用する
    if (wantFocusRef.current !== null) {
      applyFocus(view, wantFocusRef.current.pos, wantFocusRef.current.place);
    }
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // マウント時に一度だけ作る。props の変化は下の effect と Compartment で反映する
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    return followCursorAboveKeyboard(host, () => viewRef.current);
  }, []);

  // value の同期。
  // 子 (ここ) の layout effect は親 (Board) の layout effect より先に走るので、Board の「描画後にカーソルを置く」
  // effect が動く時点で doc は新しい値になっている (この順序に依存している)
  useLayoutEffect(() => {
    if (viewRef.current) syncDoc(viewRef.current, value);
  }, [value]);

  useLayoutEffect(() => {
    viewRef.current?.dispatch({ effects: configCompartment.reconfigure(config()) });
  }, [placeholder, readOnly, ariaLabel, description]);

  return (
    <>
      <div ref={hostRef} className={classes.root} />
      {/* 名前 (aria-label) に詰めると毎回読まれるので、説明はここに置いて参照する (#127)。
          hidden でも aria-describedby からは読まれる。hidden にしておけば、文書を順に読んだときに
          エディタの後で説明がもう一度読まれることもない */}
      {description !== undefined && (
        <div hidden id={descriptionId}>
          {description}
        </div>
      )}
    </>
  );
}
