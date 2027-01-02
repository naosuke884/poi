import { MEMO_TTL_DAYS } from "@shared/constants";
import { createMemo, createSignal, flush, For, Show, untrack } from "solid-js";

import { Affix } from "@/components/Affix";
import { BottomLeftNotice } from "@/components/BottomLeftNotice";
import { Button } from "@/components/Button";
import { HeaderSlot } from "@/components/HeaderSlot";
import { IconButton } from "@/components/IconButton";
import { PlusIcon } from "@/components/TablerIcon";
import { Tooltip } from "@/components/Tooltip";
import { affixInset } from "@/lib/affix";

import type { BoardSection, EditableSection } from "../../-lib/data/board";
import type { Tag } from "../../-lib/data/tags";
import type { EditAnchor } from "../../-lib/editor/section-editor-view";
import { keepEditorFocus } from "../../-lib/keep-editor-focus";
import { setTaskChecked } from "../../-lib/markdown/markdown-task-toggle";
import { type PinDay, pinDay, pinUntil, shelfFirst, tomorrowPinUntil } from "../../-lib/pin";
import { copySectionText, joinSectionsText } from "../../-lib/section-export";
import { appendSection, changeSection, sectionMaxLength } from "../../-lib/sections/board-ops";
import { useBoardSections } from "../../-lib/sections/use-board-sections";
import { useSectionFocus } from "../../-lib/sections/use-section-focus";
import { useUndoableDelete } from "../../-lib/sections/use-undoable-delete";
import {
  ALL_SECTIONS,
  effectiveTagId,
  filterTabs,
  fitToFilter,
  matchesFilter,
  nearestInFilter,
  neighborInFilter,
  sameTabs,
  tabTags,
  type TagFilter,
  untagBlankSections,
  withTagTab,
} from "../../-lib/tag-filter";
import { BoardTagsContext, useBoardTags } from "../../-lib/use-board-tags";
import { useFocusAcrossMoves } from "../../-lib/use-focus-across-moves";
import { useKeyboardInset } from "../../-lib/use-keyboard-inset";
import { useMinuteClock } from "../../-lib/use-minute-clock";
import { AddSectionButton } from "./header/AddSectionButton";
import { SaveStatusIcon } from "./header/SaveStatusIcon";
import { type SectionHandlers, type SectionRefs, SectionRow } from "./section/SectionRow";
import { TagFilterBar } from "./TagFilterBar";

import classes from "./Board.module.css";

const PLACEHOLDER = [
  "ここに書く…",
  `セクションごとに ${MEMO_TTL_DAYS} 日で消えます`,
  "Markdown が使えます (# 見出し、- 箇条書き)",
  "Tab でインデント、Esc で編集をやめる",
].join("\n");

/**
 * 空行でセクションを分けないのは、空行を続けたいだけのときに勝手に分かれたため
 */
