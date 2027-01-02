import { and, asc, eq, gt, sql } from "drizzle-orm";

import type { Db } from "../db";
import { board, memo, tag } from "./schema";

export type ReadMemo = {
  id: string;
  content: string;
  tag: string | null;
  pinnedUntil: string | null;
  createdAt: string;
  expiresAt: string;
  contentHash: string;
};

export type DeleteMemoResult = "deleted" | "notFound" | "changed";

/**
 * 全桁にしないのは、板は最大 1,000 個のメモを返し、エージェントがそのぶんの文字を読んで書き写すため。
 * 偶然の一致を見分けられれば足り、推測されて困る値でもない
 */
export async function memoContentHash(content: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return [...new Uint8Array(digest).slice(0, 8)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function visibleMemo(userId: string, now: Date) {
  return and(eq(memo.userId, userId), gt(memo.expiresAt, now));
}

export async function readMemos(db: Db, userId: string, now: Date): Promise<ReadMemo[]> {
  const rows = await db
    .select({
      id: memo.id,
      content: memo.content,
      tag: tag.name,
      pinnedUntil: memo.pinnedUntil,
      createdAt: memo.createdAt,
      expiresAt: memo.expiresAt,
    })
    .from(memo)
    .leftJoin(tag, and(eq(tag.id, memo.tagId), eq(tag.userId, userId)))
    .where(visibleMemo(userId, now))
    .orderBy(asc(memo.position), asc(memo.createdAt));
  return Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      content: row.content,
      tag: row.tag,
      pinnedUntil: row.pinnedUntil && row.pinnedUntil > now ? row.pinnedUntil.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      contentHash: await memoContentHash(row.content),
    })),
  );
}

/**
 * 他の利用者のメモ、期限切れのメモ、無い id を区別しないのは、他人の id があるかを探らせないため。
 *
 * 版を進めるのは、開いたままの画面の自動保存 (PUT /api/board) に、消したことを知らせるため。進めないと、その画面は
 * 消したメモを持ったまま板を丸ごと保存し、メモが新しい行として戻ってくる。進めれば保存は 409 Stale になり、
 * 取り直した板とのマージ (board-merge.ts) が、その画面で書き換えていないメモを消す
 */
export async function deleteMemo(
  db: Db,
  userId: string,
  id: string,
  contentHash: string,
  now: Date,
): Promise<DeleteMemoResult> {
  const target = and(eq(memo.id, id), visibleMemo(userId, now));
  const [row] = await db.select({ content: memo.content }).from(memo).where(target);
  if (!row) return "notFound";
  if ((await memoContentHash(row.content)) !== contentHash) return "changed";

  // 上の確認だけで消さないのは、読んでからこの batch までに、画面の保存が本文を書き換えたり消したりしうるため
  const revision = crypto.randomUUID();
  const unchanged = sql`exists (select 1 from ${memo} where ${and(target, eq(memo.content, row.content))})`;
  const committed = sql`exists (select 1 from ${board} where ${board.userId} = ${userId} and ${board.revision} = ${revision})`;
  const [, , after, remaining] = await db.batch([
    // update だけにしないのは、版の行が無い板 (版の導入前に保存したきりの板) もあるため
    db
      .insert(board)
      .select((qb) =>
        qb
          .select({
            userId: sql<string>`${userId}`.as("user_id"),
            revision: sql<string>`${revision}`.as("revision"),
          })
          .from(sql`(select 1)`)
          .where(unchanged),
      )
      .onConflictDoUpdate({ target: board.userId, set: { revision } }),
    db.delete(memo).where(and(eq(memo.id, id), eq(memo.userId, userId), committed)),
    db.select({ revision: board.revision }).from(board).where(eq(board.userId, userId)),
    db.select({ id: memo.id }).from(memo).where(target),
  ]);
  if (after[0]?.revision === revision) return "deleted";
  return remaining.length > 0 ? "changed" : "notFound";
}
