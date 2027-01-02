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

// Better Auth に任せないのは、期限切れを読んだときに無効として扱うだけで行は消さず、
// セッションに入る IP アドレスと User-Agent が、使えなくなった後まで残るため

// 登録の直後に消さないのは、ログインと同意の途中で消さないため
export const UNUSED_OAUTH_CLIENT_DAYS = 30;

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
      // リフレッシュトークンの削除より前に置かないのは、期限切れのトークンしか無いクライアントも消すため
      // (同じバッチの中で順に走る)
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
