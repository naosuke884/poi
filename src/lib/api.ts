import type { ApiType } from "@worker/index";
import { hc } from "hono/client";

export const api = hc<ApiType>("/api");
