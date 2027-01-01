import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";

import { connectionRoutes } from "./auth/connections";
import { authMiddleware } from "./auth/middleware";
import { deleteExpiredAuthRecords } from "./auth/sweep";
import { boardRoutes, tagRoutes } from "./board/routes";
import { sweepExpiredMemos } from "./board/sweep";
import { createDb } from "./db";
import { linkPreviewRoutes } from "./link-preview/routes";
import { mcpRoutes } from "./mcp/routes";
import { rateLimit } from "./rate-limit";
import { servePage } from "./site/pages";
import type { AppEnv } from "./types";

const app = new Hono<AppEnv>();

/**
 * MCP クライアントのサーバーが呼ぶ、トークンの発行 (取り直しを含む) と取り消し。claude.ai などは 1 つのサーバーから
 * すべての利用者の分を送るので、ログインの入口と同じ IP ごとの上限では、利用者が増えると取り直しが断られる
 */
const OAUTH_TOKEN_PATHS = ["/api/auth/oauth2/token", "/api/auth/oauth2/revoke"];

// /api/* のレスポンスにセキュリティ関連のヘッダーを付ける (401 や 404 も含め、authMiddleware より前に置く)。
// 静的アセット側は public/_headers で付ける。iframe 埋め込みの禁止はそちらと値を揃えている。
// HSTS は付けない: Cloudflare のゾーン設定 (Edge Certificates) が全レスポンスに付けて上書きするため。
// JSON を返すだけなので CSP・Permissions-Policy は付けない
app.use("/api/*", secureHeaders({ strictTransportSecurity: false, xFrameOptions: "DENY" }));
// 本文の大きさの上限。文字数の上限 (BOARD_MAX_LENGTH) は JSON を全部読んでから zod で確かめるので、それより前に止める。
// 一番大きい正しい PUT /api/board (2 万文字がすべて \u0001 のような 6 バイトにエスケープされる文字で、1,000 セクションに
// id と createdAt が付く) でも 200KB ほどなので、余裕を持たせて 1MiB にする。セッションを引く (D1 を読む) 前に置く
app.use(
  "/api/*",
  bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) => c.json({ error: "PayloadTooLarge" }, 413),
  }),
);
// 認証の入口 (ログインの開始・OAuth のコールバック・ログアウトなど、D1 に書くもの) は未ログインでも来るので
// IP アドレスで数える。Better Auth のインスタンスを作るより前に止める。cf-connecting-ip が無い (テスト) ときは数えない。
// セッションの確認などの読み込み (GET) は数えない: ページを開くたび・タブに戻るたびに get-session が飛ぶので、
// 数えると普通に使っているだけで上限に当たり、ログアウトしたように見える (CI の a11y で 1 分に 30 回を超えた)
// MCP クライアントのトークンの発行と取り消しは、OAUTH_TOKEN_RATE_LIMITER で別に数える (下)
app.use(
  "/api/auth/*",
  rateLimit(
    (env) => env.AUTH_RATE_LIMITER,
    (c) =>
      (c.req.method === "GET" && !c.req.path.startsWith("/api/auth/callback/")) ||
      OAUTH_TOKEN_PATHS.includes(c.req.path)
        ? null
        : c.req.header("cf-connecting-ip"),
  ),
);
app.on(
  "POST",
  OAUTH_TOKEN_PATHS,
  rateLimit(
    (env) => env.OAUTH_TOKEN_RATE_LIMITER,
    (c) => c.req.header("cf-connecting-ip"),
  ),
);
app.use("/api/*", authMiddleware);
// 書き込みはユーザーごとに数える (セッションを引いた後に置く)。読み込み (GET) は D1 の書き込みも無いので数えない
app.on(
  "PUT",
  "/api/board",
  rateLimit(
    (env) => env.BOARD_RATE_LIMITER,
    (c) => c.get("user")?.id,
  ),
);
// タグの登録・名前の変更・削除もユーザーごとに数える
app.on(
  ["POST", "PATCH", "DELETE"],
  "/api/tags",
  rateLimit(
    (env) => env.TAGS_RATE_LIMITER,
    (c) => c.get("user")?.id,
  ),
);
// リンクのプレビューは、サーバから他のサイトを取りに行くので、ユーザーごとに数える
app.on(
  "POST",
  "/api/link-preview",
  rateLimit(
    (env) => env.LINK_PREVIEW_RATE_LIMITER,
    (c) => c.get("user")?.id,
  ),
);

