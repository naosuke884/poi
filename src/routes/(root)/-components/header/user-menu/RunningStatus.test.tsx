// @vitest-environment jsdom
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { act, actSync, mount } from "@/lib/render-test";

import type { RunningAction } from "../../../-lib/use-account-actions";
import { RunningStatus } from "./RunningStatus";

// 描いた部品に渡す値。書き換えると同じ部品のまま中身が変わる
const [action, setAction] = createSignal<RunningAction | null>(null);

let container: HTMLElement;
let unmount: () => void;

beforeEach(() => {
  actSync(() => setAction(null));
  ({ container, unmount } = mount(() => <RunningStatus action={action()} />));
});

afterEach(() => {
  unmount();
});

const render = (next: RunningAction | null) => act(() => setAction(next));

describe("RunningStatus", () => {
  it("ライブリージョンは実行前から置いておき、実行中の文言だけを入れ替える (issue #125)", async () => {
    await render(null);
    const region = container.querySelector('[role="status"]');
    expect(region?.textContent).toBe("");

    await render("logout");
    // 同じ要素のまま中身が変わる (挿入と同時の中身は読み上げられないことが多い)
    expect(container.querySelector('[role="status"]')).toBe(region);
    expect(region?.textContent).toBe("ログアウト中…");

    await render("delete");
    expect(region?.textContent).toBe("アカウント削除中…");

    await render(null);
    expect(container.querySelector('[role="status"]')).toBe(region);
    expect(region?.textContent).toBe("");
  });

  it("Loader は見た目だけで読み上げの対象から外す (issue #125)", async () => {
    await render("logout");
    const loader = container.querySelector("[data-loader]");
    expect(loader?.getAttribute("aria-hidden")).toBe("true");
    expect(loader?.getAttribute("aria-label")).toBeNull();

    await render(null);
    expect(container.querySelector("[data-loader]")).toBeNull();
  });
});
