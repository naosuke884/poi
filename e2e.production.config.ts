import type { E2EConfig } from "e2e";

import { engine } from "./tests/web-engine";

// vp dev で見ないのは、public/_headers の CSP が vp dev では付かないため (dev は Solid のプラグインが開発用のスクリプト
// (virtual:solid-performance-tracks) も入れるので、付けても本番と同じにはならない)。
// e2e.config.ts の target に足さないのは、足すとほかのテストもすべて本番ビルドで動き、ビルドを待つことになるため。
// verifying-in-app skill の手動の preview (:4173) とぶつからないよう、隣のポートにする
const PORT = 4174;

export default {
  tests: ["tests/auth.setup.e2e.ts", "tests/production.e2e.ts"],
  targets: [
    {
      name: "production",
      engine,
      app: {
        url: `http://localhost:${PORT}`,
        command: {
          // vp preview を直接起動しないのは、古いビルドのまま通らないよう、起動のたびにビルドし直すため
          executable: "npm",
          args: ["run", "preview", "--", "--port", String(PORT), "--strictPort"],
          startupTimeout: 300_000,
          reuseExisting: true,
          log: ".e2e/logs/production.log",
        },
      },
    },
  ],
  // e2e.config.ts の結果と同じ CI の job で残すので、置き場所を分ける
  output: ".e2e/production",
  workers: 1,
} satisfies E2EConfig;
