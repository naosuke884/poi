import type { E2EConfig } from "e2e";

import { engine } from "./tests/web-engine";

// 本番ビルドを vp preview (本物の Worker とローカル D1) で動かして見るテスト (npm run test:production)。
// public/_headers の CSP は vp dev では付かず (dev は Solid のプラグインが開発用のスクリプト (virtual:solid-performance-tracks) も
// 入れるので、付けても本番と同じにはならない)、vp preview なら付く。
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
          // npm run preview はビルドしてから vp preview を起動する。古いビルドのまま通らないよう、起動のたびにビルドし直す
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
