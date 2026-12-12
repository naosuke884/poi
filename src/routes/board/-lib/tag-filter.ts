import type { EditableSection } from "./data/board";

/** 板に出すセクションの絞り込み: すべて / タグの無いもの / そのタグ (id) の付いたもの */
export type TagFilter = { kind: "all" } | { kind: "untagged" } | { kind: "tag"; tagId: string };

export const ALL_SECTIONS: TagFilter = { kind: "all" };

/**
 * セクションに付いているとして扱うタグの id。registered (登録済みのタグの id) に無い id (別の場所で登録を消された
 * タグ。次の保存でサーバが外す) はタグなし (null) にする。画面に出すタグ・絞り込み・取り直した板との突き合わせで
 * 同じ扱いにするため、どこもこれを通す
 */
export function effectiveTagId(
  tagId: string | null | undefined,
  registered: { has(id: string): boolean },
): string | null {
  return tagId != null && registered.has(tagId) ? tagId : null;
}

/** 絞り込みに当てはまるセクションか (タグは effectiveTagId で見る) */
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

/**
 * key のセクションから dir の向き (-1 が前、1 が後ろ) に見て、fits に当てはまる最初のセクション
 * (絞り込みで隠れているものなどを飛ばす)。key のセクションや当てはまるセクションが無ければ undefined
 */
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

/**
 * index の位置 (セクションを消した場所) に最も近い、fits に当てはまる (画面に出ている) セクション。
 * index から後ろを先に見て、無ければ前を見る (後ろのセクションが詰まってきた位置を優先する)
 */
export function nearestInFilter<T>(
  sections: T[],
  index: number,
  fits: (s: T) => boolean,
): T | undefined {
  return sections.slice(index).find(fits) ?? sections.slice(0, index).findLast(fits);
}

/** 絞り込みのバーに出すタブ: タグ (id を並べる順) と、「タグなし」を出すか。「すべて」は常に出す */
export type FilterTabs = { tagIds: string[]; untagged: boolean };

/**
 * いまのメモで決める絞り込みのバーのタブ: 付いているメモ (書いてあるセクション) のあるタグを多いものから
 * (同じ数なら tags の順のまま)、「タグなし」はタグの無いメモがあるときだけ。選んでいるタブ (filter) はメモが無くても出す
 * (押したタブが消えると、何で絞り込んでいるか見えない)。
 * 書いていないセクション (書く場所) は数えない: 絞り込み中に「セクションを追加」すると絞り込みのタグが付く (fitToFilter) ので、
 * 数えると、何も書いていないのにタブが出る
 */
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

/**
 * タグを付けたときのタブ: そのタグのタブが無ければ末尾に足す (付けたそばから絞り込めるように)。
 * filterTabs で決め直さないのは、並べ替えやメモの無くなったタブを隠すのは、タブを押したときだけにするため
 * (付け替えるたびにタブが動いたり消えたりしないように)。足すものが無ければ tabs をそのまま返す
 */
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

/**
 * tagIds (filterTabs で決めた並び) のタグを、今の登録の一覧 (tags) から取り出して並べる。登録を消したタグは除く。
 * 並びをタグそのものでなく id で持つのは、名前やアイコンの変更を次に並べ直すまで待たずに出すため
 */
export function tabTags<T extends { id: string }>(tags: T[], tagIds: readonly string[]): T[] {
  const byId = new Map(tags.map((t) => [t.id, t]));
  return tagIds.flatMap((id) => byId.get(id) ?? []);
}

export function sameFilter(a: TagFilter, b: TagFilter): boolean {
  return a.kind === b.kind && (a.kind !== "tag" || a.tagId === (b as { tagId: string }).tagId);
}

