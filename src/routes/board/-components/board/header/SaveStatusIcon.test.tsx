// @vitest-environment jsdom
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { act, actSync, mount } from "@/lib/render-test";

import type { SaveState, SaveStatus } from "../../../-lib/sections/save-status";
import { SaveStatusIcon } from "./SaveStatusIcon";

// 描いたままの SaveStatusIcon に渡す state (書き換えると、同じ部品が新しい state で描き直される)
const [state, setState] = createSignal<SaveState | null>(null);
let container: HTMLElement;
let unmount: (() => void) | null;

beforeEach(() => {
  actSync(() => setState(null));
  unmount = null;
});

afterEach(() => {
  unmount?.();
});

const show = (status: SaveStatus | null, errorMessage: string | null = null) => {
  const next: SaveState | null = status && { status, errorMessage, retry: () => {} };
  return act(() => {
    setState(next);
    // 初めの 1 回だけ描く (React の root.render と同じく、2 回目からは同じ部品に新しい state を渡す)
    if (!unmount) ({ container, unmount } = mount(() => <SaveStatusIcon state={state()} />));
  });
};

const region = (role: "alert" | "status") => container.querySelector(`[role="${role}"]`);

describe("SaveStatusIcon", () => {
  it("ふだんの保存の流れはライブリージョンに入れない (issue #113)", async () => {
    await show("saved");
    const alert = region("alert");
    const status = region("status");
    for (const s of ["dirty", "saving", "saved"] as const) {
      await show(s);
      // リージョンは同じ要素のまま空
      expect(region("alert")).toBe(alert);
      expect(region("status")).toBe(status);
      expect(alert?.textContent).toBe("");
      expect(status?.textContent).toBe("");
    }
    // 今の状態は隠しテキストとして読める
    expect(container.textContent).toContain("保存済み");
  });

  it("失敗は alert で伝え、戻って保存できたら status で「保存済み」と読む (issue #113)", async () => {
    await show("dirty");
    await show("error", "500");
    expect(region("alert")?.textContent).toBe("保存に失敗: 500");
    expect(region("status")?.textContent).toBe("");

    await show("saving");
    await show("saved");
    expect(region("alert")?.textContent).toBe("");
    expect(region("status")?.textContent).toBe("保存済み");
  });

  it("閲覧のみ (state なし) でもリージョンは置いておく", async () => {
    await show(null);
    expect(region("alert")?.textContent).toBe("");
    expect(region("status")?.textContent).toBe("");
  });
});
