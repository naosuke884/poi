import { mcpScopesIn } from "@shared/mcp";
import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";

import { createDb, type Db } from "../db";
import type { AppEnv } from "../types";
import { requireAuth } from "./middleware";
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from "./schema";

// Drizzle の json の列として読んだ値をそのまま配列と見ないのは、Better Auth が配列を JSON の文字列にしてから書くため
function connectionScopes(stored: unknown) {
  const scopes: unknown = typeof stored === "string" ? JSON.parse(stored) : stored;
  return mcpScopesIn(Array.isArray(scopes) ? scopes.join(" ") : null);
}

export async function hasConnection(db: Db, userId: string, clientId: string): Promise<boolean> {
  const consent = await db
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
    .get();
  return consent !== undefined;
}

// クライアント (oauth_client) ではなく同意 (oauth_consent) をユーザーのものとして扱うのは、クライアントは動的登録で誰でも作れるため
export const connectionRoutes = new Hono<AppEnv>()
  .use(requireAuth)
  .get("/", async (c) => {
    const db = createDb(c.env.DB);
    const rows = await db
      .select({
        clientId: oauthConsent.clientId,
        name: oauthClient.name,
        scopes: oauthConsent.scopes,
        createdAt: oauthConsent.createdAt,
      })
      .from(oauthConsent)
      .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(eq(oauthConsent.userId, c.get("user").id))
      .orderBy(asc(oauthConsent.createdAt));
    return c.json(
      rows.map((row) => ({
        clientId: row.clientId,
        name: row.name,
        scopes: connectionScopes(row.scopes),
        createdAt: row.createdAt.toISOString(),
      })),
    );
  })
  // 同意だけを消さないのは、リフレッシュトークンが残るとアクセストークンを取り直せるため
  .delete("/:clientId", async (c) => {
    const db = createDb(c.env.DB);
    const userId = c.get("user").id;
    const clientId = c.req.param("clientId");
    const [consents] = await db.batch([
      db
        .delete(oauthConsent)
        .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId))),
      db
        .delete(oauthAccessToken)
        .where(and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.clientId, clientId))),
      db
        .delete(oauthRefreshToken)
        .where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.clientId, clientId))),
    ]);
    if (consents.meta.changes === 0) return c.json({ error: "ConnectionNotFound" }, 404);
    return c.body(null, 204);
  });
