import { DAY_MS, MEMO_TTL_DAYS } from "@shared/constants";
import { and, inArray, isNotNull, lte, ne, or } from "drizzle-orm";

import type { Db } from "../db";
import { memo } from "./schema";

// 見えなくする (routes.ts の visibleSections) だけにしないのは、それでは DB に残り続け、「1 ヶ月で必ず消える」にならないため。
//
// 期限切れの行をすぐに行ごと消さないのは、その id を古いタブが送り返したとき、期限が createdAt + 保持日数 (30 日)
// より早い行 (保持日数を 1〜14 日にも設定できた頃に作られた行) は、PUT /api/board の createdAt の判定を通って
// 作り直されてしまうため (HAY-60)

/**
 * 溜まった期限切れを 1 つの文で処理しないのは、D1 の 1 文あたりの実行時間の上限に当たって
 * 全部ロールバックされうる (次の Cron ではさらに溜まっているので、また失敗する) ため。
 * UPDATE / DELETE ... LIMIT で区切らないのは、SQLite のコンパイル時オプション (SQLITE_ENABLE_UPDATE_DELETE_LIMIT)
 * 次第で使えるとは限らないため
 */
const SWEEP_BATCH_SIZE = 1_000;

const TTL_MS = MEMO_TTL_DAYS * DAY_MS;

export async function sweepExpiredMemos(
  db: Db,
  now: Date = new Date(),
  batchSize: number = SWEEP_BATCH_SIZE,
): Promise<{ cleared: number; deleted: number }> {
  const expired = lte(memo.expiresAt, now);
  const cleared = await inBatches(batchSize, (limit) =>
    db
      .update(memo)
      .set({ content: "", tagId: null })
      .where(
        inArray(
          memo.id,
          db
            .select({ id: memo.id })
            .from(memo)
            .where(and(expired, or(ne(memo.content, ""), isNotNull(memo.tagId))))
            .limit(limit),
        ),
      )
      .run(),
  );
  const deleted = await inBatches(batchSize, (limit) =>
    db
      .delete(memo)
      .where(
        inArray(
          memo.id,
          db
            .select({ id: memo.id })
            .from(memo)
            .where(and(expired, lte(memo.createdAt, new Date(now.getTime() - TTL_MS))))
            .limit(limit),
        ),
      )
      .run(),
  );
  return { cleared, deleted };
}

async function inBatches(
  batchSize: number,
  run: (limit: number) => Promise<{ meta: { changes: number } }>,
): Promise<number> {
  let total = 0;
  for (;;) {
    const { changes } = (await run(batchSize)).meta;
    total += changes;
    if (changes < batchSize) return total;
  }
}
