// @vitest-environment jsdom
import { createRouter, memoryHistory, type Navigator, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { lazy } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { act, mount } from "@/lib/render-test";

import { useFocusOnNavigate } from "./use-focus-on-navigate";

// RootLayout と同じく、#main (tabindex={-1}) の中にページを描画する最小のルーター
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let navigate: Navigator;
function Layout(props: { children?: JSX.Element }) {
  useFocusOnNavigate();
  navigate = useNavigate();
  return (
    <>
      <button type="button">メニュー</button>
      <main id="main" tabindex={-1}>
        {props.children}
      </main>
    </>
  );
}
const routes = [
  {
    path: "/",
    component: () => (
      <h1 tabindex={-1} data-testid="top">
        トップ
      </h1>
    ),
  },
  {
    path: "/terms",
    component: () => (
      <h1 tabindex={-1} data-testid="terms">
        利用規約
      </h1>
    ),
  },
  // 見出しの無いページ (エラー表示など) は #main へ
  { path: "/plain", component: () => <p>見出しなし</p> },
  // アプリのページと同じく、チャンクを読んでから描くページ (読み込みに少し時間がかかる)
  {
    path: "/lazy",
    component: lazy(async () => {
      await sleep(20);
      return {
        default: () => (
          <h1 tabindex={-1} data-testid="lazy">
            あとから読むページ
          </h1>
        ),
      };
    }),
  },
];

let container: HTMLElement;
let unmount: () => void;

beforeEach(async () => {
  const Router = createRouter({ history: memoryHistory("/"), routes });
  ({ container, unmount } = mount(() => (
    <Router>{(props) => <Layout>{props.children}</Layout>}</Router>
  )));
  await act();
});
afterEach(() => {
  unmount();
});

const go = (to: string) => act(() => navigate(to));
const byTestId = (id: string) => container.querySelector(`[data-testid="${id}"]`);

describe("useFocusOnNavigate", () => {
  it("最初の表示ではフォーカスを動かさない", () => {
    expect(byTestId("top")).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("ページを移ると、移った先の h1 にフォーカスを移す (issue #121)", async () => {
    // メニューなど、遷移で消える / 残る場所にフォーカスがあっても移す
    container.querySelector("button")?.focus();
    await go("/terms");
    expect(document.activeElement).toBe(byTestId("terms"));

    await go("/");
    expect(document.activeElement).toBe(byTestId("top"));
  });

  it("チャンクを読んでから描くページでも、描かれた h1 にフォーカスを移す", async () => {
    await go("/lazy");
    await act(() => sleep(40));
    expect(document.activeElement).toBe(byTestId("lazy"));
  });

  it("h1 の無いページでは #main にフォーカスを移す (issue #121)", async () => {
    await go("/plain");
    expect(document.activeElement?.id).toBe("main");
  });
});
