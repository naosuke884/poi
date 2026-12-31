import { claudeCode } from "@e2e-dev/acp";
import type { E2EConfig } from "e2e";

import { engine } from "./tests/web-engine";

// e2e (tester-army/e2e) のテスト (npm run test:e2e)。agent.act / agent.assert で自然文の目標を AI に操作させ、
// 結果は locator の expect で確かめる。a11y のテスト (tests/a11y.e2e.ts、npm run test:a11y) もここで動く。
// 本番ビルドで見るテスト (tests/production.e2e.ts) は、起動するアプリが違うので e2e.production.config.ts で動かす。
// 普段の dev サーバー (:5173) とぶつからないよう、専用のポートで起動する
const PORT = 5175;

export default {
  tests: ["tests/**/*.e2e.ts", "!tests/production.e2e.ts"],
  targets: [
    {
      engine,
      app: {
        // seed-session.mjs の Cookie は localhost 向けに作るので、127.0.0.1 ではなく localhost にする
        url: `http://localhost:${PORT}`,
        command: {
          executable: "npx",
          args: ["vp", "dev", "--port", String(PORT), "--strictPort"],
          startupTimeout: 120_000,
          reuseExisting: true,
          log: ".e2e/logs/app.log",
        },
      },
    },
  ],
  // テストは同じテストユーザーの板を書き換えるので、並列にしない
  workers: 1,
  // AI のステップは、手元の Claude Code のログインで動かす (API キーを持たずに済む)。
  // CI には Claude Code のログインが無いので、CI では AI を使うテスト (tag: agent) を外して回す
  agents: { default: { executor: claudeCode({ model: "sonnet" }) } },
} satisfies E2EConfig;