export function Board(props: {
  sections: BoardSection[];
  revision?: string | null;
  tags?: Tag[];
  userId: string;
  readOnly?: boolean;
}) {
  // props を読み直さないのは、板を取り直したときにここでの編集を上書きし、保存や片付けの途中の処理が
  // 作り直した後の別のアカウントの userId を読むため
  const { initial, revision, initialTags, userId, readOnly } = untrack(() => ({
    initial: props.sections,
    revision: props.revision ?? null,
    initialTags: props.tags ?? [],
    userId: props.userId,
    readOnly: props.readOnly ?? false,
  }));

  const tags = useBoardTags({ initial: initialTags, userId, readOnly });
  const isVisible = tags.isShown;

  // ハンドラが sections を読まないのは、反映を待たないと最新にならないため
  const { sections, latestRef, update, saveState } = useBoardSections({
    initial,
    initialRevision: revision,
    userId,
    readOnly,
    onTags: tags.setFetched,
    registeredAsOf: tags.registeredAsOf,
  });

  // 描くたびに決めないのは、書いている最中やタグを付け替えたときにタブが動いたり消えたりするため
  const [tabs, setTabs] = createSignal(
    untrack(() => filterTabs(tags.tags(), latestRef.current, tags.filter())),
  );
  const retab = (next: TagFilter) => {
    const nextTabs = filterTabs(tags.tags(), latestRef.current, next);
    setTabs((prev) => (sameTabs(prev, nextTabs) ? prev : nextTabs));
  };

  // ハンドラが editingKey() を読まないのは、書いた値は反映されるまで読めないため
  const [editingKey, setEditingKeySignal] = createSignal<string | null>(null);
  let editingNow: string | null = null;
  const setEditingKey = (key: string | null) => {
    editingNow = key;
    setEditingKeySignal(key);
  };
  const stopEditing = (key: string) => {
    if (editingNow === key) setEditingKey(null);
  };

  const { editors, views, boxes, focus, focusView, keepAnchor, reveal } = useSectionFocus({
    latestRef,
    setEditingKey,
  });

  const keyboardInset = useKeyboardInset();

  const [now, syncNow] = useMinuteClock();
  const pinOf = (s: EditableSection) => pinDay(s, now());
  const shown = () => shelfFirst(latestRef.current, now());
  const indexOf = (key: string) => shown().findIndex((s) => s.key === key);

  const { deleted, closeUndo, holdUndo, removeSection, undoDelete } = useUndoableDelete({
    latestRef,
    focus,
    update,
  });

  let undoButton: HTMLButtonElement | undefined;

  let filterBar: HTMLDivElement | undefined;

  // 削除や通知を閉じたことの反映を待たずに移さないのは、表示から消える要素にフォーカスを置くため
  const focusSectionNear = (index: number) => {
    const s = nearestInFilter(shown(), index, isVisible);
    if (!s) {
      flush();
      filterBar?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
      return;
    }
    if (s.content.trim() === "" || editingNow === s.key) {
      focus(s.key, s.content.length);
    } else {
      focusView(s.key);
    }
  };
  const remove = (key: string, viaKeyboard: boolean) => {
    const index = indexOf(key);
    const hadFocus = boxes.get(key)?.contains(document.activeElement) ?? false;
    removeSection(key, {
      viaKeyboard,
      returnFocus: hadFocus || viaKeyboard ? () => focusSectionNear(index) : null,
    });
    if (viaKeyboard) {
      flush();
      undoButton?.focus();
    }
  };

  const change = (key: string, value: string) => {
    const next = changeSection(latestRef.current, key, value);
    if (next) update(next);
  };

  // 切り替え用の保存の経路を別に作らず、入力と同じ change に渡す (別の場所で保存されたときの取り込みや
  // 未保存の扱いを入力と揃えるため)
  const toggleTask = (key: string, itemStart: number, checked: boolean) => {
    const s = latestRef.current.find((s) => s.key === key);
    const value = s && setTaskChecked(s.content, itemStart, checked);
    if (value) change(key, value);
  };

  const visibleNeighbor = (key: string, dir: -1 | 1, skip?: (s: EditableSection) => boolean) =>
    neighborInFilter(shown(), key, dir, (s) => isVisible(s) && !skip?.(s));
  const arrowUpAtFirstLine = (key: string) => {
    const prev = visibleNeighbor(key, -1);
    if (!prev) return false;
    focus(prev.key, prev.content.length);
    return true;
  };
  const arrowDownAtLastLine = (key: string) => {
    const next = visibleNeighbor(key, 1);
    if (!next) return false;
    focus(next.key, 0);
    return true;
  };
  const focusViewFrom = (key: string, dir: -1 | 1) => {
    const s = visibleNeighbor(key, dir, (s) => s.content.trim() === "");
    if (!s) return false;
    focusView(s.key);
    return true;
  };
  // CodeMirror の blur 通知 (onBlur) を待たないのは、10ms 遅れて届き、その間フォーカスがどこにも無いため
  const exitEditing = (key: string) => {
    stopEditing(key);
    focusView(key);
  };

  const addSection = () => {
    const cur = latestRef.current;
    const { next, focus: target } = appendSection(cur);
    const fitted = fitToFilter(next ?? cur, new Set([target.key]), tags.filter());
    if (fitted !== cur) update(fitted);
    // カーソルを置くときにスクロールさせないのは、一気に飛ぶとどこに足されたのか分からないため
    focus(target.key, target.offset, "none");
    reveal(target.key);
  };

  const changeFilter = (next: TagFilter) => {
    setEditingKey(null);
    tags.setFilter(next);
    retab(next);
    // 閲覧だけの板を書き換えないのは、保存しようとして、閉じるときに未保存の確認が出るため
    const untagged = readOnly ? latestRef.current : untagBlankSections(latestRef.current);
    if (untagged !== latestRef.current) update(untagged);
    window.scrollTo({ top: 0 });
  };

  const undo = () => {
    const removed = deleted()?.removed.section;
    const hidden = removed !== undefined && !isVisible(removed);
    if (hidden) changeFilter(ALL_SECTIONS);
    undoDelete();
    // 戻す前に決め直さないのは、まだ板に無いタグはタブに出ないため
    if (hidden) retab(ALL_SECTIONS);
  };

  const isBlank = (e: MouseEvent & { currentTarget: HTMLDivElement }) =>
    e.target === e.currentTarget || (e.target as HTMLElement).hasAttribute("data-section");
  const focusEnd = (e: MouseEvent & { currentTarget: HTMLDivElement }) => {
    if (readOnly || !isBlank(e)) return;
    const last = shown().findLast(isVisible);
    if (last) focus(last.key, last.content.length, "top");
    else addSection();
  };
  const keepFocusOnBlank = (e: MouseEvent & { currentTarget: HTMLDivElement }) => {
    if (isBlank(e)) e.preventDefault();
  };

  const onBlur = (key: string, anchor: EditAnchor | null) => {
    if (!document.hasFocus()) return;
    const leaving = editingNow === key;
    stopEditing(key);
    if (leaving && anchor) keepAnchor(key, anchor);
  };

  // 分ごとの now のまま棚を決めないのは、0 時の直後に今日やるにしたメモが、前の日の now から見て明日の棚に出るため
  const setPin = (key: string, pinnedUntil: string | null) => {
    syncNow();
    update(latestRef.current.map((s) => (s.key === key ? { ...s, pinnedUntil } : s)));
  };

  const handlers: SectionHandlers = {
    change,
    startEditing: setEditingKey,
    blur: onBlur,
    exitEditing,
    arrowUpAtFirstLine,
    arrowDownAtLastLine,
    edit: (key, pos) => focus(key, pos, "top"),
    toggleTask,
    navigateView: focusViewFrom,
    remove,
    maxLength: (key) => sectionMaxLength(latestRef.current, key),
    setTag: (key, tagId) => {
      const index = indexOf(key);
      const hadFocus = boxes.get(key)?.contains(document.activeElement) ?? false;
      update(latestRef.current.map((s) => (s.key === key ? { ...s, tagId } : s)));
      // 登録の返事を待つ間に消したセクションのタグを足さないのは、メモの無いタブが出るため
      if (tagId !== null && index >= 0) setTabs((prev) => withTagTab(prev, tagId));
      // フォーカスが外にあるときに動かさないのは、登録の返事を待つ間に別のセクションを書き始めていることがあるため
      if (hadFocus && !isVisible({ tagId })) focusSectionNear(index);
    },
    togglePin: (key) => {
      // 外れる時刻を now から決めないのは、now は最大 1 分遅れ、0 時の直後だともう過ぎた 0 時になるため
      const until =
        pinOf(latestRef.current.find((s) => s.key === key)!) === null ? pinUntil(Date.now()) : null;
      setPin(key, until);
    },
    sendToTomorrow: (key) => setPin(key, tomorrowPinUntil(Date.now())),
    // togglePin を使わないのは、明日の棚では外すため
    backToToday: (key) => setPin(key, pinUntil(Date.now())),
    reloadTags: tags.reload,
    registerTag: tags.register,
    renameTag: tags.rename,
    unregisterTag: tags.unregister,
  };
  const refs: SectionRefs = { boxes, views, editors };
  // 描いた時点の内容を読まないのは、打ってすぐ押したときに最後の入力が抜けるため
  const copyShown = () =>
    copySectionText(
      joinSectionsText(
        shown()
          .filter(isVisible)
          .map((s) => s.content),
      ),
    );
  // 読み上げの名前の番号 (「セクション 3」) を板全体の位置で数えないのは、絞り込んでいるときに 2 つしか出ていないのに
  // 「セクション 9」になるため
  const visible = createMemo(() =>
    shelfFirst(
      sections().filter((s) => matchesFilter(s, tags.filter(), tags.byId())),
      now(),
    ),
  );
  const shelfSizes = createMemo(() => {
    const days = visible().map(pinOf);
    return {
      today: days.filter((d) => d === "today").length,
      tomorrow: days.filter((d) => d === "tomorrow").length,
    };
  });
  const shelfOf = (i: number) => {
    const { today, tomorrow } = shelfSizes();
    const [day, first, end]: [PinDay, number, number] =
      i < today ? ["today", 0, today] : ["tomorrow", today, today + tomorrow];
    if (i >= end) return undefined;
    return {
      day,
      head: i === first,
      place: i === end - 1 ? "last" : "middle",
      size: end - first,
    } as const;
  };
  // 並びを配列で比べないのは、入力のたびに作り直される visible() で毎回「変わった」ことになるため
  const keepFocus = useFocusAcrossMoves(() =>
    visible()
      .map((s) => s.key)
      .join("\n"),
  );
  const tagOf = (s: EditableSection) => {
    const id = effectiveTagId(s.tagId, tags.byId());
    return id === null ? undefined : tags.byId().get(id);
  };
  const tabTagList = createMemo(() => tabTags(tags.tags(), tabs().tagIds));
  const canCopyShown = () => visible().some((s) => s.content.trim() !== "");
  const emptyLabel = () => {
    const filter = tags.filter();
    return filter.kind === "tag" ? `「${tags.byId().get(filter.tagId)?.name}」` : "タグなし";
  };
  return (
    <BoardTagsContext value={tags.tags}>
      <div class={classes.board} data-filter-bar={tags.tags().length > 0 ? "" : undefined}>
        <HeaderSlot>
          <Show when={!readOnly}>
            <AddSectionButton onClick={addSection} />
          </Show>
          <SaveStatusIcon state={saveState()} />
        </HeaderSlot>

        <Show when={tags.tags().length > 0}>
          <TagFilterBar
            ref={(el) => {
              filterBar = el;
            }}
            tags={tabTagList()}
            untagged={tabs().untagged}
            filter={tags.filter()}
            onChange={changeFilter}
            onCopy={copyShown}
            canCopy={canCopyShown()}
          />
        </Show>
        {/* キーボードの操作を付けないのは、キーボードでは各セクションに Tab で入れるため */}
        {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
        <div
          class={classes.timeline}
          data-writable={readOnly ? undefined : ""}
          onClick={focusEnd}
          onMouseDown={keepFocusOnBlank}
          onFocusIn={keepFocus.onFocusIn}
          onFocusOut={keepFocus.onFocusOut}
        >
          {/* 参照で対応させないのは、入力のたびに板は新しい配列になり、行とエディタが作り直されるため (issue #114) */}
          <For each={visible()} keyed={(s) => s.key}>
            {(s, i) => (
              <SectionRow
                section={s()}
                index={i()}
                editing={s().key === editingKey()}
                readOnly={readOnly}
                placeholder={sections().length === 1 ? PLACEHOLDER : undefined}
                tagName={tagOf(s())?.name}
                tagIcon={tagOf(s())?.icon}
                pin={pinOf(s())}
                shelf={shelfOf(i())}
                now={now()}
                handlers={handlers}
                refs={refs}
              />
            )}
          </For>
          <Show when={visible().length === 0}>
            <p class={classes.empty}>{emptyLabel()}のメモはまだありません。</p>
          </Show>
        </div>

        <div class={classes.endSpacer} />

        <Show when={!readOnly}>
          <Affix
            class={classes.fab}
            style={{
              bottom: `calc(16px + env(safe-area-inset-bottom) + ${keyboardInset()}px)`,
              "inset-inline-end": affixInset("right"),
            }}
          >
            <Tooltip label="セクションを追加" withArrow>
              {(trigger) => (
                <IconButton
                  {...trigger}
                  size="xl"
                  round
                  class={classes.fabButton}
                  aria-label="セクションを追加"
                  onMouseDown={keepEditorFocus}
                  onClick={addSection}
                >
                  <PlusIcon size={22} />
                </IconButton>
              )}
            </Tooltip>
          </Affix>
        </Show>

        <Show when={deleted()}>
          <BottomLeftNotice
            title="セクションを削除しました"
            onClose={closeUndo}
            onMouseEnter={() => holdUndo("hover", true)}
            onMouseLeave={() => holdUndo("hover", false)}
            onFocusIn={() => holdUndo("focus", true)}
            onFocusOut={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                holdUndo("focus", false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") closeUndo();
            }}
          >
            <Button
              ref={(el) => {
                undoButton = el;
              }}
              size="xs"
              variant="default"
              class={classes.undo}
              onClick={undo}
            >
              元に戻す
            </Button>
          </BottomLeftNotice>
        </Show>
      </div>
    </BoardTagsContext>
  );
}
