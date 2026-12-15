import { cloudflare } from "@cloudflare/vite-plugin";
import solid from "@solidjs/vite-plugin";
import reylo from "reylo/vite";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig, lazyPlugins } from "vite-plus";

import { LANDING_HTML, prerenderPages } from "./vite-plugins/prerender-pages.ts";

export default defineConfig({
  fmt: {
    printWidth: 100,
    sortImports: {},
    // Markdown は整形しない (表の桁揃えなどで文書の差分が大きくなるため。Biome のときも対象外だった)
    ignorePatterns: [
      "**/*.md",
      // worker/site/head.ts が 1 行の <meta> を前提に書き換えるので、属性ごとに折り返させない
      "index.html",
      "worker/auth/schema.ts",
      "drizzle/**",
      "public/**",
    ],
  },
  lint: {
    plugins: ["typescript", "unicorn", "oxc", "jsx-a11y"],
    jsPlugins: [
      { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
      "./lint-plugins/route-colocation.ts",
      "eslint-plugin-solid",
    ],
    settings: {
      solid: { version: 2 },
      // Solid は <label for> と書く。jsx-a11y/label-has-associated-control は既定で htmlFor しか見ない
      "jsx-a11y": { attributes: { for: ["htmlFor", "for"] } },
    },
    ignorePatterns: ["worker/auth/schema.ts", "drizzle/**", "public/**"],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      "poi/no-cross-route-import": "error",
      // eslint-plugin-solid の configs/v2 (0.20.1) と同じ。oxlint は ESLint の flat config を extends できないので書き並べる
      "solid/jsx-no-duplicate-props": "error",
      "solid/jsx-no-undef": "error",
      "solid/jsx-uses-vars": "error",
      // ref={el} は Solid のコンパイラが代入するので、コアの規則の代わりに solid/no-unassigned-vars で見る
      "no-unassigned-vars": "off",
      "solid/no-unassigned-vars": "error",
      "solid/no-unknown-namespaces": "error",
      "solid/validate-jsx-nesting": "error",
      "solid/no-innerhtml": "error",
      "solid/jsx-no-script-url": "error",
      "solid/components-return-once": "warn",
      "solid/no-destructure": "error",
      "solid/prefer-for": "error",
      "solid/reactivity": "warn",
      "solid/event-handlers": "error",
      "solid/imports": "warn",
      "solid/style-prop": "warn",
      "solid/no-react-specific-props": "error",
      "solid/self-closing-comp": "warn",
      "solid/removed-api": "error",
      "solid/no-single-arg-create-effect": "error",
      "solid/no-store-mutation-outside-setter": "error",
      "solid/no-write-in-pure-computation": "error",
      "solid/no-unused-signal": "warn",
      "solid/no-accessor-as-prop": "error",
      "solid/no-boolean-enumerated-attribute": "error",
      "solid/prefer-structured-class": "warn",
      // CodeMirror のコマンドや vi.fn() は this を使わない関数なので、メソッドを外して渡しても壊れない
      "typescript/unbound-method": "off",
      // ライブリージョンは <span role="status"> などで作る。<output> にするとフォームに属する要素になり意味が変わる。
      // まとめの区切りは中に見出しの文字を持つので <hr> にできない (中身を持てない)
      "jsx-a11y/prefer-tag-over-role": "off",
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/routes/**", "@/routes/**"],
              message:
                "src/routes の外 (src/components, src/lib など) からルートの部品を import しない。共有するなら src/components / src/lib へ移す (route-colocation skill)",
            },
          ],
        },
      ],
    },
    overrides: [
      {
        // ルートの表はすべてのページと外枠を集める唯一の場所。
        // 手で書くファイルなので lint の対象には残し、routes の中を import する規則だけ外す
        files: ["src/router.tsx"],
        rules: { "no-restricted-imports": "off", "poi/no-cross-route-import": "off" },
      },
      {
        // 画面側の保存の手順 (板のルートの -lib にある純粋な関数) を本物の worker のルートに当てるテスト。
        // 型は tsconfig.worker-src-test.json で見る
        files: ["worker/board/concurrent-saves.test.ts"],
        rules: { "no-restricted-imports": "off", "poi/no-cross-route-import": "off" },
      },
      {
        files: ["shared/**"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: ["@/**", "@worker/**", "**/src/**", "**/worker/**"],
                  message:
                    "shared/ は src (ブラウザ) と worker (Workers) の両方から使うので、どちらにも依存しない",
                },
              ],
            },
          ],
        },
      },
    ],
    options: { typeAware: true, typeCheck: true },
  },
  server: {
    // dev container 内で動かすため、コンテナ外 (ホスト) からもアクセスできるよう全インターフェースで待ち受ける
    host: true,
    // ホスト側は 5173 前提でポートフォワードしている。塞がっていたら別ポートに黙って移らず失敗させる
    port: 5173,
    strictPort: true,
  },
  resolve: {
    // tsconfig.app.json の "paths" ("@/*" -> "./src/*", "@worker/*" -> "./worker/*", "@shared/*" -> "./shared/*") を Vite でも解決する
    tsconfigPaths: true,
  },
  plugins: lazyPlugins(() => [
    solid(),
    // .sql の import を Reylo のクエリにする。cloudflare() より前に置かないと、cloudflare() が .sql をテキストのモジュールにする
    reylo(),
    cloudflare(),
    // ランディングや使い方などを HTML にした landing.html・docs/guide.html などをクライアントの出力先に出す (issue #157)。
    // VitePWA の precache に入るよう前に置く
    prerenderPages(),
    // PWA: manifest.webmanifest と Service Worker (sw.js) をクライアントの出力先に生成する。
    // cloudflare() がクライアントを出力した後 (closeBundle) に動くので、この順で置く
    VitePWA({
      // 新しい SW はユーザーが「リロード」を押すまで待機させる (prompt)。
      // autoUpdate (skipWaiting + clientsClaim) だと旧 precache が即座に消え、開いたままの旧ページの
      // 遅延チャンク読み込みが失敗しうるため。PwaUpdateBanner が needRefresh を見てバナーを出す
      registerType: "prompt",
      // SW の登録は src/routes/(root)/-components/PwaUpdateBanner.tsx の useRegisterSW で行うので、登録スクリプトは注入しない
      injectRegister: null,
      manifest: {
        name: "poi",
        short_name: "poi",
        description: "メモの一時置き場",
        lang: "ja",
        display: "standalone",
        // 板から開く。この変更前にホーム画面に追加した人は / から開くが、ランディングが板へ転送する (issue #156)
        start_url: "/board",
        scope: "/",
        // theme_color は出さない (undefined で VitePWA の既定値 #42b883 を消す。ビルド時に「インストールできない」と
        // 警告が出るが、Chrome のインストール条件に theme_color は無い)。Android の Chrome はホーム画面のアプリの
        // 下端のナビゲーションバーをマニフェストの theme_color で塗り、マニフェストにはダーク用の色を書けないので、
        // 白を書くとダークモードで下端だけ白くなる。書かなければ OS の配色に従う。上のバーの色は index.html の
        // <meta name="theme-color"> が配色ごとに決める
        theme_color: undefined,
        // 起動時のスプラッシュの色。ページ背景 (light の白) に合わせる
        background_color: "#ffffff",
        icons: [
          { src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // 静的アセット (/assets/* など) は precache
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        // og.png は SNS のクローラー向け (index.html の og:image)。アプリでは使わないので precache しない
        globIgnores: ["og.png"],
        // ナビゲーションは index.html にフォールバック (SPA)。
        // /api/* (認証付き) は SW を介さずネットワークへ。
        // 拡張子付きのパス (/og.png をブラウザで直接開いたときなど) もフォールバックせずネットワークへ
        navigateFallback: "/index.html",
        // / (末尾が / の URL) は precache の landing.html で返す (ランディングを描いた HTML。issue #157)。
        // precache の照合は navigateFallback より先なので、/ だけがこちらになる。
        // /docs/guide は Workbox の cleanURLs (既定で有効) が .html を補って precache の docs/guide.html で返す
        directoryIndex: LANDING_HTML,
        navigateFallbackDenylist: [/^\/api\//, /\.[a-z0-9]+$/i],
        // runtimeCaching は定義しない: precache 対象外 (= /api/* を含む) は SW がキャッシュせず
        // そのままネットワークに流れる (NetworkOnly 相当)。認証付きレスポンスをキャッシュ事故させないため
      },
    }),
  ]),
});
