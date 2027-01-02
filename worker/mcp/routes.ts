import { requireMcpAuth } from "@better-auth/mcp";
import { metadataResponse, oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { MCP_PATH, MCP_SCOPES, mcpScopesIn } from "@shared/mcp";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";

import { appOrigin, createAuth, mcpResource } from "../auth";
import { hasConnection } from "../auth/connections";
import { createDb } from "../db";
import type { AppEnv } from "../types";
import { createMcpServer } from "./tools";

const PROTECTED_RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";
const AUTH_BASE_PATH = "/api/auth";

const apiSecureHeaders = secureHeaders({ strictTransportSecurity: false, xFrameOptions: "DENY" });

function protectedResourceMetadataUrl(resource: string) {
  const { origin, pathname } = new URL(resource);
  return `${origin}${PROTECTED_RESOURCE_METADATA_PATH}${pathname}`;
}

function revokedTokenResponse(resource: string) {
  const metadataUrl = protectedResourceMetadataUrl(resource);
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

// Better Auth の mcp プラグインに返させないのは、basePath (/api/auth) の外のパスが Better Auth のハンドラに届かないため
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

export const mcpRoutes = new Hono<AppEnv>()
  .use("/.well-known/*", apiSecureHeaders)
  .use(MCP_PATH, apiSecureHeaders)
  .use(
    MCP_PATH,
    bodyLimit({
      maxSize: 64 * 1024,
      onError: (c) => c.json({ error: "PayloadTooLarge" }, 413),
    }),
  )
  .get(`${PROTECTED_RESOURCE_METADATA_PATH}${MCP_PATH}`, protectedResourceMetadata)
  .get(PROTECTED_RESOURCE_METADATA_PATH, protectedResourceMetadata)
  .get(`/.well-known/oauth-authorization-server${AUTH_BASE_PATH}`, (c) =>
    oauthProviderAuthServerMetadata(createAuth(c.env, new URL(c.req.url).origin))(c.req.raw),
  )
  .all(MCP_PATH, async (c) => {
    const origin = appOrigin(c.env, new URL(c.req.url).origin);
    const resource = mcpResource(origin);
    const handle = requireMcpAuth(
      createAuth(c.env, origin),
      async (request, claims) => {
        // 署名だけで通さないのは、アクセストークンが JWT なので、接続を解除しても期限 (1 時間) まで使えてしまうため
        const clientId = typeof claims.azp === "string" ? claims.azp : undefined;
        const userId = claims.sub;
        const db = createDb(c.env.DB);
        if (!clientId || !userId || !(await hasConnection(db, userId, clientId))) {
          return revokedTokenResponse(resource);
        }
        const { success } = await c.env.MCP_RATE_LIMITER.limit({ key: userId });
        if (!success) return c.json({ error: "TooManyRequests" }, 429);
        return createMcpHandler(() => createMcpServer(db, userId)).fetch(request, {
          authInfo: {
            token: request.headers.get("Authorization")?.replace(/^\S+\s+/, "") ?? "",
            clientId,
            scopes: mcpScopesIn(typeof claims.scope === "string" ? claims.scope : undefined),
            resource: new URL(resource),
            resourceMetadataUrl: protectedResourceMetadataUrl(resource),
          },
        });
      },
      { resource },
    );
    return handle(c.req.raw);
  });
