import { expect } from "vite-plus/test";

import { test } from "./d1-test";

// 時間切れを 200 ms より長くしないのは、手元の速い環境では準備が時間切れに含まれていても通ってしまうため
test(
  "D1 の準備 (workerd の起動と migration) はテスト本体の時間切れに含まれない (HAY-251)",
  { timeout: 200 },
  async ({ db }) => {
    const row = await db.prepare("select count(*) as n from board").first<{ n: number }>();
    expect(row?.n).toBe(0);
  },
);
