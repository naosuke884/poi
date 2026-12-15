import { readdirSync, readFileSync } from "node:fs";

import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { test as base } from "vite-plus/test";

import { COMPATIBILITY_DATE, COMPATIBILITY_FLAGS } from "../cloudflare.config";

/** reylo/migrations の migration をファイル名の順にすべて流す (cf d1 migrations apply と同じ順) */
async function applyMigrations(db: D1Database) {
  for (const file of readdirSync("reylo/migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    // D1 の exec は 1 行を 1 文として流すので、行末の ; で文に分ける。cf d1 migrations apply の分け方
    // (文字列やトリガーの中の ; を見分ける) は使わない: いまのマイグレーションはトリガーも ; を含む文字列も持たない
    const statements = readFileSync(`reylo/migrations/${file}`, "utf8")
      .split(/;\s*$/m)
      .filter((s) => s.trim() !== "");
    await db.batch(statements.map((s) => db.prepare(s)));
  }
}

/**
 * `db` を使うテストごとに、migration だけ流した空のローカル D1 (Miniflare。workerd の SQLite で、
 * 1 文あたりのバインド数 100 などの上限も本番と同じくかかる) を立て、テストが終わったら捨てる。
 * ファイルで 1 つを共有して beforeEach で消す形だと、消し忘れた表の行が次のテストに残り、テストの順で結果が変わる。
 * 立てて migration を流すのは 1 回 0.3 秒ほど
 */
// oxlint-disable-next-line no-empty-pattern -- Vitest はフィクスチャの依存を第 1 引数の分割代入から読むので、依存が無くても {} が要る
export const test = base.extend("db", async ({}, { onCleanup }) => {
  // cloudflare.config.ts を読む @cloudflare/vitest-pool-workers は使わない。テストを workerd の中で動かすので、
  // node で動かしている他のテスト (src の純粋な関数を読むものなど) と同じ project に置けない。
  // テストが要るのは D1 だけなので、D1 だけを持つ空の Worker を立てる
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      compatibilityDate: COMPATIBILITY_DATE,
      compatibilityFlags: COMPATIBILITY_FLAGS,
      modules: true,
      script: "export default {}",
      d1Databases: ["DB"],
    }),
  );
  onCleanup(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  await applyMigrations(db);
  return db;
});

/**
 * D1 は beforeEach で立て、その時間切れ (30 秒) で待つ。テストは beforeEach が立てた同じ D1 を受け取る。
 * フィクスチャはテスト本体と同じ時間切れ (5 秒) の中で準備されるが、Vitest にはフィクスチャだけに別の時間切れを
 * 付ける手段が無い。CI では並列のワーカーが同時に workerd を立てて準備が 5 秒を超え、本体は一瞬で終わるテストが
 * 落ちていた (HAY-251)。testTimeout を延ばすと本体の遅さまで見逃し、並列数を絞るとテスト全体が遅くなるので、どちらも取らない。
 * 代わりに、このファイルの test を読むファイルでは、db を受け取らないテストにも D1 を立てる
 */
test.beforeEach(({ db }) => {
  void db;
}, 30_000);
