import solid from "@solidjs/vite-plugin";
import reylo from "reylo/vite";
import { defineConfig } from "vite-plus";

// 単体テスト (npm test)。アプリのビルド設定 (vite.config.ts) の cloudflare / PWA プラグインは要らないので、
// パスの解決だけ揃えた別設定にする。
// projects は extends しないとルートの resolve を引き継がないので、それぞれに tsconfigPaths を書く
// ("@/*" -> "./src/*", "@worker/*" -> "./worker/*", "@shared/*" -> "./shared/*")
export default defineConfig({
  test: {
    projects: [
      {
        // src は Solid のコンパイラを通し、すべて jsdom で動かす。環境を node のままにすると、プラグインが
        // node のテストにも browser の export 条件を足し、DOM 向けの実装 (Markdown の解析が使う
        // decode-named-character-reference など) を document の無いところで読んで落ちる
        plugins: [solid()],
        resolve: { tsconfigPaths: true },
        test: {
          name: "src",
          include: ["src/**/*.test.{ts,tsx}"],
          environment: "jsdom",
          setupFiles: ["src/lib/jsdom-stubs-test.ts"],
        },
      },
      {
        // worker / shared / lint-plugins には Solid のプラグインを通さない。通すと browser 条件で解決し、
        // Workers や Node で動くものと違うコードを試すことになる
        // worker の .sql の import を Reylo のクエリにする
        plugins: [reylo()],
        resolve: { tsconfigPaths: true },
        test: {
          name: "node",
          include: ["worker/**/*.test.ts", "shared/**/*.test.ts", "lint-plugins/**/*.test.ts"],
          environment: "node",
        },
      },
    ],
  },
});
