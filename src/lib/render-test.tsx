import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { act as reactAct, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

// React に act の中で描いていると知らせる (知らせないと、act の外の更新だと警告が出る)
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** body に置いた container に ui を描く。返す unmount で外して後片付けする (afterEach で呼ぶ) */
export function mount(ui: () => ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  reactAct(() => root.render(ui()));
  return {
    container,
    unmount: () => {
      reactAct(() => root.unmount());
      container.remove();
    },
  };
}

/** fn を走らせ、マイクロタスクとタイマー 1 周を流してから、画面への反映を済ませる */
export async function act(fn: () => unknown = () => {}) {
  await reactAct(async () => {
    await fn();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/**
 * fn を走らせ、待たずに画面への反映を済ませる。偽のタイマー (vi.useFakeTimers) の下では act のタイマー待ちが
 * 終わらないので、こちらを使う
 */
export function actSync(fn: () => unknown = () => {}) {
  reactAct(() => {
    fn();
  });
}

/**
 * テスト用の本物のルーター (メモリ上の履歴)。ページのルートは持たず、どのパスへも移れる。
 * WithRouter の中に描いた部品はルーターの文脈で動く (RouterProvider と違い、パスに関係なく children をそのまま描く)。
 * path() は今のパス、state.loads は最初の表示の後に表示中のデータを取り直した回数
 */
export function createTestRouter(initialPath = "/") {
  const state = { loads: 0 };
  let loaded = false;
  const router = createRouter({
    routeTree: createRootRoute({
      loader: () => {
        if (loaded) state.loads++;
        loaded = true;
      },
    }),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
  void router.load();
  function WithRouter(props: { children: ReactNode }) {
    return <RouterContextProvider router={router}>{props.children}</RouterContextProvider>;
  }
  // 移った先は router.state より先に履歴に出る (移る前の確認 (ブロッカー) を挟んだときなど)
  return { WithRouter, path: () => router.history.location.pathname, state };
}
