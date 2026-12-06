// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { MD_CLASS, sectionMarkdown, sectionMarkdownParser, urlHref } from "./section-markdown";

/** source を編集中の parser で読んだときに出てくるノード名 */
const nodeNames = (source: string) => {
  const names = new Set<string>();
  sectionMarkdownParser.parse(source).iterate({ enter: (node) => void names.add(node.name) });
  return names;
};

describe("編集中の Markdown の解析は表示と同じ記法を読む", () => {
  it("``` の中の見出し・箇条書き・URL はコードの一部で、装飾の対象にしない", () => {
    const names = nodeNames("```\n# a\n- b\nhttps://example.com\n```");
    expect(names).toContain("FencedCode");
    expect(names).not.toContain("ATXHeading1");
    expect(names).not.toContain("BulletList");
    expect(names).not.toContain("URL");
  });

  it("`インラインコード` の中の URL は装飾の対象にしない", () => {
    const names = nodeNames("a `https://example.com` b");
    expect(names).toContain("InlineCode");
    expect(names).not.toContain("URL");
  });

  it("表を表として読む", () => {
    expect(nodeNames("| a | b |\n| - | - |\n| 1 | 2 |")).toContain("Table");
  });
});

// 編集中の見た目と Ctrl+クリックを、実際の CodeMirror の装飾と mousedown で確かめる
const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
});

function editor(doc: string): EditorView {
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: sectionMarkdown() }),
    parent: document.body,
  });
  views.push(view);
  return view;
}

/** 装飾された URL の文字列 (文書の順) */
function decoratedUrls(view: EditorView): string[] {
  return [...view.dom.querySelectorAll(`.${MD_CLASS.url}`)].map((el) => el.textContent ?? "");
}

/** text を含む位置を Ctrl+クリックして、開こうとした URL (開かなければ null) */
function ctrlClick(view: EditorView, text: string): string | null {
  const walker = document.createTreeWalker(view.contentDOM, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  let target: Element | null = null;
  while ((node = walker.nextNode())) {
    if (!node.textContent?.includes(text)) continue;
    const parent = node.parentElement;
    target = parent?.closest(`.${MD_CLASS.url}`) ?? parent;
    break;
  }
  if (!target) throw new Error(`text not found: ${text}`);
  const opened: string[] = [];
  const prev = window.open;
  window.open = ((url?: string | URL) => {
    opened.push(String(url));
    return null;
  }) as typeof window.open;
  try {
    target.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, ctrlKey: true }),
    );
  } finally {
    window.open = prev;
  }
  return opened[0] ?? null;
}

describe("リンクの文字の中の URL (HAY-239)", () => {
  it("リンクの文字に書いた URL は装飾せず、Ctrl+クリックでも開かない", () => {
    for (const [source, label, destination] of [
      ["[http://a.com](https://b)", "http://a.com", "https://b"],
      ["[see www.a.com now](https://b)", "www.a.com", "https://b"],
      ["[mail a@b.com](https://c)", "a@b.com", "https://c"],
      ["[see *www.a.com* now](https://b)", "www.a.com", "https://b"],
    ] as const) {
      const view = editor(source);
      expect(decoratedUrls(view), source).toEqual([destination]);
      expect(ctrlClick(view, label), source).toBeNull();
      expect(ctrlClick(view, destination), source).toBe(destination);
    }
  });

  it("<> で囲んだ URL はリンクの文字の中でもリンクのままで、リンク先も開ける", () => {
    const view = editor("[see <https://a.com> now](https://b)");
    expect(decoratedUrls(view)).toEqual(["https://a.com", "https://b"]);
    expect(ctrlClick(view, "https://a.com")).toBe("https://a.com");
    expect(ctrlClick(view, "https://b")).toBe("https://b");
  });

  it("<> で囲んだリンク先は、括弧を外して開く", () => {
    const view = editor("[http://a.com](<https://b>)");
    expect(decoratedUrls(view)).toEqual(["<https://b>"]);
    expect(ctrlClick(view, "http://a.com")).toBeNull();
    expect(ctrlClick(view, "<https://b>")).toBe("https://b");
  });

  it("参照にならない [url] や、閉じ括弧を書く前の URL は開ける", () => {
    const shortcut = editor("[http://a.com]");
    expect(decoratedUrls(shortcut)).toEqual(["http://a.com"]);
    expect(ctrlClick(shortcut, "http://a.com")).toBe("http://a.com");

    const partial = editor("[http://a.com](https://b");
    expect(decoratedUrls(partial)).toContain("http://a.com");
    expect(ctrlClick(partial, "http://a.com")).toBe("http://a.com");
  });

  it("リンクの外の URL は Ctrl+クリックで開く", () => {
    const view = editor("see https://a.com / www.b.com / a@b.com / <https://c.com>");
    expect(decoratedUrls(view)).toEqual(["https://a.com", "www.b.com", "a@b.com", "https://c.com"]);
    expect(ctrlClick(view, "https://a.com")).toBe("https://a.com");
    expect(ctrlClick(view, "www.b.com")).toBe("http://www.b.com");
    expect(ctrlClick(view, "a@b.com")).toBe("mailto:a@b.com");
    expect(ctrlClick(view, "https://c.com")).toBe("https://c.com");
  });
});

describe("urlHref", () => {
  it("http(s): / mailto: はそのまま", () => {
    expect(urlHref("https://example.com")).toBe("https://example.com");
    expect(urlHref("HTTP://example.com")).toBe("HTTP://example.com");
    expect(urlHref("mailto:a@example.com")).toBe("mailto:a@example.com");
  });

  it("スキーム無しの www. とメールアドレスは補う", () => {
    expect(urlHref("www.example.com")).toBe("http://www.example.com");
    expect(urlHref("a@example.com")).toBe("mailto:a@example.com");
  });

  it("[text](<url>) の <> は外し、相対の URL は開かない", () => {
    expect(urlHref("<https://example.com>")).toBe("https://example.com");
    expect(urlHref("/a")).toBeNull();
    expect(urlHref("a.html")).toBeNull();
  });

  it("それ以外のスキームは開かない", () => {
    expect(urlHref("javascript:alert(1)")).toBeNull();
    expect(urlHref("JavaScript:alert(1)")).toBeNull();
    expect(urlHref("data:text/html,x")).toBeNull();
    expect(urlHref("vbscript:x")).toBeNull();
  });
});
