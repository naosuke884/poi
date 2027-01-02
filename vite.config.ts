import { cloudflare } from "@cloudflare/vite-plugin";
import solid from "@solidjs/vite-plugin";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig, lazyPlugins } from "vite-plus";

import { LANDING_HTML, prerenderPages } from "./vite-plugins/prerender-pages.ts";

export default defineConfig({
  fmt: {
    printWidth: 100,
    sortImports: {},
    // Markdown は整形しない (表の桁揃えなどで文書の差分が大きくなるため)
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
        // ignorePatterns に入れず規則だけ外すのは、手で書くファイルなので、ほかの規則では見るため
        files: ["src/router.tsx"],
        rules: { "no-restricted-imports": "off", "poi/no-cross-route-import": "off" },
      },
      {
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
    // localhost だけで待ち受けないのは、dev container の外 (ホスト) からも開けるようにするため
    host: true,
    // ホスト側は 5173 前提でポートフォワードしている。塞がっていたら別ポートに黙って移らず失敗させる
    port: 5173,
    strictPort: true,
  },
  resolve: {
    tsconfigPaths: true,
  },
  plugins: lazyPlugins(() => [
    solid(),
    cloudflare(),
    // 出す HTML が VitePWA の precache に入るよう、VitePWA より前に置く
    prerenderPages(),
    // cloudflare() がクライアントを出力した後 (closeBundle) に動くので、この順で置く
    VitePWA({
      // autoUpdate (skipWaiting + clientsClaim) にしないのは、旧 precache が即座に消え、開いたままの旧ページの
      // 遅延チャンク読み込みが失敗しうるため
      registerType: "prompt",
      // 登録スクリプトを注入しないのは、SW の登録は src/routes/(root)/-components/PwaUpdateBanner.tsx の useRegisterSW で行うため
      injectRegister: null,
      manifest: {
        name: "poi",
        short_name: "poi",
        description: "溜まらないメモ帳",
        lang: "ja",
        display: "standalone",
        start_url: "/board",
        scope: "/",
        // theme_color は出さない (undefined で VitePWA の既定値 #42b883 を消す)。マニフェストにはダーク用の色を書けず、
        // 書くと Android の Chrome がホーム画面のアプリの下端のナビゲーションバーをダークモードでもその色で塗る。
        // ビルド時に「インストールできない」と警告が出るが、Chrome のインストール条件に theme_color は無い
        theme_color: undefined,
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
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        // og.png を precache しないのは、SNS のクローラー向けで、アプリでは使わないため
        globIgnores: ["og.png"],
        navigateFallback: "/index.html",
        directoryIndex: LANDING_HTML,
        navigateFallbackDenylist: [/^\/api\//, /\.[a-z0-9]+$/i],
        // runtimeCaching を定義しないのは、認証付きのレスポンス (/api/*) を SW にキャッシュさせないため
      },
    }),
  ]),
});
