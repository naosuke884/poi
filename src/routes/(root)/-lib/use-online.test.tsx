// @vitest-environment jsdom
import { createSignal } from "solid-js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { act, mount } from "@/lib/render-test";

import { useOnBackOnline } from "./use-online";

let onLine = true;
let unmount: () => void;

beforeAll(() => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => onLine });
});

beforeEach(() => {
  onLine = true;
});

afterEach(() => {
  unmount();
  vi.restoreAllMocks();
});

const goOnline = (value: boolean) =>
  act(() => {
    onLine = value;
    window.dispatchEvent(new Event(value ? "online" : "offline"));
  });

describe("useOnBackOnline", () => {
  it("オフラインから戻った瞬間にだけ呼び、最初の表示やオンラインのままの online では呼ばない", async () => {
    const calls: string[] = [];
    ({ unmount } = mount(() => {
      useOnBackOnline(() => calls.push("back"));
      return null;
    }));
    await act();
    expect(calls).toEqual([]);

    await goOnline(true);
    expect(calls).toEqual([]);

    await goOnline(false);
    expect(calls).toEqual([]);
    await goOnline(true);
    expect(calls).toEqual(["back"]);
  });

  it("呼ぶ処理は呼ぶ側の今の値を読め、Solid の開発時の警告を出さない", async () => {
    const warn = vi.spyOn(console, "warn");
    const seen: string[] = [];
    let setError!: (value: string) => void;
    ({ unmount } = mount(() => {
      const [error, set] = createSignal("なし");
      setError = set;
      useOnBackOnline(() => seen.push(error()));
      return null;
    }));
    await act();

    await goOnline(false);
    await act(() => setError("通信エラー"));
    await goOnline(true);

    expect(seen).toEqual(["通信エラー"]);
    expect(warn.mock.calls.map(([message]) => String(message))).not.toContainEqual(
      expect.stringMatching(/^\[[A-Z_]+\]/),
    );
  });
});
