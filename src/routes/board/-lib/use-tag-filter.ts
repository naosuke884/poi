import { type Accessor, createSignal } from "solid-js";

import { rememberedFilter, rememberFilter, type TagFilter } from "./tag-filter";

/**
 * userId の板の絞り込みとその切り替え (Board が持つ)。
 * 切り替えた値は、ほかの書き込みと同じく反映 (flush) されるまで filter() には出ない
 */
export function useTagFilter(
  userId: string,
): readonly [Accessor<TagFilter>, (next: TagFilter) => void] {
  const [filter, setFilter] = createSignal(rememberedFilter(userId));
  const set = (next: TagFilter) => {
    rememberFilter(userId, next);
    setFilter(next);
  };
  return [filter, set] as const;
}
