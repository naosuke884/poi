import { readJson, writeJson } from "@/lib/local-storage";
import { boardCacheKey, pruneBoardCache } from "@/lib/offline-caches";
import { readCachedUser } from "@/lib/session-cache";

import type { BoardSection } from "./board";
import type { Tag } from "./tags";

export type CachedBoard = { sections: BoardSection[]; cachedAt: number; tags: Tag[] };

export function readCachedBoard(userId: string, now = Date.now()): CachedBoard | null {
  const cached = pruneBoardCache<CachedBoard>(boardCacheKey(userId), now);
  if (!cached) return null;
  const sections = cached.sections.filter((s) => typeof s.content === "string");
  return { ...cached, sections, tags: tagsOf(cached) };
}

const tagsOf = (cached: Partial<CachedBoard> | null): Tag[] =>
  Array.isArray(cached?.tags)
    ? cached.tags.filter(
        (t): t is Tag =>
          typeof t === "object" &&
          t !== null &&
          typeof t.id === "string" &&
          typeof t.name === "string",
      )
    : [];

// 無条件に上書きしないのは、オンライン復帰時の取り直し (GET) と未保存分の再送 (PUT) が同時に走り、
// PUT より前の板を読んだ GET が後から返ってくると、保存済みの内容を古い内容で上書きするため
export function writeCachedBoard(
  userId: string,
  board: { sections: BoardSection[]; tags?: Tag[] },
  asOf = Date.now(),
): void {
  const current = readJson<Partial<CachedBoard>>(boardCacheKey(userId));
  if (current && typeof current.cachedAt === "number" && current.cachedAt > asOf) return;
  writeJson(boardCacheKey(userId), {
    sections: board.sections,
    cachedAt: asOf,
    tags: board.tags ?? tagsOf(current),
  } satisfies CachedBoard);
}

export function writeCachedTags(userId: string, tags: Tag[]): void {
  if (readCachedUser()?.id !== userId) return;
  const current = readJson<CachedBoard>(boardCacheKey(userId));
  if (!current || !Array.isArray(current.sections)) return;
  writeJson(boardCacheKey(userId), { ...current, tags } satisfies CachedBoard);
}
