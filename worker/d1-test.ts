import { readdirSync, readFileSync } from "node:fs";

import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { test as base } from "vite-plus/test";

import { COMPATIBILITY_DATE, COMPATIBILITY_FLAGS } from "../cloudflare.config";

async function applyMigrations(db: D1Database) {
  for (const file of readdirSync("drizzle")
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    const statements = readFileSync(`drizzle/${file}`, "utf8").split("--> statement-breakpoint");
    await db.batch(statements.map((s) => db.prepare(s)));
  }
}

// ファイルで 1 つを共有して beforeEach で消す形にしないのは、消し忘れた表の行が次のテストに残り、
// テストの順で結果が変わるため
// oxlint-disable-next-line no-empty-pattern -- Vitest はフィクスチャの依存を第 1 引数の分割代入から読むので、依存が無くても {} が要る
export const test = base.extend("db", async ({}, { onCleanup }) => {
  // @cloudflare/vitest-pool-workers を使わないのは、テストを workerd の中で動かすので、
  // node で動かしている他のテスト (src の純粋な関数を読むものなど) と同じ project に置けないため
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

// フィクスチャの準備はテスト本体と同じ時間切れ (5 秒) に含まれ、Vitest にはフィクスチャだけに別の時間切れを付ける
// 手段が無い。CI では準備が 5 秒を超えていた (HAY-251)。testTimeout を延ばさないのは本体の遅さまで見逃すため、
// 並列数を絞らないのはテスト全体が遅くなるため
test.beforeEach(({ db }) => {
  void db;
}, 30_000);
