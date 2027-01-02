import { type Accessor, createSignal, onSettled } from "solid-js";

import type { EditableSection } from "../data/board";
import { type RemovedSection, removeSection as removeSectionAt, restoreSection } from "./board-ops";
import type { Latest } from "./use-board-sections";

export const UNDO_DELETE_MS = 8000;

export type DeleteFocus = {
  viaKeyboard: boolean;
  returnFocus: (() => void) | null;
};

export type DeletedSection = {
  removed: RemovedSection;
  focusUndo: boolean;
};

export function useUndoableDelete(options: {
  latestRef: Latest<EditableSection[]>;
  focus: (key: string, pos: number) => void;
  update: (next: EditableSection[]) => void;
}): {
  deleted: Accessor<DeletedSection | null>;
  closeUndo: () => void;
  holdUndo: (kind: "hover" | "focus", on: boolean) => void;
  removeSection: (key: string, focus: DeleteFocus) => void;
  undoDelete: () => void;
} {
  const { latestRef, focus, update } = options;
  // ハンドラが deleted() を読まないのは、signal は反映 (flush) されるまで前の値を返すため
  const [deleted, setDeletedSignal] = createSignal<DeletedSection | null>(null);
  let deletedNow: DeletedSection | null = null;
  const setDeleted = (next: DeletedSection | null) => {
    deletedNow = next;
    setDeletedSignal(next);
  };
  let undoTimer: ReturnType<typeof setTimeout> | null = null;
  let hold = { hover: false, focus: false };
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
    // ホバー / フォーカスが外れる知らせを待たないのは、消える要素からは blur が届かないことがあるため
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
  const holdUndo = (kind: "hover" | "focus", on: boolean) => {
    hold = { ...hold, [kind]: on };
    if (on) stopTimer();
    else if (deletedNow) startTimer();
  };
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
