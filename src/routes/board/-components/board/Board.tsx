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

// セクションが 1 つだけのときのエディタのプレースホルダ (書き方の案内)
const PLACEHOLDER = [
  "ここに書く…",
  `セクションごとに ${MEMO_TTL_DAYS} 日で消えます`,
  "Markdown が使えます (# 見出し、- 箇条書き)",
  "Tab でインデント、Esc で編集をやめる",
].join("\n");

/**
 * 板。セクション (= 1 つの memo、30 日で消える) を 1 枚ずつカードにして縦に並べる。
 * 編集中 (フォーカスのある) セクションだけエディタ (SectionEditor = CodeMirror。Markdown ソースのまま、
 * 見出し・記号・URL を装飾して表示する) で、それ以外は Markdown をレンダリングして表示する (MarkdownView。
 * クリックするとその場所にカーソルを置いてエディタに戻る)。内容はそのまま Markdown テキストとして保存する
 * - セクションは「セクションを追加」(PC 幅ではヘッダー、狭い画面では右下のボタン) で増やす。空行はいくつ続けても
 *   同じセクションの中に残る (入力で分ける仕組みは無くした: 空行を続けたいだけのときに勝手に分かれたため)。
 *   ↑↓ で隣のセクションへ移る (Notion のブロック風)。
 *   Tab / Shift+Tab はインデント操作、Esc で編集をやめる (Markdown 表示に戻り、そこにフォーカスが移る。
 *   その状態の ↑↓ で隣のセクションの表示へ移り、Enter で編集に戻る)。
 *   境界の判定はエディタが行い (SectionEditor のコールバック)、ここでは何をするかだけ決める。
 * - 各セクションが自分の id を持つので、保存はそのまま PUT /api/board に送るだけ (id が期限を引き継ぐ)。
 *   空のセクションは送らない (画面には残る)
 * - 入力停止から 1 秒後に丸ごと保存する (自動保存。useBoardAutosave)。保存状態はヘッダーのアイコン
 *   (SaveStatusIcon) に出す
 * - カードの上の行のピンで、メモを今日の 0 時まで板の先頭の棚に集められる (外れたら元の位置に戻る)。
 *   棚に移すのは見た目の順だけで、保存する並び (position) は変えない。↑↓・削除後のフォーカス・「セクション N」・
 *   まとめてコピーなど、並びを使うものは棚を含む見た目の順 (shown) で数える
 * - カードの上の行のボタンでセクションをコピー (Markdown テキスト) できる。
 *   絞り込みのバーの右端のボタンで、出ているセクションをまとめてコピーできる
 * revision は sections の時点の板の版 (保存時に送る。別の場所で保存されていたら取り込んでから保存し直す)。
 * userId は保存成功時にオフライン閲覧用キャッシュを更新するためのキー。
 * tags は登録済みのタグ (開いた時点のもの。その後の登録・名前の変更・削除は useBoardTags が持ち、板を取り直したときにも更新する)。
 * readOnly はオフラインでキャッシュから表示しているとき (入力不可・保存しない)。
 * どの props も開いたときに一度だけ読む (板を取り直しても、ここでの編集を上書きしない。
 * userId / readOnly が変わるときは BoardView が作り直す)
 */
