import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { BOARD_MAX_LENGTH } from "@shared/constants";
import { useNavigate } from "@solidjs/router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { act, createTestRouter, mount as mountUi } from "@/lib/render-test";

import type { BoardSection } from "../../-lib/data/board";

type ServerSection = {
  id: string;
  content: string;
  tagId?: string | null;
  pinnedUntil?: string | null;
  position: number;
  createdAt: string;
  expiresAt: string;
};
// 決まった古い日時にしないのは、オフライン用キャッシュは作成から 30 日を過ぎた行を期限より前でも消すため
const CREATED = new Date().toISOString();
const puts: { id: string | null; content: string }[][] = [];
let sessionUserId = "u";
let server: { revision: string | null; sections: ServerSection[] } = {
  revision: null,
  sections: [],
};
const expiredOnServer = new Set<string>();
const tagPuts: (string | null)[][] = [];
const pinPuts: (string | null)[][] = [];
// id を名前から作らないのは、消して同じ名前で作り直したタグと区別できないため
type FakeTag = { id: string; name: string; icon: "shopping" };
let registered: FakeTag[] = [];
let tagSeq = 0;
function register(...names: string[]) {
  for (const name of names) {
    if (!registered.some((t) => t.name === name)) {
      registered = [...registered, { id: `tag-${++tagSeq}`, name, icon: "shopping" }];
    }
  }
}
const registeredNames = () => registered.map((t) => t.name);
function idOf(name: string): string {
  const tag = registered.find((t) => t.name === name);
  if (!tag) throw new Error(`「${name}」は登録されていません`);
  return tag.id;
}
const nameOf = (tagId: string | null | undefined) =>
  tagId == null ? null : (registered.find((t) => t.id === tagId)?.name ?? "(登録に無い)");
const serverTags = () => server.sections.map((s) => nameOf(s.tagId));
let previews: Record<string, { title: string; siteName: string | null }> = {};
const previewRequests: string[] = [];
let previewRefused = false;
const tagListBody = () => ({ tags: registered });
let tagReply: "ok" | "offline" = "ok";
let tagGate: Promise<void> = Promise.resolve();
let tagListGate: Promise<void> = Promise.resolve();
let tagCommitsLate = false;
let boardGetGate: Promise<void> = Promise.resolve();
let putReply: "ok" | "offline" | 500 | 429 = "ok";
let onLine = true;
vi.mock("@/lib/api", () => ({
  api: {
    board: {
      $put: async ({
        json,
      }: {
        json: {
          userId: string;
          revision: string | null;
          sections: {
            id: string | null;
            content: string;
            tagId: string | null;
            pinnedUntil: string | null;
          }[];
        };
      }) => {
        if (putReply === "offline") throw new TypeError("Failed to fetch");
        if (putReply === 500) {
          return { ok: false, status: 500, json: async () => ({ error: "Internal" }) };
        }
        if (putReply === 429) {
          return { ok: false, status: 429, json: async () => ({ error: "TooManyRequests" }) };
        }
        if (json.userId !== sessionUserId) {
          return { ok: false, status: 409, json: async () => ({ error: "UserMismatch" }) };
        }
        if (json.revision !== server.revision) {
          return { ok: false, status: 409, json: async () => ({ error: "Stale" }) };
        }
        puts.push(json.sections.map(({ id, content }) => ({ id, content })));
        tagPuts.push(json.sections.map(({ tagId }) => nameOf(tagId)));
        pinPuts.push(json.sections.map(({ pinnedUntil }) => pinnedUntil));
        let n = 0;
        const sections = json.sections.map((s) =>
          s.id !== null && expiredOnServer.has(s.id)
            ? null
            : {
                id: s.id ?? `new-${puts.length}-${n++}`,
                content: s.content,
                tagId: registered.some((t) => t.id === s.tagId) ? s.tagId : null,
                pinnedUntil: s.pinnedUntil,
                position: 0,
                createdAt: CREATED,
                expiresAt: "2099-01-01T00:00:00.000Z",
              },
        );
        const kept = sections
          .filter((s) => s !== null)
          .map((s, position) => Object.assign(s, { position }));
        server = { revision: `r${puts.length}`, sections: kept };
        return {
          ok: true,
          status: 200,
          json: async () => ({ sections, revision: server.revision }),
        };
      },
      $get: async () => {
        const body = { userId: sessionUserId, ...server, ...tagListBody() };
        await boardGetGate;
        return { ok: true, status: 200, json: async () => body };
      },
    },
    "link-preview": {
      $post: async ({ json }: { json: { url: string } }) => {
        previewRequests.push(json.url);
        if (previewRefused) {
          return { ok: false, status: 429, json: async () => ({ error: "TooManyRequests" }) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ preview: previews[json.url] ?? null }),
        };
      },
    },
    tags: {
      $get: async () => {
        const body = tagListBody();
        await tagListGate;
        return { ok: true, status: 200, json: async () => body };
      },
      $post: async ({ json }: { json: { name: string } }) => {
        if (tagReply === "offline") throw new TypeError("Failed to fetch");
        if (tagCommitsLate) await tagGate;
        register(json.name);
        const body = tagListBody();
        await tagGate;
        return { ok: true, status: 200, json: async () => body };
      },
      $patch: async ({ json }: { json: { id: string; name: string } }) => {
        if (tagReply === "offline") throw new TypeError("Failed to fetch");
        if (!registered.some((t) => t.id === json.id)) {
          return { ok: false, status: 404, json: async () => ({ error: "TagNotFound" }) };
        }
        if (registered.some((t) => t.name === json.name && t.id !== json.id)) {
          return { ok: false, status: 409, json: async () => ({ error: "TagExists" }) };
        }
        renameOnServer(json.id, json.name);
        return { ok: true, status: 200, json: async () => tagListBody() };
      },
      $delete: async ({ json }: { json: { id: string } }) => {
        if (tagReply === "offline") throw new TypeError("Failed to fetch");
        unregisterOnServer(json.id);
        return { ok: true, status: 200, json: async () => tagListBody() };
      },
    },
  },
}));
function renameOnServer(id: string, name: string) {
  registered = registered.map((t) => (t.id === id ? { ...t, name } : t));
}
function unregisterOnServer(id: string) {
  registered = registered.filter((t) => t.id !== id);
  server = {
    ...server,
    sections: server.sections.map((s) => (s.tagId === id ? { ...s, tagId: null } : s)),
  };
}
const { Board } = await import("./Board");
const { resetTagFilterForTest } = await import("../../-lib/tag-filter");
const { clearLinkPreviewsForTest } = await import("../../-lib/link-preview");
const { readCachedBoard } = await import("../../-lib/data/board-cache");
const { writeCachedUser, clearCachedUser } = await import("@/lib/session-cache");
const { HeaderSlotProvider, HeaderSlotTarget } = await import("@/components/HeaderSlot");

beforeAll(() => {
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
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => onLine });
});

let container: HTMLElement;
let unmount = () => {};
async function addSection() {
  const button = [...container.querySelectorAll("[data-header-slot] button")].find(
    (b) => b.textContent === "セクションを追加",
  );
  if (!(button instanceof HTMLElement)) throw new Error("追加ボタンがありません");
  await act(async () => button.click());
}

let initialSections: BoardSection[] = [];
let router: ReturnType<typeof createTestRouter>;
let navigate: (to: string) => Promise<void>;
function NavigateProbe() {
  const go = useNavigate();
  navigate = async (to) => go(to);
  return null;
}

async function mount(sections: Partial<BoardSection>[], userId = "u", path = "/") {
  const initial = sections.map((s, position) => ({
    id: `id-${position}`,
    userId: "u",
    position,
    createdAt: CREATED,
    updatedAt: CREATED,
    expiresAt: "2099-01-01T00:00:00.000Z",
    content: "",
    tagId: null,
    pinnedUntil: null,
    ...s,
  })) as BoardSection[];
  initialSections = initial;
  server = { revision: "r0", sections: initial };
  router = createTestRouter(path);
  await render(userId);
}

async function render(userId = "u", readOnly = false) {
  const tags = registered;
  await act(async () => {
    unmount();
    const ui = mountUi(() => (
      <router.WithRouter>
        <NavigateProbe />
        <HeaderSlotProvider>
          <HeaderSlotTarget />
          <Board
            sections={initialSections}
            revision="r0"
            tags={tags}
            userId={userId}
            readOnly={readOnly}
          />
        </HeaderSlotProvider>
      </router.WithRouter>
    ));
    container = ui.container;
    unmount = () => {
      ui.unmount();
      unmount = () => {};
    };
  });
}

beforeEach(() => {
  resetTagFilterForTest();
  puts.length = 0;
  tagPuts.length = 0;
  pinPuts.length = 0;
  registered = [];
  tagSeq = 0;
  tagReply = "ok";
  tagGate = Promise.resolve();
  boardGetGate = Promise.resolve();
  tagCommitsLate = false;
  tagListGate = Promise.resolve();
  previews = {};
  previewRequests.length = 0;
  previewRefused = false;
  clearLinkPreviewsForTest();
  sessionUserId = "u";
  expiredOnServer.clear();
  putReply = "ok";
  onLine = true;
  localStorage.clear();
  writeCachedUser({ id: "u", name: "U" });
});
afterEach(async () => {
  await act(async () => unmount());
});

const undoButton = () =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === "元に戻す");

const filterLabels = () =>
  [...container.querySelectorAll<HTMLButtonElement>('[aria-label="タグで絞り込む"] button')].map(
    (b) => b.textContent,
  );
async function retag(n: number, name: string) {
  await tagUi.open(n);
  await act(async () => tagUi.buttonText(name).click());
}
const filterButton = (text: string) => {
  const el = [
    ...container.querySelectorAll<HTMLButtonElement>('[aria-label="タグで絞り込む"] button'),
  ].find((b) => b.textContent === text);
  if (!el) throw new Error(`絞り込みに「${text}」がありません`);
  return el;
};
const filterBy = (text: string) => act(async () => filterButton(text).click());

function sectionTexts(): string[] {
  return [...container.querySelectorAll<HTMLElement>("[data-section]")].map((box, i) => {
    const editor = box.querySelector<HTMLElement>(".cm-editor");
    if (editor) return EditorView.findFromDOM(editor)!.state.doc.toString();
    return (
      box
        .querySelector<HTMLElement>(`[aria-label^="セクション ${i + 1} ("]`)
        ?.textContent?.trim() ?? ""
    );
  });
}

function editor(): EditorView {
  const el = container.querySelector<HTMLElement>(".cm-editor");
  if (!el) throw new Error("editing section not found");
  return EditorView.findFromDOM(el)!;
}

async function type(text: string) {
  await act(async () => {
    const view = editor();
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: text },
      selection: EditorSelection.cursor(from + text.length),
      userEvent: "input.type",
    });
  });
}

async function key(k: string) {
  await act(async () => {
    editor().contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }),
    );
  });
}

async function waitForSave() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 1100));
  });
}

