import {
  type Accessor,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onSettled,
  untrack,
} from "solid-js";

import type { EditableSection } from "./data/board";
import { writeCachedTags } from "./data/board-cache";
import { fetchTags, registerTag, renameTag, type Tag, unregisterTag } from "./data/tags";
import { ALL_SECTIONS, effectiveTagId, matchesFilter, type TagFilter } from "./tag-filter";
import { useTagFilter } from "./use-tag-filter";

// 一覧そのものを渡さないのは、渡した値は Board が描いたときに一度だけ読まれ、一覧が変わってもタグを選ぶ欄
// (SectionTags) に届かないため
export const BoardTagsContext = createContext<Accessor<Tag[]>>(() => []);

const indexById = (tags: Tag[]) => new Map(tags.map((t) => [t.id, t]));

function sameTags(a: Tag[], b: Tag[]): boolean {
  return (
    a.length === b.length &&
    a.every((t, i) => t.id === b[i]!.id && t.name === b[i]!.name && t.icon === b[i]!.icon)
  );
}

// タグが 1 つも無いときに「タグなし」の絞り込みを残さないのは、絞り込みのバーが出ないので見えない絞り込みが残り、
// 後でタグを付けたセクションが黙って隠れるため
const usableFilter = (stored: TagFilter, byId: ReadonlyMap<string, Tag>): TagFilter =>
  byId.size === 0 || (stored.kind === "tag" && !byId.has(stored.tagId)) ? ALL_SECTIONS : stored;

export function useBoardTags(options: { initial: Tag[]; userId: string; readOnly: boolean }) {
  // userId と readOnly の変化を追わないのは、変わるときは Board ごと作り直されるため
  const { initial, userId, readOnly } = options;
  const [tags, setTags] = createSignal(initial);
  // ハンドラが tags() を読まないのは、signal は反映されるまで前の値を返すため
  let tagsNow = initial;
  // ハンドラが byId() を読まないのは、返事で作ったタグをそのまま付けたとき、絞り込みから外れて隠れるか
  // (フォーカスを動かすか) を、描き直す前に、そのタグを知っている一覧で決めるため
  let byIdNow = indexById(initial);
  const firstSeen = new Map(initial.map((t) => [t.id, 0]));
  // 中身が同じ一覧に差し替えないのは、取り直すたびに板と絞り込みのバーを描き直さないため
  const apply = (next: Tag[]) => {
    if (sameTags(tagsNow, next)) return tagsNow;
    tagsNow = next;
    byIdNow = indexById(next);
    const now = performance.now();
    for (const t of next) if (!firstSeen.has(t.id)) firstSeen.set(t.id, now);
    setTags(next);
    // キャッシュの一覧をこの hook の外 (板を取り直した側など) で書かないのは、順番の確かめ (setFetched) を
    // 通った一覧だけを残し、古い一覧で上書きしないため
    if (!readOnly) writeCachedTags(userId, next);
    return next;
  };

  // 手元でタグを変える前に取りに行った一覧を使わないのは、名前を変えたばかりのタグが古い名前に戻って見えるため
  let changedAt = 0;
  // 重なった変更の最後に届いた返事を最新の一覧としないのは、どれがサーバで後に書かれたものか分からないため
  // (登録はアイコンを選ぶ間、書くのを数秒待つ。送った順や返事の届いた順とは限らない)
  const changes = { pending: 0, refetch: false };
  const [settling, setSettling] = createSignal(false);

  const setFetched = (list: Tag[], requestedAt: number) =>
    requestedAt < changedAt ? tagsNow : apply(list);

  const reload = async () => {
    const requestedAt = performance.now();
    return setFetched(await fetchTags(), requestedAt);
  };

  const changeTags = async (send: () => Promise<Tag[]>) => {
    changes.pending++;
    if (changes.pending > 1) changes.refetch = true;
    setSettling(true);
    try {
      const list = await send();
      changedAt = performance.now();
      return apply(list);
    } catch (e) {
      changes.refetch = true;
      throw e;
    } finally {
      changes.pending--;
      const settled = () => {
        if (changes.pending === 0) setSettling(false);
      };
      if (changes.pending === 0 && changes.refetch) {
        changes.refetch = false;
        reload()
          .catch(() => {})
          .finally(settled);
      } else {
        settled();
      }
    }
  };

  onSettled(() => {
    if (!readOnly) writeCachedTags(userId, tagsNow);
  });

  const byId = createMemo(() => indexById(tags()));

  const [stored, setStored] = useTagFilter(userId);
  let storedNow = untrack(stored);
  const setFilter = (next: TagFilter) => {
    storedNow = next;
    setStored(next);
  };
  const filter = createMemo(() => usableFilter(stored(), byId()));
  const filterNow = () => usableFilter(storedNow, byIdNow);
  // 選べなくなったタグでの絞り込みを覚えている側 (useTagFilter) に残さないのは、タグは消すと id ごと無くなり、
  // 残しても戻ってこないため。オフラインの閲覧 (readOnly) とタグの変更の返事を待っている間に消さないのは、
  // キャッシュの一覧や重なった変更の途中に届く一覧は古いことがあるため
  createEffect(
    () => !readOnly && !settling() && filter() !== stored(),
    (gone) => {
      if (gone) setFilter(ALL_SECTIONS);
    },
  );

  return {
    tags,
    byId,
    filter,
    setFilter,
    isShown: (s: Pick<EditableSection, "tagId">) => matchesFilter(s, filterNow(), byIdNow),
    // その板と一緒に届いた一覧 (list) だけにしないのは、取りに行った後に作って付けたタグが、その一覧に無いせいで
    // 「消されたタグ」として外されるため
    registeredAsOf: (list: Tag[], requestedAt: number): ReadonlySet<string> => {
      const ids = new Set(list.map((t) => t.id));
      for (const [id, at] of firstSeen) if (at > requestedAt) ids.add(id);
      return ids;
    },
    tagOf: (s: Pick<EditableSection, "tagId">) => {
      const id = effectiveTagId(s.tagId, byIdNow);
      return id === null ? undefined : byIdNow.get(id);
    },
    setFetched,
    reload,
    register: (name: string) => changeTags(() => registerTag(name)),
    rename: (tag: Tag, newName: string) => changeTags(() => renameTag(tag, newName)),
    unregister: (id: string) => changeTags(() => unregisterTag(id)),
  };
}
