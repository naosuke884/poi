import type { TagIcon } from "@shared/constants";
import { createSignal, onCleanup, Show, untrack } from "solid-js";

import type { EditableSection } from "../../../-lib/data/board";
import type { Tag } from "../../../-lib/data/tags";
import type { EditAnchor } from "../../../-lib/editor/section-editor-view";
import type { PinDay } from "../../../-lib/pin";
import { copySectionText } from "../../../-lib/section-export";
import { DayTimer } from "./DayTimer";
import { LifeLabel } from "./LifeLabel";
import { MarkdownView } from "./MarkdownView";
import {
  SectionActions,
  SectionDeleteButton,
  SectionMoveDayButton,
  SectionPinButton,
  SectionTagButton,
  SectionTagLabel,
} from "./SectionActions";
import { SectionEditor, type SectionEditorHandle } from "./SectionEditor";
import { SectionTags } from "./SectionTags";
import { SectionToolbar } from "./SectionToolbar";

import classes from "./SectionRow.module.css";

export type SectionHandlers = {
  change(key: string, value: string): void;
  startEditing(key: string): void;
  blur(key: string, anchor: EditAnchor | null): void;
  exitEditing(key: string): void;
  arrowUpAtFirstLine(key: string): boolean;
  arrowDownAtLastLine(key: string): boolean;
  edit(key: string, pos: number): void;
  toggleTask(key: string, itemStart: number, checked: boolean): void;
  navigateView(key: string, dir: -1 | 1): boolean;
  remove(key: string, viaKeyboard: boolean): void;
  maxLength(key: string): number;
  setTag(key: string, tagId: string | null): void;
  togglePin(key: string): void;
  sendToTomorrow(key: string): void;
  backToToday(key: string): void;
  reloadTags(): Promise<Tag[]>;
  registerTag(name: string): Promise<Tag[]>;
  renameTag(tag: Tag, newName: string): Promise<Tag[]>;
  unregisterTag(id: string): Promise<Tag[]>;
};

export type SectionRefs = {
  boxes: Map<string, HTMLDivElement>;
  views: Map<string, HTMLDivElement>;
  editors: Map<string, SectionEditorHandle>;
};

/**
 * 片付けで無条件に外さないのは、作り直すときは新しい要素の登録が古い要素の片付けより先に来るため
 */
function useRegister<T>(map: Map<string, T>, key: string) {
  let registered: T | undefined;
  // onSettled の返す片付けにしないのは、登録は ref (落ち着く前) で行うので、落ち着く前に消えたときに外せないため
  onCleanup(() => {
    if (registered !== undefined && map.get(key) === registered) map.delete(key);
  });
  return (el: T) => {
    registered = el;
    map.set(key, el);
  };
}