describe("Board", () => {
  it("開いた直後はどれも編集していない", async () => {
    await mount([{ content: "- a" }, { content: "- b" }]);
    expect(container.querySelectorAll("[data-section]")).toHaveLength(2);
    expect(container.querySelector(".cm-editor")).toBeNull();
  });

  it("追加したセクションに書くと、自動保存で新しいセクションとして送る", async () => {
    await mount([{ content: "- a" }]);
    await addSection();
    await type("- b");
    expect(sectionTexts()).toEqual(["a", "- b"]);
    await waitForSave();
    expect(puts.at(-1)).toEqual([
      { id: "id-0", content: "- a" },
      { id: null, content: "- b" },
    ]);
  });

  it("改行を 3 回打っても (空行 2 つ) セクションは分かれず、空行ごと 1 つのセクションとして保存する", async () => {
    await mount([{ content: "- a" }]);
    await addSection();
    await type("x");
    for (let i = 0; i < 3; i++) await type("\n");
    await type("y");
    expect(container.querySelectorAll("[data-section]")).toHaveLength(2);
    expect(editor().state.doc.toString()).toBe("x\n\n\ny");
    await waitForSave();
    expect(puts.at(-1)).toEqual([
      { id: "id-0", content: "- a" },
      { id: null, content: "x\n\n\ny" },
    ]);
  });

  it("空行が続く文を貼り付けても、1 つのセクションのまま", async () => {
    await mount([{ content: "- a" }]);
    await addSection();
    await act(async () => {
      const view = editor();
      view.dispatch({
        changes: { from: 0, insert: "p\n\n\n\nq" },
        selection: EditorSelection.cursor(6),
        userEvent: "input.paste",
      });
    });
    expect(container.querySelectorAll("[data-section]")).toHaveLength(2);
    expect(editor().state.doc.toString()).toBe("p\n\n\n\nq");
  });

  it("先頭で Backspace しても末尾で Delete しても、隣のセクションとつながらず何も消えない", async () => {
    await mount([{ content: "a" }]);
    await addSection();
    await type("b");
    await act(async () => editor().dispatch({ selection: EditorSelection.cursor(0) }));
    await key("Backspace");
    await key("ArrowUp");
    expect(editor().state.selection.main.head).toBe(1);
    await key("Delete");
    expect(sectionTexts()).toEqual(["a", "b"]);
    await waitForSave();
    expect(puts.at(-1)).toEqual([
      { id: "id-0", content: "a" },
      { id: null, content: "b" },
    ]);
  });

  it("空のセクションで Backspace / Delete しても、セクションは消えない", async () => {
    await mount([{ content: "a" }]);
    await addSection();
    await key("Backspace");
    await key("Delete");
    expect(sectionTexts()).toEqual(["a", ""]);
    expect(editor().state.doc.toString()).toBe("");
  });

  describe("作ったセクションを画面に収める", () => {
    let scrollY = 0;
    let behaviors: (ScrollBehavior | undefined)[] = [];
    let reduceMotion = false;
    const original = HTMLElement.prototype.getBoundingClientRect;
    let originalMatchMedia: typeof window.matchMedia;
    beforeEach(() => {
      originalMatchMedia = window.matchMedia;
      scrollY = 0;
      behaviors = [];
      reduceMotion = false;
      Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
      window.scrollBy = ((_x: number, y: number) => {
        scrollY += y;
      }) as typeof window.scrollBy;
      window.scrollTo = ((options: ScrollToOptions) => {
        behaviors.push(options.behavior);
        scrollY = options.top ?? scrollY;
      }) as typeof window.scrollTo;
      window.matchMedia = ((query: string) => {
        const list = originalMatchMedia(query);
        if (query !== "(prefers-reduced-motion: reduce)") return list;
        // Object.assign で上書きしないのは、jsdom 31.2 からの matches は getter だけなため
        return Object.create(list, { matches: { value: reduceMotion } }) as MediaQueryList;
      }) as typeof window.matchMedia;
      HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
        if (!this.hasAttribute("data-section")) return original.call(this);
        const i = [...container.querySelectorAll("[data-section]")].indexOf(this);
        return new DOMRect(0, 600 + i * 170 - scrollY, 800, 150);
      };
    });
    afterEach(() => {
      window.scrollBy = () => {};
      window.scrollTo = () => {};
      window.matchMedia = originalMatchMedia;
      Reflect.deleteProperty(window, "scrollY");
      HTMLElement.prototype.getBoundingClientRect = original;
    });
    const lastBox = () => [...container.querySelectorAll("[data-section]")].at(-1)!;
    const expectFullyVisible = (box: Element) => {
      const r = box.getBoundingClientRect();
      expect(r.top).toBeGreaterThanOrEqual(0);
      expect(r.bottom).toBeLessThanOrEqual(window.innerHeight);
    };

    it("追加したセクションへは滑らかにスクロールして、下端まで (書式のツールバーまで) 画面に収める", async () => {
      await mount([{ content: "- a" }, { content: "- b" }]);
      await addSection();
      expect(lastBox().querySelector(".cm-editor")).not.toBeNull();
      expectFullyVisible(lastBox());
      expect(behaviors.at(-1)).toBe("smooth");
    });

    it("動きを減らす設定なら、追加したセクションへは一気にスクロールする", async () => {
      reduceMotion = true;
      await mount([{ content: "- a" }, { content: "- b" }]);
      await addSection();
      expectFullyVisible(lastBox());
      expect(behaviors).not.toContain("smooth");
    });

    it("追加したセクションが既に画面に収まっていれば、スクロールしない", async () => {
      await mount([{ content: "- a" }]);
      scrollY = 200;
      await addSection();
      expect(scrollY).toBe(200);
      expect(behaviors).toEqual([]);
    });
  });

  it("削除して「元に戻す」で元の位置に戻る", async () => {
    await mount([{ content: "- a" }, { content: "- b" }, { content: "- c" }]);
    await act(async () => {
      container.querySelector<HTMLElement>("[aria-label='セクション 2 を削除']")!.click();
    });
    expect(sectionTexts()).toEqual(["a", "c"]);
    await act(async () => undoButton()!.click());
    expect(container.querySelectorAll("[data-section]")).toHaveLength(3);
    await waitForSave();
    expect(puts).toEqual([]);
  });

  it("自動保存を待たずに離れても、保存してオフライン用キャッシュも更新する", async () => {
    await mount([{ content: "- a" }]);
    await addSection();
    await type("- b");
    await act(async () => unmount());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(puts).toEqual([
      [
        { id: "id-0", content: "- a" },
        { id: null, content: "- b" },
      ],
    ]);
    expect(readCachedBoard("u")?.sections.map((s) => s.content)).toEqual(["- a", "- b"]);
  });

  it("自動保存しても、内容の変わらない他のセクションの表示は作り直さない (issue #114)", async () => {
    await mount([{ content: "- a [リンク](https://example.com)" }]);
    const link = container.querySelector("[data-section] a");
    expect(link).not.toBeNull();
    await addSection();
    await type("- b");
    await waitForSave();
    expect(puts).toHaveLength(1);
    expect(container.querySelector("[data-section] a")).toBe(link);
    expect(link!.isConnected).toBe(true);
  });

  it("別のセクションで文字を選択していても、クリックしたセクションの編集に切り替わる", async () => {
    await mount([{ content: "- a" }, { content: "- b" }]);
    const view = (i: number) =>
      container.querySelector<HTMLElement>(`[aria-label^="セクション ${i} ("]`)!;
    await act(async () => view(1).click());
    expect(editor().state.doc.toString()).toBe("- a");
    const range = document.createRange();
    range.selectNodeContents(editor().contentDOM);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    await act(async () => view(2).click());
    expect(editor().state.doc.toString()).toBe("- b");
  });

  it("エディタの名前はセクション番号だけで、Esc の案内は説明として読ませる (issue #127)", async () => {
    await mount([{ content: "- a" }, { content: "- b" }]);
    await act(async () =>
      container.querySelector<HTMLElement>(`[aria-label^="セクション 2 ("]`)!.click(),
    );
    const content = editor().contentDOM;
    expect(content.getAttribute("aria-label")).toBe("セクション 2");
    const describedBy = content.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)?.textContent).toBe("Esc で編集をやめる");
  });

  it("選択がクリックしたセクションの中にあるときは編集に切り替えない", async () => {
    await mount([{ content: "- a" }]);
    const view = container.querySelector<HTMLElement>(`[aria-label^="セクション 1 ("]`)!;
    const range = document.createRange();
    range.selectNodeContents(view);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    await act(async () => view.click());
    expect(container.querySelector(".cm-editor")).toBeNull();
    window.getSelection()!.removeAllRanges();
  });

  it("板全体の文字数上限を超える入力は弾く (Enter で続ける記号も含めて)", async () => {
    await mount([{ content: "x".repeat(BOARD_MAX_LENGTH - 3 - 7) }]);
    await addSection();
    await type("- abc");
    expect(editor().state.doc.toString()).toBe("- abc");
    await key("Enter");
    expect(editor().state.doc.toString()).toBe("- abc");
    await type("de");
    expect(editor().state.doc.toString()).toBe("- abcde");
    await type("f");
    expect(editor().state.doc.toString()).toBe("- abcde");
  });

  it("ログアウト後に完了した保存では、オフライン用キャッシュを作り直さない", async () => {
    await mount([{ content: "- a" }]);
    await addSection();
    await type("- b");
    clearCachedUser();
    await waitForSave();
    expect(puts).toHaveLength(1);
    expect(readCachedBoard("u")).toBeNull();
  });

  it("別のアカウントに切り替わっていたら保存せず、読み込み直す", async () => {
    await mount([{ content: "- a" }]);
    sessionUserId = "other";
    await addSection();
    await type("- b");
    await waitForSave();
    expect(puts).toEqual([]);
    expect(router.state.loads).toBe(1);
    expect(readCachedBoard("u")).toBeNull();
  });

  const remote = (id: string, content: string, position: number): ServerSection => ({
    id,
    content,
    position,
    createdAt: CREATED,
    expiresAt: "2099-01-01T00:00:00.000Z",
  });

  it("別の場所で保存されていたら、足されたセクションを消さずに手元の変更と合わせて保存し直す", async () => {
    await mount([{ content: "- a" }]);
    server = { revision: "elsewhere", sections: [remote("id-0", "- a", 0), remote("x", "- x", 1)] };
    await addSection();
    await type("- b");
    await waitForSave();
    expect(puts).toEqual([]);
    expect(sectionTexts()).toEqual(["a", "x", "- b"]);
    await waitForSave();
    expect(puts).toEqual([
      [
        { id: "id-0", content: "- a" },
        { id: "x", content: "- x" },
        { id: null, content: "- b" },
      ],
    ]);
  });

  describe("表示のチェックボックス (HAY-240)", () => {
    const checkboxes = () =>
      [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(
        (b) => b.checked,
      );
    const checkbox = (n: number) =>
      container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[n]!;

    it("押すと編集に入らずに切り替わり、元テキストの [ ] / [x] を書き換えて保存する", async () => {
      await mount([{ content: "- [ ] a\n- [ ] b" }]);
      await act(async () => checkbox(1).click());
      expect(container.querySelector(".cm-editor")).toBeNull();
      expect(checkboxes()).toEqual([false, true]);
      await waitForSave();
      expect(puts).toEqual([[{ id: "id-0", content: "- [ ] a\n- [x] b" }]]);
      await act(async () => checkbox(1).click());
      expect(checkboxes()).toEqual([false, false]);
      await waitForSave();
      expect(puts.at(-1)).toEqual([{ id: "id-0", content: "- [ ] a\n- [ ] b" }]);
    });

    it("項目の文字を押すと、今までどおり編集に入る", async () => {
      await mount([{ content: "- [ ] a" }]);
      await act(async () => container.querySelector<HTMLElement>("li")!.click());
      expect(editor().state.doc.toString()).toBe("- [ ] a");
    });

    it("別の場所で保存されていたら、取り込んだ板に切り替えを重ねて保存し直す", async () => {
      await mount([{ content: "- [ ] a" }]);
      server = {
        revision: "elsewhere",
        sections: [remote("id-0", "- [ ] a", 0), remote("x", "- x", 1)],
      };
      await act(async () => checkbox(0).click());
      await waitForSave();
      await waitForSave();
      expect(puts).toEqual([
        [
          { id: "id-0", content: "- [x] a" },
          { id: "x", content: "- x" },
        ],
      ]);
    });

    it("チェックボックスにフォーカスがあるときも、↓ で次のセクションの表示へ移る", async () => {
      await mount([{ content: "- [ ] a" }, { content: "b" }]);
      checkbox(0).focus();
      await act(async () => {
        checkbox(0).dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
        );
      });
      expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^セクション 2 \(/);
    });

    it("閲覧だけの板 (オフライン) では押せない", async () => {
      await mount([{ content: "- [ ] a" }]);
      await render("u", true);
      expect(checkbox(0).disabled).toBe(true);
    });
  });

  it("タブに戻ってきたら取り直し、別の場所で保存された内容を取り込む", async () => {
    await mount([{ content: "- a" }, { content: "- b" }]);
    server = {
      revision: "elsewhere",
      sections: [remote("id-0", "- a2", 0), remote("c", "- c", 1)],
    };
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(sectionTexts()).toEqual(["a2", "c"]);
    await waitForSave();
    expect(puts).toEqual([]);
  });
});

