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

export function useTagFilter(
  userId: string,
): readonly [Accessor<TagFilter>, (next: TagFilter) => void] {
  const [params, setParams] = useSearchParams<{ tag?: string }>();
  // クエリの変化を追わないのは、板を開いている間にクエリを変えるのは、ここで書くときだけのため
  const query = untrack(() => params.tag);
  // 別のユーザーが選んだ後にクエリを使わないのは、同じタブでアカウントを切り替えても URL はそのまま残り、
  // そのクエリは前のアカウントが選んだものだから
  const fromQuery = chosenByOtherUser(userId) ? undefined : filterFromQuery(query);
  const initial = fromQuery ?? rememberedFilter(userId);
  rememberFilter(userId, initial);
  const [filter, setFilter] = createSignal(initial);
  // 履歴に積まないのは、「戻る」で絞り込みを一つずつ遡るより、板に来る前のページへ戻るほうが期待に合うため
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
