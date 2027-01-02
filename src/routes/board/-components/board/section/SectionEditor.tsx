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
  focus(pos: number, place?: CursorPlace): void;
  run(command: Command): void;
};

type Props = EditorCallbacks & {
  value: string;
  placeholder?: string;
  readOnly?: boolean;
  /** 操作の説明を入れないのは、フォーカスのたびに読まれるため */
  "aria-label": string;
  description?: string;
  /**
   * Ref<SectionEditorHandle> にしないのは、Ref は関数でない値も許すので、ここから呼べないため
   */
  ref?: (handle: SectionEditorHandle) => void;
};

export function SectionEditor(props: Props) {
  const descriptionId = createUniqueId();
  let host!: HTMLDivElement;
  let view: EditorView | undefined;
  const configCompartment = new Compartment();
  // props を直に読まないのは、Board の sections のように値の変わらない入れ替わりまで追ってしまい
  // (placeholder は sections().length から作る)、入力のたびに全エディタで Compartment を組み直すため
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
      {/* 名前 (aria-label) に詰めないのは、毎回読まれるため (#127)。
          見える要素にしないのは、文書を順に読んだときにエディタの後で説明がもう一度読まれるため */}
      <Show when={props.description !== undefined}>
        <div hidden id={descriptionId}>
          {props.description}
        </div>
      </Show>
    </>
  );
}