const tagUi = {
  button(n: number) {
    const el = container.querySelector<HTMLButtonElement>(
      `button[aria-label*="セクション ${n} のタグを選ぶ"]`,
    );
    if (!el) throw new Error(`セクション ${n} にタグのボタンがありません`);
    return el;
  },
  popover: () => container.querySelector<HTMLElement>('[role="group"][aria-label$="のタグを選ぶ"]'),
  open: (n: number) => act(async () => tagUi.button(n).click()),
  input: () =>
    tagUi
      .popover()!
      .querySelector<HTMLInputElement>('input[aria-label="タグを探すか、新しく作る"]')!,
  async type(text: string, el: HTMLInputElement = tagUi.input()) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  },
  press: (key: string, el: Element = tagUi.input()) =>
    act(async () => {
      el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }),
  buttonText(text: string) {
    const el = [...(tagUi.popover()?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === text,
    );
    if (!el) throw new Error(`ポップオーバーに「${text}」がありません`);
    return el;
  },
  rows: () =>
    [...(tagUi.popover()?.querySelectorAll("li button[aria-pressed]") ?? [])].map((b) => [
      b.textContent,
      b.getAttribute("aria-pressed") === "true",
    ]),
  edit: (name: string) =>
    act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          `button[aria-label="タグ「${name}」の名前を変える・削除する"]`,
        )!
        .click(),
    ),
  renameInput: (name: string) =>
    tagUi
      .popover()!
      .querySelector<HTMLInputElement>(`input[aria-label="タグ「${name}」の新しい名前"]`)!,
  of: (n: number) =>
    / \(セクション \d+ のタグを選ぶ\)$/.test(tagUi.button(n).getAttribute("aria-label") ?? "")
      ? tagUi
          .button(n)
          .getAttribute("aria-label")!
          .replace(/ \(セクション \d+ のタグを選ぶ\)$/, "")
      : null,
};