/**
 * 絞り込んでいる間に作った書く場所 (空のセクション) を、その絞り込みに当てはまるようにする:
 * タグで絞り込んでいればそのタグを付け、「タグなし」なら外す。そうしないと、作ったそばから画面から消える
 * (カーソルの行き先が無くなる)。中身のあるセクションのタグは変えない。
 * 空は空文字だけ (untagBlankSections のように空白だけのものを含めない): 対象は appendSection が作った /
 * 使い回した書く場所で、それは常に空文字なので。
 * keys は対象のセクション。変えるものが無ければ sections をそのまま返す
 */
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

/** 書いていない (空か、空白・改行だけの) セクション。タグのボタンを出さない (SectionRow) ので、タグを選べない */
const isBlank = (s: { content: string }) => s.content.trim() === "";

/**
 * 書いていないセクション (書く場所) のタグを外す。絞り込みを変えたときに呼ぶ: 前の絞り込みの間に作った書く場所が
 * そのタグを持ったまま残ると (タグのボタンが無いので見えず、外せない)、後で書いたメモに選んでいないタグが付く。
 * 新しい絞り込みのタグに付け替えないのは、そのタグのメモが無いときに「まだありません」の代わりに空のカードが出るため
 * (書く場所は「セクションを追加」で、そのとき絞り込みのタグを付けて作る。fitToFilter)。
 * 変えるものが無ければ sections をそのまま返す
 */
export function untagBlankSections(sections: EditableSection[]): EditableSection[] {
  if (!sections.some((s) => isBlank(s) && s.tagId !== null)) return sections;
  return sections.map((s) => (isBlank(s) && s.tagId !== null ? { ...s, tagId: null } : s));
}

// 最後に選んだ絞り込みと、それを選んだユーザー。コンポーネントの外に置くのは、オンライン復帰やページの移動で
// Board が作り直されても選んだ絞り込みを保つため。ユーザーと組で持つのは、同じタブで別のアカウントに
// 切り替えたとき、前のアカウントで選んだ絞り込みで開かないようにするため
let last: { userId: string; filter: TagFilter } | null = null;

/**
 * userId の板を開くときの絞り込み。URL のクエリにあればそれ (再読み込みしても保つ)、無ければ最後に選んだもの。
 * このタブで最後に選んだのが別のユーザーなら、クエリがあっても「すべて」: アカウントを切り替えても URL は
 * そのまま残るので、クエリは前のアカウントで選んだものかもしれない
 */
export function openingFilter(userId: string, inQuery: TagFilter | null): TagFilter {
  if (last !== null && last.userId !== userId) return ALL_SECTIONS;
  return inQuery ?? last?.filter ?? ALL_SECTIONS;
}

/** userId が絞り込みを選んだことを覚える */
export function rememberFilter(userId: string, filter: TagFilter) {
  last = { userId, filter };
}

/** テスト用: 絞り込みを「すべて」に戻す (モジュールに残るので、テストの間で持ち越さないように) */
export function resetTagFilterForTest() {
  last = null;
}

// URL のクエリでの絞り込み: 「すべて」はクエリなし、タグは ?tag=<id>、「タグなし」は ?tag=none。
// 「タグなし」を別のキー (?untagged) にしないのは、2 つのキーが食い違う URL を作れないようにするため。
// タグの id は UUID なので none とは重ならない
const UNTAGGED_QUERY = "none";

/** URL のクエリ (query) が表す絞り込み。クエリに無ければ null */
export function filterInQuery(
  query: Record<string, string | string[] | undefined>,
): TagFilter | null {
  const tag = query.tag;
  if (typeof tag !== "string" || tag === "") return null;
  return tag === UNTAGGED_QUERY ? { kind: "untagged" } : { kind: "tag", tagId: tag };
}

/** 絞り込みを URL のクエリにしたもの (useSearchParams の setter に渡す。null はキーを消す) */
export function queryOfFilter(filter: TagFilter): { tag: string | null } {
  if (filter.kind === "all") return { tag: null };
  return { tag: filter.kind === "untagged" ? UNTAGGED_QUERY : filter.tagId };
}
