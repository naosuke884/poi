// @vitest-environment jsdom
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { act, mount } from "@/lib/render-test";

import { useFocusOnNavigate } from "./use-focus-on-navigate";

// __root.tsx と同じく、#main (tabIndex={-1}) の中にページを描画する最小のルーター
function Layout() {
  useFocusOnNavigate();
  return (
    <>
      <button type="button">メニュー</button>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </>
  );
}
const rootRoute = createRootRoute({ component: Layout });
const pages = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => (
      <h1 tabIndex={-1} data-testid="top">
        トップ
      </h1>
    ),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/terms",
    component: () => (
      <h1 tabIndex={-1} data-testid="terms">
        利用規約
      </h1>
    ),
  }),
  // 見出しの無いページ (エラー表示など) は #main へ
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/plain",
    component: () => <p>見出しなし</p>,
  }),
];

let container: HTMLElement;
let unmount: () => void;
let router: ReturnType<typeof createPagesRouter>;
const createPagesRouter = () =>
  createRouter({
    routeTree: rootRoute.addChildren(pages),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });

beforeAll(() => {
  // ルーターのスクロール復元が呼ぶ (jsdom には無い)
  window.scrollTo = () => {};
});
beforeEach(async () => {
  router = createPagesRouter();
  await act(() => router.load());
  ({ container, unmount } = mount(() => <RouterProvider router={router} />));
  await act();
});
afterEach(() => {
  unmount();
});

const navigate = (to: string) =>
  act(async () => {
    await router.navigate({ to });
  });
const byTestId = (id: string) => container.querySelector(`[data-testid="${id}"]`);

describe("useFocusOnNavigate", () => {
  it("最初の表示ではフォーカスを動かさない", () => {
    expect(byTestId("top")).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("ページを移ると、移った先の h1 にフォーカスを移す (issue #121)", async () => {
    // メニューなど、遷移で消える / 残る場所にフォーカスがあっても移す
    container.querySelector("button")?.focus();
    await navigate("/terms");
    expect(document.activeElement).toBe(byTestId("terms"));

    await navigate("/");
    expect(document.activeElement).toBe(byTestId("top"));
  });

  it("h1 の無いページでは #main にフォーカスを移す (issue #121)", async () => {
    await navigate("/plain");
    expect(document.activeElement?.id).toBe("main");
  });
});
