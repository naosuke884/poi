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

// ログインの入口と同じ IP ごとの上限で数えないのは、claude.ai などは 1 つのサーバーからすべての利用者の分を送るので、
// 利用者が増えると取り直しが断られるため
const OAUTH_TOKEN_PATHS = ["/api/auth/oauth2/token", "/api/auth/oauth2/revoke"];

// authMiddleware より後に置かないのは、401 にも付けるため。
// HSTS を付けないのは、Cloudflare のゾーン設定 (Edge Certificates) が全レスポンスに付けて上書きするため。
// CSP・Permissions-Policy を付けないのは、JSON を返すだけだから
app.use("/api/*", secureHeaders({ strictTransportSecurity: false, xFrameOptions: "DENY" }));
// 文字数の上限 (BOARD_MAX_LENGTH) の zod だけに任せないのは、JSON を全部読んでから確かめることになるため。
// authMiddleware より後に置かないのは、セッションを引く (D1 を読む) 前に止めるため
app.use(
  "/api/*",
  bodyLimit({
    maxSize: 1024 * 1024,
    onError: (c) => c.json({ error: "PayloadTooLarge" }, 413),
  }),
);
// ユーザーごとに数えないのは、未ログインでも来るため。
// GET を数えないのは、ページを開くたび・タブに戻るたびに get-session が飛ぶので、数えると普通に使っているだけで
// 上限に当たり、ログアウトしたように見えるため (CI の a11y で 1 分に 30 回を超えた)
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
// GET を数えないのは、D1 に書かないため
app.on(
  "PUT",
  "/api/board",
  rateLimit(
    (env) => env.BOARD_RATE_LIMITER,
    (c) => c.get("user")?.id,
  ),
);
app.on(
  ["POST", "PATCH", "DELETE"],
  "/api/tags",
  rateLimit(
    (env) => env.TAGS_RATE_LIMITER,
    (c) => c.get("user")?.id,
  ),
);
app.on(
  "POST",
  "/api/link-preview",
  rateLimit(
    (env) => env.LINK_PREVIEW_RATE_LIMITER,
    (c) => c.get("user")?.id,
  ),
);

// ログアウト / アカウント削除で Clear-Site-Data を重ねないのは、Safari は解さず、Better Auth の Set-Cookie と
// clearOfflineCaches で足りるため
app.all("/api/auth/*", (c) => c.get("auth").handler(c.req.raw));

// メソッドチェーンで定義しないと、RPC クライアント (src/lib/api.ts) に型を渡せない
const api = new Hono<AppEnv>()
  .route("/board", boardRoutes)
  .route("/tags", tagRoutes)
  .route("/link-preview", linkPreviewRoutes)
  .route("/connections", connectionRoutes);

app.route("/api", api);

// /api の下に置かないのは、アクセストークンで呼ばれ、セッションの cookie (authMiddleware) を見ないため
app.route("/", mcpRoutes);

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: "Not Found" }, 404);
  }
  return servePage(c.req.raw, c.env.ASSETS);
});

// 既定 (Hono) の text/plain の 500 にしないのは、/api/* だけ { error } の形が崩れ、ログにも何も残らないため
app.onError((error, c) => {
  if (error instanceof HTTPException) return error.getResponse();
  console.error(`[error] ${c.req.method} ${c.req.path}`, error);
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: "Internal Server Error" }, 500);
  }
  return c.text("Internal Server Error", 500);
});

export type ApiType = typeof api;

// ローカルでは `npm run dev` の間に次で呼べる (dev server のログに [memo sweep] ... が出る):
//   curl -X POST "http://localhost:5173/cdn-cgi/local/explorer/api/local/scheduled?worker=poi" \
//     -H "Content-Type: application/json" -d '{"cron":"0 * * * *"}'
// 期限切れの行は `npx cf d1 raw <DB の id> --local --sql "..."` で expires_at を過去にして用意する。
// ジョブを 1 つにまとめないのは、1 つの失敗で残りが走らなくなる (セッションの削除が落ちたせいでメモが消えない) ため。
// 失敗を握りつぶさないのは、Cron の実行が成功扱いになり、ダッシュボードの Cron Events でも失敗に気づけないため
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
