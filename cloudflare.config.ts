import { bindings, defineConfig, triggers } from "cf/config";

// メンテナの本番 D1 の id。セルフホストするときは `npx cf d1 create --name poi` で作った自分の id に置き換え
// (package.json の db:migrate:* の id も)、`npm run db:migrate:remote` でマイグレーションを適用する
export const D1_DATABASE_ID = "95b1e126-5ae4-418a-8b4f-0c9de8c4533d";

// worker/d1-test.ts のテスト用の D1 も同じ設定で立てる
export const COMPATIBILITY_DATE = "2026-08-27";
export const COMPATIBILITY_FLAGS = ["nodejs_compat"];

export default defineConfig({
  // mode は Vite の dev server で "development"、ビルド (デプロイするもの) で "production"
  worker: ({ mode }) => ({
    name: "poi",
    compatibilityDate: COMPATIBILITY_DATE,
    compatibilityFlags: COMPATIBILITY_FLAGS,
    entrypoint: "./worker/index.ts",
    // メンテナの本番ドメイン (ゾーンが同じアカウントにあること)。入口を 1 つにするため workers.dev の URL は無効化している。
    // セルフホストするときは自分のドメインに置き換えるか、domains を消して workersDev を true にする
    domains: ["poinote.app"],
    workersDev: false,
    observability: { enabled: true },
    assets: {
      // 静的アセットに無いパスは Worker に渡す (worker/site/pages.ts が index.html を返し、知らないパスは 404 にする)。
      // "single-page-application" だと存在しないパスにも index.html を 200 で返してしまう (ソフト 404。issue #141)
      notFoundHandling: "none",
      // /index.html・/landing.html を / や /landing へ転送しない (既定の auto-trailing-slash は転送する)。
      // Service Worker の precache は /index.html を取りに行くが、転送されると / (Worker) がランディング
      // (landing.html) を返し、板などのページの代わりに出る空の HTML がランディングになってしまう (issue #157)
      htmlHandling: "none",
      // / は、ログイン済み (セッション Cookie がある) なら板 (/board) へ 302 で転送するため Worker を通す
      // (worker/site/pages.ts。issue #156)。パターンはパス全体との一致なので /* ではなく / だけに効く
      runWorkerFirst: ["/", "/api/*"],
    },
    // 期限切れメモの物理削除 (worker/index.ts の scheduled ハンドラ) を毎時 0 分に実行する
    triggers: [triggers.scheduled({ schedule: "0 * * * *" })],
    env: {
      ASSETS: bindings.assets(),
      // 値はローカルでは .dev.vars、本番では Worker のシークレット (`npx cf workers secrets update <名前> --worker poi`) から入る。
      // ここに書いたものしか .dev.vars から渡らず、本番に無ければデプロイが止まる
      BETTER_AUTH_SECRET: bindings.secret(),
      // Google の OAuth クライアントには `https://<ドメイン>/api/auth/callback/google` を redirect URI として追加する
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      // 任意のものは dev server でだけ書く (無ければ警告だけ出る)。ビルドにも書くと、本番に無いときデプロイが止まる。
      // 型は worker/env.d.ts に置く。TYPESAFE_API_KEY (タグのアイコンを選ぶ Jev のキー) は本番にだけ置き、ここには書かない
      // (dev server では下の JEV_MOCK で手元の Jev に答えさせる)
      ...(mode === "development" && {
        BETTER_AUTH_URL: bindings.secret(),
        // タグのアイコンを本物の Jev ではなく worker/board/jev-mock.ts に選ばせる。キーが無いことを合図にしないのは、
        // 本番でキーが消えたときに、それらしいアイコンを黙って付けてしまうため。Vite の import.meta.env.MODE で
        // 分けないのは、テスト (vitest) でも開発扱いになりうるうえ、ほかのバインディングと同じく c.env から読めるようにするため
        JEV_MOCK: bindings.json(true),
      }),
      DB: bindings.d1({ name: "poi", id: D1_DATABASE_ID }),
      // API のレート制限 (worker/rate-limit.ts、worker/index.ts で付ける)。数えるのは Cloudflare のロケーションごと。
      // namespace はアカウント内で一意な整数 (同じ値の binding はカウンタを共有する)。ダッシュボードでの設定は要らない。
      // period は 10 か 60 秒しか選べない。しきい値は HAY-34 で決めたもの
      // PUT /api/board: ユーザーごと。自動保存は入力停止から 1 秒待つので、普通に書いていれば 10 秒で 10 回ほど
      BOARD_RATE_LIMITER: bindings.rateLimit({
        namespace: "1001",
        simple: { limit: 20, period: 10 },
      }),
      // POST / PATCH / DELETE /api/tags: ユーザーごと。1002 は使わない (以前の SETTINGS_RATE_LIMITER の id。
      // 前の版の Worker がまだ動いている間に同じ id を使うと、別の上限のカウンタと混ざる)
      TAGS_RATE_LIMITER: bindings.rateLimit({
        namespace: "1005",
        simple: { limit: 30, period: 60 },
      }),
      // POST /api/link-preview: ユーザーごと (板を開くたびに、見えているリンクの数だけ来る)
      LINK_PREVIEW_RATE_LIMITER: bindings.rateLimit({
        namespace: "1004",
        simple: { limit: 60, period: 60 },
      }),
      // /api/auth/*: IP アドレスごと (未ログインでも来るのでユーザーでは数えられない)
      AUTH_RATE_LIMITER: bindings.rateLimit({
        namespace: "1003",
        simple: { limit: 30, period: 60 },
      }),
      // POST /api/auth/oauth2/token・revoke: IP アドレスごと。claude.ai などは、そのクライアントのサーバーから
      // すべての利用者の分のトークンの取り直しを送るので、AUTH_RATE_LIMITER (ログインの入口) とは分けて多めに取る
      OAUTH_TOKEN_RATE_LIMITER: bindings.rateLimit({
        namespace: "1007",
        simple: { limit: 300, period: 60 },
      }),
      // /mcp: ユーザーごと (worker/mcp/routes.ts で、アクセストークンを確かめた後に数える)
      MCP_RATE_LIMITER: bindings.rateLimit({
        namespace: "1006",
        simple: { limit: 60, period: 60 },
      }),
    },
  }),
});
