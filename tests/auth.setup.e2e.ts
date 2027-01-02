import { execFileSync } from "node:child_process";

import { test } from "@e2e-dev/web";
import { expect } from "e2e";

// 動かすには .dev.vars の BETTER_AUTH_SECRET が要る。
// ユーザーを 1 人にしないのは、板をまるごと置き換えるテストが互いの板を消さないようにするため
const USERS = [
  { session: "user", email: "e2e-agent@example.com", name: "E2E Agent" },
  { session: "a11y", email: "a11y-check@example.com", name: "A11y Check" },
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
