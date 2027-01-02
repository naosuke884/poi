import { drizzle } from "drizzle-orm/d1";

import * as authSchema from "./auth/schema";
import * as boardSchema from "./board/schema";

export const schema = { ...authSchema, ...boardSchema };

export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

export type Db = ReturnType<typeof createDb>;