export function SectionRow(props: {
  section: EditableSection;
  index: number;
  editing: boolean;
  readOnly: boolean;
  placeholder: string | undefined;
  tagName: string | undefined;
  tagIcon: TagIcon | undefined;
  pin: PinDay | null;
  shelf: { day: PinDay; head: boolean; place: "middle" | "last"; size: number } | undefined;
  now: number;
  handlers: SectionHandlers;
  refs: SectionRefs;
}) {
  const key = untrack(() => props.section.key);
  const refs = untrack(() => props.refs);
  const h = (): SectionHandlers => props.handlers;
  const label = () => `セクション ${props.index + 1}`;
  const empty = () => props.section.content.trim() === "";
  const [pickingTag, setPickingTag] = createSignal(false);
  let tagButton: HTMLButtonElement | undefined;
  let pinButton: HTMLButtonElement | undefined;
  let moveDayButton: HTMLButtonElement | undefined;
  const canTag = () => !props.readOnly && !empty();
  const showView = () => (props.readOnly || !props.editing) && !empty();

  const registerBox = useRegister(refs.boxes, key);
  const View = () => {
    const register = useRegister(refs.views, key);
    return (
      <MarkdownView
        content={props.section.content}
        aria-label={label()}
        onEdit={props.readOnly ? undefined : (pos) => h().edit(key, pos)}
        onToggleTask={
          props.readOnly
            ? undefined
            : (itemStart, checked) => h().toggleTask(key, itemStart, checked)
        }
        onNavigate={props.readOnly ? undefined : (dir) => h().navigateView(key, dir)}
        ref={register}
      />
    );
  };
  const Editor = () => {
    const register = useRegister(refs.editors, key);
    return (
      <SectionEditor
        aria-label={label()}
        // 名前に入れないのは、フォーカスのたびに読まれるため (#127)
        description="Esc で編集をやめる"
        placeholder={props.placeholder}
        value={props.section.content}
        onChange={(value) => h().change(key, value)}
        onFocus={() => h().startEditing(key)}
        onBlur={(anchor) => h().blur(key, anchor)}
        onArrowUpAtFirstLine={() => h().arrowUpAtFirstLine(key)}
        onArrowDownAtLastLine={() => h().arrowDownAtLastLine(key)}
        onEscape={() => h().exitEditing(key)}
        getMaxLength={() => h().maxLength(key)}
        readOnly={props.readOnly}
        ref={register}
      />
    );
  };

  return (
    // 棚を 1 つの要素で囲まないのは、囲むと棚に出入りするカードが別の親へ移って作り直され、
    // 編集中のエディタとフォーカスが失われるため
    <div
      data-section
      data-shelf={props.shelf?.place}
      data-shelf-day={props.shelf?.day}
      data-shelf-head={props.shelf?.head ? "" : undefined}
      ref={registerBox}
      class={classes.section}
    >
      <Show when={props.shelf?.head && props.shelf}>
        {(shelf) => (
          <div class={classes.shelfHead}>
            <DayTimer now={props.now} day={shelf().day} count={shelf().size} />
          </div>
        )}
      </Show>
      <div class={[classes.card, props.editing && !props.readOnly && classes.editingCard]}>
        <div class={classes.topRow}>
          <LifeLabel expiresAt={props.section.expiresAt} />
          <span class={classes.spacer} />
          <Show when={canTag() && props.pin}>
            {(pin) => (
              <SectionMoveDayButton
                subject={label()}
                pin={pin()}
                onClick={() => {
                  // 押したボタンにフォーカスを残さないのは、逆向きに変わり、続けて押すと戻るため。
                  // マウスで押したときに動かさないのは、フォーカスは編集中のエディタに残っているため (keepEditorFocus)
                  if (moveDayButton !== undefined && document.activeElement === moveDayButton) {
                    pinButton?.focus();
                  }
                  if (pin() === "today") h().sendToTomorrow(key);
                  else h().backToToday(key);
                }}
                ref={(el) => {
                  moveDayButton = el;
                }}
              />
            )}
          </Show>
          <Show when={canTag()}>
            <SectionPinButton
              subject={label()}
              pin={props.pin}
              onClick={() => h().togglePin(key)}
              ref={(el) => {
                pinButton = el;
              }}
            />
          </Show>
          <Show when={props.readOnly && !empty() && props.tagName !== undefined}>
            <SectionTagLabel tag={props.tagName!} icon={props.tagIcon} />
          </Show>
          <Show when={canTag()}>
            <SectionTagButton
              subject={label()}
              tag={props.tagName ?? null}
              icon={props.tagIcon}
              expanded={pickingTag()}
              onClick={() => {
                if (!pickingTag()) {
                  setPickingTag(true);
                  return;
                }
                // フォーカスを移さずに閉じないのは、ボタンは押してもフォーカスを取らないので、ポップオーバーの中に
                // あったフォーカスがポップオーバーと一緒に消え、body に落ちるため。開閉を切り替える (!open) にしないのは、
                // フォーカスを移したときにポップオーバーが「外へ出た」として先に閉じ、切り替えでまた開くため
                tagButton?.focus();
                setPickingTag(false);
              }}
              ref={(el) => {
                tagButton = el;
              }}
            />
          </Show>
          <Show when={!empty()}>
            <SectionActions
              subject={label()}
              onCopy={() => copySectionText(props.section.content)}
            />
          </Show>
          <Show when={!props.readOnly}>
            <SectionDeleteButton
              subject={label()}
              onDelete={(viaKeyboard) => h().remove(key, viaKeyboard)}
            />
          </Show>
          <Show when={pickingTag() && canTag()}>
            <SectionTags
              subject={label()}
              tagId={props.section.tagId}
              handlers={h()}
              onSelect={(tag) => h().setTag(key, tag)}
              onClose={(refocus) => {
                setPickingTag(false);
                if (refocus) tagButton?.focus();
              }}
            />
          </Show>
        </div>
        <Show when={showView()} fallback={<Editor />}>
          <View />
        </Show>
        <Show when={props.editing && !props.readOnly}>
          <SectionToolbar
            subject={label()}
            run={(command) => refs.editors.get(key)?.run(command)}
          />
        </Show>
      </div>
    </div>
  );
}
