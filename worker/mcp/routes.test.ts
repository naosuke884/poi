import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";

import { describe, expect } from "vite-plus/test";

import { test } from "../d1-test";
import worker from "../index";

// MCP クライアントの接続 (動的登録 → ログインと同意 → トークン → /mcp) を、Worker 全体に通して確かめる。
// ログインは Google を通さず、session 行を入れて Better Auth と同じ署名の cookie を作って済ませる (index.test.ts と同じ)

const USER_ID = "u1";
const OTHER_USER_ID = "u2";
const REDIRECT_URI = "http://127.0.0.1:33418/callback";

/**
 * テストごとに別のオリジンにする。Better Auth の oauth_resource (/mcp の登録) は、プロセスの中で
 * 同じ URL について一度しか入れない (resourceSeedScope: "process") ので、同じオリジンだと 2 つ目のテストの空の D1 に入らない
 */
let nextPort = 20_000;

function fakeRateLimiter() {
  return { limit: async () => ({ success: true }) } as unknown as RateLimit;
}

function testEnv(db: D1Database) {
  return {
    DB: db,
    BOARD_RATE_LIMITER: fakeRateLimiter(),
    TAGS_RATE_LIMITER: fakeRateLimiter(),
    LINK_PREVIEW_RATE_LIMITER: fakeRateLimiter(),
    AUTH_RATE_LIMITER: fakeRateLimiter(),
    MCP_RATE_LIMITER: fakeRateLimiter(),
    OAUTH_TOKEN_RATE_LIMITER: fakeRateLimiter(),
    BETTER_AUTH_SECRET: "test-secret-0123456789abcdef0123456789",
    GOOGLE_CLIENT_ID: "test-client-id",
    GOOGLE_CLIENT_SECRET: "test-client-secret",
    ASSETS: { fetch: async () => new Response("<!doctype html>", { status: 200 }) },
  } as unknown as Env;
}

const base64url = (buffer: Buffer) => buffer.toString("base64url");

/** MCP の最初の呼び出し (initialize) */
const INITIALIZE = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test-client", version: "1.0.0" },
  },
});

