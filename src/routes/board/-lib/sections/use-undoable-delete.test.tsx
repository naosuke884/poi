import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { actSync, mount } from "@/lib/render-test";

import type { EditableSection } from "../data/board";
import { UNDO_DELETE_MS, useUndoableDelete } from "./use-undoable-delete";

// 「元に戻す」の通知が消えるまでの時間を、ホバー / フォーカスで止められるか (#112)。
// 8 秒を実時間で待たないよう、この file だけ setTimeout を偽の時計にする

const sections: EditableSection[] = [
  {
    key: "a",
    id: "id-a",
    content: "- a",
    tagId: null,
    pinnedUntil: null,
    createdAt: null,
    expiresAt: null,
  },
  {
    key: "b",
    id: "id-b",
    content: "- b",
    tagId: null,
    pinnedUntil: null,
    createdAt: null,
    expiresAt: null,
  },
];

let hook: ReturnType<typeof useUndoableDelete>;
function Probe() {
  const latestRef = { current: sections };
  hook = useUndoableDelete({
    latestRef,
    focus: () => {},
    update: (next) => {
      latestRef.current = next;
    },
  });
  return null;
}

let unmount: () => void;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  ({ unmount } = mount(() => <Probe />));
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
});

const advance = (ms: number) => actSync(() => vi.advanceTimersByTime(ms));
const remove = (returnFocus: (() => void) | null = null, viaKeyboard = false) =>
  actSync(() => hook.removeSection("b", { viaKeyboard, returnFocus }));

describe("useUndoableDelete (issue #112)", () => {
  it("何もしなければ UNDO_DELETE_MS で消える", () => {
    remove();
    advance(UNDO_DELETE_MS - 1);
    expect(hook.deleted()?.removed.section.key).toBe("b");
    advance(1);
    expect(hook.deleted()).toBeNull();
  });

  it("ホバーやフォーカスがある間は消えず、両方離れてから数え直す", () => {
    remove();
    actSync(() => hook.holdUndo("hover", true));
    actSync(() => hook.holdUndo("focus", true));
    advance(UNDO_DELETE_MS * 3);
    expect(hook.deleted()).not.toBeNull();
    // ホバーが外れても、フォーカスが残っていれば止めたまま
    actSync(() => hook.holdUndo("hover", false));
    advance(UNDO_DELETE_MS * 3);
    expect(hook.deleted()).not.toBeNull();
    actSync(() => hook.holdUndo("focus", false));
    advance(UNDO_DELETE_MS - 1);
    expect(hook.deleted()).not.toBeNull();
    advance(1);
    expect(hook.deleted()).toBeNull();
  });

  it("マウスで消したときは削除の直後に前後へフォーカスを戻し、キーボードでは閉じたときに戻す", () => {
    const back = vi.fn();
    remove(back, false);
    expect(back).toHaveBeenCalledTimes(1);

    unmount();
    ({ unmount } = mount(() => <Probe />));
    back.mockClear();
    remove(back, true);
    expect(hook.deleted()?.focusUndo).toBe(true);
    expect(back).not.toHaveBeenCalled();
    actSync(() => hook.holdUndo("focus", true));
    actSync(() => hook.closeUndo());
    expect(hook.deleted()).toBeNull();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("通知の外にフォーカスがあるときに閉じても、フォーカスは動かさない", () => {
    const back = vi.fn();
    remove(back, true);
    actSync(() => hook.holdUndo("focus", true));
    actSync(() => hook.holdUndo("focus", false));
    actSync(() => hook.closeUndo());
    expect(back).not.toHaveBeenCalled();
  });
});
