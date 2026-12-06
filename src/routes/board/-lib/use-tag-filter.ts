import { useState } from "react";

import { rememberedFilter, rememberFilter, type TagFilter } from "./tag-filter";

/** userId の板の絞り込みとその切り替え (Board が持つ) */
export function useTagFilter(userId: string) {
  const [filter, setFilter] = useState(() => rememberedFilter(userId));
  const set = (next: TagFilter) => {
    rememberFilter(userId, next);
    setFilter(next);
  };
  return [filter, set] as const;
}