describe("Board: タグ", () => {
  const click = (el: HTMLElement) => act(async () => el.click());
  const press = (el: HTMLElement) =>
    act(async () => {
      el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      el.click();
    });

  it("タグのボタンでポップオーバーを開くと、入力欄にフォーカスがあり、登録済みのタグが並ぶ", async () => {
    register("買い物", "家");
    await mount([{ content: "- a" }, { content: "- b" }]);
    expect(tagUi.popover()).toBeNull();
    await tagUi.open(1);
    expect(document.activeElement).toBe(tagUi.input());
    expect(tagUi.rows()).toEqual([
      ["買い物", false],
      ["家", false],
    ]);
  });

  it("一覧のタグを押すとそのセクションに付いて閉じ、タグのボタンへフォーカスを戻して保存する", async () => {
    register("買い物", "家");
    await mount([{ content: "- a" }, { content: "- b" }]);
    await tagUi.open(1);
    await click(tagUi.buttonText("家"));
    expect(tagUi.popover()).toBeNull();
    expect(tagUi.of(1)).toBe("家");
    expect(document.activeElement).toBe(tagUi.button(1));
    await waitForSave();
    expect(tagPuts.at(-1)).toEqual(["家", null]);
  });

  it("打った文字で一覧を絞り込み、Enter でいちばん上のタグを付ける", async () => {
    register("買い物", "家", "家計");
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    await tagUi.type("家");
    expect(tagUi.rows()).toEqual([
      ["家", false],
      ["家計", false],
    ]);
    await tagUi.press("ArrowDown");
    await tagUi.press("Enter");
    expect(tagUi.of(1)).toBe("家計");
  });

  it("無い名前を打つと最後に作る行が出て、Enter で登録してそのセクションに付く", async () => {
    register("買い物");
    await mount([{ content: "- a" }, { content: "- b" }]);
    await tagUi.open(1);
    await tagUi.type("#家");
    expect(tagUi.popover()!.querySelector("li:last-child button")?.textContent).toBe("家を作る");
    await tagUi.press("Enter");
    expect(registeredNames()).toEqual(["買い物", "家"]);
    expect(tagUi.of(1)).toBe("家");
    expect(document.activeElement).toBe(tagUi.button(1));
    await tagUi.open(2);
    expect(tagUi.rows()).toEqual([
      ["買い物", false],
      ["家", false],
    ]);
  });

  it("↑↓ で選び直した Enter の行き先を読み上げに伝える (打つたびには伝えない)", async () => {
    register("家", "家計");
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    const status = () => tagUi.popover()!.querySelector('[role="status"]')!.textContent;
    await tagUi.type("家");
    expect(status()).toBe("");
    await tagUi.press("ArrowDown");
    expect(status()).toBe("「家計」を付ける");
    await tagUi.type("旅");
    expect(status()).toBe("");
    await tagUi.press("ArrowUp");
    expect(status()).toBe("「旅」を作って付ける");
  });

  it("何も打たずに Enter を押しても、何も付けない", async () => {
    register("買い物");
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    await tagUi.press("Enter");
    expect(tagUi.popover()).not.toBeNull();
    expect(tagUi.of(1)).toBeNull();
  });

  it("登録に失敗したら理由を出し、タグは付けずに開いたままにする", async () => {
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    tagReply = "offline";
    await tagUi.type("買い物");
    await tagUi.press("Enter");
    expect(tagUi.popover()?.querySelector('[role="alert"]')?.textContent).toBe(
      "タグを登録できませんでした。接続を確認して、もう一度お試しください。",
    );
    expect(tagUi.of(1)).toBeNull();
  });

  it("シートの外 (暗くした所) を押すと閉じ、フォーカスをタグのボタンへ戻す", async () => {
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    await press(tagUi.popover()!.querySelector("ul")!);
    expect(tagUi.popover()).not.toBeNull();
    await press(tagUi.popover()!);
    expect(tagUi.popover()).toBeNull();
    expect(document.activeElement).toBe(tagUi.button(1));
  });

  it("シートの中で押し始めて外で離しても、閉じない", async () => {
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    await act(async () => {
      tagUi.input().dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      tagUi.popover()!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(tagUi.popover()).not.toBeNull();
  });

  it("登録の返事を待つ間に閉じても、タグは付き、フォーカスはタグのボタンに残る", async () => {
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    await tagUi.type("買い物");
    let reply!: () => void;
    tagGate = new Promise<void>((resolve) => (reply = resolve));
    await tagUi.press("Enter");
    await tagUi.press("Escape");
    expect(tagUi.popover()).toBeNull();
    expect(document.activeElement).toBe(tagUi.button(1));
    await act(async () => {
      reply();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(tagUi.of(1)).toBe("買い物");
    expect(document.activeElement).toBe(tagUi.button(1));
  });

  it("付いているタグは入力欄の前に出て、× か空の入力欄での Backspace で外せる (登録は残る)", async () => {
    register("買い物");
    await mount([
      { content: "- a", tagId: idOf("買い物") },
      { content: "- b", tagId: idOf("買い物") },
    ]);
    await tagUi.open(1);
    expect(tagUi.rows()).toEqual([["買い物", true]]);
    await click(
      tagUi
        .popover()!
        .querySelector<HTMLButtonElement>('button[aria-label="タグ「買い物」を外す"]')!,
    );
    expect(tagUi.of(1)).toBeNull();
    expect(document.activeElement).toBe(tagUi.input());
    await tagUi.press("Escape");
    await tagUi.open(2);
    await tagUi.press("Backspace");
    expect(tagUi.of(2)).toBeNull();
    await waitForSave();
    expect(tagPuts.at(-1)).toEqual([null, null]);
    expect(registeredNames()).toEqual(["買い物"]);
  });

  it("「…」で名前を変えると、付けていたセクションのタグも変わる", async () => {
    register("買い物", "家");
    await mount([
      { content: "- a", tagId: idOf("買い物") },
      { content: "- b", tagId: idOf("家") },
    ]);
    await tagUi.open(2);
    await tagUi.edit("買い物");
    const input = tagUi.renameInput("買い物");
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("買い物");
    await tagUi.type("#買う物", input);
    await tagUi.press("Enter", input);
    expect(registeredNames()).toEqual(["買う物", "家"]);
    expect(tagUi.popover()?.querySelector('input[aria-label$="の新しい名前"]')).toBeNull();
    expect(document.activeElement).toBe(tagUi.input());
    await tagUi.press("Escape");
    expect([tagUi.of(1), tagUi.of(2)]).toEqual(["買う物", "家"]);
    await waitForSave();
    expect(puts).toEqual([]);
    expect(serverTags()).toEqual(["買う物", "家"]);
  });

  it("保存前の書きかけがあるセクションのタグの名前を変えても、新しい名前で保存し、保存を繰り返さない", async () => {
    register("買い物");
    await mount([{ content: "- a", tagId: idOf("買い物") }]);
    await act(async () => {
      container.querySelector<HTMLElement>('div[aria-label^="セクション 1"]')!.click();
    });
    await type("b");
    await tagUi.open(1);
    await tagUi.edit("買い物");
    const input = tagUi.renameInput("買い物");
    await tagUi.type("買うもの", input);
    await tagUi.press("Enter", input);
    await tagUi.press("Escape");
    await waitForSave();
    expect(server.sections.map((s) => [s.content, nameOf(s.tagId)])).toEqual([
      ["- ab", "買うもの"],
    ]);
    expect(tagUi.of(1)).toBe("買うもの");
    const saves = puts.length;
    await waitForSave();
    expect(puts).toHaveLength(saves);
  });

  it("消したばかりのセクションのタグの名前を変えても、そのセクションは戻ってこず、「元に戻す」では新しい名前で戻る", async () => {
    register("買い物");
    await mount([
      { content: "- a", tagId: idOf("買い物") },
      { content: "- b", tagId: idOf("買い物") },
    ]);
    await act(async () => {
      container.querySelector<HTMLElement>("[aria-label='セクション 2 を削除']")!.click();
    });
    await tagUi.open(1);
    await tagUi.edit("買い物");
    const input = tagUi.renameInput("買い物");
    await tagUi.type("買うもの", input);
    await tagUi.press("Enter", input);
    await tagUi.press("Escape");
    expect(sectionTexts()).toEqual(["a"]);
    await act(async () => undoButton()!.click());
    expect(sectionTexts()).toEqual(["a", "- b"]);
    expect([tagUi.of(1), tagUi.of(2)]).toEqual(["買うもの", "買うもの"]);
    await waitForSave();
    expect(server.sections.map((s) => [s.content, nameOf(s.tagId)])).toEqual([
      ["- a", "買うもの"],
      ["- b", "買うもの"],
    ]);
  });

  it("別の端末で登録して付けたタグは、タブに戻ってきて取り直した後、タブを押すと絞り込みにも出る", async () => {
    register("買い物");
    await mount([
      { content: "- a", tagId: idOf("買い物") },
      { content: "- b", tagId: idOf("買い物") },
    ]);
    register("買い物", "家");
    server = {
      revision: "elsewhere",
      sections: server.sections.map((s, i) => (i === 1 ? { ...s, tagId: idOf("家") } : s)),
    };
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(tagUi.of(2)).toBe("家");
    expect(filterLabels()).toEqual(["すべて", "買い物"]);
    await filterBy("すべて");
    expect(filterLabels()).toEqual(["すべて", "買い物", "家"]);
  });

  it("名前を変える前に取りに行った板の返事が後から届いても、タグの一覧を古い名前に戻さない", async () => {
    register("仕事");
    await mount([{ content: "- a", tagId: idOf("仕事") }]);
    let reply!: () => void;
    boardGetGate = new Promise<void>((resolve) => (reply = resolve));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await tagUi.open(1);
    await tagUi.edit("仕事");
    const input = tagUi.renameInput("仕事");
    await tagUi.type("作業", input);
    await tagUi.press("Enter", input);
    await tagUi.press("Escape");
    await act(async () => {
      reply();
      await new Promise((r) => setTimeout(r, 0));
    });
    await filterBy("すべて");
    expect(filterLabels()).toEqual(["すべて", "作業"]);
  });

  it("登録の返事を待つ間に別のタグの名前を変えたら、後から届いた登録の返事で古い名前に戻さない", async () => {
    register("仕事");
    await mount([{ content: "- a", tagId: idOf("仕事") }, { content: "- b" }]);
    await tagUi.open(2);
    await tagUi.type("旅行");
    let reply!: () => void;
    tagGate = new Promise<void>((resolve) => (reply = resolve));
    await tagUi.press("Enter");
    await tagUi.press("Escape");
    await tagUi.open(1);
    await tagUi.edit("仕事");
    const input = tagUi.renameInput("仕事");
    await tagUi.type("作業", input);
    await tagUi.press("Enter", input);
    await tagUi.press("Escape");
    await act(async () => {
      reply();
      await new Promise((r) => setTimeout(r, 0));
    });
    await filterBy("すべて");
    expect(filterLabels()).toEqual(["すべて", "作業", "旅行"]);
  });

  it("登録を待つ間に別のタグの登録を消しても、後から書かれた登録のタグは一覧に残る", async () => {
    register("家");
    await mount([{ content: "- a", tagId: idOf("家") }, { content: "- b" }]);
    tagCommitsLate = true;
    let reply!: () => void;
    tagGate = new Promise<void>((resolve) => (reply = resolve));
    await tagUi.open(2);
    await tagUi.type("旅行");
    await tagUi.press("Enter");
    await tagUi.press("Escape");
    await tagUi.open(1);
    await tagUi.edit("家");
    await act(async () => tagUi.buttonText("削除").click());
    await act(async () => tagUi.buttonText("削除する").click());
    await tagUi.press("Escape");
    await act(async () => {
      reply();
      await new Promise((r) => setTimeout(r, 0));
    });
    await filterBy("すべて");
    expect(filterLabels()).toEqual(["すべて", "タグなし", "旅行"]);
    expect(tagUi.of(2)).toBe("旅行");
  });

  it("登録に無いタグ (別の場所で登録を消された) の付いたセクションはタグなしとして見せ、保存したらサーバが外したとおり画面からも外し、保存を繰り返さない", async () => {
    await mount([{ content: "- a", tagId: "tag-gone" }]);
    expect(tagUi.of(1)).toBeNull();
    await act(async () => {
      container.querySelector<HTMLElement>('div[aria-label^="セクション 1"]')!.click();
    });
    await type("b");
    await waitForSave();
    expect(serverTags()).toEqual([null]);
    expect(tagUi.of(1)).toBeNull();
    const saves = puts.length;
    await waitForSave();
    expect(puts).toHaveLength(saves);
  });

  it("もうある名前に変えようとしたら理由を出し、Esc でやめると名前もタグも変えない", async () => {
    register("買い物", "家");
    await mount([{ content: "- a", tagId: idOf("買い物") }]);
    await tagUi.open(1);
    await tagUi.edit("買い物");
    const input = tagUi.renameInput("買い物");
    await tagUi.type("家", input);
    await tagUi.press("Enter", input);
    expect(tagUi.popover()?.querySelector('[role="alert"]')?.textContent).toBe(
      "「家」というタグはもうあります。別の名前にしてください。",
    );
    await tagUi.press("Escape", input);
    expect(tagUi.popover()?.querySelector('input[aria-label$="の新しい名前"]')).toBeNull();
    expect(registeredNames()).toEqual(["買い物", "家"]);
    await tagUi.press("Escape");
    expect(tagUi.of(1)).toBe("買い物");
  });

  it("「…」から削除するときは確かめ、消すと一覧からも、付けていたセクションからも外れる", async () => {
    register("買い物", "家");
    await mount([
      { content: "- a", tagId: idOf("買い物") },
      { content: "- b", tagId: idOf("家") },
      { content: "- c", tagId: idOf("買い物") },
    ]);
    await tagUi.open(2);
    await tagUi.edit("買い物");
    await click(tagUi.buttonText("削除"));
    expect(registeredNames()).toEqual(["買い物", "家"]);
    await click(tagUi.buttonText("キャンセル"));
    await click(tagUi.buttonText("削除"));
    await click(tagUi.buttonText("削除する"));
    expect(registeredNames()).toEqual(["家"]);
    expect(tagUi.rows()).toEqual([["家", true]]);
    await tagUi.press("Escape");
    expect([tagUi.of(1), tagUi.of(2), tagUi.of(3)]).toEqual([null, "家", null]);
    expect(serverTags()).toEqual([null, "家", null]);
    await act(async () => {
      container.querySelector<HTMLElement>('div[aria-label^="セクション 1"]')!.click();
    });
    await type("!");
    await waitForSave();
    expect(serverTags()).toEqual([null, "家", null]);
    expect([tagUi.of(1), tagUi.of(2), tagUi.of(3)]).toEqual([null, "家", null]);
  });

  it("ポップオーバーの中のボタンや余白を押しても、入力欄からフォーカスを外さない (押してもフォーカスの移らないブラウザで、押す前に閉じないように)", async () => {
    register("買い物");
    await mount([{ content: "- a", tagId: idOf("買い物") }]);
    await tagUi.open(1);
    const press = (el: Element) => {
      const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      el.dispatchEvent(down);
      return down.defaultPrevented;
    };
    expect(press(tagUi.buttonText("買い物"))).toBe(true);
    expect(press(tagUi.popover()!)).toBe(true);
    expect(press(tagUi.popover()!.querySelector("ul")!)).toBe(true);
    expect(press(tagUi.input())).toBe(false);
  });

  it("タグのボタンをもう一度押して閉じたら、フォーカスはそのボタンに残る", async () => {
    register("買い物");
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    // jsdom の hasFocus のままにしないのは、フォーカスを移している途中の blur で false を返すため
    const hasFocus = document.hasFocus;
    document.hasFocus = () => true;
    try {
      await tagUi.open(1);
    } finally {
      document.hasFocus = hasFocus;
    }
    expect(tagUi.popover()).toBeNull();
    expect(document.activeElement).toBe(tagUi.button(1));
  });

  it("打った名前と同じ名前のタグがあれば、それを Enter で付ける (名前を含む先に登録したタグより先に)", async () => {
    register("買い物リスト", "買い物");
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    await tagUi.type("買い物");
    expect(tagUi.rows().map(([name]) => name)).toEqual(["買い物", "買い物リスト"]);
    await tagUi.press("Enter");
    expect(tagUi.of(1)).toBe("買い物");
  });

  it("削除を確かめているところでキャンセルしたら、名前の入力欄へフォーカスを戻す", async () => {
    register("買い物");
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    await tagUi.edit("買い物");
    await act(async () => tagUi.buttonText("削除").click());
    await act(async () => tagUi.buttonText("キャンセル").click());
    expect(document.activeElement).toBe(tagUi.renameInput("買い物"));
  });

  it("日本語の変換中の Esc は変換の取り消しだけで、ポップオーバーを閉じない", async () => {
    register("買い物");
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    await act(async () => {
      tagUi.input().dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
          isComposing: true,
        }),
      );
    });
    expect(tagUi.popover()).not.toBeNull();
  });

  it("Esc で閉じ、タグのボタンへフォーカスを戻す", async () => {
    register("買い物");
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    await tagUi.press("Escape");
    expect(tagUi.popover()).toBeNull();
    expect(document.activeElement).toBe(tagUi.button(1));
  });

  it("空のセクションには、タグのボタンを出さない", async () => {
    await mount([{ content: "- a" }, { content: "" }]);
    expect(container.querySelectorAll('button[aria-label*="のタグを選ぶ"]')).toHaveLength(1);
  });
});

describe("Board: 別の端末でのタグの変更", () => {
  async function append(n: number, text: string) {
    await act(async () => {
      container.querySelector<HTMLElement>(`div[aria-label^="セクション ${n}"]`)!.click();
    });
    await act(async () =>
      editor().dispatch({ selection: EditorSelection.cursor(editor().state.doc.length) }),
    );
    await type(text);
  }
  const remove = (n: number) =>
    act(async () => {
      container.querySelector<HTMLElement>(`[aria-label='セクション ${n} を削除']`)!.click();
    });
  function savedElsewhere() {
    server = {
      revision: `${server.revision}-elsewhere`,
      sections: server.sections.map((s, i) =>
        i === 0 ? { ...s, content: `${s.content} (別の端末)` } : s,
      ),
    };
  }
  const refocus = () =>
    act(async () => {
      window.dispatchEvent(new Event("focus"));
      await new Promise((r) => setTimeout(r, 0));
    });

  it("保存前の書きかけがあるセクションのタグの名前を別の端末で変えても、タグは付いたまま保存し、戻ってきたら新しい名前で出る", async () => {
    register("買い物");
    await mount([{ content: "- a", tagId: idOf("買い物") }]);
    await append(1, "b");
    renameOnServer(idOf("買い物"), "買うもの");
    await waitForSave();
    expect(server.sections.map((s) => [s.content, nameOf(s.tagId)])).toEqual([
      ["- ab", "買うもの"],
    ]);
    await refocus();
    expect(tagUi.of(1)).toBe("買うもの");
  });

  it("保存前に消したセクションのタグの名前を別の端末で変えても、そのセクションは戻ってこない", async () => {
    register("買い物");
    await mount([
      { content: "- a", tagId: idOf("買い物") },
      { content: "- b", tagId: idOf("買い物") },
    ]);
    await remove(2);
    renameOnServer(idOf("買い物"), "買うもの");
    savedElsewhere();
    await waitForSave();
    await waitForSave();
    expect(sectionTexts()).toEqual(["a (別の端末)"]);
    expect(server.sections.map((s) => s.content)).toEqual(["- a (別の端末)"]);
  });

  it("保存前に消したセクションのタグの登録を別の端末で消しても、そのセクションは戻ってこない", async () => {
    register("買い物", "家");
    await mount([
      { content: "- a", tagId: idOf("家") },
      { content: "- b", tagId: idOf("買い物") },
      { content: "- c" },
    ]);
    await remove(2);
    unregisterOnServer(idOf("買い物"));
    await waitForSave();
    expect(server.sections.map((s) => s.content)).toEqual(["- a", "- c"]);
  });

  it("別の端末がタグの登録を消し、板も保存していても、保存前に消したセクションは戻ってこない", async () => {
    register("買い物", "家");
    await mount([
      { content: "- a", tagId: idOf("家") },
      { content: "- b", tagId: idOf("買い物") },
      { content: "- c" },
    ]);
    await remove(2);
    unregisterOnServer(idOf("買い物"));
    savedElsewhere();
    await waitForSave();
    await waitForSave();
    expect(server.sections.map((s) => s.content)).toEqual(["- a (別の端末)", "- c"]);
    expect(sectionTexts()).toEqual(["a (別の端末)", "c"]);
  });

  it("保存前の書きかけがあるセクションのタグの登録を別の端末で消したら、書いた内容はタグなしで保存する", async () => {
    register("買い物");
    await mount([{ content: "- a", tagId: idOf("買い物") }]);
    await append(1, "b");
    unregisterOnServer(idOf("買い物"));
    await waitForSave();
    expect(server.sections.map((s) => [s.content, s.tagId])).toEqual([["- ab", null]]);
    expect(tagUi.of(1)).toBeNull();
  });

  it("取り直しの返事を待つ間に作って付けたタグは、その返事 (作る前の板) を取り込んでも外れない", async () => {
    register("家");
    await mount([{ content: "- a" }, { content: "- b" }]);
    savedElsewhere();
    let reply!: () => void;
    boardGetGate = new Promise<void>((resolve) => (reply = resolve));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await tagUi.open(2);
    await tagUi.type("旅行");
    await tagUi.press("Enter");
    expect(tagUi.of(2)).toBe("旅行");
    await act(async () => {
      reply();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(tagUi.of(2)).toBe("旅行");
    await waitForSave();
    expect(serverTags()).toEqual([null, "旅行"]);
  });

  it("タグを選ぶ欄を開いている間に取り直した一覧も、開いたままの欄に出る", async () => {
    register("買い物");
    await mount([{ content: "- a" }]);
    await tagUi.open(1);
    register("家");
    await refocus();
    expect(tagUi.rows()).toEqual([
      ["買い物", false],
      ["家", false],
    ]);
  });
});

describe("Board: タグでの絞り込み", () => {
  const shown = () =>
    [...container.querySelectorAll<HTMLElement>("[data-section]")].map((box) => {
      const editing = box.querySelector<HTMLElement>(".cm-editor");
      if (editing) return EditorView.findFromDOM(editing)!.state.doc.toString();
      return box
        .querySelector('div[aria-label^="セクション "][aria-label$=")"]')
        ?.textContent?.trim();
    });

  it("「すべて」「タグなし」を先頭に並べ、その後ろにタグを並べる (メモの数が同じなら登録した順)", async () => {
    register("買い物", "家");
    await mount([
      { content: "- a" },
      { content: "- b", tagId: idOf("家") },
      { content: "- c", tagId: idOf("買い物") },
    ]);
    expect(filterLabels()).toEqual(["すべて", "タグなし", "買い物", "家"]);
  });

  it("開いたときはメモの多いタグから並べ、タグを付け替えても並びを変えず、タブを押したときに並べ直す", async () => {
    register("買い物", "家", "仕事");
    await mount([
      { content: "- 会議", tagId: idOf("仕事") },
      { content: "- 掃除", tagId: idOf("家") },
      { content: "- 資料", tagId: idOf("仕事") },
      { content: "- メモ" },
    ]);
    expect(filterLabels()).toEqual(["すべて", "タグなし", "仕事", "家"]);
    await tagUi.open(4);
    await act(async () => tagUi.buttonText("家").click());
    expect(filterLabels()).toEqual(["すべて", "タグなし", "仕事", "家"]);
    await filterBy("タグなし");
    expect(filterLabels()).toEqual(["すべて", "タグなし", "家", "仕事"]);
  });

  it("メモの無いタブは出さず、メモを書いたり付け替えてメモの無いタグができたりしても、タブを押すまで出し入れしない", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 掃除", tagId: idOf("家") },
    ]);
    expect(filterLabels()).toEqual(["すべて", "買い物", "家"]);
    await retag(2, "買い物");
    await addSection();
    await type("- 洗濯");
    expect(filterLabels()).toEqual(["すべて", "買い物", "家"]);
    await filterBy("買い物");
    expect(filterLabels()).toEqual(["すべて", "タグなし", "買い物"]);
  });

  it("URL のクエリの絞り込みで開き、そのタグのメモが無くてもそのタブを選んで出す", async () => {
    register("買い物", "家");
    await mount([{ content: "- 牛乳", tagId: idOf("買い物") }], "u", `/board?tag=${idOf("家")}`);
    expect(filterLabels()).toEqual(["すべて", "買い物", "家"]);
    expect(filterButton("家").getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("「家」のメモはまだありません。");
  });

  it("タブの無いタグを付けたら、並びを変えずにそのタブを末尾に足し、すぐに絞り込める", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 卵", tagId: idOf("買い物") },
      { content: "- 掃除" },
    ]);
    expect(filterLabels()).toEqual(["すべて", "タグなし", "買い物"]);
    await tagUi.open(3);
    await act(async () => tagUi.buttonText("家").click());
    expect(filterLabels()).toEqual(["すべて", "タグなし", "買い物", "家"]);
    await filterBy("家");
    expect(shown()).toEqual(["掃除"]);
  });

  it("初めてタグを作って付けたら、絞り込みが出て、そのタグのタブもある", async () => {
    await mount([{ content: "- 会議" }, { content: "- 牛乳" }]);
    expect(container.querySelector('[aria-label="タグで絞り込む"]')).toBeNull();
    await tagUi.open(1);
    await tagUi.type("仕事");
    await tagUi.press("Enter");
    expect(filterLabels()).toEqual(["すべて", "タグなし", "仕事"]);
    await filterBy("仕事");
    expect(shown()).toEqual(["会議"]);
  });

  it("選んでいるタブを押し直しても、出すタブを決め直す", async () => {
    register("買い物");
    await mount([{ content: "- 牛乳" }]);
    await tagUi.open(1);
    await act(async () => tagUi.buttonText("買い物").click());
    expect(filterLabels()).toEqual(["すべて", "タグなし", "買い物"]);
    await filterBy("すべて");
    expect(filterLabels()).toEqual(["すべて", "買い物"]);
  });

  it("選んでいるタブは、メモが無くなっても別のタブを押すまで出したまま", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 掃除", tagId: idOf("家") },
    ]);
    await filterBy("家");
    await retag(1, "買い物");
    expect(filterLabels()).toEqual(["すべて", "買い物", "家"]);
    expect(filterButton("家").getAttribute("aria-pressed")).toBe("true");
    await filterBy("すべて");
    expect(filterLabels()).toEqual(["すべて", "買い物"]);
  });

  it("タグの名前の変更と登録の削除は、タブを押すのを待たずに絞り込みに出す", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 掃除", tagId: idOf("家") },
    ]);
    await tagUi.open(1);
    await tagUi.edit("買い物");
    const input = tagUi.renameInput("買い物");
    await tagUi.type("買う物", input);
    await tagUi.press("Enter", input);
    await tagUi.edit("家");
    await act(async () => tagUi.buttonText("削除").click());
    await act(async () => tagUi.buttonText("削除する").click());
    await tagUi.press("Escape");
    expect(filterLabels()).toEqual(["すべて", "買う物"]);
  });

  it("タグを選ぶ欄には、絞り込みに出していないタグも並ぶ", async () => {
    register("買い物", "家");
    await mount([{ content: "- a" }]);
    expect(filterLabels()).toEqual(["すべて", "タグなし"]);
    await tagUi.open(1);
    expect(tagUi.rows()).toEqual([
      ["買い物", false],
      ["家", false],
    ]);
  });

  it("タグが 1 つも無ければ、絞り込みは出さない", async () => {
    await mount([{ content: "- a" }]);
    expect(container.querySelector('[aria-label="タグで絞り込む"]')).toBeNull();
  });

  it("選んだタグの付いたセクションだけを出し、「タグなし」はタグの無いものだけ、「すべて」で戻る", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- メモ" },
      { content: "- 掃除", tagId: idOf("家") },
      { content: "- 卵", tagId: idOf("買い物") },
    ]);
    expect(shown()).toEqual(["牛乳", "メモ", "掃除", "卵"]);
    await filterBy("買い物");
    expect(shown()).toEqual(["牛乳", "卵"]);
    expect(filterButton("買い物").getAttribute("aria-pressed")).toBe("true");
    await filterBy("タグなし");
    expect(shown()).toEqual(["メモ"]);
    await filterBy("すべて");
    expect(shown()).toEqual(["牛乳", "メモ", "掃除", "卵"]);
    await waitForSave();
    expect(puts).toEqual([]);
  });

  it("タグで絞り込んでいる間に足したセクションには、そのタグが付く", async () => {
    register("買い物");
    await mount([{ content: "- 牛乳", tagId: idOf("買い物") }, { content: "- メモ" }]);
    await filterBy("買い物");
    await addSection();
    await type("- 卵");
    expect(shown()).toEqual(["牛乳", "- 卵"]);
    await waitForSave();
    expect(tagPuts.at(-1)).toEqual(["買い物", null, "買い物"]);
  });

  it("当てはまるセクションが無ければ、そう伝える", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 掃除", tagId: idOf("家") },
    ]);
    await filterBy("家");
    await retag(1, "買い物");
    expect(shown()).toEqual([]);
    expect(container.textContent).toContain("「家」のメモはまだありません。");
  });

  it("絞り込んでいるタグの名前を変えたら、新しい名前で絞り込んだまま", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 掃除", tagId: idOf("家") },
    ]);
    await filterBy("買い物");
    await tagUi.open(1);
    await tagUi.edit("買い物");
    const input = tagUi.renameInput("買い物");
    await tagUi.type("買う物", input);
    await tagUi.press("Enter", input);
    expect(filterButton("買う物").getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toEqual(["牛乳"]);
    expect(document.activeElement).toBe(tagUi.input());
  });

  it("絞り込みに当てはまらないタグに付け替えたら、そのセクションは隠れ、フォーカスは次のセクションへ移る", async () => {
    register("買い物", "家");
    await mount([{ content: "- 牛乳" }, { content: "- 掃除" }]);
    await filterBy("タグなし");
    await tagUi.open(1);
    await act(async () => tagUi.buttonText("家").click());
    expect(shown()).toEqual(["掃除"]);
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^セクション 1 /);
    expect(document.activeElement?.textContent).toContain("掃除");
  });

  it("「タグなし」で絞り込んでいる間に新しく作ったタグを付けたら、そのセクションは隠れ、フォーカスは次のセクションへ移る", async () => {
    register("家");
    await mount([{ content: "- 牛乳" }, { content: "- 掃除" }]);
    await filterBy("タグなし");
    await tagUi.open(1);
    await tagUi.type("買い物");
    await tagUi.press("Enter");
    expect(shown()).toEqual(["掃除"]);
    expect(document.activeElement?.textContent).toContain("掃除");
  });

  it("絞り込みに当てはまるただ 1 つのセクションを付け替えて隠したら、フォーカスは選んでいる絞り込みのボタンへ移る", async () => {
    register("買い物", "家");
    await mount([{ content: "- 牛乳", tagId: idOf("買い物") }, { content: "- 掃除" }]);
    await filterBy("買い物");
    await tagUi.open(1);
    await act(async () => tagUi.buttonText("家").click());
    expect(shown()).toEqual([]);
    expect(document.activeElement).toBe(filterButton("買い物"));
  });

  it("絞り込みに当てはまるただ 1 つのセクションをマウスで消したときも、フォーカスは選んでいる絞り込みのボタンへ移る", async () => {
    register("買い物");
    await mount([{ content: "- 牛乳", tagId: idOf("買い物") }, { content: "- メモ" }]);
    await filterBy("買い物");
    const button = container.querySelector<HTMLElement>("[aria-label='セクション 1 を削除']")!;
    button.focus();
    await act(async () =>
      button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })),
    );
    expect(shown()).toEqual([]);
    expect(document.activeElement).toBe(filterButton("買い物"));
  });

  it("絞り込んでいる間の読み上げの名前は、画面に出ている中での番号にする", async () => {
    register("買い物");
    await mount([
      { content: "- メモ" },
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 掃除" },
      { content: "- 卵", tagId: idOf("買い物") },
    ]);
    await filterBy("買い物");
    const names = [
      ...container.querySelectorAll(
        '[data-section] [aria-label^="セクション "][aria-label$="を削除"]',
      ),
    ].map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["セクション 1 を削除", "セクション 2 を削除"]);
  });

  it("消した後に絞り込みを変えてから「元に戻す」を押したら、「すべて」に戻して見せる", async () => {
    register("買い物");
    await mount([{ content: "- 牛乳", tagId: idOf("買い物") }, { content: "- メモ" }]);
    await act(async () => {
      container.querySelector<HTMLElement>("[aria-label='セクション 2 を削除']")!.click();
    });
    await filterBy("買い物");
    await act(async () => undoButton()!.click());
    expect(filterButton("すべて").getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toEqual(["牛乳", "- メモ"]);
  });

  it("消した後に絞り込みを変えてから「元に戻す」で「すべて」に戻したら、戻したメモのタブも出す", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 掃除", tagId: idOf("家") },
    ]);
    await act(async () => {
      container.querySelector<HTMLElement>("[aria-label='セクション 2 を削除']")!.click();
    });
    await filterBy("買い物");
    expect(filterLabels()).toEqual(["すべて", "買い物"]);
    await act(async () => undoButton()!.click());
    expect(filterLabels()).toEqual(["すべて", "買い物", "家"]);
  });

  it("タグで絞り込んでいる間に作った書く場所は、「すべて」に戻すとタグが外れ、そこに書いたメモにタグは付かない", async () => {
    register("買い物");
    await mount([{ content: "- 牛乳", tagId: idOf("買い物") }]);
    await filterBy("買い物");
    await addSection();
    await filterBy("すべて");
    await addSection();
    await type("- 別のこと");
    await waitForSave();
    expect(tagPuts.at(-1)).toEqual(["買い物", null]);
  });

  it("書く場所が残っていても、メモの無いタグで絞り込めば「まだありません」と伝える", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 掃除", tagId: idOf("家") },
    ]);
    await addSection();
    await filterBy("家");
    await retag(1, "買い物");
    expect(shown()).toEqual([]);
    expect(container.textContent).toContain("「家」のメモはまだありません。");
  });

  it("絞り込んでいたタグの登録を消してから同じ名前でまた作っても、その絞り込みは勝手に戻らない", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 掃除", tagId: idOf("家") },
    ]);
    await filterBy("買い物");
    await tagUi.open(1);
    await tagUi.edit("買い物");
    await act(async () => tagUi.buttonText("削除").click());
    await act(async () => tagUi.buttonText("削除する").click());
    await tagUi.type("買い物");
    await tagUi.press("Enter");
    expect(filterButton("すべて").getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toEqual(["牛乳", "掃除"]);
  });

  it("登録の返事を待つ間に別のセクションを書き始めたら、返事で付いたタグが絞り込みから外れても、書いている場所は動かさない", async () => {
    register("家");
    await mount([{ content: "- 牛乳" }, { content: "- 掃除" }]);
    await filterBy("タグなし");
    await tagUi.open(1);
    await tagUi.type("買い物");
    let reply!: () => void;
    tagGate = new Promise<void>((resolve) => (reply = resolve));
    await tagUi.press("Enter");
    await tagUi.press("Escape");
    await act(async () => {
      container.querySelector<HTMLElement>('div[aria-label^="セクション 2"]')!.click();
    });
    await act(async () => editor().dispatch({ selection: EditorSelection.cursor(2) }));
    await type("床の");
    await act(async () => {
      reply();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(shown()).toEqual(["- 床の掃除"]);
    expect(editor().hasFocus).toBe(true);
    expect(editor().state.selection.main.head).toBe("- 床の".length);
  });

  it("同じタブで別のアカウントに切り替えたら、前のアカウントで選んだ絞り込みでは開かない", async () => {
    register("仕事");
    await mount([{ content: "- a", tagId: idOf("仕事") }, { content: "- b" }]);
    await filterBy("仕事");
    await act(async () => unmount());
    await mount([{ content: "- c", tagId: idOf("仕事") }, { content: "- d" }], "v");
    expect(filterButton("すべて").getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toEqual(["c", "d"]);
  });

  it("重なったタグの変更で途中の古い一覧が届いても、選んでいた絞り込みを消さない", async () => {
    register("仕事");
    await mount([{ content: "- a" }, { content: "- z", tagId: idOf("仕事") }]);
    await filterBy("仕事");
    let reply!: () => void;
    tagGate = new Promise<void>((resolve) => (reply = resolve));
    await filterBy("すべて");
    await tagUi.open(1);
    await tagUi.type("旅行");
    await tagUi.press("Enter");
    await tagUi.press("Escape");
    await filterBy("仕事");
    await addSection();
    await type("- b");
    await tagUi.open(2);
    await tagUi.edit("仕事");
    const input = tagUi.renameInput("仕事");
    await tagUi.type("作業", input);
    await tagUi.press("Enter", input);
    await tagUi.press("Backspace");
    let listed!: () => void;
    tagListGate = new Promise<void>((resolve) => (listed = resolve));
    await act(async () => {
      reply();
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      listed();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(filterButton("作業").getAttribute("aria-pressed")).toBe("true");
    await filterBy("作業");
    expect(filterLabels()).toEqual(["すべて", "タグなし", "作業", "旅行"]);
    expect(filterButton("作業").getAttribute("aria-pressed")).toBe("true");
  });

  it("絞り込んでいるタグの登録を消したら、「すべて」に戻る", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 掃除", tagId: idOf("家") },
    ]);
    await filterBy("買い物");
    await tagUi.open(1);
    await tagUi.edit("買い物");
    await act(async () => tagUi.buttonText("削除").click());
    await act(async () => tagUi.buttonText("削除する").click());
    expect(filterButton("すべて").getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toEqual(["牛乳", "掃除"]);
  });
});

describe("Board: 絞り込んだセクションのまとめてコピー", () => {
  let copied: string | null;
  beforeEach(() => {
    copied = null;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          copied = text;
        },
      },
    });
  });
  const copyButton = () => {
    const el = container.querySelector<HTMLButtonElement>(
      'button[aria-label$="のメモをまとめてコピー"]',
    );
    if (!el) throw new Error("まとめてコピーのボタンがありません");
    return el;
  };
  const copyAll = () => act(async () => copyButton().click());

  it("選んだタグのセクションだけを、板の並びのまま空行をはさんでコピーする", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 掃除", tagId: idOf("家") },
      { content: "- 卵\n- パン\n\n", tagId: idOf("買い物") },
    ]);
    await filterBy("買い物");
    expect(copyButton().getAttribute("aria-label")).toBe("「買い物」のメモをまとめてコピー");
    await copyAll();
    expect(copied).toBe("- 牛乳\n\n- 卵\n- パン");
  });

  it("「タグなし」ではタグの無いセクションを、「すべて」では板のセクションを全部コピーする", async () => {
    register("買い物");
    await mount([{ content: "- 牛乳", tagId: idOf("買い物") }, { content: "- メモ" }]);
    await filterBy("タグなし");
    await copyAll();
    expect(copied).toBe("- メモ");
    await filterBy("すべて");
    expect(copyButton().getAttribute("aria-label")).toBe("すべてのメモをまとめてコピー");
    await copyAll();
    expect(copied).toBe("- 牛乳\n\n- メモ");
  });

  it("絞り込んでいる間に足して書いたセクションも、まとめてコピーに入る", async () => {
    register("買い物");
    await mount([{ content: "- 牛乳", tagId: idOf("買い物") }]);
    await filterBy("買い物");
    await addSection();
    await type("- 卵");
    await copyAll();
    expect(copied).toBe("- 牛乳\n\n- 卵");
  });

  it("絞り込みに当てはまる書いたセクションが無ければ、押せない", async () => {
    register("買い物", "家");
    await mount([
      { content: "- 牛乳", tagId: idOf("買い物") },
      { content: "- 掃除", tagId: idOf("家") },
    ]);
    await filterBy("家");
    await retag(1, "買い物");
    expect(copyButton().disabled).toBe(true);
    await filterBy("買い物");
    expect(copyButton().disabled).toBe(false);
  });

  it("コピーしたことを読み上げで知らせる", async () => {
    register("買い物");
    await mount([{ content: "- 牛乳", tagId: idOf("買い物") }]);
    await copyAll();
    const status = copyButton().parentElement?.querySelector('[role="status"]');
    expect(status?.textContent).toBe("コピーしました");
  });

  it("まとめてコピーのボタンは、絞り込みのボタンの並びに入れない", async () => {
    register("買い物");
    await mount([{ content: "- 牛乳" }, { content: "- 卵", tagId: idOf("買い物") }]);
    expect(filterLabels()).toEqual(["すべて", "タグなし", "買い物"]);
  });
});

