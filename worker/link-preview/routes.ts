import { Hono } from "hono";
import { z } from "zod";

import { requireAuth } from "../auth/middleware";
import type { AppEnv } from "../types";
import { validate } from "../validate";
import { fetchPreview } from "./fetch-preview";

// ブラウザで取りに行かないのは、他のサイトの HTML を CORS で読めないため。
// URL をクエリで受けないのは、アクセスのログにメモの中身 (URL) が残るため (HAY-223)。
// 取れなかったときもエラーにせず { preview: null } を返すのは、エラーのログに URL が出るため
const previewSchema = z.object({ url: z.string().min(1).max(2048) });

export const linkPreviewRoutes = new Hono<AppEnv>()
  .use(requireAuth)
  .post("/", validate("json", previewSchema), async (c) => {
    const { url } = c.req.valid("json");
    const preview = await fetchPreview(url, new URL(c.req.url).hostname);
    return c.json({ preview });
  });
