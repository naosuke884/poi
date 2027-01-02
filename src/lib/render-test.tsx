import { createRouter, memoryHistory, query } from "@solidjs/router";
import { type JSX, render } from "@solidjs/web";
import { createMemo, flush, Loading } from "solid-js";

export function mount(ui: () => JSX.Element) {
  const container = document.createElement("div");
  document.body.append(container);
  const dispose = render(ui, container);
  flush();
  return {
    container,
    unmount: () => {
      dispose();
      container.remove();
    },
  };
}

export async function act(fn: () => unknown = () => {}) {
  await fn();
  await new Promise((resolve) => setTimeout(resolve, 0));
  flush();
}

// 偽のタイマー (vi.useFakeTimers) の下で act を使わないのは、act のタイマー待ちが終わらないため
export function actSync(fn: () => unknown = () => {}) {
  fn();
  flush();
}

export function createTestRouter(initialPath = "/") {
  const history = memoryHistory(initialPath);
  const state = { loads: 0 };
  let loaded = false;
  // 名前を固定しないのは、キャッシュがモジュールの外 (query の表) に残り、前のテストの値を読むため
  const load = query(async () => {
    if (loaded) state.loads++;
    loaded = true;
    return state.loads;
  }, `test-router-${Math.random()}`);
  const Router = createRouter({ history, routes: [{ path: "*rest" }] });
  function Loads() {
    const loads = createMemo(() => load());
    return <>{(loads(), "")}</>;
  }
  function WithRouter(props: { children: JSX.Element }) {
    return (
      <Router>
        {() => (
          <>
            <Loading>
              <Loads />
            </Loading>
            {props.children}
          </>
        )}
      </Router>
    );
  }
  return { WithRouter, path: () => history.get(), back: () => history.back(), state };
}
