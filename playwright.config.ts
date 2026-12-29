import { defineConfig, devices } from "@playwright/test";

// アクセシビリティ検査 (npm run test:a11y)。実際に描画したページを axe-core で調べ、違反があれば落とす。
// 単体テスト (vitest) とは別に、Vite + Worker の dev サーバーをローカル D1 付きで起動して本物のページを見る。
// 普段の dev サーバー (:5173) とぶつからないよう、専用のポートで起動する
const PORT = 5174;
const baseURL = `http://localhost:${PORT}`;
// 本番ビルド (vp preview) で見るテスト (production.spec.ts) 用。public/_headers の CSP は vp dev では付かず
// (dev は Solid のプラグインが開発用のスクリプト (virtual:solid-performance-tracks) も入れるので、付けても本番と同じにはならない)、vp preview なら付く。
// verifying-in-app skill の手動の preview (:4173) とぶつからないよう、隣のポートにする
const PREVIEW_PORT = 4174;
const PRODUCTION_SPEC = "production.spec.ts";

// ブラウザは dev container の中でローカルに起動する (Chromium は ms-playwright volume。dev-container/compose.yml 参照)。
// playwright-core を明示しているのは @axe-core/playwright の peer だから (明示しないと最新版が別に入り、型が合わなくなる)

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  // テストは同じテストユーザーの板を書き換えるので、並列にしない
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    locale: "ja-JP",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop-light",
      testIgnore: PRODUCTION_SPEC,
      use: { ...devices["Desktop Chrome"], colorScheme: "light" },
    },
    // コントラストは配色ごとに変わるので、ダークモードも見る
    {
      name: "desktop-dark",
      testIgnore: PRODUCTION_SPEC,
      use: { ...devices["Desktop Chrome"], colorScheme: "dark" },
    },
    {
      name: "mobile",
      testIgnore: PRODUCTION_SPEC,
      use: { ...devices["Pixel 7"], colorScheme: "light" },
    },
    {
      name: "production",
      testMatch: PRODUCTION_SPEC,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${PREVIEW_PORT}` },
    },
  ],
  webServer: [
    {
      // 普段の dev サーバー (:5173) が常駐していても起動できるよう、Vite の二重起動のチェックを外す
      // (同じプロジェクトの別の Vite dev プロセスを見つけると止まる。ポートは別なのでぶつからない)
      command: `npx vp dev --port ${PORT} --bypass-lock`,
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // 古いビルドのまま通らないよう、起動のたびにビルドし直す
      command: `npm run build && npx vp preview --port ${PREVIEW_PORT} --strictPort`,
      url: `http://localhost:${PREVIEW_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 300_000,
    },
  ],
});
