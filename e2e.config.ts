import { claudeCode } from "@e2e-dev/acp";
import type { E2EConfig } from "e2e";

import { engine } from "./tests/web-engine";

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
  // API キーを持たずに済むよう、AI のステップは手元の Claude Code のログインで動かす
  agents: { default: { executor: claudeCode({ model: "sonnet" }) } },
} satisfies E2EConfig;
