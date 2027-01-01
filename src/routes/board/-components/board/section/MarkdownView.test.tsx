import { type ComponentProps, createSignal } from "solid-js";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { act, mount } from "@/lib/render-test";

import { setTaskChecked } from "../../../-lib/markdown/markdown-task-toggle";
import { MarkdownView } from "./MarkdownView";

// 表示の内容。テストから書き換えて、板がセクションの内容を変えたときを真似る
const [content, setContent] = createSignal("");

let unmount: (() => void) | undefined;

afterEach(() => {
  unmount?.();
  unmount = undefined;
  Reflect.deleteProperty(document, "caretPositionFromPoint");
  Reflect.deleteProperty(window, "matchMedia");
});

/** タッチ操作の端末 (スマホ・タブレット) かどうかのメディアクエリが touch のときの matchMedia */
function stubTouchDevice(touch: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: touch && query === "(hover: none) and (pointer: coarse)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

function render(source: string, handlers: Omit<ComponentProps<typeof MarkdownView>, "content">) {
  setContent(source);
  const mounted = mount(() => (
    <MarkdownView content={content()} aria-label="セクション 1" {...handlers} />
  ));
  unmount = mounted.unmount;
  return mounted.container;
}

/** 表示の中の、文字列が text のテキストノード */
function textNode(root: Element, text: string): Text {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
    if (t.data === text) return t;
  }
  throw new Error(`text not found: ${text}`);
}

function checkboxes(root: Element) {
  return [...root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
}

describe("MarkdownView", () => {
  it("クリックした文字の位置を、元テキストの位置にして編集に渡す", () => {
    const source = "# 見出し\n\n- 項目 **太字**";
    const edits: number[] = [];
    const root = render(source, { onEdit: (pos) => edits.push(pos) });
    // jsdom には座標から文字を引く API が無いので、押した先の文字を決めて返す
    let caret = { offsetNode: textNode(root, "見出し") as Node, offset: 1 };
    Object.assign(document, { caretPositionFromPoint: () => caret });

    root.querySelector("h1")!.click();
    caret = { offsetNode: textNode(root, "太字"), offset: 2 };
    root.querySelector("strong")!.click();

    expect(edits).toEqual([source.indexOf("出"), source.indexOf("字") + 1]);
  });

  it("位置が取れないクリックと Enter は、末尾の編集に切り替える", () => {
    const source = "本文";
    const edits: number[] = [];
    const root = render(source, { onEdit: (pos) => edits.push(pos) });
    const view = root.querySelector<HTMLElement>('[role="group"]')!;
    expect(view.getAttribute("aria-label")).toBe("セクション 1 (Enter で編集)");

    view.querySelector("p")!.click();
    view.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

    expect(edits).toEqual([source.length, source.length]);
  });

  it("チェックボックスを押すと、その項目の位置と押した後の状態を渡し、編集には切り替えない", () => {
    const source = "- [ ] 牛乳\n- [x] パン";
    const toggles: [number, boolean][] = [];
    const edits: number[] = [];
    const root = render(source, {
      onEdit: (pos) => edits.push(pos),
      onToggleTask: (itemStart, checked) => toggles.push([itemStart, checked]),
    });
    const [milk, bread] = checkboxes(root);
    expect(milk!.getAttribute("aria-label")).toBe("完了");
    expect(milk!.disabled).toBe(false);

    milk!.click();
    bread!.click();

    expect(toggles).toEqual([
      [0, true],
      [source.indexOf("- [x]"), false],
    ]);
    expect(edits).toEqual([]);
    // 元テキストを書き換えるまで (書き換えられなかったときも) 見た目は元テキストのまま
    expect([milk!.checked, bread!.checked]).toEqual([false, true]);
  });

  it("onToggleTask が無ければ、チェックボックスは押せない", () => {
    const root = render("- [ ] 牛乳", {});
    const [milk] = checkboxes(root);
    expect(milk!.disabled).toBe(true);
    expect(milk!.getAttribute("aria-label")).toBe("完了");
  });

  it("キーボードで押したチェックボックスに、書き換わった後もフォーカスが残る", async () => {
    let written = "- [ ] 牛乳\n- [ ] パン";
    const root = render(written, {
      onToggleTask: (itemStart, checked) => {
        written = setTaskChecked(written, itemStart, checked) ?? written;
        setContent(written);
      },
    });
    checkboxes(root)[1]!.focus();

    await act(() => checkboxes(root)[1]!.click());

    expect(written).toBe("- [ ] 牛乳\n- [x] パン");
    expect(checkboxes(root)[1]!.checked).toBe(true);
    expect(document.activeElement).toBe(checkboxes(root)[1]);
  });

  it("リンクは別タブで開き、危険な URL は開かない", () => {
    const root = render("[ok](https://example.com/a) [bad](javascript:alert(1))", {});
    const [ok, bad] = root.querySelectorAll("a");
    expect(ok!.getAttribute("href")).toBe("https://example.com/a");
    expect(ok!.textContent).toBe("ok");
    expect(ok!.getAttribute("target")).toBe("_blank");
    expect(ok!.getAttribute("rel")).toBe("noopener noreferrer");
    expect(bad!.getAttribute("href")).toBe("");
  });

  it("タッチ操作の端末では、電話番号を押すと電話をかけ、編集には切り替えない", () => {
    stubTouchDevice(true);
    const edits: number[] = [];
    const root = render("店 03-1234-5678", { onEdit: (pos) => edits.push(pos) });
    const tel = root.querySelector("a")!;
    expect(tel.getAttribute("href")).toBe("tel:0312345678");
    expect(tel.textContent).toBe("03-1234-5678");
    expect(tel.hasAttribute("target")).toBe(false);

    tel.addEventListener("click", (e) => e.preventDefault());
    tel.click();

    expect(edits).toEqual([]);
  });

  it("PC では電話番号を文字のまま見せる", () => {
    stubTouchDevice(false);
    const root = render("店 03-1234-5678", {});
    expect(root.querySelector("a")).toBeNull();
    expect(root.textContent).toBe("店 03-1234-5678");
  });
});
