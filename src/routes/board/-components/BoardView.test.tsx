// @vitest-environment jsdom
import { createSignal, flush } from "solid-js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { act, createTestRouter, mount } from "@/lib/render-test";

import type { BoardSection } from "../-lib/data/board";
import type { BoardData } from "../-lib/data/board-loader";

import visuallyHidden from "@/components/VisuallyHidden.module.css";

// API の向こうのサーバー (プロセスの外にあるので、ここだけ偽物にする)。板と版を持つ。
// 板 (Board) は本物なので、フォーカスなどで取り直しが走っても実際の通信には出ていかない。
// 保存 ($put) は置かない: このファイルのテストは板を編集しない
const server = vi.hoisted(() => ({
  revision: "r0" as string | null,
  sections: [] as BoardSection[],
}));

vi.mock("@/lib/api", () => ({
  api: {
    board: {
      $get: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          userId: "u1",
          revision: server.revision,
          sections: server.sections,
          tags: [],
        }),
      }),
    },
  },
}));

const { BoardView } = await import("./BoardView");
const { HeaderSlotProvider, HeaderSlotTarget } = await import("@/components/HeaderSlot");

let container: HTMLDivElement | undefined;
let unmount = () => {};

beforeAll(() => {
  // jsdom に無い API の最小限のスタブ (本物の Board と CodeMirror が使う)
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
  Element.prototype.scrollIntoView ??= () => {};
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  window.scrollBy = () => {};
  window.scrollTo = () => {};
});

beforeEach(() => {
  server.revision = "r0";
  server.sections = [
    {
      id: "s1",
      userId: "u1",
      position: 0,
      content: "牛乳を買う",
      tagId: null,
      createdAt: "2026-09-20T00:00:00.000Z",
      updatedAt: "2026-09-20T00:00:00.000Z",
      expiresAt: "2026-10-20T00:00:00.000Z",
    },
  ];
  localStorage.clear();
});

afterEach(() => {
  unmount();
  unmount = () => {};
  container = undefined;
});

const { WithRouter } = createTestRouter("/board");

/** 描いている板データ。2 回目からは取り直したときと同じく、描いたままの BoardView に新しいデータを渡す */
const [data, setData] = createSignal<BoardData>();

/** 板のページが読む形の板データで描く (offline ならキャッシュから読んだときの形) */
const render = (offline: boolean) => {
  const next: BoardData = {
    sections: server.sections,
    revision: server.revision,
    tags: [],
    offline,
    cachedAt: offline ? Date.UTC(2026, 8, 24, 3, 0) : null,
    userId: "u1",
  };
  return act(() => {
    setData(next);
    if (container) return;
    // 描く前に反映しておく (書いた値は反映されるまで読めない)
    flush();
    ({ container, unmount } = mount(() => (
      <WithRouter>
        <HeaderSlotProvider>
          <HeaderSlotTarget />
          <BoardView data={data()!} />
        </HeaderSlotProvider>
      </WithRouter>
    )));
  });
};

/** ヘッダーに「セクションを追加」ボタンが出ているか (板が編集できる状態か) */
const canAddSection = () =>
  [...container!.querySelectorAll("[data-header-slot] button")].some(
    (b) => b.textContent === "セクションを追加",
  );

// 本物の板も保存状態やセクション操作の読み上げに role="status" を持つので、[role="status"] の最初の一つでは
// 取れない。見出し (h1) のすぐ後に置いた注意書きの入れ物を取る
const noticeRegion = () => container!.querySelector('h1 + [role="status"]');

describe("BoardView", () => {
  it("閲覧のみの注意書きは常在のライブリージョンの中に出し入れする (issue #126)", async () => {
    await render(true);
    const region = noticeRegion();
    expect(region?.textContent).toMatch(/オフラインのため閲覧のみです/);
    expect(region?.querySelector('[role="alert"]')).toBeNull();
    expect(canAddSection()).toBe(false);

    // オンラインで取り直すと注意書きは消えるが、入れ物は残る (板は編集できるものに作り直される)
    await render(false);
    expect(noticeRegion()).toBe(region);
    expect(region?.textContent).toBe("");
    expect(canAddSection()).toBe(true);
  });

  it("画面には出さない h1 で板の見出しを置く (issue #120)", async () => {
    await render(false);
    const headings = container!.querySelectorAll("h1");
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe("板");
    // jsdom はスタイルを計算しないので、画面から隠す VisuallyHidden で描いていることを見る
    expect(headings[0]?.classList).toContain(visuallyHidden.hidden);
  });

  it("開いたときは先頭から見せ、読み込み直し (オンライン復帰など) では今のスクロール位置を動かさない", async () => {
    const scrolls: unknown[] = [];
    window.scrollTo = ((options: unknown) => void scrolls.push(options)) as typeof window.scrollTo;
    try {
      await render(false);
      expect(scrolls).toEqual([{ top: 0 }]);
      // 同じ板の取り直し (板のデータが変わっても BoardView はそのまま)
      server.revision = "r1";
      await render(false);
      expect(scrolls).toEqual([{ top: 0 }]);
    } finally {
      window.scrollTo = () => {};
    }
  });

  it("オンラインで開いた板にも空のライブリージョンを置いておく (issue #126)", async () => {
    await render(false);
    expect(noticeRegion()?.textContent).toBe("");
    expect(container!.querySelector("[data-section]")?.textContent).toContain("牛乳を買う");
  });
});
