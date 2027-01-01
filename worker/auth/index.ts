import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { mcp } from "@better-auth/mcp";
import { MCP_PATH, MCP_SCOPES, OAUTH_CONSENT_PATH, OAUTH_LOGIN_PATH } from "@shared/mcp";
import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins/jwt";
import { multiSession } from "better-auth/plugins/multi-session";

import { createDb, schema } from "../db";

// Google から受け取るトークンは、ログインの処理の中で使うだけで、保存はしない。アプリは Google API を呼ばないので、
// 残しても使い道がなく、漏れたときに Google アカウントへのアクセスに使われうるものを持ち続けるだけになる。
// encryptOAuthTokens で暗号化して残す手もあるが、使わないものは持たないほうが安全 (HAY-37)
const DROPPED_OAUTH_TOKENS = { accessToken: null, refreshToken: null, idToken: null };

/** MCP クライアントが求められる許可。offline_access は、1 時間で切れるアクセストークンを取り直すリフレッシュトークン用 */
const MCP_OAUTH_SCOPES = [
  ...(Object.keys(MCP_SCOPES) as (keyof typeof MCP_SCOPES)[]),
  "offline_access",
];

/**
 * 使わない Better Auth のエンドポイント。入口を増やさないよう 404 にする。
 * - /token: セッションから JWT を作る (jwt プラグイン)。アプリはセッションの cookie で API を呼ぶので要らない
 * - /oauth2/ のクライアントと同意の管理: クライアントは動的登録でだけ作り、同意の一覧と解除は /api/connections で行う
 *   (Better Auth の delete-consent は同意を消すだけで、リフレッシュトークンを残す)
 * - /oauth2/userinfo・end-session: openid のスコープを出さないので使わない
 */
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

/** アプリのオリジン (Better Auth の baseURL)。MCP のトークンの audience もこれから作る */
export const appOrigin = (env: Env, requestOrigin: string) => env.BETTER_AUTH_URL ?? requestOrigin;

/** MCP サーバーの URL。アクセストークンの audience (RFC 8707 の resource) */
export const mcpResource = (origin: string) => `${origin}${MCP_PATH}`;

export function createAuth(env: Env, requestOrigin: string) {
  const origin = appOrigin(env, requestOrigin);
  return betterAuth({
    baseURL: origin,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(createDb(env.DB), { provider: "sqlite", schema }),
    // OAuth の state cookie 照合は省かない。省くと、攻撃者が用意したコールバック URL を踏ませて
    // 攻撃者のアカウントでログインさせる login CSRF が通る。照合が通らない X などのアプリ内ブラウザでは、
    // ヘッダーのログインボタンを出さず、ランディングでブラウザで開き直す案内を出す (useInAppBrowser、HAY-42)
    // 新しい account 行にも、ログインのたびの更新 (updateAccountOnSignIn) にもトークンを書かせない
    databaseHooks: {
      account: {
        create: { before: async (account) => ({ data: { ...account, ...DROPPED_OAUTH_TOKENS } }) },
        update: { before: async (account) => ({ data: { ...account, ...DROPPED_OAUTH_TOKENS } }) },
      },
    },
    // メニューの「アカウント削除」から使う。板の内容 (memo) は user への
    // FK (ON DELETE cascade) で一緒に消える。パスワードを持たない Google ログインでは
    // セッションの鮮度 (ログインから 1 日以内) が本人確認の代わりになる
    user: { deleteUser: { enabled: true } },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        // メニューの「アカウントを追加」から 2 つ目の Google アカウントでログインするとき、
        // Google が今のアカウントを黙って再利用しないよう毎回アカウント選択画面を出す
        prompt: "select_account",
      },
    },
    // アカウント切り替え。ログイン中に別アカウントでログインしても前のセッションが cookie に残り、
    // メニューから即座に切り替えられる。ログアウトはこの端末の全アカウントを一括で外す (プラグインの仕様)
    plugins: [
      multiSession(),
      // MCP のアクセストークン (JWT) に署名する鍵を jwks テーブルに持つ。
      // get-session の応答に JWT を付ける機能は切る: アプリは使わず、渡すと /mcp 以外に持ち出せる値が増える
      jwt({ disableSettingJwtHeader: true }),
      // MCP クライアント向けの OAuth の認可サーバー。ログインと同意は src/routes/oauth/ の画面で行う
      mcp({
        resource: mcpResource(origin),
        loginPage: OAUTH_LOGIN_PATH,
        consentPage: OAUTH_CONSENT_PATH,
        scopes: MCP_OAUTH_SCOPES,
        grantTypes: ["authorization_code", "refresh_token"],
        // クライアントの登録は、認証なしの動的登録 (DCR) で受ける。Claude Code と claude.ai のどちらも対応している。
        // Client ID Metadata Document (CIMD) にしないのは、クライアントの文書を取りに行く処理が Node 用しか無く、
        // Workers で SSRF を防ぐ取得を自前で持つことになるため。DCR ではクライアントの名前は自己申告なので、
        // 同意の画面には、認可したあとに戻る先 (redirect_uri) のホストも出す
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // Claude Code などの、application_type を送らずに http://127.0.0.1 へ戻すクライアントも登録できるようにする
        clientRegistrationDefaultApplicationType: "infer",
        // ログインの前の同意の画面にも、接続しようとしているクライアントの名前を出す (署名付きの認可のリクエストを持つ人だけが読める)
        allowPublicClientPrelogin: true,
        // Better Auth をリクエストごとに作るので、既定 ("adapter") では毎回 oauthResource を読みに行く
        resourceSeedScope: "process",
      }),
    ],
    disabledPaths: DISABLED_AUTH_PATHS,
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type Session = Auth["$Infer"]["Session"];
