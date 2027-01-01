import { requireMcpAuth } from "@better-auth/mcp";
import { metadataResponse, oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { MCP_PATH, MCP_SCOPES } from "@shared/mcp";
import { SITE_NAME } from "@shared/site";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";

import { appOrigin, createAuth, mcpResource } from "../auth";
import { hasConnection } from "../auth/connections";
import { createDb } from "../db";
import type { AppEnv } from "../types";

const PROTECTED_RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";
/** Better Auth のエンドポイントの置き場所 (Better Auth の既定の basePath)。認可サーバーの発行者 (issuer) のパスになる */
const AUTH_BASE_PATH = "/api/auth";

/** /api/* と同じセキュリティのヘッダー (worker/index.ts) */
const apiSecureHeaders = secureHeaders({ strictTransportSecurity: false, xFrameOptions: "DENY" });

/** 解除された接続のトークンへの 401。トークンが無い・正しくないときに requireMcpAuth が返すものと同じ形にし、認可をやり直させる */
function revokedTokenResponse(resource: string) {
  const { origin, pathname } = new URL(resource);
  const metadataUrl = `${origin}${PROTECTED_RESOURCE_METADATA_PATH}${pathname}`;
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: "connection revoked" }, id: null },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": `Bearer error="invalid_token", error_description="connection revoked", resource_metadata="${metadataUrl}"`,
      },
    },
  );
}

/** MCP サーバー。ツールはまだ無い。Workers では前のリクエストの状態を持ち越さないので、リクエストごとに作る */
function createServer() {
  return new McpServer({ name: SITE_NAME, version: "1.0.0" });
}

/**
 * RFC 9728 (保護されたリソース) のメタデータ。/mcp の 401 が案内する。Better Auth の mcp プラグインも同じものを
 * 返せるが、basePath (/api/auth) の外のパスは Better Auth のハンドラに届かないので、ここで組み立てる
 */
async function protectedResourceMetadata(c: Context<AppEnv>) {
  const origin = appOrigin(c.env, new URL(c.req.url).origin);
  const { baseURL } = await createAuth(c.env, origin).$context;
  return metadataResponse({
    resource: mcpResource(origin),
    authorization_servers: [baseURL],
    bearer_methods_supported: ["header"],
    scopes_supported: Object.keys(MCP_SCOPES),
  });
}

/**
 * MCP クライアント向けの入口 (/mcp) と、その認可の場所を知らせるメタデータ (/.well-known/*)。
 * どちらも /api/* の外なので、セキュリティのヘッダーと本文の上限を /api/* とは別に付ける
 */
export const mcpRoutes = new Hono<AppEnv>()
  .use("/.well-known/*", apiSecureHeaders)
  .use(MCP_PATH, apiSecureHeaders)
  // ツールの引数だけを受けるので、板の保存 (/api/*) のような大きな本文は来ない。トークンを確かめる (D1 を読む) 前に止める
  .use(
    MCP_PATH,
    bodyLimit({
      maxSize: 64 * 1024,
      onError: (c) => c.json({ error: "PayloadTooLarge" }, 413),
    }),
  )
  // RFC 9728 の場所は、リソースのパス (/mcp) を後ろに足したもの。足さない場所を先に探すクライアントにも返す
  .get(`${PROTECTED_RESOURCE_METADATA_PATH}${MCP_PATH}`, protectedResourceMetadata)
  .get(PROTECTED_RESOURCE_METADATA_PATH, protectedResourceMetadata)
  // RFC 8414 (認可サーバー) のメタデータ。発行者のパス (/api/auth) を後ろに足した場所
  .get(`/.well-known/oauth-authorization-server${AUTH_BASE_PATH}`, (c) =>
    oauthProviderAuthServerMetadata(createAuth(c.env, new URL(c.req.url).origin))(c.req.raw),
  )
  .all(MCP_PATH, async (c) => {
    const origin = appOrigin(c.env, new URL(c.req.url).origin);
    const resource = mcpResource(origin);
    const handle = requireMcpAuth(
      createAuth(c.env, origin),
      async (request, claims) => {
        // 解除をすぐ効かせるため、呼び出しごとに接続 (同意) が残っているかを確かめる。
        // アクセストークンは JWT なので、確かめないと期限 (1 時間) までは署名だけで通ってしまう
        const clientId = typeof claims.azp === "string" ? claims.azp : undefined;
        const userId = claims.sub;
        if (!clientId || !userId || !(await hasConnection(createDb(c.env.DB), userId, clientId))) {
          return revokedTokenResponse(resource);
        }
        const { success } = await c.env.MCP_RATE_LIMITER.limit({ key: userId });
        if (!success) return c.json({ error: "TooManyRequests" }, 429);
        return createMcpHandler(createServer).fetch(request);
      },
      { resource },
    );
    return handle(c.req.raw);
  });
