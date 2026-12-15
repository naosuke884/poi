// Written by `reylo generate typescript` from worker/board/tag-queries/*.sql: edit the queries and run it again, never this file.
import * as reylo from "reylo/module";
import type { Query, QueryColumns } from "reylo";

/**
 * ```sql
 * delete from tag where user_id = :user_id and id = :id
 * ```
 */
export const deleteTag = reylo.defineSqliteQuery({
  sql: "delete from tag where user_id = :user_id and id = :id\n",
  params: ["user_id","id"],
  cardinality: "none",
  text: "delete from tag where user_id = ? and id = ?",
  order: ["user_id","id"],
  marks: [[32,33],[43,44]],
  inputs: {"user_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "worker/board/tag-queries/delete_tag.sql",
  sqlcommenter: true,
  drivers: [reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.d1Driver],
}) as Query<{ user_id: string; id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["created_at"] | readonly ["icon"] | readonly ["id"] | readonly ["name"] | readonly ["rowid"] | readonly ["user_id"] | readonly ["user_id", "name"]; table: "tag" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["created_at"] | readonly ["icon"] | readonly ["id"] | readonly ["name"] | readonly ["user_id"]; table: "tag" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "tag" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tag" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["user_id", "name"]; table: "tag" };
}>> & QueryColumns<deleteTag.Row> & {
  readonly source: string;
  readonly "~standard": deleteTag.StandardQuery;
};
export declare namespace deleteTag {
  type Params = { user_id: string; id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["created_at"] | readonly ["icon"] | readonly ["id"] | readonly ["name"] | readonly ["rowid"] | readonly ["user_id"] | readonly ["user_id", "name"]; table: "tag" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["created_at"] | readonly ["icon"] | readonly ["id"] | readonly ["name"] | readonly ["user_id"]; table: "tag" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "tag" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tag" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["user_id", "name"]; table: "tag" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * 上限と名前の重なりの確認を insert と同じ文で行う (先に確かめるだけだと、同時に来た登録が両方通って上限を超える)
 *
 * ```sql
 * insert into tag (id, user_id, name, icon, created_at)
 * select :id, :user_id, :name, :icon, :created_at
 * where (select count(*) from tag where user_id = :user_id) < :max_registered
 *   and not exists (select 1 from tag where user_id = :user_id and name = :name)
 * ```
 */
export const insertTag = reylo.defineSqliteQuery({
  sql: "-- 上限と名前の重なりの確認を insert と同じ文で行う (先に確かめるだけだと、同時に来た登録が両方通って上限を超える)\ninsert into tag (id, user_id, name, icon, created_at)\nselect :id, :user_id, :name, :icon, :created_at\nwhere (select count(*) from tag where user_id = :user_id) < :max_registered\n  and not exists (select 1 from tag where user_id = :user_id and name = :name)\n",
  params: ["id","user_id","name","icon","created_at","max_registered"],
  cardinality: "none",
  text: "-- 上限と名前の重なりの確認を insert と同じ文で行う (先に確かめるだけだと、同時に来た登録が両方通って上限を超える)\ninsert into tag (id, user_id, name, icon, created_at)\nselect ?, ?, ?, ?, ?\nwhere (select count(*) from tag where user_id = ?) < ?\n  and not exists (select 1 from tag where user_id = ? and name = ?)",
  order: ["id","user_id","name","icon","created_at","user_id","max_registered","user_id","name"],
  marks: [[126,127],[129,130],[132,133],[135,136],[138,139],[188,189],[193,194],[247,248],[260,261]],
  inputs: {"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false},"user_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false},"name":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false},"icon":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false},"created_at":{"type":{"kind":"integer","bits":64},"kind":"int","nullable":false},"max_registered":{"type":{"kind":"integer","bits":64},"kind":"int","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "worker/board/tag-queries/insert_tag.sql",
  sqlcommenter: true,
  drivers: [reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.d1Driver],
}) as Query<{ id: string; user_id: string; name: string; icon: string; created_at: number; max_registered: number }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["created_at"] | readonly ["icon"] | readonly ["id"] | readonly ["name"] | readonly ["rowid"] | readonly ["user_id"] | readonly ["user_id", "name"]; table: "tag" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["created_at"] | readonly ["icon"] | readonly ["id"] | readonly ["name"] | readonly ["user_id"]; table: "tag" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "tag" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tag" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["user_id", "name"]; table: "tag" };
}>> & QueryColumns<insertTag.Row> & {
  readonly source: string;
  readonly "~standard": insertTag.StandardQuery;
};
export declare namespace insertTag {
  type Params = { id: string; user_id: string; name: string; icon: string; created_at: number; max_registered: number };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["created_at"] | readonly ["icon"] | readonly ["id"] | readonly ["name"] | readonly ["rowid"] | readonly ["user_id"] | readonly ["user_id", "name"]; table: "tag" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["created_at"] | readonly ["icon"] | readonly ["id"] | readonly ["name"] | readonly ["user_id"]; table: "tag" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "tag" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tag" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["user_id", "name"]; table: "tag" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * 同じ名前のタグがもうあれば変えない (一意のインデックスの違反で失敗させない)
 *
 * ```sql
 * update tag set name = :name, icon = :icon
 * where user_id = :user_id
 *   and id = :id
 *   and not exists (select 1 from tag where user_id = :user_id and name = :name)
 * ```
 */
export const renameTag = reylo.defineSqliteQuery({
  sql: "-- 同じ名前のタグがもうあれば変えない (一意のインデックスの違反で失敗させない)\nupdate tag set name = :name, icon = :icon\nwhere user_id = :user_id\n  and id = :id\n  and not exists (select 1 from tag where user_id = :user_id and name = :name)\n",
  params: ["name","icon","user_id","id"],
  cardinality: "none",
  text: "-- 同じ名前のタグがもうあれば変えない (一意のインデックスの違反で失敗させない)\nupdate tag set name = ?, icon = ?\nwhere user_id = ?\n  and id = ?\n  and not exists (select 1 from tag where user_id = ? and name = ?)",
  order: ["name","icon","user_id","id","user_id","name"],
  marks: [[65,66],[75,76],[93,94],[106,107],[160,161],[173,174]],
  inputs: {"name":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false},"icon":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false},"user_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false},"id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "worker/board/tag-queries/rename_tag.sql",
  sqlcommenter: true,
  drivers: [reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.d1Driver],
}) as Query<{ name: string; icon: string; user_id: string; id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["created_at"] | readonly ["icon"] | readonly ["id"] | readonly ["name"] | readonly ["rowid"] | readonly ["user_id"] | readonly ["user_id", "name"]; table: "tag" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["created_at"] | readonly ["icon"] | readonly ["id"] | readonly ["name"] | readonly ["user_id"]; table: "tag" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "tag" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tag" };
  "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["user_id", "name"]; table: "tag" };
}>> & QueryColumns<renameTag.Row> & {
  readonly source: string;
  readonly "~standard": renameTag.StandardQuery;
};
export declare namespace renameTag {
  type Params = { name: string; icon: string; user_id: string; id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["created_at"] | readonly ["icon"] | readonly ["id"] | readonly ["name"] | readonly ["rowid"] | readonly ["user_id"] | readonly ["user_id", "name"]; table: "tag" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["created_at"] | readonly ["icon"] | readonly ["id"] | readonly ["name"] | readonly ["user_id"]; table: "tag" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "tag" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "tag" };
    "SQLITE_CONSTRAINT_UNIQUE": { columns: readonly ["user_id", "name"]; table: "tag" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}

/**
 * 登録済みのタグ (登録した順)。API はこの形の配列をそのまま返す
 *
 * ```sql
 * select id, name, icon
 * from tag
 * where user_id = :user_id
 * order by created_at, name
 * ```
 */
export const selectTags = reylo.defineSqliteQuery({
  sql: "-- 登録済みのタグ (登録した順)。API はこの形の配列をそのまま返す\nselect id, name, icon\nfrom tag\nwhere user_id = :user_id\norder by created_at, name\n",
  params: ["user_id"],
  cardinality: "many",
  readOnly: true,
  text: "-- 登録済みのタグ (登録した順)。API はこの形の配列をそのまま返す\nselect id, name, icon\nfrom tag\nwhere user_id = ?\norder by created_at, name",
  order: ["user_id"],
  marks: [[85,86]],
  inputs: {"user_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false}},
  columns: [["id","text"],["name","text"],["icon","text"]],
  row: (v) => ({ "id": v[0], "name": v[1], "icon": v[2] }),
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  outer: {"order":true},
  source: "worker/board/tag-queries/select_tags.sql",
  sqlcommenter: true,
  drivers: [reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.d1Driver],
}) as Query<{ user_id: string }, { id: string; name: string; icon: string }, "many", "sqlite", import("reylo").SqliteQueryError<{}>> & QueryColumns<selectTags.Row> & {
  readonly source: string;
  readonly "~standard": selectTags.StandardQuery;
};
export declare namespace selectTags {
  type Params = { user_id: string };
  type Row = { id: string; name: string; icon: string };
  type QueryError = import("reylo").SqliteQueryError<{}>;
  interface StandardQuery { readonly query: { readonly columns: readonly [{ readonly name: "id"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "name"; decode(value: string | number | bigint | Uint8Array): string }, { readonly name: "icon"; decode(value: string | number | bigint | Uint8Array): string }] } }
}

/**
 * ```sql
 * update memo set tag_id = null where user_id = :user_id and tag_id = :tag_id
 * ```
 */
export const untagMemos = reylo.defineSqliteQuery({
  sql: "update memo set tag_id = null where user_id = :user_id and tag_id = :tag_id\n",
  params: ["user_id","tag_id"],
  cardinality: "none",
  text: "update memo set tag_id = null where user_id = ? and tag_id = ?",
  order: ["user_id","tag_id"],
  marks: [[46,47],[61,62]],
  inputs: {"user_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false},"tag_id":{"type":{"kind":"string","encoding":"UTF-8","ill_formed":true},"kind":"text","nullable":false}},
  columns: [],
  valueChecks: { nonFinite: reylo.nonFiniteCheck },
  source: "worker/board/tag-queries/untag_memos.sql",
  sqlcommenter: true,
  drivers: [reylo.durableObjectDriver, reylo.syncSqliteDriver, reylo.d1Driver],
}) as Query<{ user_id: string; tag_id: string }, never, "none", "sqlite", import("reylo").SqliteQueryError<{
  "SQLITE_CONSTRAINT": { columns: readonly ["content"] | readonly ["created_at"] | readonly ["expires_at"] | readonly ["id"] | readonly ["position"] | readonly ["rowid"] | readonly ["updated_at"] | readonly ["user_id"]; table: "memo" };
  "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["content"] | readonly ["created_at"] | readonly ["expires_at"] | readonly ["id"] | readonly ["position"] | readonly ["updated_at"] | readonly ["user_id"]; table: "memo" };
  "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "memo" };
  "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "memo" };
}>> & QueryColumns<untagMemos.Row> & {
  readonly source: string;
  readonly "~standard": untagMemos.StandardQuery;
};
export declare namespace untagMemos {
  type Params = { user_id: string; tag_id: string };
  type Row = never;
  type QueryError = import("reylo").SqliteQueryError<{
    "SQLITE_CONSTRAINT": { columns: readonly ["content"] | readonly ["created_at"] | readonly ["expires_at"] | readonly ["id"] | readonly ["position"] | readonly ["rowid"] | readonly ["updated_at"] | readonly ["user_id"]; table: "memo" };
    "SQLITE_CONSTRAINT_NOTNULL": { columns: readonly ["content"] | readonly ["created_at"] | readonly ["expires_at"] | readonly ["id"] | readonly ["position"] | readonly ["updated_at"] | readonly ["user_id"]; table: "memo" };
    "SQLITE_CONSTRAINT_PRIMARYKEY": { columns: readonly ["id"]; table: "memo" };
    "SQLITE_CONSTRAINT_ROWID": { columns: readonly ["rowid"]; table: "memo" };
  }>;
  interface StandardQuery { readonly query: { readonly columns: readonly [] } }
}
