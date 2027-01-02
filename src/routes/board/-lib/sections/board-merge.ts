import {
  type BoardSection,
  type DraftSection,
  editedSince,
  type EditableSection,
  newSection,
  toEditable,
} from "../data/board";
import { effectiveTagId } from "../tag-filter";

// 内容とタグを片方ずつ取り込まないのは、どちらの画面にも無かった組み合わせになるため。ピンを内容・タグとまとめて
// 扱わないのは、ピンだけ押した画面の古い本文が、別の場所での編集を上書きしてしまうため。
// registered に無いタグ (別の場所で登録を消された) をそのまま比べないのは、サーバがそのタグを外したことが
// 「別の場所での変更」に見え、手元で消したばかりのセクションが戻ってきてしまうため。
// 並び順を remote に合わせないのは、見ている画面をなるべく動かさないため
export function mergeBoard(
  local: EditableSection[],
  base: DraftSection[],
  remote: BoardSection[],
  registered: { has(id: string): boolean },
): EditableSection[] {
  const tagOf = (s: { tagId?: string | null }) => effectiveTagId(s.tagId, registered);
  const baseById = new Map(base.flatMap((s) => (s.id === null ? [] : [[s.id, s]])));
  const differs = (id: string, s: { content: string; tagId?: string | null }) => {
    const b = baseById.get(id);
    return b === undefined || s.content !== b.content || tagOf(s) !== tagOf(b);
  };
  const repinned = (id: string, s: { pinnedUntil?: string | null }) => {
    const b = baseById.get(id);
    return b === undefined || (s.pinnedUntil ?? null) !== b.pinnedUntil;
  };
  const remoteById = new Map(remote.map((s) => [s.id, s]));
  const rewritten = editedSince(base);
  const kept = new Set<string>();

  const merged: EditableSection[] = [];
  for (const s of local) {
    if (s.id === null) {
      merged.push(s);
      continue;
    }
    const changed = differs(s.id, s);
    const r = remoteById.get(s.id);
    // 別の場所で消された (期限切れも含む) ときに、タグだけの変更で残さないのは、中身に手を入れていないメモが
    // 新しい期限で作り直され、30 日で消えなくなるため (applySaved / pruneExpired と同じ)
    if (r && !kept.has(s.id)) {
      kept.add(s.id);
      merged.push({
        ...s,
        content: changed ? s.content : r.content,
        tagId: changed ? tagOf(s) : tagOf(r),
        pinnedUntil: repinned(s.id, s) ? s.pinnedUntil : (r.pinnedUntil ?? null),
        createdAt: r.createdAt,
        expiresAt: r.expiresAt,
      });
    } else if (rewritten(s)) {
      merged.push({ ...s, tagId: tagOf(s), id: null, createdAt: null, expiresAt: null });
    }
  }

  let anchor: string | null = null;
  let atStart = 0;
  for (const r of remote) {
    if (kept.has(r.id)) {
      anchor = r.id;
      continue;
    }
    if (!differs(r.id, r) && !repinned(r.id, r)) continue;
    const [section] = toEditable([r]);
    const at = anchor === null ? atStart++ : merged.findIndex((s) => s.id === anchor) + 1;
    merged.splice(at, 0, section!);
    kept.add(r.id);
    anchor = r.id;
  }

  return merged.length > 0 ? merged : [newSection()];
}
