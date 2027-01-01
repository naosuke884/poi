import { DAY_MS } from "@shared/constants";
import { eq } from "drizzle-orm";
import { describe, expect } from "vite-plus/test";

import { test } from "../d1-test";
import { createDb } from "../db";
import { deleteMemo, memoContentHash, readMemos } from "./memos";
import { board, memo, tag } from "./schema";

const USER_ID = "u1";
const OTHER_USER_ID = "u2";
const NOW = new Date(Date.UTC(2026, 11, 1, 12));

/** 2 人の利用者を入れた D1 */
const it = test.extend("usersDb", async ({ db }) => {
  for (const id of [USER_ID, OTHER_USER_ID]) {
    await db
      .prepare("insert into user (id, name, email) values (?, ?, ?)")
      .bind(id, id, `${id}@example.com`)
      .run();
  }
  return db;
});

type MemoRow = typeof memo.$inferInsert;

/** メモの行を入れる。作成日は NOW、期限は NOW の 30 日後 (ほかは指定のもの) */
async function insertMemo(db: D1Database, row: Partial<MemoRow> & { id: string }) {
  await createDb(db)
    .insert(memo)
    .values({
      userId: USER_ID,
      content: `memo ${row.id}`,
      createdAt: NOW,
      updatedAt: NOW,
      expiresAt: new Date(NOW.getTime() + 30 * DAY_MS),
      ...row,
    });
}

async function revisionOf(db: D1Database, userId = USER_ID) {
  const rows = await createDb(db)
    .select({ revision: board.revision })
    .from(board)
    .where(eq(board.userId, userId));
  return rows[0]?.revision ?? null;
}

async function memoIds(db: D1Database) {
  const rows = await createDb(db).select({ id: memo.id }).from(memo);
  return rows.map((row) => row.id).sort();
}

describe("memoContentHash", () => {
  test("同じ本文なら同じ値、違う本文なら違う値になる", async () => {
    expect(await memoContentHash("牛乳を買う")).toBe(await memoContentHash("牛乳を買う"));
    expect(await memoContentHash("牛乳を買う")).not.toBe(await memoContentHash("牛乳を買う!"));
  });

  test("16 桁の 16 進になる", async () => {
    expect(await memoContentHash("")).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe.concurrent("readMemos", () => {
  it("自分の期限前のメモを、板の並び順で返す", async ({ usersDb: db }) => {
    await insertMemo(db, { id: "b", position: 1 });
    await insertMemo(db, { id: "a", position: 0 });
    await insertMemo(db, { id: "expired", position: 2, expiresAt: NOW });
    await insertMemo(db, { id: "other", position: 0, userId: OTHER_USER_ID });
    const memos = await readMemos(createDb(db), USER_ID, NOW);
    expect(memos.map((m) => m.id)).toEqual(["a", "b"]);
  });

  it("本文、タグの名前、作成日、期限、本文のハッシュを返す", async ({ usersDb: db }) => {
    await createDb(db).insert(tag).values({ id: "t1", userId: USER_ID, name: "家" });
    await insertMemo(db, { id: "a", content: "牛乳を買う", tagId: "t1" });
    const [read] = await readMemos(createDb(db), USER_ID, NOW);
    expect(read).toEqual({
      id: "a",
      content: "牛乳を買う",
      tag: "家",
      pinnedUntil: null,
      createdAt: NOW.toISOString(),
      expiresAt: new Date(NOW.getTime() + 30 * DAY_MS).toISOString(),
      contentHash: await memoContentHash("牛乳を買う"),
    });
  });

  it("登録を消したタグは、タグなしとして返す", async ({ usersDb: db }) => {
    await insertMemo(db, { id: "a", tagId: "gone" });
    const [read] = await readMemos(createDb(db), USER_ID, NOW);
    expect(read?.tag).toBeNull();
  });

  it("ピンは外れる前なら外れる時刻を、外れた後なら null を返す", async ({ usersDb: db }) => {
    const later = new Date(NOW.getTime() + 60_000);
    await insertMemo(db, { id: "pinned", position: 0, pinnedUntil: later });
    await insertMemo(db, { id: "unpinned", position: 1, pinnedUntil: NOW });
    const memos = await readMemos(createDb(db), USER_ID, NOW);
    expect(memos.map((m) => m.pinnedUntil)).toEqual([later.toISOString(), null]);
  });
});

describe.concurrent("deleteMemo", () => {
  it("読んだときの本文のままなら消し、板の版を進める", async ({ usersDb: db }) => {
    await createDb(db).insert(board).values({ userId: USER_ID, revision: "r1" });
    await insertMemo(db, { id: "a", content: "済んだ" });
    await insertMemo(db, { id: "b" });
    const result = await deleteMemo(
      createDb(db),
      USER_ID,
      "a",
      await memoContentHash("済んだ"),
      NOW,
    );
    expect(result).toBe("deleted");
    expect(await memoIds(db)).toEqual(["b"]);
    expect(await revisionOf(db)).not.toBe("r1");
  });

  it("版の行が無い板でも、消して版を作る", async ({ usersDb: db }) => {
    await insertMemo(db, { id: "a", content: "済んだ" });
    const result = await deleteMemo(
      createDb(db),
      USER_ID,
      "a",
      await memoContentHash("済んだ"),
      NOW,
    );
    expect(result).toBe("deleted");
    expect(await memoIds(db)).toEqual([]);
    expect(await revisionOf(db)).not.toBeNull();
  });

  it("読んだときから本文が変わっていれば、消さずに版も進めない", async ({ usersDb: db }) => {
    await createDb(db).insert(board).values({ userId: USER_ID, revision: "r1" });
    await insertMemo(db, { id: "a", content: "書き足した" });
    const result = await deleteMemo(
      createDb(db),
      USER_ID,
      "a",
      await memoContentHash("読んだとき"),
      NOW,
    );
    expect(result).toBe("changed");
    expect(await memoIds(db)).toEqual(["a"]);
    expect(await revisionOf(db)).toBe("r1");
  });

  it("他の利用者のメモ、期限切れのメモ、無い id は、どれも見つからないとして版を進めない", async ({
    usersDb: db,
  }) => {
    await createDb(db)
      .insert(board)
      .values([
        { userId: USER_ID, revision: "r1" },
        { userId: OTHER_USER_ID, revision: "r2" },
      ]);
    await insertMemo(db, { id: "other", content: "x", userId: OTHER_USER_ID });
    await insertMemo(db, { id: "expired", content: "x", expiresAt: NOW });
    const hash = await memoContentHash("x");
    for (const id of ["other", "expired", "missing"]) {
      expect(await deleteMemo(createDb(db), USER_ID, id, hash, NOW)).toBe("notFound");
    }
    expect(await memoIds(db)).toEqual(["expired", "other"]);
    expect(await revisionOf(db)).toBe("r1");
    expect(await revisionOf(db, OTHER_USER_ID)).toBe("r2");
  });
});
