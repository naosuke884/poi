import { zValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import type { z } from "zod";

// フックを事前に型付けした定数にしないのは、hono の RPC 型推論が {} に潰れるため。
// issues を伏せないのは、入力の値そのものは入らず (どの項目がどの規則に外れたかだけ)、メモの中身を返さないため
export function validate<T extends z.ZodType, Target extends keyof ValidationTargets>(
  target: Target,
  schema: T,
) {
  return zValidator(target, schema, (result, c) => {
    if (!result.success) {
      return c.json({ error: "Bad Request", issues: result.error.issues }, 400);
    }
  });
}
