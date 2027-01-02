import type { InferResponseType } from "hono/client";

import { api } from "@/lib/api";

type LinkPreview = InferResponseType<(typeof api)["link-preview"]["$post"], 200>["preview"];

// 取れなかった URL を待たずに取り直さないのは、表示と編集を行き来してリンクを描き直すたびに問い合わせが飛び、
// リンクの多い板ではレート制限 (1 分に 60 回。断られた問い合わせも数える) を使い切って、いつまでも題名が出ないため
const RETRY_MS = 60_000;

// プレビューを端末に残さないのは、残すと保存期間を過ぎたメモの中身 (URL と題名) が端末に残るため。
// 画面に出たままのリンクを時間で取り直さないのは、取れない URL が並ぶ板で、出ている間ずっと問い合わせが続いてレート制限を使うため
const inFlight = new Map<string, Promise<void>>();
const failedAt = new Map<string, number>();
// 取り終えたものを Promise (inFlight) だけで持たないのは、表示と編集を行き来して描き直すたびに、一瞬 URL に戻って見えるため
const settled = new Map<string, LinkPreview>();

export function loadLinkPreview(url: string): Promise<void> {
  if (settled.has(url)) return Promise.resolve();
  const pending = inFlight.get(url);
  if (pending) return pending;
  const failed = failedAt.get(url);
  if (failed !== undefined && Date.now() - failed < RETRY_MS) return Promise.resolve();
  const promise = (async () => {
    try {
      const res = await api["link-preview"].$post({ json: { url } });
      if (!res.ok) throw new Error(`プレビューを取れませんでした (${res.status})`);
      settled.set(url, (await res.json()).preview);
      failedAt.delete(url);
    } catch {
      failedAt.set(url, Date.now());
    } finally {
      inFlight.delete(url);
    }
  })();
  inFlight.set(url, promise);
  return promise;
}

export function settledLinkPreview(url: string): LinkPreview | undefined {
  return settled.get(url);
}

export function clearLinkPreviewsForTest() {
  inFlight.clear();
  failedAt.clear();
  settled.clear();
}