const it = test
  .extend("origin", () => `http://127.0.0.1:${nextPort++}`)
  .extend("env", async ({ db }) => {
    const now = Date.now();
    for (const id of [USER_ID, OTHER_USER_ID]) {
      await db
        .prepare(
          "insert into user (id, name, email, email_verified, created_at, updated_at) values (?, ?, ?, 1, ?, ?)",
        )
        .bind(id, `User ${id}`, `${id}@example.com`, now, now)
        .run();
    }
    return testEnv(db);
  })
  /** Worker 全体にリクエストを通す。ヘッダーは呼ぶ側が決める (MCP クライアントのサーバーは Origin を付けない) */
  .extend(
    "request",
    ({ env, origin }) =>
      (path: string, init: RequestInit = {}) =>
        worker.fetch(new Request(`${origin}${path}`, init), env, {} as ExecutionContext),
  )
  /** ログイン直後のセッションを作り、その Cookie ヘッダーの値を返す */
  .extend("signIn", ({ env }) => async (userId: string = USER_ID) => {
    const token = randomUUID().replaceAll("-", "");
    const now = Date.now();
    await env.DB.prepare(
      "insert into session (id, token, user_id, expires_at, created_at, updated_at) values (?, ?, ?, ?, ?, ?)",
    )
      .bind(randomUUID(), token, userId, now + 86_400_000, now, now)
      .run();
    const sig = createHmac("sha256", env.BETTER_AUTH_SECRET).update(token).digest("base64");
    return `better-auth.session_token=${encodeURIComponent(`${token}.${sig}`)}`;
  })
  /** MCP クライアントの動的登録 (Claude Code と同じく、公開クライアントとして 127.0.0.1 へ戻す) */
  .extend("register", ({ request }) => async () => {
    const res = await request("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Test Agent",
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      }),
    });
    expect(res.status).toBe(201);
    const { client_id } = (await res.json()) as { client_id: string };
    return client_id;
  })
  /** 認可のリクエストを送り、ログイン / 同意の画面へ転送された先を返す */
  .extend(
    "authorize",
    ({ request, origin }) =>
      async (
        clientId: string,
        cookie?: string,
        scope = "memo:read memo:delete offline_access",
        extra: Record<string, string> = {},
      ) => {
        const verifier = base64url(randomBytes(32));
        const params = new URLSearchParams({
          response_type: "code",
          client_id: clientId,
          redirect_uri: REDIRECT_URI,
          scope,
          state: "state-1",
          code_challenge: base64url(createHash("sha256").update(verifier).digest()),
          code_challenge_method: "S256",
          resource: `${origin}/mcp`,
          ...extra,
        });
        const res = await request(`/api/auth/oauth2/authorize?${params.toString()}`, {
          headers: cookie ? { Cookie: cookie } : {},
          redirect: "manual",
        });
        expect(res.status).toBe(302);
        return { location: new URL(res.headers.get("Location")!, origin), verifier };
      },
  )
  /** 登録から同意、トークンの発行までを通し、クライアントとトークンを返す */
  .extend(
    "connect",
    ({ request, origin, register, authorize }) =>
      async (cookie: string, scope?: string) => {
        const clientId = await register();
        const { location, verifier } = await authorize(clientId, cookie, scope);
        const consent = await request("/api/auth/oauth2/consent", {
          method: "POST",
          headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
          body: JSON.stringify({ accept: true, oauth_query: location.search.slice(1) }),
        });
        expect(consent.status).toBe(200);
        const { url } = (await consent.json()) as { url: string };
        const code = new URL(url).searchParams.get("code")!;
        const token = await request("/api/auth/oauth2/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code,
            redirect_uri: REDIRECT_URI,
            client_id: clientId,
            code_verifier: verifier,
            resource: `${origin}/mcp`,
          }),
        });
        expect(token.status).toBe(200);
        const tokens = (await token.json()) as { access_token: string; refresh_token?: string };
        return { clientId, accessToken: tokens.access_token, refreshToken: tokens.refresh_token };
      },
  )
  /** /mcp に initialize を送る */
  .extend(
    "callMcp",
    ({ request }) =>
      (accessToken?: string) =>
        request("/mcp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
          },
          body: INITIALIZE,
        }),
  )
  /** /mcp に JSON-RPC のリクエストを 1 つ送り、応答 (ステータスと、本文があれば JSON-RPC の応答) を返す */
  .extend(
    "rpc",
    ({ request }) =>
      async (accessToken: string, method: string, params: Record<string, unknown> = {}) => {
        const res = await request("/mcp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            "MCP-Protocol-Version": "2025-06-18",
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 2, method, params }),
        });
        const text = await res.text();
        // SSE で返ってきたら data の行が応答
        const json = text.startsWith("{") ? text : text.match(/^data: (.*)$/m)?.[1];
        return {
          res,
          body: json ? (JSON.parse(json) as { result?: ToolResult; error?: unknown }) : undefined,
        };
      },
  )
  /** ツールを呼び、その結果を返す */
  .extend(
    "callTool",
    ({ rpc }) =>
      async (accessToken: string, name: string, args: Record<string, unknown> = {}) => {
        const { res, body } = await rpc(accessToken, "tools/call", { name, arguments: args });
        expect(res.status).toBe(200);
        return body!.result!;
      },
  );

type ToolResult = {
  content: { type: string; text: string }[];
  structuredContent?: { memos: { id: string; content: string; contentHash: string }[] };
  isError?: boolean;
  tools?: { name: string; annotations?: Record<string, boolean>; description: string }[];
};

