import { BOARD_MAX_LENGTH, SECTION_SEPARATOR } from "@shared/constants";

import { type EditableSection, newSection } from "../data/board";

export type FocusTarget = { key: string; offset: number };

export type RemovedSection = { section: EditableSection; index: number };

const nonEmpty = (sections: EditableSection[]) => (sections.length > 0 ? sections : [newSection()]);

export function sectionMaxLength(sections: EditableSection[], key: string): number {
  let othersLength = 0;
  let others = 0;
  for (const s of sections) {
    if (s.key === key || s.content === "") continue;
    othersLength += s.content.length;
    others++;
  }
  return BOARD_MAX_LENGTH - othersLength - others * SECTION_SEPARATOR.length;
}

// 空行でセクションを分けないのは、セクションは追加ボタンで増やすため
export function changeSection(
  cur: EditableSection[],
  key: string,
  value: string,
): EditableSection[] | null {
  if (!cur.some((s) => s.key === key)) return null;
  return cur.map((s) => (s.key === key ? { ...s, content: value } : s));
}

// 空白だけの末尾のセクションを使い回さないのは、保存されて期限を持っているため
export function appendSection(cur: EditableSection[]): {
  next: EditableSection[] | null;
  focus: FocusTarget;
} {
  const last = cur.at(-1);
  if (last && last.content === "") return { next: null, focus: { key: last.key, offset: 0 } };
  const s = newSection();
  return { next: [...cur, s], focus: { key: s.key, offset: 0 } };
}

export function removeSection(
  cur: EditableSection[],
  key: string,
): { next: EditableSection[]; removed: RemovedSection } | null {
  const index = cur.findIndex((s) => s.key === key);
  const section = cur[index];
  if (!section) return null;
  return {
    next: nonEmpty(cur.filter((s) => s.key !== key)),
    removed: { section, index },
  };
}

export function restoreSection(
  cur: EditableSection[],
  { section, index }: RemovedSection,
): EditableSection[] {
  const base = cur.length === 1 && cur[0]!.id === null && cur[0]!.content === "" ? [] : cur;
  return base.toSpliced(Math.min(index, base.length), 0, section);
}
