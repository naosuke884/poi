import { mcpScopesIn } from "@shared/mcp";
import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";

import { createDb, type Db } from "../db";
import type { AppEnv } from "../types";
import { requireAuth } from "./middleware";
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from "./schema";

/**
 * 同意に保存された許可の範囲のうち、板に何ができるか (MCP_SCOPES) だけを並べる。
 * Better Auth が配列を JSON の文字列にしてから書くので、Drizzle の json の列から読むと文字列が返る
 */
function connectionScopes(stored: unknown) {
  const scopes: unknown = typeof stored === "string" ? JSON.parse(stored) : stored;
  return mcpScopesIn(Array.isArray(scopes) ? scopes.join(" ") : null);
}

/** ユーザーがクライアントとの接続を許可していて、解除していないか */
export async function hasConnection(db: Db, userId: string, clientId: string): Promise<boolean> {
  const consent = await db
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
    .get();
  return consent !== undefined;
}

// MCP クライアントとの接続 (ログイン中のユーザーが許可したクライアント) の一覧と解除。
// 接続は同意 (oauth_consent) 1 行で、クライアント (oauth_client) は動的登録で誰でも作れるので、ユーザーのものとして扱うのは同意だけ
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
  // 解除。同意と一緒に、そのクライアントに渡したリフレッシュトークンも消し、取り直せなくする。
  // 発行済みのアクセストークン (JWT) は期限まで署名が通るが、/mcp が呼び出しごとに同意を確かめて断る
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
