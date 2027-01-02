import { TAG_MAX_REGISTERED } from "@shared/constants";
import type { InferResponseType } from "hono/client";

import { api } from "@/lib/api";

export type Tag = InferResponseType<typeof api.tags.$get, 200>["tags"][number];

export async function fetchTags(): Promise<Tag[]> {
  const res = await api.tags.$get();
  if (!res.ok) throw new Error("タグを取得できませんでした");
  return (await res.json()).tags;
}

// 状態コードではなくサーバの返すエラーの種類 (error) で文言を選ぶのは、同じ 409 に別の理由 (上限・名前の重複) があるため
async function send(
  request: () => Promise<{ ok: boolean; json(): Promise<unknown> }>,
  failed: string,
  reasons: Partial<Record<string, string>> = {},
): Promise<Tag[]> {
  let res;
  try {
    res = await request();
  } catch {
    throw new Error(failed);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error((body.error !== undefined && reasons[body.error]) || failed);
  }
  return ((await res.json()) as { tags: Tag[] }).tags;
}

export function registerTag(name: string): Promise<Tag[]> {
  return send(
    () => api.tags.$post({ json: { name } }),
    "タグを登録できませんでした。接続を確認して、もう一度お試しください。",
    {
      TooManyTags: `タグは ${TAG_MAX_REGISTERED} 個までです。使わないタグの登録を消してください。`,
    },
  );
}

export function unregisterTag(id: string): Promise<Tag[]> {
  return send(
    () => api.tags.$delete({ json: { id } }),
    "タグの登録を消せませんでした。接続を確認して、もう一度お試しください。",
  );
}

export function renameTag(tag: Pick<Tag, "id" | "name">, newName: string): Promise<Tag[]> {
  return send(
    () => api.tags.$patch({ json: { id: tag.id, name: newName } }),
    "タグの名前を変えられませんでした。接続を確認して、もう一度お試しください。",
    {
      TagExists: `「${newName}」というタグはもうあります。別の名前にしてください。`,
      TagNotFound: `「${tag.name}」というタグは、別の場所で登録が消されています。`,
    },
  );
}
