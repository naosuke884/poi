import { McpServer, requireScopes } from "@modelcontextprotocol/server";
import { SITE_NAME } from "@shared/site";
import { z } from "zod";

import { deleteMemo, readMemos } from "../board/memos";
import type { Db } from "../db";

// MCP クライアント (AI エージェント) に出すツール。板のメモを読むのと、片付いたメモを 1 つ消すのだけ。
// 書き足しと編集は出さない: 開いたままの画面での編集と食い違ったときに、どちらを残すかを利用者に聞けないため

const memoSchema = z.object({
  id: z.string(),
  content: z.string(),
  tag: z.string().nullable(),
  pinnedUntil: z.string().nullable(),
  createdAt: z.string(),
  expiresAt: z.string(),
  contentHash: z.string(),
});

/** ツールの失敗 (エージェントに読ませる)。JSON-RPC のエラーにしないのは、エージェントが読んで次の手を選べるようにするため */
function toolError(text: string) {
  return { content: [{ type: "text" as const, text }], isError: true };
}

/** userId の板を扱う MCP サーバー。Workers では前のリクエストの状態を持ち越さないので、リクエストごとに作る */
export function createMcpServer(db: Db, userId: string) {
  const server = new McpServer({ name: SITE_NAME, version: "1.0.0" });

  server.registerTool(
    "read_memos",
    {
      title: "板のメモを読む",
      description:
        "poi の板にあるメモを、板の並び順ですべて返す。各メモは id、本文 (content)、タグの名前 (tag)、" +
        "ピン (今日やる) が外れる時刻 (pinnedUntil)、作成日時 (createdAt)、期限 (expiresAt。過ぎると自動で消える)、" +
        "本文のハッシュ (contentHash。delete_memo に渡す) を持つ。",
      outputSchema: z.object({ memos: z.array(memoSchema) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      scopeChallenge: requireScopes("memo:read"),
    },
    async () => {
      const memos = await readMemos(db, userId, new Date());
      return {
        content: [{ type: "text", text: JSON.stringify({ memos }) }],
        structuredContent: { memos },
      };
    },
  );

  server.registerTool(
    "delete_memo",
    {
      title: "メモを 1 つ消す",
      description:
        "片付いたメモを poi の板から 1 つ消す。消したメモは元に戻せない。" +
        "id と、read_memos で読んだときの contentHash を渡す。読んだときから本文が変わっていれば消さずに失敗するので、" +
        "read_memos で読み直し、消してよいかを確かめ直す。",
      inputSchema: z.object({
        id: z.string().min(1).describe("消すメモの id (read_memos の id)"),
        contentHash: z.string().min(1).describe("read_memos で読んだときのそのメモの contentHash"),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      scopeChallenge: requireScopes("memo:delete"),
    },
    async ({ id, contentHash }) => {
      const result = await deleteMemo(db, userId, id, contentHash, new Date());
      switch (result) {
        case "deleted":
          return { content: [{ type: "text", text: `メモ ${id} を消しました。` }] };
        case "changed":
          return toolError(
            `メモ ${id} の本文が読んだときから変わっているので、消しませんでした。read_memos で読み直してください。`,
          );
        case "notFound":
          return toolError(`メモ ${id} は見つかりません。`);
      }
    },
  );

  return server;
}
