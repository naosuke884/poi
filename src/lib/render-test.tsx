import { createRouter, memoryHistory, query } from "@solidjs/router";
import { type JSX, render } from "@solidjs/web";
import { createMemo, flush, Loading } from "solid-js";

/** body に置いた container に ui を描く。返す unmount で外して後片付けする (afterEach で呼ぶ) */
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

/** fn を走らせ、マイクロタスクとタイマー 1 周を流してから、画面への反映を済ませる */
export async function act(fn: () => unknown = () => {}) {
  await fn();
  await new Promise((resolve) => setTimeout(resolve, 0));
  flush();
}

/**
 * fn を走らせ、待たずに画面への反映を済ませる。偽のタイマー (vi.useFakeTimers) の下では act のタイマー待ちが
 * 終わらないので、こちらを使う
 */
export function actSync(fn: () => unknown = () => {}) {
  fn();
  flush();
}

/**
 * テスト用の本物のルーター (メモリ上の履歴)。ページのルートは持たず、どのパスへも移れる。
 * WithRouter の中に描いた部品はルーターの文脈で動く (パスに関係なく children をそのまま描く)。
 * path() は今のパス (クエリを含む)、back() はブラウザの「戻る」、state.loads は最初の表示の後に表示中のデータを取り直した (revalidate) 回数
 */
export function createTestRouter(initialPath = "/") {
  const history = memoryHistory(initialPath);
  const state = { loads: 0 };
  let loaded = false;
  // キャッシュはモジュールの外 (query の表) に残るので、ルーターごとに別の名前にして前のテストの値を読まない
  const load = query(async () => {
    if (loaded) state.loads++;
    loaded = true;
    return state.loads;
  }, `test-router-${Math.random()}`);
  const Router = createRouter({ history, routes: [{ path: "*rest" }] });
  // 表示中のデータの代わり。読んでいる間は revalidate() で取り直される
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
  // 移った先は画面より先に履歴に出る (移る前の確認 (useBeforeLeave) を挟んだときなど)
  return { WithRouter, path: () => history.get(), back: () => history.back(), state };
}
