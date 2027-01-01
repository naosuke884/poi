import { DAY_MS } from "@shared/constants";
import { describe, expect } from "vite-plus/test";

import { test } from "../d1-test";
import { createDb } from "../db";
import { deleteExpiredAuthRecords, UNUSED_OAUTH_CLIENT_DAYS } from "./sweep";

// 期限切れのセッション / 検証用の値 / MCP クライアントのトークンの物理削除をテストごとに立てる空のローカル D1 に対して実行する

const NOW = Date.UTC(2026, 9, 17, 0, 0, 0);

const it = test.extend("auth", async ({ db }) => {
  await db
    .prepare("insert into user (id, name, email) values (?, ?, ?)")
    .bind("u1", "u1", "u1@example.com")
    .run();
  return {
    async insertSession(id: string, expiresAt: number) {
      await db
        .prepare(
          "insert into session (id, token, user_id, expires_at, created_at, updated_at, ip_address, user_agent) values (?, ?, 'u1', ?, ?, ?, '192.0.2.1', 'test')",
        )
        .bind(id, `token-${id}`, expiresAt, NOW, NOW)
        .run();
    },
    async insertVerification(id: string, expiresAt: number) {
      await db
        .prepare(
          "insert into verification (id, identifier, value, expires_at) values (?, ?, 'v', ?)",
        )
        .bind(id, `state-${id}`, expiresAt)
        .run();
    },
    /** 動的登録された MCP クライアント (持ち主のユーザーは無い) */
    async insertClient(clientId: string, createdAt: number) {
      await db
        .prepare(
          "insert into oauth_client (id, client_id, redirect_uris, created_at, updated_at) values (?, ?, '[]', ?, ?)",
        )
        .bind(clientId, clientId, createdAt, createdAt)
        .run();
    },
    async insertConsent(clientId: string) {
      await db
        .prepare(
          "insert into oauth_consent (id, client_id, user_id, scopes, created_at, updated_at) values (?, ?, 'u1', '[]', ?, ?)",
        )
        .bind(`consent-${clientId}`, clientId, NOW, NOW)
        .run();
    },
    async insertRefreshToken(id: string, clientId: string, expiresAt: number) {
      await db
        .prepare(
          "insert into oauth_refresh_token (id, token, client_id, user_id, scopes, expires_at, created_at) values (?, ?, ?, 'u1', '[]', ?, ?)",
        )
        .bind(id, `token-${id}`, clientId, expiresAt, NOW)
        .run();
    },
    async insertAccessToken(id: string, clientId: string, expiresAt: number) {
      await db
        .prepare(
          "insert into oauth_access_token (id, token, client_id, user_id, scopes, expires_at, created_at) values (?, ?, ?, 'u1', '[]', ?, ?)",
        )
        .bind(id, `token-${id}`, clientId, expiresAt, NOW)
        .run();
    },
    async ids(
      table:
        | "session"
        | "verification"
        | "oauth_refresh_token"
        | "oauth_access_token"
        | "oauth_client",
    ) {
      const { results } = await db
        .prepare(`select id from ${table} order by id`)
        .all<{ id: string }>();
      return results.map((row) => row.id);
    },
  };
});

describe.concurrent("deleteExpiredAuthRecords", () => {
  it("期限を過ぎたものと期限ちょうどのセッションを消し、期限前のものは残す", async ({
    db,
    auth,
  }) => {
    await auth.insertSession("past", NOW - 1);
    await auth.insertSession("exact", NOW);
    await auth.insertSession("future", NOW + 1);
    expect(await deleteExpiredAuthRecords(createDb(db), new Date(NOW))).toMatchObject({
      sessions: 2,
      verifications: 0,
    });
    expect(await auth.ids("session")).toEqual(["future"]);
  });

  it("期限を過ぎた検証用の値 (OAuth の state など) も消す", async ({ db, auth }) => {
    await auth.insertVerification("past", NOW - 1);
    await auth.insertVerification("future", NOW + 1);
    expect(await deleteExpiredAuthRecords(createDb(db), new Date(NOW))).toMatchObject({
      sessions: 0,
      verifications: 1,
    });
    expect(await auth.ids("verification")).toEqual(["future"]);
  });

  it("ユーザーとその板は消さない", async ({ db, auth }) => {
    await auth.insertSession("past", NOW - 1);
    await deleteExpiredAuthRecords(createDb(db), new Date(NOW));
    const row = await db.prepare("select count(*) as n from user").first<{ n: number }>();
    expect(row?.n).toBe(1);
  });

  it("期限を過ぎた MCP クライアントのトークンを消し、期限前のものは残す", async ({ db, auth }) => {
    await auth.insertClient("client", NOW);
    await auth.insertConsent("client");
    await auth.insertRefreshToken("past", "client", NOW);
    await auth.insertRefreshToken("future", "client", NOW + 1);
    await auth.insertAccessToken("past", "client", NOW - 1);
    await auth.insertAccessToken("future", "client", NOW + 1);
    expect(await deleteExpiredAuthRecords(createDb(db), new Date(NOW))).toMatchObject({
      accessTokens: 1,
      refreshTokens: 1,
    });
    expect(await auth.ids("oauth_refresh_token")).toEqual(["future"]);
    expect(await auth.ids("oauth_access_token")).toEqual(["future"]);
  });

  it(`接続されないまま ${UNUSED_OAUTH_CLIENT_DAYS} 日を過ぎた MCP クライアントを消す`, async ({
    db,
    auth,
  }) => {
    const old = NOW - UNUSED_OAUTH_CLIENT_DAYS * DAY_MS;
    await auth.insertClient("unused-old", old);
    await auth.insertClient("unused-new", old + 1);
    await auth.insertClient("connected", old);
    await auth.insertConsent("connected");
    await auth.insertClient("refreshable", old);
    await auth.insertRefreshToken("token", "refreshable", NOW + 1);
    await auth.insertClient("expired-token", old);
    await auth.insertRefreshToken("expired", "expired-token", NOW);
    expect(await deleteExpiredAuthRecords(createDb(db), new Date(NOW))).toMatchObject({
      clients: 2,
    });
    expect(await auth.ids("oauth_client")).toEqual(["connected", "refreshable", "unused-new"]);
  });
});