export function Board(props: {
  sections: BoardSection[];
  revision?: string | null;
  tags?: Tag[];
  userId: string;
  readOnly?: boolean;
}) {
  // 開いたときの値。後から props が変わっても読み直さない: 保存や片付けの途中の処理が、作り直した後の
  // 別のアカウントの userId を読まないように
  const { initial, revision, initialTags, userId, readOnly } = untrack(() => ({
    initial: props.sections,
    revision: props.revision ?? null,
    initialTags: props.tags ?? [],
    userId: props.userId,
    readOnly: props.readOnly ?? false,
  }));

  // 登録済みのタグと、タグでの絞り込み
  const tags = useBoardTags({ initial: initialTags, userId, readOnly });
  const isVisible = tags.isShown;

  // 画面上のセクションと編集の入口 (update = 状態の更新 + 自動保存の予約)。
  // sections は描画用で、ハンドラは常に latestRef (同じ内容で、反映を待たずに最新) を読む
  const { sections, latestRef, update, saveState } = useBoardSections({
    initial,
    initialRevision: revision,
    userId,
    readOnly,
    // 取り直したときに届く登録済みのタグ (別の端末での登録・名前の変更・削除) も反映する
    onTags: tags.setFetched,
    registeredAsOf: tags.registeredAsOf,
  });

  // 絞り込みのバーに出すタブとその並び。開いたときとタブを押したときにだけ決め直す
  // (タグを付けたときは、そのタグのタブを足すだけ。withTagTab)。
  // 描くたびに決めないのは、書いている最中やタグを付け替えたときにタブが動いたり消えたりするため
  const [tabs, setTabs] = createSignal(
    untrack(() => filterTabs(tags.tags(), latestRef.current, tags.filter())),
  );
  const retab = (next: TagFilter) => {
    const nextTabs = filterTabs(tags.tags(), latestRef.current, next);
    setTabs((prev) => (sameTabs(prev, nextTabs) ? prev : nextTabs));
  };

  // 編集中 (エディタで表示する) セクション。それ以外は Markdown 表示。null はどれも編集していない。
  // 開いた直後はどれも編集していない (全部 Markdown 表示。タップ / クリックでエディタに切り替わる)。
  // ハンドラは書いたそばから読める控え (editingNow) を読む
  const [editingKey, setEditingKeySignal] = createSignal<string | null>(null);
  let editingNow: string | null = null;
  const setEditingKey = (key: string | null) => {
    editingNow = key;
    setEditingKeySignal(key);
  };
  /** key を編集しているときだけ、編集をやめる (別のセクションへ移った後なら何もしない) */
  const stopEditing = (key: string) => {
    if (editingNow === key) setEditingKey(null);
  };

  const { editors, views, boxes, focus, focusView, keepAnchor, reveal } = useSectionFocus({
    latestRef,
    setEditingKey,
  });

  // 右下固定の追加ボタンがソフトキーボードの裏に隠れないよう、キーボード分だけ持ち上げる
  const keyboardInset = useKeyboardInset();

  // 今の時刻 (分ごと)。板を開いたまま 0 時を過ぎたら、今日の棚のピンが外れてカードが元の位置に戻り、
  // 明日の棚のカードは今日の棚に移る
  const [now, syncNow] = useMinuteClock();
  const pinOf = (s: EditableSection) => pinDay(s, now());
  /** 見た目の順 (棚を先頭に) の、今のセクション。ハンドラはこの順で前後を決める */
  const shown = () => shelfFirst(latestRef.current, now());
  /** 見た目の順の中での位置 */
  const indexOf = (key: string) => shown().findIndex((s) => s.key === key);

  const { deleted, closeUndo, holdUndo, removeSection, undoDelete } = useUndoableDelete({
    latestRef,
    focus,
    update,
  });

  // キーボードで削除したら「元に戻す」へフォーカスを移す (DOM の末尾の通知には Tab で届かないので。#112)。
  // 通知 (Affix) は body へのポータルで、削除を反映すればボタンが現れている
  let undoButton: HTMLButtonElement | undefined;

  // 絞り込みのバー。フォーカスの行き先のセクションが無くなったときは、選んでいる絞り込みのボタンへ移す
  let filterBar: HTMLDivElement | undefined;

  // 削除した場所 (index) の前後のセクションへフォーカスを移す (#112)。後ろが無ければ前へ。
  // 空のセクション (常にエディタ) と編集中のものはエディタへ、それ以外は Markdown 表示へ (Esc で抜けたときと同じ)。
  // どちらも削除や通知を閉じたことを反映してから移す (表示から消える要素にフォーカスを置かないように)
  const focusSectionNear = (index: number) => {
    // 絞り込みで画面に出ていないセクションは飛ばす
    const s = nearestInFilter(shown(), index, isVisible);
    // 絞り込みに当てはまるセクションがもう無い: 選んでいる絞り込みのボタンへ (body に落とさない)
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
  // 削除ボタン。フォーカスがそのセクションの中 (削除ボタン自身や編集中のエディタ) にあったときだけ前後へ移す。
  // 別のセクションを編集しながらマウスで押したときは、そのエディタにフォーカスを残す (keepEditorFocus)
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

  // 入力 (配列の変換は board-ops)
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

  /** 画面に出ている、dir の向きで隣のセクション (絞り込みで隠れているものと、skip に当てはまるものは飛ばす) */
  const visibleNeighbor = (key: string, dir: -1 | 1, skip?: (s: EditableSection) => boolean) =>
    neighborInFilter(shown(), key, dir, (s) => isVisible(s) && !skip?.(s));
  // 隣のセクションへの移動。境界にいるかの判定 (選択なし・IME 変換中でない・表示上の最初 / 最後の行) は
  // SectionEditor が行い、ここは隣が無ければ false を返して通常の動きに任せる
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
  // Esc でフォーカスしたセクション表示 (MarkdownView) からの ↑↓: 隣のセクションの表示へフォーカスを移す
  // (PC のキーボード操作。Enter で編集に戻れる)。空のセクションは表示要素が無いので飛ばす
  const focusViewFrom = (key: string, dir: -1 | 1) => {
    const s = visibleNeighbor(key, dir, (s) => s.content.trim() === "");
    if (!s) return false;
    focusView(s.key);
    return true;
  };
  // Esc: エディタを Markdown 表示に戻し、その表示へフォーカスを移す。
  // CodeMirror の blur 通知 (onBlur) は 10ms 遅れて届くので、それを待たずにここで切り替える
  // (待つ間、フォーカスがどこにも無い)
  const exitEditing = (key: string) => {
    stopEditing(key);
    focusView(key);
  };

  // 「セクションを追加」ボタン (PC 幅ではヘッダー、狭い画面では右下固定):
  // 空のセクションを末尾に足してカーソルを置く。
  // 末尾が既に空ならそれを使う (空のセクションは保存されないので、増やしても意味がない。appendSection)
  const addSection = () => {
    const cur = latestRef.current;
    const { next, focus: target } = appendSection(cur);
    // 絞り込んでいる間に作った書く場所は、その絞り込みに当てはまるタグにする (作ったそばから消えないように)
    const fitted = fitToFilter(next ?? cur, new Set([target.key]), tags.filter());
    if (fitted !== cur) update(fitted);
    // そこへは滑らかに動かす (一気に飛ぶと、どこに足されたのか分からない)。カーソルを置くときのスクロールはさせない
    focus(target.key, target.offset, "none");
    // 書く場所のカード全体 (書式のツールバーまで) を、ヘッダーの下・追加ボタンの上に見せる (見切れないように)
    reveal(target.key);
  };

  // 絞り込みを変えたら編集をやめる (編集中のセクションが画面から消えることがある)
  const changeFilter = (next: TagFilter) => {
    setEditingKey(null);
    tags.setFilter(next);
    retab(next);
    // 閲覧だけの板 (オフライン) は書き換えない (保存しようとして、閉じるときに未保存の確認が出てしまう)
    const untagged = readOnly ? latestRef.current : untagBlankSections(latestRef.current);
    if (untagged !== latestRef.current) update(untagged);
    // 見ていた高さは別の並びのものなので、先頭から見せる
    window.scrollTo({ top: 0 });
  };

  // 「元に戻す」。消した後に絞り込みを変えていて、戻すセクションが今の絞り込みに当てはまらなければ
  // 「すべて」に戻してから戻す (隠れた場所に戻ると、何も起きなかったように見える)
  const undo = () => {
    const removed = deleted()?.removed.section;
    const hidden = removed !== undefined && !isVisible(removed);
    if (hidden) changeFilter(ALL_SECTIONS);
    undoDelete();
    // 戻したセクションのタグもタブに出す (戻す前に決め直すと、まだ板に無いので出ない)
    if (hidden) retab(ALL_SECTIONS);
  };

  // 最後のセクションより下の空き領域 (やセクションの外枠の余白) をクリックしたら末尾にカーソルを置く
  // (画面全体が書ける場所に見えるように)。
  // mousedown を止めて、編集中のエディタがクリックの途中で blur (→ Markdown 表示) しないようにする
  const isBlank = (e: MouseEvent & { currentTarget: HTMLDivElement }) =>
    e.target === e.currentTarget || (e.target as HTMLElement).hasAttribute("data-section");
  const focusEnd = (e: MouseEvent & { currentTarget: HTMLDivElement }) => {
    if (readOnly || !isBlank(e)) return;
    const last = shown().findLast(isVisible);
    // 末尾へ飛ぶ操作なので、セクションをタップして編集に移るときと同じ置き方にする。
    // 絞り込みに当てはまるセクションが無ければ、書く場所を作る
    if (last) focus(last.key, last.content.length, "top");
    else addSection();
  };
  const keepFocusOnBlank = (e: MouseEvent & { currentTarget: HTMLDivElement }) => {
    if (isBlank(e)) e.preventDefault();
  };

  // フォーカスが外れたら Markdown 表示に戻す。ただしウィンドウ自体がフォーカスを失った場合
  // (タブ切り替えなど) は編集中のまま (戻ってきたときにカーソル位置を保つ)。
  // 別のセクションへ移るときは、移った先が先に editingKey になっているので何もしない
  const onBlur = (key: string, anchor: EditAnchor | null) => {
    if (!document.hasFocus()) return;
    // ここで本当に編集をやめる (別のセクションへ移ったのでも、Esc で既にやめたのでもない) ときだけ、
    // 表示に戻してからスクロールを合わせる (#45)
    const leaving = editingNow === key;
    stopEditing(key);
    if (leaving && anchor) keepAnchor(key, anchor);
  };

  // 外れる時刻は押した今 (Date.now()) から決めるので、どの棚に出すかも今の時刻で決め直す。分ごとの now のままだと、
  // 0 時の直後に今日やるにしたメモが、まだ前の日の now から見て明日の棚に出る
  const setPin = (key: string, pinnedUntil: string | null) => {
    syncNow();
    update(latestRef.current.map((s) => (s.key === key ? { ...s, pinnedUntil } : s)));
  };

  // 各セクション (SectionRow) への操作
  const handlers: SectionHandlers = {
    change,
    startEditing: setEditingKey,
    blur: onBlur,
    exitEditing,
    arrowUpAtFirstLine,
    arrowDownAtLastLine,
    // 編集に移るときは、その場所を画面の上のほうに出す (下のほうをタップしたとき、
    // キーボードの上に書く場所が残らないため)
    edit: (key, pos) => focus(key, pos, "top"),
    toggleTask,
    navigateView: focusViewFrom,
    remove,
    // 各セクションに書ける文字数。他のセクションへの入力で変わるので、エディタが入力のたびに最新の値を聞く
    maxLength: (key) => sectionMaxLength(latestRef.current, key),
    setTag: (key, tagId) => {
      const index = indexOf(key);
      const hadFocus = boxes.get(key)?.contains(document.activeElement) ?? false;
      update(latestRef.current.map((s) => (s.key === key ? { ...s, tagId } : s)));
      // 登録の返事を待つ間に消したセクションのタグは足さない (メモの無いタブが出る)
      if (tagId !== null && index >= 0) setTabs((prev) => withTagTab(prev, tagId));
      // 絞り込みに当てはまらなくなったセクションは画面から消える。中にあったフォーカス (タグのボタンや
      // ポップオーバー) が body に落ちないよう、消した後と同じく前後のセクションへ移す。
      // フォーカスが外にあれば動かさない (登録の返事を待つ間に、別のセクションを書き始めていることがある)
      if (hadFocus && !isVisible({ tagId })) focusSectionNear(index);
    },
    // 押した端末の次の 0 時まで留める (明日の棚にあれば外す)。カードは棚と板の間を移るが、フォーカスとエディタは
    // 残る (useFocusAcrossMoves)
    togglePin: (key) => {
      // 外すかは見えている状態 (now) で決め、外れる時刻は押した今から決める (now は最大 1 分遅れ、0 時の直後だと
      // もう過ぎた 0 時になる)
      const until =
        pinOf(latestRef.current.find((s) => s.key === key)!) === null ? pinUntil(Date.now()) : null;
      setPin(key, until);
    },
    // 次の次の 0 時まで留める。次の 0 時を過ぎると今日の棚に移る
    sendToTomorrow: (key) => setPin(key, tomorrowPinUntil(Date.now())),
    // 次の 0 時まで留める (今日やるピンと同じ)。togglePin は明日の棚では外すので使わない
    backToToday: (key) => setPin(key, pinUntil(Date.now())),
    reloadTags: tags.reload,
    registerTag: tags.register,
    renameTag: tags.rename,
    unregisterTag: tags.unregister,
  };
  const refs: SectionRefs = { boxes, views, editors };
  // 絞り込みのバーの「まとめてコピー」: いま出ているセクションを板の並びのまま 1 つのテキストにする。
  // 描いた時点の内容でなく押した時点の内容を読む (打ってすぐ押したときに、最後の入力が抜けないように)
  const copyShown = () =>
    copySectionText(
      joinSectionsText(
        shown()
          .filter(isVisible)
          .map((s) => s.content),
      ),
    );
  // 絞り込みに当てはまる (画面に出す) セクションを見た目の順 (棚を先頭) に。読み上げの名前の番号 (「セクション 3」) も
  // この中での順番にする (絞り込んでいるときに板全体の位置で数えると、2 つしか出ていないのに「セクション 9」になる)
  const visible = createMemo(() =>
    shelfFirst(
      sections().filter((s) => matchesFilter(s, tags.filter(), tags.byId())),
      now(),
    ),
  );
  /** 今日の棚と明日の棚に出すカードの数 (絞り込みに当てはまる、留めているもの)。0 ならその棚ごと出さない */
  const shelfSizes = createMemo(() => {
    const days = visible().map(pinOf);
    return {
      today: days.filter((d) => d === "today").length,
      tomorrow: days.filter((d) => d === "tomorrow").length,
    };
  });
  /** 見た目の順の i 枚目が、どの棚のどこにあるか (棚の外なら undefined) */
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
  // 並びは key を繋いだ文字列で比べる (配列だと、入力のたびに作り直される visible() で毎回「変わった」ことになる)
  const keepFocus = useFocusAcrossMoves(() =>
    visible()
      .map((s) => s.key)
      .join("\n"),
  );
  /** 画面に出すタグ (付いていないか、登録に無い id なら undefined) */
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
        {/* ヘッダーに出す板の操作 (板を表示している間だけ)。追加ボタンは編集できるときだけ */}
        <HeaderSlot>
          <Show when={!readOnly}>
            <AddSectionButton onClick={addSection} />
          </Show>
          <SaveStatusIcon state={saveState()} />
        </HeaderSlot>

        {/* タグでの絞り込み。タグが 1 つも無ければ出さない (タグを使わない人の板は今までどおり) */}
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
        {/* 空きのクリックはマウス / タッチ向けの近道 (キーボードでは各セクションに Tab で入れる) */}
        {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
        <div
          class={classes.timeline}
          data-writable={readOnly ? undefined : ""}
          onClick={focusEnd}
          onMouseDown={keepFocusOnBlank}
          onFocusIn={keepFocus.onFocusIn}
          onFocusOut={keepFocus.onFocusOut}
        >
          {/* key で対応させる: 入力のたびに板は新しい配列になるが、行 (とエディタ) は作り直さない (issue #114) */}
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
          {/* 絞り込みに当てはまるセクションが無いとき (書く場所は「セクションを追加」で作れる) */}
          <Show when={visible().length === 0}>
            <p class={classes.empty}>{emptyLabel()}のメモはまだありません。</p>
          </Show>
        </div>

        {/* 右下固定の追加ボタンの下に本文が隠れないよう、スクロールの終端に余白を足しておく */}
        <div class={classes.endSpacer} />

        {/* セクションを追加 (右下固定。狭い画面のみ: PC 幅 (sm 以上) ではヘッダーの AddSectionButton)。
          固定表示なので、板が長くてもスクロールせずに押せる */}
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

        {/* 削除の取り消し (左下角。PwaUpdateBanner はこの上、右下は追加ボタン)。
          ホバーかフォーカスがある間は消えるまでの時間を止める (読んでいる途中や押す直前に消えないように)。
          Esc でも閉じられる (キーボードで「元に戻す」に移ってきたときの戻り道。フォーカスは削除した場所の前後へ) */}
        <Show when={deleted()}>
          <BottomLeftNotice
            title="セクションを削除しました"
            onClose={closeUndo}
            onMouseEnter={() => holdUndo("hover", true)}
            onMouseLeave={() => holdUndo("hover", false)}
            onFocusIn={() => holdUndo("focus", true)}
            onFocusOut={(e) => {
              // 通知の中でのフォーカスの移動 (「元に戻す」→ ×) は離れたことにしない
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
