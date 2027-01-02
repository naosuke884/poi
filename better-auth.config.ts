// スキーマの生成はアダプタ種別とプラグイン構成しか見ないので、本物の env ではなくダミーを渡す
import { createAuth } from "./worker/auth";

export const auth = createAuth(
  {
    DB: {} as D1Database,
    ASSETS: {} as Fetcher,
    BOARD_RATE_LIMITER: {} as RateLimit,
    TAGS_RATE_LIMITER: {} as RateLimit,
    LINK_PREVIEW_RATE_LIMITER: {} as RateLimit,
    AUTH_RATE_LIMITER: {} as RateLimit,
    MCP_RATE_LIMITER: {} as RateLimit,
    OAUTH_TOKEN_RATE_LIMITER: {} as RateLimit,
    BETTER_AUTH_SECRET: "dummy",
    GOOGLE_CLIENT_ID: "dummy",
    GOOGLE_CLIENT_SECRET: "dummy",
  },
  "http://localhost:5173",
);
