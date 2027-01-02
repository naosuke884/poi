import type { InferResponseType } from "hono/client";
import { createSignal } from "solid-js";

import { api } from "@/lib/api";

export type Connection = InferResponseType<typeof api.connections.$get, 200>[number];

export function useConnections() {
  const [connections, setConnections] = createSignal<Connection[]>([]);
  const [revoking, setRevoking] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  const load = async () => {
    try {
      const res = await api.connections.$get();
      if (res.ok) setConnections(await res.json());
    } catch {
      // エラーを出さないのは、一覧が古いままになるだけのため
    }
  };

  const revoke = async (clientId: string) => {
    setError(null);
    setRevoking(clientId);
    try {
      const res = await api.connections[":clientId"].$delete({ param: { clientId } });
      // 404 をエラーにしないのは、別の場所で解除済みのため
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