describe("Board: 書式のツールバー", () => {
  const toolbar = () => container.querySelector<HTMLElement>('[role="toolbar"]');
  const tool = (label: string) =>
    toolbar()!.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

  it("編集中のセクションの下にだけ出し、ボタンで行の書式を変えて保存する。Esc で編集を終えると消える", async () => {
    await mount([{ content: "牛乳" }, { content: "卵" }]);
    expect(toolbar()).toBeNull();
    await act(async () => {
      container.querySelector<HTMLElement>('div[aria-label^="セクション 1"]')!.click();
    });
    expect(toolbar()?.getAttribute("aria-label")).toBe("セクション 1 の書式");
    await act(async () => tool("箇条書き").click());
    expect(editor().state.doc.toString()).toBe("- 牛乳");
    await act(async () => tool("H1 見出し").click());
    expect(editor().state.doc.toString()).toBe("# 牛乳");
    await act(async () => tool("元に戻す").click());
    expect(editor().state.doc.toString()).toBe("- 牛乳");
    await waitForSave();
    expect(puts.at(-1)).toEqual([
      { id: "id-0", content: "- 牛乳" },
      { id: "id-1", content: "卵" },
    ]);
    await key("Escape");
    expect(toolbar()).toBeNull();
  });

  it("番号付きリストの後ろのチェックボックスのボタンで、行をタスクにする", async () => {
    await mount([{ content: "牛乳" }]);
    await act(async () => {
      container.querySelector<HTMLElement>('div[aria-label^="セクション 1"]')!.click();
    });
    const labels = [...toolbar()!.querySelectorAll("button")].map((b) =>
      b.getAttribute("aria-label"),
    );
    expect(labels.indexOf("チェックボックス")).toBe(labels.indexOf("番号付きリスト") + 1);
    await act(async () => tool("チェックボックス").click());
    expect(editor().state.doc.toString()).toBe("- [ ] 牛乳");
  });
});

