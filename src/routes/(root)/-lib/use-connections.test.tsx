import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { act, mount } from "@/lib/render-test";

type Connection = { clientId: string; name: string | null; scopes: string[]; createdAt: string };

// API の向こうのサーバー (プロセスの外にあるので、ここだけ偽物にする)。ログイン中のユーザーの接続を持つ。
// offline にすると通信できない場合を作れる
const server = vi.hoisted(() => ({ connections: [] as Connection[], offline: false }));

vi.mock("@/lib/api", () => ({
  api: {
    connections: {
      $get: async () => {
        if (server.offline) throw new TypeError("Failed to fetch");
        const value = [...server.connections];
        return { ok: true, status: 200, json: async () => value };
      },
      ":clientId": {
        $delete: async ({ param }: { param: { clientId: string } }) => {
          if (server.offline) throw new TypeError("Failed to fetch");
          const before = server.connections.length;
          server.connections = server.connections.filter((c) => c.clientId !== param.clientId);
          const found = server.connections.length < before;
          return { ok: found, status: found ? 204 : 404, json: async () => ({}) };
        },
      },
    },
  },
}));

const { useConnections } = await import("./use-connections");

const claude: Connection = {
  clientId: "c1",
  name: "Claude",
  scopes: ["memo:read"],
  createdAt: "2027-01-01T00:00:00.000Z",
};
const agent: Connection = { ...claude, clientId: "c2", name: "Agent" };

let hook: ReturnType<typeof useConnections>;
let unmount: () => void;

beforeEach(() => {
  server.connections = [claude, agent];
  server.offline = false;
  ({ unmount } = mount(() => {
    hook = useConnections();
    return null;
  }));
});

afterEach(() => unmount());

describe("useConnections", () => {
  it("読み込むと、サーバーにある接続の一覧になる", async () => {
    await act(() => hook.load());
    expect(hook.connections().map((c) => c.clientId)).toEqual(["c1", "c2"]);
  });

  it("解除すると、サーバーからも一覧からも消える", async () => {
    await act(() => hook.load());
    await act(() => hook.revoke("c1"));
    expect(server.connections.map((c) => c.clientId)).toEqual(["c2"]);
    expect(hook.connections().map((c) => c.clientId)).toEqual(["c2"]);
  });

  it("別の場所で解除済みのものも、一覧から外す", async () => {
    await act(() => hook.load());
    server.connections = [agent];
    await act(() => hook.revoke("c1"));
    expect(hook.connections().map((c) => c.clientId)).toEqual(["c2"]);
    expect(hook.error()).toBeNull();
  });

  it("通信できなければ一覧に残し、解除できなかったことを知らせる", async () => {
    await act(() => hook.load());
    server.offline = true;
    await act(() => hook.revoke("c1"));
    expect(hook.connections().map((c) => c.clientId)).toEqual(["c1", "c2"]);
    expect(hook.error()).not.toBeNull();
  });
});
