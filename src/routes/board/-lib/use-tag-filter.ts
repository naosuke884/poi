import { useSearchParams } from "@solidjs/router";
import { type Accessor, createSignal, onSettled, untrack } from "solid-js";

import {
  filterInQuery,
  openingFilter,
  queryOfFilter,
  rememberFilter,
  type TagFilter,
} from "./tag-filter";

/**
 * userId の板の絞り込みとその切り替え (Board が持つ)。選んだ絞り込みは URL のクエリにも書く (再読み込みしても保つ)。
 * 切り替えた値は、ほかの書き込みと同じく反映 (flush) されるまで filter() には出ない
 */
export function useTagFilter(
  userId: string,
): readonly [Accessor<TagFilter>, (next: TagFilter) => void] {
  const [query, setQuery] = useSearchParams();
  const inQuery = untrack(() => query.tag);
  const initial = openingFilter(userId, filterInQuery({ tag: inQuery }));
  rememberFilter(userId, initial);
  const [filter, setFilter] = createSignal(initial);
  // 履歴は積まずに置き換える: 積むと、板を離れるつもりで押した「戻る」が、選んだ絞り込みを 1 つずつ遡るだけになる
  const writeQuery = (next: TagFilter) => setQuery(queryOfFilter(next), { replace: true });
  // クエリなしで開いた (最後に選んだ絞り込みで開いた) ときや、クエリを使わなかった (別のユーザーのもの・読めない) ときは、
  // URL を開いた絞り込みに合わせる
  onSettled(() => {
    if (inQuery !== (queryOfFilter(initial).tag ?? undefined)) writeQuery(initial);
  });
  const set = (next: TagFilter) => {
    rememberFilter(userId, next);
    setFilter(next);
    writeQuery(next);
  };
  return [filter, set] as const;
}