describe("Board: リンクの題名", () => {
  const links = () =>
    [...container.querySelectorAll<HTMLAnchorElement>("a[data-link-label]")].map((a) => [
      a.getAttribute("href"),
      a.textContent,
    ]);
  const settle = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

  it("URL のリンクの文字を、行き先のページの題名に置き換える (取れなかったものは縮めた URL のまま)", async () => {
    previews = { "https://example.com/a": { title: "記事 A", siteName: "Example" } };
    await mount([{ content: "- https://example.com/a\n- https://www.example.org/b\n- 文字だけ" }]);
    await settle();
    expect(links()).toEqual([
      ["https://example.com/a", "記事 A"],
      ["https://www.example.org/b", "example.org/b"],
    ]);
  });

  it("同じ URL は 1 回だけ取りに行く", async () => {
    const url = "https://example.com/a";
    previews = { [url]: { title: "記事 A", siteName: null } };
    await mount([{ content: `${url}\n${url}` }, { content: url }]);
    await settle();
    expect(links().map(([, text]) => text)).toEqual(["記事 A", "記事 A", "記事 A"]);
    expect(previewRequests).toEqual([url]);
  });

  it("取れなかった URL は、表示と編集を行き来して描き直しても、すぐには取りに行き直さない", async () => {
    const url = "https://example.com/a";
    previewRefused = true;
    await mount([{ content: url }]);
    await settle();
    await act(async () => {
      container.querySelector<HTMLElement>('div[aria-label^="セクション 1"]')!.click();
    });
    await key("Escape");
    await settle();
    expect(links()).toEqual([[url, "example.com/a"]]);
    expect(previewRequests).toEqual([url]);
  });

  it("編集している間は URL のまま見せ、編集を終えると題名に戻る", async () => {
    previews = { "https://example.com/a": { title: "記事 A", siteName: null } };
    await mount([{ content: "https://example.com/a" }]);
    await settle();
    await act(async () => {
      container.querySelector<HTMLElement>('div[aria-label^="セクション 1"]')!.click();
    });
    expect(editor().state.doc.toString()).toBe("https://example.com/a");
    expect(links()).toEqual([]);
    await key("Escape");
    expect(links()).toEqual([["https://example.com/a", "記事 A"]]);
  });
});

