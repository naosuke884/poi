import { DAY_MS } from "@shared/constants";
import { and, eq, lte, notExists } from "drizzle-orm";

import type { Db } from "../db";
import {
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthConsent,
  oauthRefreshToken,
  session,
  verification,
} from "./schema";

// 期限切れのセッションと検証用の値 (OAuth の state など)、MCP クライアントに渡したトークンの物理削除。
// Better Auth は期限切れを使わない (読んだときに無効として扱う) だけで、行は消さないので、Cron (worker/index.ts の scheduled) から消す。
// セッションには IP アドレスと User-Agent が入るので、使えなくなった後まで残さない

/**
 * 動的登録された MCP クライアントを、接続されないまま残しておく日数。登録は誰でもできるので、
 * 放っておくと使われない登録が溜まり続ける。登録の直後に消さないのは、ログインと同意の途中で消さないため。
 * 解除されたクライアントもここで消え、同じクライアントは登録からやり直す
 */
export const UNUSED_OAUTH_CLIENT_DAYS = 30;

/**
 * `expiresAt <= now` の session・verification・MCP クライアントのトークンと、`UNUSED_OAUTH_CLIENT_DAYS` 日より前に
 * 登録されたまま接続 (同意) もリフレッシュトークンも無い MCP クライアントを削除し、それぞれの削除件数を返す
 */
export async function deleteExpiredAuthRecords(
  db: Db,
  now: Date = new Date(),
): Promise<{
  sessions: number;
  verifications: number;
  accessTokens: number;
  refreshTokens: number;
  clientAssertions: number;
  clients: number;
}> {
  const unusedSince = new Date(now.getTime() - UNUSED_OAUTH_CLIENT_DAYS * DAY_MS);
  const [sessions, verifications, accessTokens, refreshTokens, clientAssertions, clients] =
    await db.batch([
      db.delete(session).where(lte(session.expiresAt, now)),
      db.delete(verification).where(lte(verification.expiresAt, now)),
      db.delete(oauthAccessToken).where(lte(oauthAccessToken.expiresAt, now)),
      db.delete(oauthRefreshToken).where(lte(oauthRefreshToken.expiresAt, now)),
      db.delete(oauthClientAssertion).where(lte(oauthClientAssertion.expiresAt, now)),
      // 期限切れのリフレッシュトークンを先に消してから数える (同じバッチの中で順に走る)
      db
        .delete(oauthClient)
        .where(
          and(
            lte(oauthClient.createdAt, unusedSince),
            notExists(
              db
                .select({ id: oauthConsent.id })
                .from(oauthConsent)
                .where(eq(oauthConsent.clientId, oauthClient.clientId)),
            ),
            notExists(
              db
                .select({ id: oauthRefreshToken.id })
                .from(oauthRefreshToken)
                .where(eq(oauthRefreshToken.clientId, oauthClient.clientId)),
            ),
          ),
        ),
    ]);
  return {
    sessions: sessions.meta.changes,
    verifications: verifications.meta.changes,
    accessTokens: accessTokens.meta.changes,
    refreshTokens: refreshTokens.meta.changes,
    clientAssertions: clientAssertions.meta.changes,
    clients: clients.meta.changes,
  };
}
