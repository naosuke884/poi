import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { mcp } from "@better-auth/mcp";
import { MCP_PATH, MCP_SCOPES, OAUTH_CONSENT_PATH, OAUTH_LOGIN_PATH } from "@shared/mcp";
import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins/jwt";
import { multiSession } from "better-auth/plugins/multi-session";

import { createDb, schema } from "../db";

// Google のトークンを encryptOAuthTokens で暗号化して残さないのは、アプリは Google API を呼ばず、
// 使わないものは持たないほうが安全なため (HAY-37)
const DROPPED_OAUTH_TOKENS = { accessToken: null, refreshToken: null, idToken: null };

const MCP_OAUTH_SCOPES = [
  ...(Object.keys(MCP_SCOPES) as (keyof typeof MCP_SCOPES)[]),
  "offline_access",
];

// 使わないエンドポイントを開けておかないのは、入口を増やさないため。
// - /token: アプリはセッションの cookie で API を呼ぶ
// - /oauth2/ のクライアントと同意の管理: クライアントは動的登録でだけ作り、同意の一覧と解除は /api/connections で行う
//   (Better Auth の delete-consent は同意を消すだけで、リフレッシュトークンを残す)
// - /oauth2/userinfo・end-session: openid のスコープを出さない
const DISABLED_AUTH_PATHS = [
  "/token",
  "/admin/oauth2/create-client",
  "/admin/oauth2/update-client",
  "/admin/oauth2/resources",
  "/oauth2/create-client",
  "/oauth2/get-client",
  "/oauth2/get-clients",
  "/oauth2/update-client",
  "/oauth2/client/rotate-secret",
  "/oauth2/client/rotate-keys",
  "/oauth2/delete-client",
  "/oauth2/get-consent",
  "/oauth2/get-consents",
  "/oauth2/update-consent",
  "/oauth2/delete-consent",
  "/oauth2/userinfo",
  "/oauth2/end-session",
  "/oauth2/end-session/confirm",
];

export const appOrigin = (env: Env, requestOrigin: string) => env.BETTER_AUTH_URL ?? requestOrigin;

export const mcpResource = (origin: string) => `${origin}${MCP_PATH}`;

export function createAuth(env: Env, requestOrigin: string) {
  const origin = appOrigin(env, requestOrigin);
  return betterAuth({
    baseURL: origin,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(createDb(env.DB), { provider: "sqlite", schema }),
    // OAuth の state cookie 照合を省かないのは、省くと、攻撃者が用意したコールバック URL を踏ませて
    // 攻撃者のアカウントでログインさせる login CSRF が通るため (HAY-42)
    databaseHooks: {
      account: {
        create: { before: async (account) => ({ data: { ...account, ...DROPPED_OAUTH_TOKENS } }) },
        update: { before: async (account) => ({ data: { ...account, ...DROPPED_OAUTH_TOKENS } }) },
      },
    },
    user: { deleteUser: { enabled: true } },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        // 既定のままにしないのは、メニューの「アカウントを追加」で、Google が今のアカウントを黙って再利用するため
        prompt: "select_account",
      },
    },
    plugins: [
      multiSession(),
      // get-session の応答に JWT を付けないのは、アプリは使わず、渡すと /mcp 以外に持ち出せる値が増えるため
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        resource: mcpResource(origin),
        loginPage: OAUTH_LOGIN_PATH,
        consentPage: OAUTH_CONSENT_PATH,
        scopes: MCP_OAUTH_SCOPES,
        grantTypes: ["authorization_code", "refresh_token"],
        // Client ID Metadata Document (CIMD) にしないのは、クライアントの文書を取りに行く処理が Node 用しか無く、
        // Workers で SSRF を防ぐ取得を自前で持つことになるため
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // 既定のままにしないのは、Claude Code などの、application_type を送らずに http://127.0.0.1 へ戻すクライアントを登録できないため
        clientRegistrationDefaultApplicationType: "infer",
        allowPublicClientPrelogin: true,
        // 既定 ("adapter") にしないのは、Better Auth をリクエストごとに作るので、毎回 oauthResource を読みに行くため
        resourceSeedScope: "process",
      }),
    ],
    disabledPaths: DISABLED_AUTH_PATHS,
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type Session = Auth["$Infer"]["Session"];