describe("Board: 今日やるメモのピン (HAY-286)", () => {
  const tonight = () => {
    const d = new Date();
    d.setHours(24, 0, 0, 0);
    return d.toISOString();
  };
  const PAST = new Date(Date.now() - 60_000).toISOString();
  const pinButton = (n: number) => {
    const el = container.querySelector<HTMLButtonElement>(
      `button[aria-label="今日やる (セクション ${n})"], button[aria-label="ピンを外す (セクション ${n})"]`,
    );
    if (!el) throw new Error(`セクション ${n} にピンのボタンがありません`);
    return el;
  };
  const pinLabels = () =>
    [...container.querySelectorAll<HTMLButtonElement>('button[aria-label$=")"]')]
      .map((b) => b.getAttribute("aria-label")!)
      .filter((label) => /^(今日やる|ピンを外す) /.test(label));
  const timer = () => container.querySelector('[role="img"][aria-label^="ピンが外れるまで "]');

  it("押したメモを先頭の棚に移し、もう一度押すと元の位置に戻す。フォーカスはそのメモのピンに残る", async () => {
    await mount([{ content: "a" }, { content: "b" }, { content: "c" }]);
    expect(timer()).toBeNull();

    const b = pinButton(2);
    await act(async () => {
      b.focus();
      b.click();
    });
    expect(sectionTexts()).toEqual(["b", "a", "c"]);
    expect(timer()).not.toBeNull();
    expect(pinLabels()).toEqual([
      "ピンを外す (セクション 1)",
      "今日やる (セクション 2)",
      "今日やる (セクション 3)",
    ]);
    expect(document.activeElement).toBe(b);

    await act(async () => b.click());
    expect(sectionTexts()).toEqual(["a", "b", "c"]);
    expect(timer()).toBeNull();
    expect(document.activeElement).toBe(b);
  });

  it("棚の中は板の並び順のまま並び、保存する並びは変えずにピンの外れる時刻 (次の 0 時) だけを送る", async () => {
    await mount([{ content: "a" }, { content: "b" }, { content: "c" }]);
    await act(async () => pinButton(3).click());
    await act(async () => pinButton(3).click());
    expect(sectionTexts()).toEqual(["b", "c", "a"]);
    await waitForSave();
    expect(puts.at(-1)).toEqual([
      { id: "id-0", content: "a" },
      { id: "id-1", content: "b" },
      { id: "id-2", content: "c" },
    ]);
    expect(pinPuts.at(-1)).toEqual([null, tonight(), tonight()]);
  });

  it("外れる時刻を過ぎたピンは、保存を待たずにピンなしとして元の位置に出す", async () => {
    await mount([{ content: "a" }, { content: "b", pinnedUntil: PAST }]);
    expect(sectionTexts()).toEqual(["a", "b"]);
    expect(timer()).toBeNull();
    expect(pinLabels()).toEqual(["今日やる (セクション 1)", "今日やる (セクション 2)"]);
  });

  it("編集中のメモのピンを押しても、入力とカーソルは途切れない", async () => {
    await mount([{ content: "a" }, { content: "b" }]);
    await act(async () => {
      container
        .querySelector<HTMLElement>('[aria-label^="セクション 2 ("]')!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => editor().dispatch({ selection: EditorSelection.cursor(1) }));
    await act(async () => pinButton(2).click());
    await new Promise((r) => setTimeout(r, 50));
    expect(sectionTexts()).toEqual(["b", "a"]);
    expect(editor().hasFocus).toBe(true);
    await type("!");
    expect(sectionTexts()).toEqual(["b!", "a"]);
  });

  it("タグで絞り込んでいる間は、当てはまるピンだけを棚に出し、無ければ棚ごと出さない", async () => {
    register("買い物");
    await mount([
      { content: "a", pinnedUntil: tonight() },
      { content: "b", tagId: idOf("買い物") },
      { content: "c", tagId: idOf("買い物"), pinnedUntil: tonight() },
    ]);
    expect(sectionTexts()).toEqual(["a", "c", "b"]);
    await filterBy("買い物");
    expect(sectionTexts()).toEqual(["c", "b"]);
    expect(timer()).not.toBeNull();
    await act(async () => pinButton(1).click());
    expect(sectionTexts()).toEqual(["b", "c"]);
    expect(timer()).toBeNull();
  });

  it("↑↓ での移動は、棚を含む見た目の順に従う", async () => {
    await mount([{ content: "a" }, { content: "b", pinnedUntil: tonight() }]);
    await act(async () => {
      container
        .querySelector<HTMLElement>('[aria-label^="セクション 1 ("]')!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(editor().state.doc.toString()).toBe("b");
    await act(async () => editor().dispatch({ selection: EditorSelection.cursor(1) }));
    await key("ArrowDown");
    expect(editor().state.doc.toString()).toBe("a");
    await key("ArrowUp");
    expect(editor().state.doc.toString()).toBe("b");
  });

  it("空のメモと、オフラインの閲覧のみの板にはピンのボタンを出さない。閲覧のみでも棚は出す", async () => {
    await mount([{ content: "a", pinnedUntil: tonight() }, { content: "" }]);
    expect(pinLabels()).toEqual(["ピンを外す (セクション 1)"]);
    await render("u", true);
    expect(pinLabels()).toEqual([]);
    expect(timer()).not.toBeNull();
  });
});

describe("Board: 今日やるメモを明日の棚に送る (HAY-302)", () => {
  const midnight = (days: number) => {
    const d = new Date();
    d.setHours(24 * days, 0, 0, 0);
    return d.toISOString();
  };
  const tonight = () => midnight(1);
  const tomorrowNight = () => midnight(2);
  const button = (label: string, n: number) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="${label} (セクション ${n})"]`);
  const sendButton = (n: number) => {
    const el = button("明日に送る", n);
    if (!el) throw new Error(`セクション ${n} に明日に送るボタンがありません`);
    return el;
  };
  const sendLabels = () =>
    [...container.querySelectorAll<HTMLButtonElement>('button[aria-label^="明日に送る "]')].map(
      (b) => b.getAttribute("aria-label"),
    );
  const shelfDays = () =>
    [...container.querySelectorAll<HTMLElement>("[data-section]")].map(
      (el) => el.dataset.shelfDay ?? null,
    );
  const timers = () =>
    [...container.querySelectorAll('[role="img"][aria-label^="ピンが外れるまで "]')].map(
      (el) => el.querySelectorAll("svg").length,
    );

  it("今日の棚のメモにだけボタンを出し、押すと今日の棚のすぐ下の明日の棚に移す。フォーカスは同じメモのピンへ", async () => {
    await mount([
      { content: "a" },
      { content: "b", pinnedUntil: tonight() },
      { content: "c", pinnedUntil: tonight() },
    ]);
    expect(sendLabels()).toEqual(["明日に送る (セクション 1)", "明日に送る (セクション 2)"]);
    expect(timers()).toEqual([1]);

    const send = sendButton(1);
    await act(async () => {
      send.focus();
      send.click();
    });
    expect(sectionTexts()).toEqual(["c", "b", "a"]);
    expect(shelfDays()).toEqual(["today", "tomorrow", null]);
    expect(timers()).toEqual([1, 2]);
    expect(sendLabels()).toEqual(["明日に送る (セクション 1)"]);
    expect(document.activeElement).toBe(button("ピンを外す", 2));
  });

  it("今日の棚が無ければ、明日の棚を板の先頭に出す。明日の棚のピンを押すと外れて元の位置に戻る", async () => {
    await mount([{ content: "a" }, { content: "b", pinnedUntil: tomorrowNight() }]);
    expect(sectionTexts()).toEqual(["b", "a"]);
    expect(shelfDays()).toEqual(["tomorrow", null]);
    expect(timers()).toEqual([2]);
    expect(sendLabels()).toEqual([]);

    await act(async () => button("ピンを外す", 1)!.click());
    expect(sectionTexts()).toEqual(["a", "b"]);
    expect(shelfDays()).toEqual([null, null]);
    expect(timers()).toEqual([]);
  });

  it("明日に送ると、ピンの外れる時刻を次の次の 0 時にして保存する (並びと期限は変えない)", async () => {
    await mount([{ content: "a" }, { content: "b", pinnedUntil: tonight() }]);
    await act(async () => sendButton(1).click());
    await waitForSave();
    expect(puts.at(-1)).toEqual([
      { id: "id-0", content: "a" },
      { id: "id-1", content: "b" },
    ]);
    expect(pinPuts.at(-1)).toEqual([null, tomorrowNight()]);
  });

  it("明日の棚の残り時間は、次の次の 0 時までで伝える (24 時間より長い)", async () => {
    await mount([{ content: "a", pinnedUntil: tomorrowNight() }]);
    const label = container
      .querySelector('[role="img"][aria-label^="ピンが外れるまで "]')!
      .getAttribute("aria-label")!;
    expect(Number(/^ピンが外れるまで (\d+) 時間$/.exec(label)?.[1])).toBeGreaterThanOrEqual(24);
  });

  it("編集中のメモを明日に送っても、入力とカーソルは途切れない", async () => {
    await mount([
      { content: "a" },
      { content: "b", pinnedUntil: tonight() },
      { content: "c", pinnedUntil: tonight() },
    ]);
    await act(async () => {
      container
        .querySelector<HTMLElement>('[aria-label^="セクション 1 ("]')!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => editor().dispatch({ selection: EditorSelection.cursor(1) }));
    await act(async () => sendButton(1).click());
    await new Promise((r) => setTimeout(r, 50));
    expect(sectionTexts()).toEqual(["c", "b", "a"]);
    expect(editor().hasFocus).toBe(true);
    await type("!");
    expect(sectionTexts()).toEqual(["c", "b!", "a"]);
  });

  it("↑↓ での移動は、明日の棚を含む見た目の順に従う", async () => {
    await mount([
      { content: "a" },
      { content: "b", pinnedUntil: tomorrowNight() },
      { content: "c", pinnedUntil: tonight() },
    ]);
    expect(sectionTexts()).toEqual(["c", "b", "a"]);
    await act(async () => {
      container
        .querySelector<HTMLElement>('[aria-label^="セクション 1 ("]')!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => editor().dispatch({ selection: EditorSelection.cursor(1) }));
    await key("ArrowDown");
    expect(editor().state.doc.toString()).toBe("b");
    await act(async () => editor().dispatch({ selection: EditorSelection.cursor(1) }));
    await key("ArrowDown");
    expect(editor().state.doc.toString()).toBe("a");
  });

  it("0 時の直後に今日やるにしたメモは、分ごとの時刻がまだ前の日でも今日の棚に出す", async () => {
    // タイマーまで偽にしないのは、分ごとの時刻を 0 時を過ぎても次の分まで進めないため
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 50));
      await mount([{ content: "a" }]);
      vi.setSystemTime(new Date(2027, 0, 1, 0, 0, 10));
      await act(async () => button("今日やる", 1)!.click());
      expect(shelfDays()).toEqual(["today"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("オフラインの閲覧のみの板には、明日に送るボタンを出さない", async () => {
    await mount([{ content: "a", pinnedUntil: tonight() }]);
    expect(sendLabels()).toEqual(["明日に送る (セクション 1)"]);
    await render("u", true);
    expect(sendLabels()).toEqual([]);
  });
});

describe("Board: 明日の棚のメモを今日の棚に戻す (HAY-303)", () => {
  const midnight = (days: number) => {
    const d = new Date();
    d.setHours(24 * days, 0, 0, 0);
    return d.toISOString();
  };
  const tonight = () => midnight(1);
  const tomorrowNight = () => midnight(2);
  const button = (label: string, n: number) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="${label} (セクション ${n})"]`);
  const backButton = (n: number) => {
    const el = button("今日に戻す", n);
    if (!el) throw new Error(`セクション ${n} に今日に戻すボタンがありません`);
    return el;
  };
  const backLabels = () =>
    [...container.querySelectorAll<HTMLButtonElement>('button[aria-label^="今日に戻す "]')].map(
      (b) => b.getAttribute("aria-label"),
    );
  const shelfDays = () =>
    [...container.querySelectorAll<HTMLElement>("[data-section]")].map(
      (el) => el.dataset.shelfDay ?? null,
    );

  it("明日の棚のメモにだけボタンを出し、押すと今日の棚に移す。フォーカスは同じメモのピンへ", async () => {
    await mount([
      { content: "a" },
      { content: "b", pinnedUntil: tonight() },
      { content: "c", pinnedUntil: tomorrowNight() },
    ]);
    expect(sectionTexts()).toEqual(["b", "c", "a"]);
    expect(backLabels()).toEqual(["今日に戻す (セクション 2)"]);

    const back = backButton(2);
    await act(async () => {
      back.focus();
      back.click();
    });
    expect(sectionTexts()).toEqual(["b", "c", "a"]);
    expect(shelfDays()).toEqual(["today", "today", null]);
    expect(backLabels()).toEqual([]);
    expect(document.activeElement).toBe(button("ピンを外す", 2));
  });

  it("今日に戻すと、ピンの外れる時刻を次の 0 時にして保存する (並びと期限は変えない)", async () => {
    await mount([{ content: "a" }, { content: "b", pinnedUntil: tomorrowNight() }]);
    await act(async () => backButton(1).click());
    await waitForSave();
    expect(puts.at(-1)).toEqual([
      { id: "id-0", content: "a" },
      { id: "id-1", content: "b" },
    ]);
    expect(pinPuts.at(-1)).toEqual([null, tonight()]);
  });

  it("今日の棚が空のときにダブルクリックしても、明日の棚に戻らない", async () => {
    await mount([{ content: "a" }, { content: "b", pinnedUntil: tomorrowNight() }]);
    const back = backButton(1);
    await act(async () => {
      back.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    });
    expect(shelfDays()).toEqual(["today", null]);
    expect(button("明日に送る", 1)).toBe(back);
    await act(async () => {
      back.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
    });
    expect(shelfDays()).toEqual(["today", null]);
  });

  it("カードが動いて下に来た別のメモのボタンは、素早く続けて押しても効く", async () => {
    await mount([
      { content: "a", pinnedUntil: tonight() },
      { content: "b", pinnedUntil: tonight() },
    ]);
    await act(async () => {
      button("明日に送る", 1)!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    });
    expect(sectionTexts()).toEqual(["b", "a"]);
    await act(async () => {
      button("明日に送る", 1)!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
    });
    expect(shelfDays()).toEqual(["tomorrow", "tomorrow"]);
  });

  it("編集中のメモを今日に戻しても、入力とカーソルは途切れない", async () => {
    await mount([
      { content: "a" },
      { content: "b", pinnedUntil: tonight() },
      { content: "c", pinnedUntil: tomorrowNight() },
    ]);
    await act(async () => {
      container
        .querySelector<HTMLElement>('[aria-label^="セクション 2 ("]')!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => editor().dispatch({ selection: EditorSelection.cursor(1) }));
    await act(async () => backButton(2).click());
    await new Promise((r) => setTimeout(r, 50));
    expect(shelfDays()).toEqual(["today", "today", null]);
    expect(editor().hasFocus).toBe(true);
    await type("!");
    expect(sectionTexts()).toEqual(["b", "c!", "a"]);
  });

  it("オフラインの閲覧のみの板には、今日に戻すボタンを出さない", async () => {
    await mount([{ content: "a", pinnedUntil: tomorrowNight() }]);
    expect(backLabels()).toEqual(["今日に戻す (セクション 1)"]);
    await render("u", true);
    expect(backLabels()).toEqual([]);
  });
});

describe("Board: 棚のメモの数 (HAY-305)", () => {
  const midnight = (days: number) => {
    const d = new Date();
    d.setHours(24 * days, 0, 0, 0);
    return d.toISOString();
  };
  const tonight = () => midnight(1);
  const tomorrowNight = () => midnight(2);
  const button = (label: string, n: number) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="${label} (セクション ${n})"]`)!;
  const counts = () =>
    [...container.querySelectorAll<HTMLElement>("[data-shelf-head]")].map((head) => {
      const spoken = [...head.querySelectorAll("span")]
        .map((el) => el.textContent)
        .find((t) => /^(今日|明日)やるメモ \d+ 件$/.test(t));
      return [head.querySelector('[aria-hidden="true"]:not(svg)')?.textContent, spoken];
    });

  it("今日の棚と明日の棚の頭に、それぞれのカードの数を出し、カードが出入りするとすぐ変える", async () => {
    await mount([
      { content: "a" },
      { content: "b", pinnedUntil: tonight() },
      { content: "c", pinnedUntil: tonight() },
      { content: "d", pinnedUntil: tomorrowNight() },
    ]);
    expect(counts()).toEqual([
      ["2", "今日やるメモ 2 件"],
      ["1", "明日やるメモ 1 件"],
    ]);

    await act(async () => button("明日に送る", 1).click());
    expect(counts()).toEqual([
      ["1", "今日やるメモ 1 件"],
      ["2", "明日やるメモ 2 件"],
    ]);

    await act(async () => button("今日やる", 4).click());
    expect(counts()).toEqual([
      ["2", "今日やるメモ 2 件"],
      ["2", "明日やるメモ 2 件"],
    ]);
  });

  it("棚が出ていなければ、数も出さない", async () => {
    await mount([{ content: "a" }, { content: "b", pinnedUntil: tomorrowNight() }]);
    expect(counts()).toEqual([["1", "明日やるメモ 1 件"]]);
    await act(async () => button("ピンを外す", 1).click());
    expect(counts()).toEqual([]);
  });

  it("タグで絞り込んでいる間は、表示中のメモだけを数える", async () => {
    register("買い物");
    await mount([
      { content: "a", pinnedUntil: tonight() },
      { content: "b", tagId: idOf("買い物"), pinnedUntil: tonight() },
      { content: "c", tagId: idOf("買い物") },
    ]);
    expect(counts()).toEqual([["2", "今日やるメモ 2 件"]]);
    await filterBy("買い物");
    expect(counts()).toEqual([["1", "今日やるメモ 1 件"]]);
  });

  it("オフラインの閲覧のみの板でも数を出す", async () => {
    await mount([{ content: "a", pinnedUntil: tonight() }]);
    await render("u", true);
    expect(counts()).toEqual([["1", "今日やるメモ 1 件"]]);
  });
});

describe("Board: 期限切れのセクション (issue #74)", () => {
  const iso = (ms: number) => new Date(ms).toISOString();

  it("開いている間に期限を過ぎたセクションは、次の保存で送らず画面からも外す", async () => {
    await mount([{ content: "- a", expiresAt: iso(Date.now() - 1000) }, { content: "- b" }]);
    await addSection();
    await type("- c");
    await waitForSave();
    expect(puts.at(-1)).toEqual([
      { id: "id-1", content: "- b" },
      { id: null, content: "- c" },
    ]);
    expect(sectionTexts()).toEqual(["b", "- c"]);
  });
});

describe("Board: 画面の知らないうちにサーバで期限を過ぎたセクションの保存 (issue #94)", () => {
  it("サーバが期限切れとして作らなかったセクションは画面から外し、書き換えていたものは新しいセクションとして残す", async () => {
    await mount([{ content: "- a" }, { content: "- b" }, { content: "- c" }]);
    expiredOnServer.add("id-0");
    expiredOnServer.add("id-1");
    await addSection();
    await type("- d");
    await waitForSave();
    expect(puts.at(-1)).toEqual([
      { id: "id-0", content: "- a" },
      { id: "id-1", content: "- b" },
      { id: "id-2", content: "- c" },
      { id: null, content: "- d" },
    ]);
    expect(sectionTexts()).toEqual(["c", "- d"]);
    await waitForSave();
    expect(puts).toHaveLength(1);
  });
});

describe("Board: 削除した後のフォーカス (issue #112)", () => {
  async function clickDelete(n: number, detail: 0 | 1) {
    const button = container.querySelector<HTMLElement>(`[aria-label='セクション ${n} を削除']`)!;
    await act(async () => {
      if (detail === 0) button.focus();
      button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail }));
    });
  }
  const focusedLabel = () => document.activeElement?.getAttribute("aria-label");

  it("キーボードで削除すると「元に戻す」にフォーカスが移り、× で閉じると削除した場所の次のセクションへ戻る", async () => {
    await mount([{ content: "- a" }, { content: "- b" }, { content: "- c" }]);
    await clickDelete(2, 0);
    expect(sectionTexts()).toEqual(["a", "c"]);
    expect(document.activeElement).toBe(undoButton());
    const close = document.querySelector<HTMLElement>(
      "[aria-label='「セクションを削除しました」を閉じる']",
    )!;
    await act(async () => close.click());
    expect(undoButton()).toBeUndefined();
    expect(focusedLabel()).toBe("セクション 2 (Enter で編集)");
    expect(document.activeElement?.textContent?.trim()).toBe("c");
  });

  it("「元に戻す」で Esc を押しても閉じ、最後のセクションを消したときは前のセクションへ戻る", async () => {
    await mount([{ content: "- a" }, { content: "- b" }]);
    await clickDelete(2, 0);
    await act(async () => {
      undoButton()!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(undoButton()).toBeUndefined();
    expect(focusedLabel()).toBe("セクション 1 (Enter で編集)");
  });

  it("キーボードで削除して「元に戻す」を押すと、戻したセクションの編集に入る", async () => {
    await mount([{ content: "- a" }, { content: "- b" }, { content: "- c" }]);
    await clickDelete(2, 0);
    await act(async () => undoButton()!.click());
    expect(sectionTexts()).toEqual(["a", "- b", "c"]);
    expect(editor().hasFocus).toBe(true);
  });

  it("編集中のセクションをマウスで削除すると、次のセクションの表示へフォーカスが移る", async () => {
    await mount([{ content: "- a" }, { content: "- b" }, { content: "- c" }]);
    await act(async () =>
      container.querySelector<HTMLElement>(`[aria-label^="セクション 2 ("]`)!.click(),
    );
    expect(editor().hasFocus).toBe(true);
    await clickDelete(2, 1);
    expect(sectionTexts()).toEqual(["a", "c"]);
    expect(focusedLabel()).toBe("セクション 2 (Enter で編集)");
    expect(document.activeElement).not.toBe(undoButton());
  });

  it("別のセクションを編集しながらマウスで削除したときは、編集中のエディタにフォーカスを残す", async () => {
    await mount([{ content: "- a" }, { content: "- b" }, { content: "- c" }]);
    await act(async () =>
      container.querySelector<HTMLElement>(`[aria-label^="セクション 1 ("]`)!.click(),
    );
    await clickDelete(3, 1);
    expect(sectionTexts()).toEqual(["- a", "b"]);
    expect(editor().hasFocus).toBe(true);
  });
});

describe("Board: 保存できないとき (HAY-54)", () => {
  const OFFLINE_MESSAGE = "オフラインです。オンライン復帰後に再保存してください";
  const saveAlert = () => container.querySelector('[role="alert"]')?.textContent;
  const confirmations: string[] = [];
  let confirmAnswer = false;
  beforeEach(() => {
    confirmations.length = 0;
    confirmAnswer = false;
    window.confirm = (message?: string) => {
      confirmations.push(message ?? "");
      return confirmAnswer;
    };
  });

  const settle = () => act(async () => await new Promise((r) => setTimeout(r, 20)));
  async function goOnline() {
    onLine = true;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    await settle();
  }
  async function navigateAway() {
    await act(() => navigate("/docs/guide"));
    await settle();
  }
  const currentPath = () => router.path();
  const savedContents = () => server.sections.map((s) => s.content);

  it("端末がオフラインなら送らずに入力を残し、オンラインに戻ったら保存する", async () => {
    await mount([{ content: "- a" }]);
    onLine = false;
    await addSection();
    await type("- b");
    await waitForSave();
    expect(puts).toEqual([]);
    expect(saveAlert()).toBe(OFFLINE_MESSAGE);
    expect(sectionTexts()).toEqual(["a", "- b"]);

    await goOnline();
    expect(savedContents()).toEqual(["- a", "- b"]);
    expect(readCachedBoard("u")?.sections.map((s) => s.content)).toEqual(["- a", "- b"]);
    expect(saveAlert()).toBe("");
    expect(container.textContent).toContain("保存済み");
  });

  it("通信できずに保存できなかったらオフラインと出し、オンラインに戻ったら保存し直す", async () => {
    await mount([{ content: "- a" }]);
    putReply = "offline";
    await addSection();
    await type("- b");
    await waitForSave();
    expect(puts).toEqual([]);
    expect(saveAlert()).toBe(OFFLINE_MESSAGE);
    expect(sectionTexts()).toEqual(["a", "- b"]);

    putReply = "ok";
    await goOnline();
    expect(savedContents()).toEqual(["- a", "- b"]);
    expect(saveAlert()).toBe("");
  });

  it.for([500, 429] as const)(
    "サーバが断ったら (%i) 失敗と出して入力を残し、「保存を再試行」で保存し直す",
    async (status) => {
      await mount([{ content: "- a" }]);
      putReply = status;
      await addSection();
      await type("- b");
      await waitForSave();
      expect(puts).toEqual([]);
      expect(saveAlert()).toBe(`保存に失敗: 保存に失敗しました (${status})`);
      expect(sectionTexts()).toEqual(["a", "- b"]);
      await waitForSave();
      expect(puts).toEqual([]);

      putReply = "ok";
      await act(async () =>
        container.querySelector<HTMLElement>("[aria-label='保存を再試行']")!.click(),
      );
      await settle();
      expect(savedContents()).toEqual(["- a", "- b"]);
      expect(saveAlert()).toBe("");
    },
  );

  it("保存に失敗したままでも、オンラインに戻ったら保存し直す", async () => {
    await mount([{ content: "- a" }]);
    putReply = 500;
    await addSection();
    await type("- b");
    await waitForSave();
    expect(saveAlert()).toMatch(/^保存に失敗/);

    putReply = "ok";
    await goOnline();
    expect(savedContents()).toEqual(["- a", "- b"]);
  });

  it("別の場所で足された分と合わせると文字数の上限を超えるなら送らず、上限を超えたと出す", async () => {
    const a = "x".repeat(BOARD_MAX_LENGTH - 3 - 3 - 100 - 10);
    await mount([{ content: a }]);
    server = {
      revision: "elsewhere",
      sections: [
        {
          id: "id-0",
          content: a,
          position: 0,
          createdAt: CREATED,
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
        {
          id: "x",
          content: "y".repeat(100),
          position: 1,
          createdAt: CREATED,
          expiresAt: "2099-01-01T00:00:00.000Z",
        },
      ],
    };
    await addSection();
    await type("- 123456789");
    await waitForSave();
    await waitForSave();
    expect(puts).toEqual([]);
    expect(saveAlert()).toBe(
      `保存に失敗: 文字数が上限 (${BOARD_MAX_LENGTH.toLocaleString()}) を超えています`,
    );
    expect(sectionTexts()).toHaveLength(3);
  });

  it("オフラインで保存できていない間は、ページを移る前に確かめ、断れば留まる", async () => {
    await mount([{ content: "- a" }]);
    onLine = false;
    await addSection();
    await type("- b");
    await waitForSave();

    confirmAnswer = false;
    await navigateAway();
    expect(confirmations).toHaveLength(1);
    expect(confirmations[0]).toMatch(/変更は失われます/);
    expect(currentPath()).toBe("/");
    expect(sectionTexts()).toEqual(["a", "- b"]);

    confirmAnswer = true;
    await navigateAway();
    expect(currentPath()).toBe("/docs/guide");
  });

  it("オフラインで保存できていなくても、絞り込みの切り替え (URL のクエリだけが変わる) は確かめない", async () => {
    register("買い物");
    await mount([{ content: "- a", tagId: idOf("買い物") }, { content: "- b" }], "u", "/board");
    onLine = false;
    await addSection();
    await type("- c");
    await waitForSave();

    await filterBy("買い物");
    expect(confirmations).toEqual([]);
    expect(currentPath()).toBe(`/board?tag=${idOf("買い物")}`);
  });

  it("端末がオフラインになったら、自動保存の前でもページを移る前に確かめる", async () => {
    await mount([{ content: "- a" }]);
    await addSection();
    await type("- b");
    onLine = false;
    await navigateAway();
    expect(confirmations).toHaveLength(1);
    expect(currentPath()).toBe("/");
  });

  it("オンラインなら未保存の変更があってもページの移動を確かめない", async () => {
    await mount([{ content: "- a" }]);
    await addSection();
    await type("- b");
    await navigateAway();
    expect(confirmations).toEqual([]);
    expect(currentPath()).toBe("/docs/guide");
  });

  it("通信できずに保存できなかった後に書き足しても、保存できるまではページを移る前に確かめる", async () => {
    await mount([{ content: "- a" }]);
    putReply = "offline";
    await addSection();
    await type("- b");
    await waitForSave();
    expect(saveAlert()).toBe(OFFLINE_MESSAGE);
    await type("c");
    await navigateAway();
    expect(confirmations).toHaveLength(1);
    expect(currentPath()).toBe("/");
  });
});
