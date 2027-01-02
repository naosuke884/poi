import type { Context, MiddlewareHandler } from "hono";

import type { AppEnv } from "./types";

export function rateLimit(
  limiter: (env: Env) => RateLimit,
  key: (c: Context<AppEnv>) => string | null | undefined,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const k = key(c);
    if (k) {
      const { success } = await limiter(c.env).limit({ key: k });
      if (!success) return c.json({ error: "TooManyRequests" }, 429);
    }
    await next();
  };
}
