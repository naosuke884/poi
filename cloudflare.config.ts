import { bindings, defineConfig, triggers } from "cf/config";

// メンテナの本番 D1 の id。セルフホストするときは `npx cf d1 create --name poi` で作った自分の id に置き換え
// (package.json の db:migrate:* の id も)、`npm run db:migrate:remote` でマイグレーションを適用する
export const D1_DATABASE_ID = "95b1e126-5ae4-418a-8b4f-0c9de8c4533d";

export const COMPATIBILITY_DATE = "2026-08-27";
export const COMPATIBILITY_FLAGS = ["nodejs_compat"];

export default defineConfig({
  worker: ({ mode }) => ({
    name: "poi",
    compatibilityDate: COMPATIBILITY_DATE,
    compatibilityFlags: COMPATIBILITY_FLAGS,
    entrypoint: "./worker/index.ts",
    // メンテナの本番ドメイン (ゾーンが同じアカウントにあること)。workers.dev の URL を無効にするのは、入口を 1 つにするため。
    // セルフホストするときは自分のドメインに置き換えるか、domains を消して workersDev を true にする
    domains: ["poinote.app"],
    workersDev: false,
    observability: { enabled: true },
    assets: {
      // "single-page-application" にしないのは、存在しないパスにも index.html を 200 で返してしまうため (ソフト 404。issue #141)
      notFoundHandling: "none",
      // /index.html・/landing.html を / や /landing へ転送しない (既定の auto-trailing-slash は転送する)。
      // Service Worker の precache は /index.html を取りに行くが、転送されると / (Worker) がランディング
      // (landing.html) を返し、板などのページの代わりに出る空の HTML がランディングになってしまう (issue #157)
      htmlHandling: "none",
      // / を静的アセットより先に Worker に通すのは、ログイン済みなら /board へ転送するため (issue #156)。
      // /* と書かないのは、/ だけに効かせるため (パターンはパス全体との一致)
      runWorkerFirst: ["/", "/api/*"],
    },
    triggers: [triggers.scheduled({ schedule: "0 * * * *" })],
    env: {
      ASSETS: bindings.assets(),
      // 値はローカルでは .dev.vars、本番では Worker のシークレット (`npx cf workers secrets update <名前> --worker poi`) から入る。
      // ここに書いたものしか .dev.vars から渡らず、本番に無ければデプロイが止まる
      BETTER_AUTH_SECRET: bindings.secret(),
      // Google の OAuth クライアントには `https://<ドメイン>/api/auth/callback/google` を redirect URI として追加する
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      // 任意のものをビルドにも書くと、本番に無いときデプロイが止まるので、dev server でだけ書く (型は worker/env.d.ts)。
      // TYPESAFE_API_KEY は本番にだけ置くので、ここには書かない
      ...(mode === "development" && {
        BETTER_AUTH_URL: bindings.secret(),
        // 本物の Jev の代わりに worker/board/jev-mock.ts を使う合図。キーが無いことを合図にしないのは、
        // 本番でキーが消えたときに、それらしいアイコンを黙って付けてしまうため。Vite の import.meta.env.MODE で
        // 分けないのは、テスト (vitest) でも開発扱いになりうるうえ、ほかのバインディングと同じく c.env から読めるようにするため
        JEV_MOCK: bindings.json(true),
      }),
      DB: bindings.d1({ name: "poi", id: D1_DATABASE_ID }),
      BOARD_RATE_LIMITER: bindings.rateLimit({
        namespace: "1001",
        simple: { limit: 20, period: 10 },
      }),
      // 1002 は使わない (以前の SETTINGS_RATE_LIMITER の id。
      // 前の版の Worker がまだ動いている間に同じ id を使うと、別の上限のカウンタと混ざる)
      TAGS_RATE_LIMITER: bindings.rateLimit({
        namespace: "1005",
        simple: { limit: 30, period: 60 },
      }),
      LINK_PREVIEW_RATE_LIMITER: bindings.rateLimit({
        namespace: "1004",
        simple: { limit: 60, period: 60 },
      }),
      // ユーザーではなく IP アドレスごとに数えるのは、未ログインでも来るため
      AUTH_RATE_LIMITER: bindings.rateLimit({
        namespace: "1003",
        simple: { limit: 30, period: 60 },
      }),
      // claude.ai などは、そのクライアントのサーバーから
      // すべての利用者の分のトークンの取り直しを送るので、AUTH_RATE_LIMITER (ログインの入口) とは分けて多めに取る
      OAUTH_TOKEN_RATE_LIMITER: bindings.rateLimit({
        namespace: "1007",
        simple: { limit: 300, period: 60 },
      }),
      MCP_RATE_LIMITER: bindings.rateLimit({
        namespace: "1006",
        simple: { limit: 60, period: 60 },
      }),
    },
  }),
});