// Better Auth のエンドポイント (/api/auth/sign-in/social, /api/auth/get-session ...)。
// ログアウト / アカウント削除で cookie を消すのは Better Auth の Set-Cookie と、端末のキャッシュは clearOfflineCaches に任せる。
// Clear-Site-Data は重ねない: Safari は解さず、Set-Cookie で足りるため
app.all("/api/auth/*", (c) => c.get("auth").handler(c.req.raw));

// RPC クライアント (src/lib/api.ts) に型を渡すため、ルートはメソッドチェーンで定義する
const api = new Hono<AppEnv>()
  .route("/board", boardRoutes)
  .route("/tags", tagRoutes)
  .route("/link-preview", linkPreviewRoutes)
  .route("/connections", connectionRoutes);

app.route("/api", api);

// MCP クライアント向けの入口 (/mcp) と、認可の場所を知らせるメタデータ (/.well-known/*)。
// アクセストークンで呼ばれ、セッションの cookie は見ないので、authMiddleware の外に置く
app.route("/", mcpRoutes);

// 未定義の /api/* は 404 JSON。それ以外 (静的アセットに無いパス = /terms などのページと存在しないパス) は
// SPA の index.html を、知らないパスなら 404 で返す (site/pages.ts)
app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: "Not Found" }, 404);
  }
  return servePage(c.req.raw, c.env.ASSETS);
});

// 想定外の例外。既定 (Hono) の text/plain の 500 だと、/api/* だけ { error } の形が崩れ、ログにも何も残らない。
// HTTPException (ミドルウェアが意図して投げるもの) はそのレスポンスを返す
app.onError((error, c) => {
  if (error instanceof HTTPException) return error.getResponse();
  console.error(`[error] ${c.req.method} ${c.req.path}`, error);
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: "Internal Server Error" }, 500);
  }
  return c.text("Internal Server Error", 500);
});

export type ApiType = typeof api;

// Cron Trigger (cloudflare.config.ts の triggers) から呼ばれ、期限切れのセクションと、期限切れのセッション / 検証用の値 / MCP クライアントのトークンを物理削除する。
// 削除件数 (メモは中身を消した件数も) は console.log に出す (observability が有効なので Workers Logs で確認できる)。
// ローカルでは `npm run dev` の間に次で呼べる (dev server のログに [memo sweep] ... が出る):
//   curl -X POST "http://localhost:5173/cdn-cgi/local/explorer/api/local/scheduled?worker=poi" \
//     -H "Content-Type: application/json" -d '{"cron":"0 * * * *"}'
// 期限切れの行は `npx cf d1 raw <DB の id> --local --sql "..."` で expires_at を過去にして用意する。
// 削除はジョブごとに分け、1 つが失敗しても残りは走らせる (セッションの削除が落ちたせいでメモが消えない、を避ける)。
// 失敗は console.error (Workers Logs で level が error になり、アラートで拾える) に出し、最後に投げ直す。
// 握りつぶすと Cron の実行が成功扱いになり、ダッシュボードの Cron Events でも失敗に気づけない
const scheduled: ExportedHandlerScheduledHandler<Env> = async (controller, env) => {
  const now = new Date(controller.scheduledTime);
  const context = `cron: ${controller.cron}, scheduledTime: ${now.toISOString()}`;
  const db = createDb(env.DB);
  const jobs: [name: string, run: () => Promise<string>][] = [
    [
      "memo sweep",
      async () => {
        const { cleared, deleted } = await sweepExpiredMemos(db, now);
        return `cleared ${cleared} expired section(s), deleted ${deleted} old section(s)`;
      },
    ],
    [
      "auth sweep",
      async () => {
        const deleted = await deleteExpiredAuthRecords(db, now);
        return `deleted ${deleted.sessions} session(s), ${deleted.verifications} verification(s), ${deleted.accessTokens} OAuth access token(s), ${deleted.refreshTokens} OAuth refresh token(s), ${deleted.clientAssertions} OAuth client assertion(s), ${deleted.clients} unused OAuth client(s)`;
      },
    ],
  ];
  const errors: unknown[] = [];
  for (const [name, run] of jobs) {
    try {
      console.log(`[${name}] ${await run()} (${context})`);
    } catch (error) {
      console.error(`[${name}] failed (${context})`, error);
      errors.push(error);
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, "scheduled sweep failed");
};

export default {
  fetch: app.fetch,
  scheduled,
} satisfies ExportedHandler<Env>;
