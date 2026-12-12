import { useSearchParams } from "@solidjs/router";
import { type Accessor, createSignal, untrack } from "solid-js";

import {
  chosenByOtherUser,
  filterFromQuery,
  queryOfFilter,
  rememberedFilter,
  rememberFilter,
  type TagFilter,
} from "./tag-filter";

/**
 * userId の板の絞り込みとその切り替え (Board が持つ)。
 * URL のクエリ (?tag=) にも書き、再読み込みしてもその絞り込みで開く。クエリが無ければ最後に選んだ絞り込みで開き、
 * URL をそれに合わせる。
 * 切り替えた値は、ほかの書き込みと同じく反映 (flush) されるまで filter() には出ない
 */
export function useTagFilter(
  userId: string,
): readonly [Accessor<TagFilter>, (next: TagFilter) => void] {
  const [params, setParams] = useSearchParams<{ tag?: string }>();
  // 開いたときに一度だけ読み、後の変化は追わない: 板を開いている間にクエリを変えるのは、ここで書くときだけ
  const query = untrack(() => params.tag);
  // 同じタブでアカウントを切り替えると URL はそのまま残るので、そのクエリは前のアカウントが選んだもの
  const fromQuery = chosenByOtherUser(userId) ? undefined : filterFromQuery(query);
  const initial = fromQuery ?? rememberedFilter(userId);
  rememberFilter(userId, initial);
  const [filter, setFilter] = createSignal(initial);
  // 履歴は置き換える: 「戻る」で絞り込みを一つずつ遡るより、板に来る前のページへ戻るほうが期待に合う
  const writeQuery = (next: TagFilter) =>
    setParams({ tag: queryOfFilter(next) }, { replace: true });
  if (query !== queryOfFilter(initial)) writeQuery(initial);
  const set = (next: TagFilter) => {
    rememberFilter(userId, next);
    setFilter(next);
    writeQuery(next);
  };
  return [filter, set] as const;
}
