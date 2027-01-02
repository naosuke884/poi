import { memoExpiresAt, type TagIcon } from "@shared/constants";
import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import { user } from "../auth/schema";

// auth/schema.ts は Better Auth CLI (npm run auth:schema) が上書きするため、
// アプリ独自のテーブルはこのファイルに定義する。
export const memo = sqliteTable(
  "memo",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => new Date())
      .notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => memoExpiresAt()),
    // 名前ではなく id で持つ: 名前を変えてもセクションの行は変わらないので、開いたままの別の画面の保存と食い違わない。
    // 外部キー (ON DELETE SET NULL) にしないのは、タグの登録を消すときに付けていた行から外す (routes.ts の
    // DELETE /api/tags) のと、保存では登録に無い id を書かない (PUT /api/board) のとで足り、外すことを
    // スキーマの暗黙の動きにせずルートに書いておくため。
    // 列は末尾に足す: PUT /api/board の insert ... select は列をこの定義の順に並べる (routes.ts)
    tagId: text("tag_id"),
    // 日付にしないのは、外れる時刻 (押した端末の次の 0 時) が押した端末の暦で決まり、サーバでは数えられないため
    pinnedUntil: integer("pinned_until", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("memo_userId_expiresAt_idx").on(table.userId, table.expiresAt),
    index("memo_expiresAt_idx").on(table.expiresAt),
  ],
);

// セクション (memo) と別に持つのは、付けたセクションが期限で消えても、登録したタグは選べるまま残すため
export const tag = sqliteTable(
  "tag",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    icon: text("icon").$type<TagIcon>().notNull().default("other"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [uniqueIndex("tag_userId_name_idx").on(table.userId, table.name)],
);

// ユーザーごとにしないのは、答えが名前だけで決まり、別のユーザーが同じ名前を付けたときにも使えるため。
// そのため user に紐付けず、タグの登録を消しても行は残す (有効期限も無い)
export const tagIcon = sqliteTable("tag_icon", {
  name: text("name").primaryKey(),
  icon: text("icon").$type<TagIcon>().notNull(),
});

export const board = sqliteTable("board", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  // 連番にしないのは、同時に来た 2 つの保存が
  // 同じ次の版を名乗れないようにするため (自分が書いた版になっているかで、どちらが通ったかを判定する)
  revision: text("revision").notNull(),
});
