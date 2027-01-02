import { BOARD_MAX_LENGTH, BOARD_MAX_SECTIONS, boardLength } from "@shared/constants";
import type { InferResponseType } from "hono/client";

import type { api } from "@/lib/api";

export type BoardSection = InferResponseType<typeof api.board.$get, 200>["sections"][number];

export type DraftSection = {
  id: string | null;
  content: string;
  tagId: string | null;
  pinnedUntil: string | null;
  createdAt?: string | null;
};

export type EditableSection = {
  // id を一覧の key (`<For keyed>`) とエディタの参照に使わないのは、保存するまで無いため
  key: string;
  id: string | null;
  content: string;
  tagId: string | null;
  pinnedUntil: string | null;
  createdAt: string | null;
  expiresAt: string | null;
};

let seq = 0;
function newKey(): string {
  return `s${++seq}`;
}
export function newSection(content = ""): EditableSection {
  return {
    key: newKey(),
    id: null,
    content,
    tagId: null,
    pinnedUntil: null,
    createdAt: null,
    expiresAt: null,
  };
}

export function toEditable(sections: BoardSection[]): EditableSection[] {
  return sections.map((s) => ({
    ...newSection(s.content),
    id: s.id,
    tagId: s.tagId ?? null,
    pinnedUntil: s.pinnedUntil ?? null,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
  }));
}

// タグやピンだけの変更を書き換えと数えないのは、数えると、中身に手を入れていないメモが新しい期限で作り直され、
// 30 日で消えなくなるため
export function editedSince(saved: DraftSection[]) {
  const content = new Map(saved.map((s) => [s.id, s.content]));
  return (s: { id: string | null; content: string }) => content.get(s.id) !== s.content;
}

// 期限を過ぎたセクションを画面に残さないのは、その id を送り返すと、サーバが「知らない id」として
// 新しい期限で作り直すため (issue #74)
export function pruneExpired(
  sections: EditableSection[],
  saved: DraftSection[],
  now: number,
): { next: EditableSection[]; expiredIds: Set<string> } | null {
  const isExpired = (s: EditableSection) =>
    s.id !== null && s.expiresAt !== null && new Date(s.expiresAt).getTime() <= now;
  if (!sections.some(isExpired)) return null;
  const edited = editedSince(saved);
  const expiredIds = new Set<string>();
  const next: EditableSection[] = [];
  for (const s of sections) {
    if (s.id === null || !isExpired(s)) {
      next.push(s);
      continue;
    }
    expiredIds.add(s.id);
    if (edited(s)) {
      next.push({ ...s, id: null, createdAt: null, expiresAt: null });
    }
  }
  return { next: next.length > 0 ? next : [newSection()], expiredIds };
}

export function toDraft(sections: EditableSection[]): (DraftSection & { key: string })[] {
  return sections
    .filter((s) => s.content !== "")
    .map(({ key, id, content, tagId, pinnedUntil, createdAt }) => ({
      key,
      id,
      content,
      tagId,
      pinnedUntil,
      createdAt,
    }));
}

export function sameDraft(a: DraftSection[], b: DraftSection[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (s, i) =>
        s.id === b[i]!.id &&
        s.content === b[i]!.content &&
        s.tagId === b[i]!.tagId &&
        s.pinnedUntil === b[i]!.pinnedUntil,
    )
  );
}

export function overLimitMessage(draft: DraftSection[]): string | null {
  if (draft.length > BOARD_MAX_SECTIONS)
    return `セクション数が上限 (${BOARD_MAX_SECTIONS.toLocaleString()}) を超えています`;
  if (boardLength(draft) > BOARD_MAX_LENGTH)
    return `文字数が上限 (${BOARD_MAX_LENGTH.toLocaleString()}) を超えています`;
  return null;
}

// 送ったタグを画面に残さずサーバの保存したタグにするのは、サーバが外したタグ (登録に無いタグ) を残すと、
// 保存済みの控え (サーバの行) といつまでも食い違い、保存を繰り返すため
export function applySaved(
  sections: EditableSection[],
  draft: { key: string; id: string | null; tagId: string | null; pinnedUntil: string | null }[],
  updated: (BoardSection | null)[],
  saved: DraftSection[],
): EditableSection[] {
  const byKey = new Map(
    draft.map((d, i) => [d.key, { sentTag: d.tagId, sentPin: d.pinnedUntil, u: updated[i] }]),
  );
  const edited = editedSince(saved);
  const next: EditableSection[] = [];
  for (const s of sections) {
    const { sentTag, sentPin, u } = byKey.get(s.key) ?? {};
    if (u) {
      const tagId = s.tagId === sentTag ? (u.tagId ?? null) : s.tagId;
      const pinnedUntil = s.pinnedUntil === sentPin ? (u.pinnedUntil ?? null) : s.pinnedUntil;
      next.push({
        ...s,
        id: u.id,
        tagId,
        pinnedUntil,
        createdAt: u.createdAt,
        expiresAt: u.expiresAt,
      });
    } else if (u === null && !edited(s)) {
      // 期限切れで作られなかったものを新しいセクションとして残さないのは、中身に手を入れていないメモが
      // 新しい期限で作り直され、30 日で消えなくなるため
    } else {
      next.push(s.id === null ? s : { ...s, id: null, createdAt: null, expiresAt: null });
    }
  }
  return next.length > 0 ? next : [newSection()];
}

export function toSaved(
  sections: {
    id: string | null;
    content: string;
    tagId?: string | null;
    pinnedUntil?: string | null;
  }[],
): DraftSection[] {
  return sections.map(({ id, content, tagId, pinnedUntil }) => ({
    id,
    content,
    tagId: tagId ?? null,
    pinnedUntil: pinnedUntil ?? null,
  }));
}

export function toPutPayload(
  userId: string,
  revision: string | null,
  draft: DraftSection[],
): {
  userId: string;
  revision: string | null;
  sections: {
    id: string | null;
    content: string;
    tagId: string | null;
    pinnedUntil: string | null;
    createdAt?: string;
  }[];
} {
  return {
    userId,
    revision,
    sections: draft.map(({ id, content, tagId, pinnedUntil, createdAt }) =>
      id !== null && createdAt
        ? { id, content, tagId, pinnedUntil, createdAt }
        : { id, content, tagId, pinnedUntil },
    ),
  };
}

export function formatDateTime(value: string | number | Date): string {
  return new Date(value).toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
