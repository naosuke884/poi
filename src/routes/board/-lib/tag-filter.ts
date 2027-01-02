import type { EditableSection } from "./data/board";

export type TagFilter = { kind: "all" } | { kind: "untagged" } | { kind: "tag"; tagId: string };

export const ALL_SECTIONS: TagFilter = { kind: "all" };

export function effectiveTagId(
  tagId: string | null | undefined,
  registered: { has(id: string): boolean },
): string | null {
  return tagId != null && registered.has(tagId) ? tagId : null;
}

export function matchesFilter(
  section: { tagId: string | null },
  filter: TagFilter,
  registered: { has(id: string): boolean },
): boolean {
  if (filter.kind === "all") return true;
  const tagId = effectiveTagId(section.tagId, registered);
  if (filter.kind === "untagged") return tagId === null;
  return tagId === filter.tagId;
}

export function neighborInFilter<T extends { key: string }>(
  sections: T[],
  key: string,
  dir: -1 | 1,
  fits: (s: T) => boolean,
): T | undefined {
  const i = sections.findIndex((s) => s.key === key);
  if (i < 0) return undefined;
  return dir === 1 ? sections.slice(i + 1).find(fits) : sections.slice(0, i).findLast(fits);
}

export function nearestInFilter<T>(
  sections: T[],
  index: number,
  fits: (s: T) => boolean,
): T | undefined {
  return sections.slice(index).find(fits) ?? sections.slice(0, index).findLast(fits);
}

export type FilterTabs = { tagIds: string[]; untagged: boolean };

// 選んでいるタブをメモが無いときに隠さないのは、押したタブが消えると、何で絞り込んでいるか見えないため。
// 書いていないセクション (書く場所) を数えないのは、絞り込み中に「セクションを追加」すると絞り込みのタグが付き
// (fitToFilter)、何も書いていないのにタブが出るため
export function filterTabs(
  tags: { id: string }[],
  sections: { content: string; tagId: string | null }[],
  filter: TagFilter,
): FilterTabs {
  const registered = new Set(tags.map((t) => t.id));
  const counts = new Map<string | null, number>();
  for (const s of sections) {
    if (isBlank(s)) continue;
    const tagId = effectiveTagId(s.tagId, registered);
    counts.set(tagId, (counts.get(tagId) ?? 0) + 1);
  }
  const count = (id: string) => counts.get(id) ?? 0;
  const selected = (id: string) => filter.kind === "tag" && filter.tagId === id;
  return {
    tagIds: tags
      .filter((t) => count(t.id) > 0 || selected(t.id))
      .toSorted((a, b) => count(b.id) - count(a.id))
      .map((t) => t.id),
    untagged: counts.has(null) || filter.kind === "untagged",
  };
}

// filterTabs で決め直さないのは、並べ替えやメモの無くなったタブを隠すのをタブを押したときだけにして、
// 付け替えるたびにタブが動いたり消えたりしないようにするため
export function withTagTab(tabs: FilterTabs, tagId: string): FilterTabs {
  if (tabs.tagIds.includes(tagId)) return tabs;
  return { ...tabs, tagIds: [...tabs.tagIds, tagId] };
}

export function sameTabs(a: FilterTabs, b: FilterTabs): boolean {
  return (
    a.untagged === b.untagged &&
    a.tagIds.length === b.tagIds.length &&
    a.tagIds.every((id, i) => id === b.tagIds[i])
  );
}

// 並びをタグそのものでなく id で持つのは、名前やアイコンの変更を次に並べ直すまで待たずに出すため
export function tabTags<T extends { id: string }>(tags: T[], tagIds: readonly string[]): T[] {
  const byId = new Map(tags.map((t) => [t.id, t]));
  return tagIds.flatMap((id) => byId.get(id) ?? []);
}

export function sameFilter(a: TagFilter, b: TagFilter): boolean {
  return a.kind === b.kind && (a.kind !== "tag" || a.tagId === (b as { tagId: string }).tagId);
}

// 空白だけのものを空として含めない (isBlank を使わない) のは、対象は appendSection が作った / 使い回した書く場所で、
// それは常に空文字のため
export function fitToFilter(
  sections: EditableSection[],
  keys: ReadonlySet<string>,
  filter: TagFilter,
): EditableSection[] {
  if (filter.kind === "all") return sections;
  const tagId = filter.kind === "tag" ? filter.tagId : null;
  let changed = false;
  const next = sections.map((s) => {
    if (!keys.has(s.key) || s.content !== "" || s.tagId === tagId) return s;
    changed = true;
    return { ...s, tagId };
  });
  return changed ? next : sections;
}

const isBlank = (s: { content: string }) => s.content.trim() === "";

// 新しい絞り込みのタグに付け替えないのは、そのタグのメモが無いときに「まだありません」の代わりに空のカードが出るため
// (書く場所は「セクションを追加」で、そのとき絞り込みのタグを付けて作る。fitToFilter)
export function untagBlankSections(sections: EditableSection[]): EditableSection[] {
  if (!sections.some((s) => isBlank(s) && s.tagId !== null)) return sections;
  return sections.map((s) => (isBlank(s) && s.tagId !== null ? { ...s, tagId: null } : s));
}

// 「タグなし」を別のクエリ (?untagged) にしないのは、タグとタグなしが同時に付いた URL を持てないようにするため。
// 同じ ?tag= に入れても、タグの id (crypto.randomUUID) とは重ならない
const UNTAGGED_QUERY = "none";

export function queryOfFilter(filter: TagFilter): string | undefined {
  if (filter.kind === "all") return undefined;
  return filter.kind === "untagged" ? UNTAGGED_QUERY : filter.tagId;
}

export function filterFromQuery(tag: string | undefined): TagFilter | undefined {
  if (!tag) return undefined;
  return tag === UNTAGGED_QUERY ? { kind: "untagged" } : { kind: "tag", tagId: tag };
}

// コンポーネントの中に置かないのは、オンライン復帰やページの移動で Board が作り直されても選んだ絞り込みを保つため。
// 絞り込みだけでなくユーザーと組で持つのは、同じタブで別のアカウントに切り替えたとき、前のアカウントで選んだ
// 絞り込みで開かないようにするため
let last: { userId: string; filter: TagFilter } | null = null;

export function rememberedFilter(userId: string): TagFilter {
  return last?.userId === userId ? last.filter : ALL_SECTIONS;
}

export function chosenByOtherUser(userId: string): boolean {
  return last !== null && last.userId !== userId;
}

export function rememberFilter(userId: string, filter: TagFilter) {
  last = { userId, filter };
}

export function resetTagFilterForTest() {
  last = null;
}
