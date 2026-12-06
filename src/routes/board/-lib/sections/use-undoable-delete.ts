import { type Accessor, createSignal, onSettled } from "solid-js";

import type { EditableSection } from "../data/board";
import { type RemovedSection, removeSection as removeSectionAt, restoreSection } from "./board-ops";
import type { Latest } from "./use-board-sections";

// セクションを削除したあと「元に戻す」を出しておく時間 (通知にホバーかフォーカスがある間は数えない)
export const UNDO_DELETE_MS = 8000;

/** 削除の後のフォーカスの扱い (削除ボタンを押した側が決める) */
export type DeleteFocus = {
  /**
   * キーボード (や支援技術) で削除ボタンを押した (click の detail が 0)。
   * 「元に戻す」は DOM の末尾 (Affix) にあって Tab では届かないので、そこへフォーカスを移す
   */
  viaKeyboard: boolean;
  /**
   * 消した場所の前後 (隣のセクション) へフォーカスを移す。消したものの中にフォーカスがあった
   * (そのままだと body に落ちる) ときだけ渡す。キーボードで消したときは「元に戻す」の通知を
   * 閉じたときに、それ以外は削除の直後に呼ぶ
   */
  returnFocus: (() => void) | null;
};

/** 消したセクションと、「元に戻す」の通知の扱い */
export type DeletedSection = {
  removed: RemovedSection;
  /** 「元に戻す」にフォーカスを移す (キーボードで削除した) */
  focusUndo: boolean;
};

/**
 * セクションの削除と「元に戻す」。
 * 削除は即時に反映し (1 秒後に自動保存される)、しばらく「元に戻す」を出す (確認ダイアログの代わり)。
 * 戻すときは元の位置に差し込む。保存が済んだ後なら id は無効になっているが、サーバは未知の id を
 * 新しいセクションとして保存するので内容は戻る (期限だけ新しくなる)。
 * 通知にホバーかフォーカスがある間は消えるまでの時間を止め、離れたら数え直す (holdUndo。#112)。
 * deleted / closeUndo / undoDelete / holdUndo は「元に戻す」の通知 (Board の JSX) が使う
 */
export function useUndoableDelete(options: {
  latestRef: Latest<EditableSection[]>;
  /** 戻したセクションにカーソルを置く (板に書いた後に呼ぶ。useSectionFocus の focus) */
  focus: (key: string, pos: number) => void;
  /** 編集操作の入口 (状態を更新し、自動保存を予約する。useBoardAutosave) */
  update: (next: EditableSection[]) => void;
}): {
  deleted: Accessor<DeletedSection | null>;
  closeUndo: () => void;
  holdUndo: (kind: "hover" | "focus", on: boolean) => void;
  removeSection: (key: string, focus: DeleteFocus) => void;
  undoDelete: () => void;
} {
  const { latestRef, focus, update } = options;
  // 描画用の signal と、書いたそばから読める控え (ハンドラはこちらを読む)
  const [deleted, setDeletedSignal] = createSignal<DeletedSection | null>(null);
  let deletedNow: DeletedSection | null = null;
  const setDeleted = (next: DeletedSection | null) => {
    deletedNow = next;
    setDeletedSignal(next);
  };
  let undoTimer: ReturnType<typeof setTimeout> | null = null;
  // 通知にホバー / フォーカスがあるか (どちらかがあれば時間を止める)
  let hold = { hover: false, focus: false };
  // 「元に戻す」にフォーカスを移したとき、通知を閉じたら戻る先
  let returnFocus: (() => void) | null = null;
  const stopTimer = () => {
    if (undoTimer !== null) clearTimeout(undoTimer);
    undoTimer = null;
  };
  const startTimer = () => {
    stopTimer();
    if (hold.hover || hold.focus) return;
    undoTimer = setTimeout(() => {
      undoTimer = null;
      returnFocus = null;
      setDeleted(null);
    }, UNDO_DELETE_MS);
  };
  const cancelUndo = () => {
    stopTimer();
    // 通知ごと消えるので、ホバー / フォーカスも無くなる (消える要素からは blur が届かないことがある)
    hold = { hover: false, focus: false };
    returnFocus = null;
    setDeleted(null);
  };
  onSettled(() => stopTimer);
  const removeSection = (key: string, deleteFocus: DeleteFocus) => {
    const r = removeSectionAt(latestRef.current, key);
    if (!r) return;
    update(r.next);
    setDeleted({ removed: r.removed, focusUndo: deleteFocus.viaKeyboard });
    returnFocus = deleteFocus.viaKeyboard ? deleteFocus.returnFocus : null;
    if (!deleteFocus.viaKeyboard) deleteFocus.returnFocus?.();
    startTimer();
  };
  // 通知へのホバー / フォーカスの出入り。どちらも無くなったら、また UNDO_DELETE_MS 数える
  const holdUndo = (kind: "hover" | "focus", on: boolean) => {
    hold = { ...hold, [kind]: on };
    if (on) stopTimer();
    else if (deletedNow) startTimer();
  };
  // × (や Esc) で閉じる。通知の中にフォーカスがあったなら、削除した場所の前後へ戻す
  // (そのままだと通知と一緒に消えて body に落ちる)
  const closeUndo = () => {
    const back = hold.focus ? returnFocus : null;
    cancelUndo();
    back?.();
  };
  const undoDelete = () => {
    const current = deletedNow;
    if (!current) return;
    cancelUndo();
    const { section } = current.removed;
    update(restoreSection(latestRef.current, current.removed));
    focus(section.key, section.content.length);
  };

  return { deleted, closeUndo, holdUndo, removeSection, undoDelete };
}
