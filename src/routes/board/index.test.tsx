import { Loading } from "solid-js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { act, createTestRouter, mount } from "@/lib/render-test";

type Res = { ok: boolean; status: number; json: () => Promise<unknown> };
type User = { id: string; name: string; email: string; image: string | null };

// API と Better Auth の向こうのサーバー (プロセスの外にあるので、ここだけ偽物にする)。
// ログイン中のセッションとその人の板を持つ。onBoardGet は板の GET が届いてから答えるまでに起きたこと
const server = vi.hoisted(() => ({
  session: null as { user: User } | null,
  onBoardGet: undefined as (() => void) | undefined,
}));

vi.mock("@/lib/api", () => ({
  api: {
    board: {
      $get: async (): Promise<Res> => {
        server.onBoardGet?.();
        if (!server.session)
          return { ok: false, status: 401, json: async () => ({ error: "Unauthorized" }) };
        const body = { sections: [], revision: null, tags: [] };
        return { ok: true, status: 200, json: async () => body };
      },
    },
  },
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    getSession: async () => ({ data: server.session, error: null }),
  },
}));

const { default: BoardPage } = await import("./index");
const { forgetBoard } = await import("./-lib/data/board-query");
const { readCachedUser, writeCachedUser } = await import("@/lib/session-cache");

const me = { id: "me", name: "Me", email: "me@example.com", image: null };

let router: ReturnType<typeof createTestRouter>;
let container: HTMLElement;
let unmount = () => {};

/** /board を開いて板のページを描き、データの取得が済むまで待つ */
async function open() {
  router = createTestRouter("/board");
  await act(async () => {
    ({ container, unmount } = mount(() => (
      <router.WithRouter>
        <Loading>
          <BoardPage />
        </Loading>
      </router.WithRouter>
    )));
  });
  await act();
}

beforeAll(() => {
  // jsdom に無い API の最小限のスタブ (ログイン済みのときに描く本物の Board と CodeMirror が使う)
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  window.scrollTo = () => {};
});

beforeEach(() => {
  localStorage.clear();
  server.session = { user: me };
  server.onBoardGet = undefined;
  writeCachedUser(me);
});

afterEach(() => {
  unmount();
  unmount = () => {};
  forgetBoard();
});

describe("板のページ (/board)", () => {
  it("ログイン済みなら板を出し、ランディングへは移らない", async () => {
    await open();
    expect(router.path()).toBe("/board");
    expect(container.querySelector("h1")?.textContent).toBe("板");
  });

  it("未ログインで開くと、ユーザー情報のキャッシュを消してランディング (/) へ移る (issue #156)", async () => {
    server.session = null;
    await open();
    expect(router.path()).toBe("/");
    // 残っているとランディングがまた板へ転送してしまう
    expect(readCachedUser()).toBeNull();
  });

  it("板の取得中にセッションが切れた (401) ときも、ランディング (/) へ移る", async () => {
    // ログイン状態を確かめた後、板の GET の間にセッションが切れた
    server.onBoardGet = () => {
      server.session = null;
    };
    await open();
    expect(router.path()).toBe("/");
    expect(readCachedUser()).toBeNull();
  });
});
