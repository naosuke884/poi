import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";

import { createAuth, type Session } from ".";
import type { AppEnv } from "../types";

export type AuthedEnv = {
  Variables: {
    user: Session["user"];
    session: Session["session"];
  };
};

// /api/auth/* でセッションを解決しないのは、Better Auth のハンドラに渡すだけなので、DB 参照を省くため
export const authMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  const auth = createAuth(c.env, new URL(c.req.url).origin);
  c.set("auth", auth);
  if (c.req.path.startsWith("/api/auth/")) {
    c.set("user", null);
    c.set("session", null);
    await next();
    return;
  }
  const result = await auth.api.getSession({ headers: c.req.raw.headers });
  c.set("user", result?.user ?? null);
  c.set("session", result?.session ?? null);
  await next();
});

// AppEnv のまま公開しないのは、後続で user が null にならない保証を型に載せるため
export const requireAuth: MiddlewareHandler<AuthedEnv> = createMiddleware<AppEnv>(
  async (c, next) => {
    if (!c.get("user") || !c.get("session")) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    await next();
  },
) as MiddlewareHandler as MiddlewareHandler<AuthedEnv>;
