import type { InferResponseType } from "hono/client";
import { createSignal } from "solid-js";

import { api } from "@/lib/api";

/** 接続中の MCP クライアント (GET /api/connections の 1 件) */
export type Connection = InferResponseType<typeof api.connections.$get, 200>[number];

/**
 * ユーザーメニューの「接続中のアプリ」: 許可した MCP クライアントの一覧と、その解除。
 * 一覧はメニューを開くたびに取り直す (別のタブや端末での接続を拾う)
 */
export function useConnections() {
  const [connections, setConnections] = createSignal<Connection[]>([]);
  const [revoking, setRevoking] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  // 取れなければ (オフラインなど) 前の一覧のまま
  const load = async () => {
    try {
      const res = await api.connections.$get();
      if (res.ok) setConnections(await res.json());
    } catch {
      // 一覧が古いままになるだけなので何もしない
    }
  };

  const revoke = async (clientId: string) => {
    setError(null);
    setRevoking(clientId);
    try {
      const res = await api.connections[":clientId"].$delete({ param: { clientId } });
      // 404 は別の場所で解除済み。どちらも一覧から外す
      if (res.ok || res.status === 404) {
        setConnections((list) => list.filter((c) => c.clientId !== clientId));
      } else {
        setError("解除できませんでした。時間をおいてもう一度お試しください");
      }
    } catch {
      setError("オフラインのため解除できません");
    }
    setRevoking(null);
  };

  return {
    connections,
    load,
    revoke,
    revoking,
    error,
    clearError: () => setError(null),
  };
}