/** 板にメモを入れ、版の行も作る (画面で保存したときと同じ) */
async function seedBoard(db: D1Database, userId: string, contents: string[]) {
  const now = Date.now();
  await db.batch([
    db.prepare("insert into board (user_id, revision) values (?, ?)").bind(userId, `rev-${userId}`),
    ...contents.map((content, i) =>
      db
        .prepare(
          "insert into memo (id, user_id, content, position, created_at, updated_at, expires_at) values (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(`${userId}-m${i}`, userId, content, i, now, now, now + 86_400_000),
    ),
  ]);
}

async function revisionOf(db: D1Database, userId: string) {
  const row = await db
    .prepare("select revision from board where user_id = ?")
    .bind(userId)
    .first<{ revision: string }>();
  return row?.revision;
}

async function count(db: D1Database, table: string) {
  const row = await db.prepare(`select count(*) as n from ${table}`).first<{ n: number }>();
  return row?.n;
}

describe.concurrent("接続の入口", () => {
  it("トークンなしの /mcp は 401 で、認可の場所を案内する", async ({
    request,
    callMcp,
    origin,
  }) => {
    const res = await callMcp();
    expect(res.status).toBe(401);
    const challenge = res.headers.get("WWW-Authenticate") ?? "";
    const metadataUrl = challenge.match(/resource_metadata="([^"]+)"/)?.[1];
    expect(metadataUrl).toBe(`${origin}/.well-known/oauth-protected-resource/mcp`);

    const metadata = (await (await request(new URL(metadataUrl!).pathname)).json()) as {
      resource: string;
      authorization_servers: string[];
      scopes_supported: string[];
    };
    expect(metadata.resource).toBe(`${origin}/mcp`);
    expect(metadata.scopes_supported).toEqual(["memo:read", "memo:delete"]);

    const issuer = new URL(metadata.authorization_servers[0]!);
    const server = (await (
      await request(`/.well-known/oauth-authorization-server${issuer.pathname}`)
    ).json()) as { issuer: string; authorization_endpoint: string; registration_endpoint: string };
    expect(server.issuer).toBe(issuer.href);
    expect(server.authorization_endpoint).toBe(`${origin}/api/auth/oauth2/authorize`);
    expect(server.registration_endpoint).toBe(`${origin}/api/auth/oauth2/register`);
  });

  it("知らない /.well-known/* は 404", async ({ request }) => {
    const res = await request("/.well-known/oauth-protected-resource/board");
    expect(res.status).toBe(404);
  });

  it("入口の応答にもセキュリティのヘッダーが付く", async ({ callMcp }) => {
    const res = await callMcp();
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("大きすぎる本文は、トークンを確かめる前に 413 で断る", async ({ request }) => {
    const res = await request("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "x".repeat(65 * 1024),
    });
    expect(res.status).toBe(413);
  });
});

describe.concurrent("ログインと同意", () => {
  it("未ログインなら、ログインの画面へ送る", async ({ register, authorize }) => {
    const { location } = await authorize(await register());
    expect(location.pathname).toBe("/oauth/login");
    expect(location.searchParams.get("sig")).not.toBeNull();
  });

  it("ログイン済みなら、クライアントと許可の範囲を付けて同意の画面へ送る", async ({
    register,
    authorize,
    signIn,
  }) => {
    const clientId = await register();
    const { location } = await authorize(clientId, await signIn());
    expect(location.pathname).toBe("/oauth/consent");
    expect(location.searchParams.get("client_id")).toBe(clientId);
    expect(location.searchParams.get("scope")).toBe("memo:read memo:delete offline_access");
    expect(location.searchParams.get("redirect_uri")).toBe(REDIRECT_URI);
  });

  it("ログイン済みでも、クライアントがログインし直しを求めたらログインの画面へ送る", async ({
    register,
    authorize,
    signIn,
  }) => {
    const { location } = await authorize(await register(), await signIn(), undefined, {
      prompt: "login",
    });
    expect(location.pathname).toBe("/oauth/login");
  });

  it("板に関係のない許可は求められない", async ({ register, authorize, signIn }) => {
    const { location } = await authorize(await register(), await signIn(), "memo:read openid");
    expect(location.origin + location.pathname).toBe(new URL(REDIRECT_URI).href);
    expect(location.searchParams.get("error")).toBe("invalid_scope");
  });

  it("同意して得たトークンで /mcp に接続できる", async ({ signIn, connect, callMcp }) => {
    const { accessToken, refreshToken } = await connect(await signIn());
    expect(refreshToken).toBeTruthy();
    const res = await callMcp(accessToken);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('"name":"poi"');
  });
});

describe.concurrent("トークンで使えるもの", () => {
  it("発行したトークンでは既存の API を使えない", async ({ request, signIn, connect }) => {
    const { accessToken } = await connect(await signIn());
    const bearer = { Authorization: `Bearer ${accessToken}` };
    expect((await request("/api/board", { headers: bearer })).status).toBe(401);
    expect((await request("/api/connections", { headers: bearer })).status).toBe(401);
    const session = await request("/api/auth/get-session", { headers: bearer });
    expect(await session.json()).toBeNull();
    const deleteUser = await request("/api/auth/delete-user", {
      method: "POST",
      headers: { ...bearer, "Content-Type": "application/json" },
      body: "{}",
    });
    expect(deleteUser.status).toBe(401);
  });

  it("セッションから JWT を作るエンドポイントは無い", async ({ request, signIn }) => {
    const res = await request("/api/auth/token", { headers: { Cookie: await signIn() } });
    expect(res.status).toBe(404);
  });
});

describe.concurrent("接続の一覧と解除", () => {
  it("一覧に、許可したクライアントと許可の範囲が出る", async ({ request, signIn, connect }) => {
    const cookie = await signIn();
    const { clientId } = await connect(cookie);
    const res = await request("/api/connections", { headers: { Cookie: cookie } });
    expect(await res.json()).toEqual([
      {
        clientId,
        name: "Test Agent",
        scopes: ["memo:read", "memo:delete"],
        createdAt: expect.any(String),
      },
    ]);
  });

  it("他のユーザーの接続は一覧に出ず、解除もできない", async ({ request, signIn, connect }) => {
    const { clientId } = await connect(await signIn());
    const other = await signIn(OTHER_USER_ID);
    const list = await request("/api/connections", { headers: { Cookie: other } });
    expect(await list.json()).toEqual([]);
    const res = await request(`/api/connections/${clientId}`, {
      method: "DELETE",
      headers: { Cookie: other },
    });
    expect(res.status).toBe(404);
  });

  it("解除したクライアントは、次の呼び出しから使えない", async ({
    request,
    signIn,
    connect,
    callMcp,
  }) => {
    const cookie = await signIn();
    const { clientId, accessToken } = await connect(cookie);
    expect((await callMcp(accessToken)).status).toBe(200);

    const res = await request(`/api/connections/${clientId}`, {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(204);
    const after = await callMcp(accessToken);
    expect(after.status).toBe(401);
    expect(after.headers.get("WWW-Authenticate")).toContain("resource_metadata=");
  });

  it("解除したクライアントは、トークンを取り直せない", async ({
    request,
    env,
    signIn,
    connect,
  }) => {
    const cookie = await signIn();
    const { clientId, refreshToken } = await connect(cookie);
    await request(`/api/connections/${clientId}`, {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    expect(await count(env.DB, "oauth_refresh_token")).toBe(0);
    const res = await request("/api/auth/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken!,
        client_id: clientId,
      }),
    });
    expect(res.status).toBe(400);
  });

  it("アカウントを削除すると、接続の情報も消える", async ({
    request,
    env,
    origin,
    signIn,
    connect,
  }) => {
    const cookie = await signIn();
    await connect(cookie);
    const res = await request("/api/auth/delete-user", {
      method: "POST",
      headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(200);
    for (const table of ["oauth_consent", "oauth_refresh_token", "oauth_access_token"]) {
      expect(await count(env.DB, table)).toBe(0);
    }
  });
});

describe.concurrent("ツール", () => {
  it("ツールは読むのと消すのの 2 つで、消すほうは元に戻せないことを示す", async ({
    signIn,
    connect,
    rpc,
  }) => {
    const { accessToken } = await connect(await signIn());
    const { body } = await rpc(accessToken, "tools/list");
    const tools = body!.result!.tools!;
    expect(tools.map((t) => t.name)).toEqual(["read_memos", "delete_memo"]);
    expect(tools[0]!.annotations?.readOnlyHint).toBe(true);
    expect(tools[1]!.annotations?.destructiveHint).toBe(true);
    expect(tools[1]!.description).toContain("元に戻せない");
  });

  it("自分の板のメモだけを読める", async ({ env, signIn, connect, callTool }) => {
    await seedBoard(env.DB, USER_ID, ["牛乳を買う", "電話する"]);
    await seedBoard(env.DB, OTHER_USER_ID, ["他人のメモ"]);
    const { accessToken } = await connect(await signIn());
    const result = await callTool(accessToken, "read_memos");
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent!.memos.map((m) => m.content)).toEqual([
      "牛乳を買う",
      "電話する",
    ]);
  });

  it("読んだメモを消すと、板から消えて版が進む", async ({ env, signIn, connect, callTool }) => {
    await seedBoard(env.DB, USER_ID, ["済んだ", "まだ"]);
    const { accessToken } = await connect(await signIn());
    const [done] = (await callTool(accessToken, "read_memos")).structuredContent!.memos;
    const result = await callTool(accessToken, "delete_memo", {
      id: done!.id,
      contentHash: done!.contentHash,
    });
    expect(result.isError).toBeFalsy();
    const after = (await callTool(accessToken, "read_memos")).structuredContent!.memos;
    expect(after.map((m) => m.content)).toEqual(["まだ"]);
    expect(await revisionOf(env.DB, USER_ID)).not.toBe(`rev-${USER_ID}`);
  });

  it("読んだ後に本文が変わったメモは消さず、読み直しを求める", async ({
    env,
    signIn,
    connect,
    callTool,
  }) => {
    await seedBoard(env.DB, USER_ID, ["済んだ"]);
    const { accessToken } = await connect(await signIn());
    const [memo] = (await callTool(accessToken, "read_memos")).structuredContent!.memos;
    await env.DB.prepare("update memo set content = ? where id = ?")
      .bind("済んだ、と思ったけど続きがある", memo!.id)
      .run();
    const result = await callTool(accessToken, "delete_memo", {
      id: memo!.id,
      contentHash: memo!.contentHash,
    });
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("read_memos");
    expect(await count(env.DB, "memo")).toBe(1);
    expect(await revisionOf(env.DB, USER_ID)).toBe(`rev-${USER_ID}`);
  });

  it("他の利用者のメモと無い id は、同じく見つからないと返す", async ({
    env,
    signIn,
    connect,
    callTool,
  }) => {
    await seedBoard(env.DB, OTHER_USER_ID, ["他人のメモ"]);
    const { accessToken } = await connect(await signIn());
    const texts = [];
    for (const id of [`${OTHER_USER_ID}-m0`, "missing"]) {
      const result = await callTool(accessToken, "delete_memo", { id, contentHash: "0" });
      expect(result.isError).toBe(true);
      texts.push(result.content[0]!.text.replace(id, "<id>"));
    }
    expect(texts[0]).toBe(texts[1]);
    expect(await count(env.DB, "memo")).toBe(1);
  });

  it("読む許可だけの接続では、読めるが消せない", async ({
    env,
    signIn,
    connect,
    callTool,
    rpc,
  }) => {
    await seedBoard(env.DB, USER_ID, ["済んだ"]);
    const { accessToken } = await connect(await signIn(), "memo:read offline_access");
    const [memo] = (await callTool(accessToken, "read_memos")).structuredContent!.memos;
    const { res } = await rpc(accessToken, "tools/call", {
      name: "delete_memo",
      arguments: { id: memo!.id, contentHash: memo!.contentHash },
    });
    expect(res.status).toBe(403);
    expect(res.headers.get("WWW-Authenticate")).toContain("insufficient_scope");
    expect(await count(env.DB, "memo")).toBe(1);
  });

  it("消す許可だけの接続では、読めない", async ({ signIn, connect, rpc }) => {
    const { accessToken } = await connect(await signIn(), "memo:delete offline_access");
    const { res } = await rpc(accessToken, "tools/call", { name: "read_memos", arguments: {} });
    expect(res.status).toBe(403);
  });
});
