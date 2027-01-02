import { type Accessor, createSignal } from "solid-js";

import { type BoardSection, type EditableSection, newSection, toEditable } from "../data/board";
import type { Tag } from "../data/tags";
import { useBoardAutosave } from "./use-board-autosave";

// 書いたそばから読むのに signal を使わないのは、反映 (flush) されるまで前の値を返すため
export type Latest<T> = { current: T };

// 引数を accessor にしないのは、変わるときは Board ごと作り直されるため
export function useBoardSections(options: {
  initial: BoardSection[];
  initialRevision: string | null;
  userId: string;
  readOnly: boolean;
  onTags: (tags: Tag[], requestedAt: number) => void;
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

  const commit = (next: EditableSection[]) => {
    latestRef.current = next;
    setSections(next);
  };

  const { update, saveState } = useBoardAutosave({ ...options, latestRef, commit });

  return { sections, latestRef, update, saveState };
}
