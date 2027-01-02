import { readFileSync } from "node:fs";

import { DAY_MS, MEMO_TTL_DAYS, memoExpiresAt } from "@shared/constants";
import { describe, expect } from "vite-plus/test";

import { test } from "../d1-test";

// migration を丸ごと流し直さないのは、0013 の DROP TABLE は 2 度は流せないため
function lastStatement(file: string) {
  return readFileSync(`drizzle/${file}`, "utf8").split("--> statement-breakpoint").at(-1)!;
}

const NOW = Date.UTC(2026, 10, 22, 0, 0, 0);

describe.each(["0012_cap_memo_expiry_30_days.sql", "0013_drop_user_setting.sql"])("%s", (file) => {
  const migration = lastStatement(file);

  const it = test.extend("seed", async ({ db }) => {
    await db
      .prepare("insert into user (id, name, email) values ('u1', 'u1', 'u1@example.com')")
      .run();
    async function insert(id: string, createdAt: number, expiresAt: number, content = id) {
      await db
        .prepare(
          "insert into memo (id, user_id, content, position, created_at, updated_at, expires_at) values (?, 'u1', ?, 0, ?, ?, ?)",
        )
        .bind(id, content, createdAt, createdAt, expiresAt)
        .run();
    }
    async function migrate() {
      await db.prepare(migration).run();
    }
    async function memo(id: string) {
      return db
        .prepare(
          "select content, created_at as createdAt, expires_at as expiresAt from memo where id = ?",
        )
        .bind(id)
        .first<{ content: string; createdAt: number; expiresAt: number }>();
    }
    return { insert, migrate, memo };
  });

  it("90 日の期限で作られたセクションは、作成日時 + 30 日で頭打ちになる", async ({ seed }) => {
    const createdAt = NOW - 10 * DAY_MS;
    await seed.insert("long", createdAt, createdAt + 90 * DAY_MS);

    await seed.migrate();

    expect(await seed.memo("long")).toEqual({
      content: "long",
      createdAt,
      expiresAt: memoExpiresAt(new Date(createdAt)).getTime(),
    });
  });

  it("頭打ちにすると期限を過ぎるセクションは、期限が過去になる (見えなくなり、後始末で消える)", async ({
    seed,
  }) => {
    const createdAt = NOW - 45 * DAY_MS;
    await seed.insert("overdue", createdAt, createdAt + 90 * DAY_MS);

    await seed.migrate();

    expect((await seed.memo("overdue"))?.expiresAt).toBe(createdAt + MEMO_TTL_DAYS * DAY_MS);
    expect((await seed.memo("overdue"))!.expiresAt).toBeLessThan(NOW);
  });

  it("30 日以下の期限のセクションは変わらない", async ({ seed }) => {
    const createdAt = NOW - 3 * DAY_MS;
    await seed.insert("normal", createdAt, createdAt + MEMO_TTL_DAYS * DAY_MS);
    await seed.insert("short", createdAt, createdAt + 7 * DAY_MS);

    await seed.migrate();

    expect((await seed.memo("normal"))?.expiresAt).toBe(createdAt + MEMO_TTL_DAYS * DAY_MS);
    expect((await seed.memo("short"))?.expiresAt).toBe(createdAt + 7 * DAY_MS);
  });

  it("もう期限を過ぎて中身が消えたセクションは変わらない", async ({ seed }) => {
    const createdAt = NOW - 40 * DAY_MS;
    await seed.insert("expired", createdAt, createdAt + 7 * DAY_MS, "");

    await seed.migrate();
    await seed.migrate();

    expect(await seed.memo("expired")).toEqual({
      content: "",
      createdAt,
      expiresAt: createdAt + 7 * DAY_MS,
    });
  });
});
