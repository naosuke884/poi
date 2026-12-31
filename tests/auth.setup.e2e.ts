import { execFileSync } from "node:child_process";

import { test } from "@e2e-dev/web";
import { expect } from "e2e";

// Google OAuth を通さずにログインする。ローカル D1 にマイグレーションを当て、
// verifying-in-app skill の seed-session.mjs で作ったセッションの Cookie を入れる (.dev.vars の BETTER_AUTH_SECRET が必要)。
// 板をまるごと置き換えるテストが互いの板を消さないよう、テストのまとまりごとにユーザーを分ける。
// どれも手元の検証で使うユーザーとは別にする
const USERS = [
  // agent を使うテストと板のテスト
  { session: "user", email: "e2e-agent@example.com", name: "E2E Agent" },
  // a11y.e2e.ts。名前はユーザーメニューのボタンの名前になる
  { session: "a11y", email: "a11y-check@example.com", name: "A11y Check" },
  // production.e2e.ts の、板に書いて保存されるかを見るテスト
  { session: "persistence", email: "e2e-persistence@example.com", name: "E2E Persistence" },
] as const;

for (const user of USERS) {
  test.setup(
    `テストユーザー (${user.session}) でログインする`,
    { sessions: [user.session] },
    async ({ app, browser, screen, session }) => {
      execFileSync("npm", ["run", "db:migrate:local"], {
        stdio: ["ignore", "ignore", "inherit"],
      });
      const cookie = execFileSync(
        "node",
        [
          ".claude/skills/verifying-in-app/scripts/seed-session.mjs",
          "--email",
          user.email,
          "--name",
          user.name,
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
      ).trim();
      const separator = cookie.indexOf("=");
      await browser.setCookies([
        {
          url: new URL("/", app.baseUrl).href,
          name: cookie.slice(0, separator),
          value: cookie.slice(separator + 1),
          httpOnly: true,
          sameSite: "Lax",
        },
      ]);

      await app.open("/board");
      await expect(screen.getByRole("button", "セクションを追加")).toBeVisible();
      await session.save(user.session);
    },
  );
}
