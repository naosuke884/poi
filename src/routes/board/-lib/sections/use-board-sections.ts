import { type Accessor, createSignal } from "solid-js";

import { type BoardSection, type EditableSection, newSection, toEditable } from "../data/board";
import type { Tag } from "../data/tags";
import { useBoardAutosave } from "./use-board-autosave";

/** 書いたそばから読める控え (signal は反映 (flush) されるまで前の値を返す) */
export type Latest<T> = { current: T };

/**
 * 板の画面上のセクションと、その唯一の編集入口 update。
 * - sections は描画用の signal。ハンドラや保存処理は常に latestRef (同じ内容で、反映を待たずに最新) を読む
 * - 編集操作はすべて update を通す (状態を更新し、自動保存を予約する。useBoardAutosave)
 * 削除 (useUndoableDelete) やフォーカス (useSectionFocus) はここから latestRef / update を受け取る側。
 * 引数はどれも開いている間は変わらない (変わるときは Board ごと作り直される)
 */
export function useBoardSections(options: {
  initial: BoardSection[];
  initialRevision: string | null;
  userId: string;
  readOnly: boolean;
  /** 取り直した板と一緒に届いた登録済みのタグを渡す先 */
  onTags: (tags: Tag[], requestedAt: number) => void;
  /** 取り直した板に手元の変更を重ねるときに、登録済みとして扱うタグの id */
  registeredAsOf: (tags: Tag[], requestedAt: number) => ReadonlySet<string>;
}): {
  sections: Accessor<EditableSection[]>;
  latestRef: Latest<EditableSection[]>;
  update: (next: EditableSection[]) => void;
  saveState: ReturnType<typeof useBoardAutosave>["saveState"];
} {
  const first = toEditable(options.initial);
  const initial = first.length > 0 ? first : [newSection()];
  const [sections, setSections] = createSignal<EditableSection[]>(initial);
  const latestRef: Latest<EditableSection[]> = { current: initial };

  // 画面の状態を差し替える (自動保存は予約しない: 保存後にサーバの id を戻すときなど)
  const commit = (next: EditableSection[]) => {
    latestRef.current = next;
    setSections(next);
  };

  const { update, saveState } = useBoardAutosave({ ...options, latestRef, commit });

  return { sections, latestRef, update, saveState };
}
