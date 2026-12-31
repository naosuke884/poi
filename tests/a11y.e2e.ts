import { type Browser, beforeEach, describe, test } from "@e2e-dev/web";
import type { Screen } from "e2e";
import { expect } from "e2e";

import { boardTest } from "./board-api";
import { openCdpSession } from "./web-engine";

// アクセシビリティ検査 (npm run test:a11y)。実際に描画したページを axe-core で調べ、違反があれば落とす。
// e2e の型にはブラウザの DOM が無いので、ページ内で動かす処理は文字列で渡す

// 検査する基準: WCAG 2.2 AA までと axe のベストプラクティス
const AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22a",
  "wcag22aa",
  "best-practice",
];

type Display = { name: string; colorScheme: "light" | "dark"; mobile: boolean };

// 見る表示。ほかのテストと違い 3 通りで見るので、target を分けず、表示をテストの中で切り替える
// (target を足すと、ほかのテストもすべての target で動く)
const DISPLAYS: Display[] = [
  { name: "デスクトップ", colorScheme: "light", mobile: false },
  // コントラストは配色ごとに変わるので、ダークモードも見る
  { name: "デスクトップ (ダーク)", colorScheme: "dark", mobile: false },
  { name: "モバイル", colorScheme: "light", mobile: true },
];

// Playwright の devices["Pixel 7"] と同じ値
const PIXEL_7 = {
  width: 412,
  height: 839,
  deviceScaleFactor: 2.625,
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/161.0.8219.4 Mobile Safari/537.36",
};

/**
 * 表示を切り替え、axe を読み込ませる。ページを開く前に呼ぶ。
 * モバイルは、幅だけでなくタッチの端末のふりもする ((hover: none) と (pointer: coarse) で変わる見た目がある)
 */
async function prepare(browser: Browser, display: Display) {
  await browser.addInitScript({ path: "node_modules/axe-core/axe.min.js" });
  await browser.emulateMedia({ colorScheme: display.colorScheme });
  if (!display.mobile) return;
  // CDP はページが無いとつなげないので、空のページを開いておく。切り替えは、この後に開くページにも残る
  await browser.goto("about:blank");
  const cdp = await openCdpSession();
  const { userAgent, ...metrics } = PIXEL_7;
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...metrics, mobile: true });
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await cdp.send("Emulation.setUserAgentOverride", { userAgent });
  // 切り替えが効かないまま通ると、モバイルを見たつもりでデスクトップを見ることになる
  expect(
    await browser.evaluate<boolean>("matchMedia('(hover: none) and (pointer: coarse)').matches"),
  ).toBe(true);
}

type Violation = {
  rule: string;
  url: string;
  nodes: string[];
};

/** 今描画されているページを axe で調べ、違反があれば、ルールと要素の一覧を失敗の表示に出して落とす */
async function expectNoViolations(browser: Browser, name: string) {
  const violations = await browser.evaluate<Violation[]>(`
    axe.run(document, { runOnly: { type: "tag", values: ${JSON.stringify(AXE_TAGS)} } }).then((result) =>
      result.violations.map((v) => ({
        rule: v.id + " (" + v.impact + "): " + v.help,
        url: v.helpUrl,
        nodes: v.nodes.map((n) => n.target.join(" ") + " — " + (n.failureSummary ?? "").replace(/\\s+/g, " ")),
      })),
    )
  `);
  expect(violations, `${name} にアクセシビリティ違反があります`).toEqual([]);
}

/** selector に最初に当たる要素の、計算された CSS の値を読む関数 (e2e に toHaveCSS が無いので、expect.poll で待つのに使う) */
function cssOf(browser: Browser, selector: string, property: string) {
  return () =>
    browser.evaluate<string | null>(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      return element && getComputedStyle(element).getPropertyValue(${JSON.stringify(property)});
    })()`);
}

/** 開くときのフェードの途中だと色が背景と混ざり、コントラストが低く出るので、終わるまで待つ */
async function waitForFadeIn(browser: Browser, selector: string) {
  await expect.poll(cssOf(browser, selector, "opacity")).toBe("1");
}

/**
 * 出ているツールチップを消す。ツールチップは body 直下 (ランドマークの外) に描かれるので、出たまま調べると違反になる。
 * 出るのは、ポインタがボタンの上に残っているとき (押した後。押した拍子に並びが動いて、別のボタンが下に来ることもある) と、
 * キーボード操作の後にフォーカスがボタンへ戻ったとき (タグを選ぶ欄を閉じた後)。
 * keepFocus は、フォーカスを動かしたくないとき (タグを選ぶ欄は、フォーカスが外へ出ると閉じる)
 */
async function hideTooltips(browser: Browser, screen: Screen, { keepFocus = false } = {}) {
  await browser.mouse.move(0, 0);
  if (!keepFocus) {
    await browser.evaluate("document.activeElement?.blur()");
    // 押した拍子に並びが動いた (絞り込み・欄の開け閉め) 後は、ポインタが外れても出たままのことがあるので、
    // Esc でも消す (ツールチップは Esc で隠れる。Tooltip.tsx)
    await browser.keyboard.press("Escape");
  }
  await expect(screen.getByRole("tooltip")).toHaveCount(0);
}

// Safari は子要素のあるボタンをタップすると、開いたメニューの最初の項目に :focus-visible を付ける
// (WebKit 241408)。Chromium では再現しないので、疑似クラスを強制して同じ状態を作る (HAY-15)
async function forceFocusVisible() {
  const cdp = await openCdpSession();
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument");
  const { nodeId } = await cdp.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: '[role="menu"] [role="menuitem"]',
  });
  await cdp.send("CSS.forcePseudoState", {
    nodeId,
    forcedPseudoClasses: ["focus", "focus-visible"],
  });
  return cdp;
}

for (const display of DISPLAYS) {
  describe(`アクセシビリティ: ${display.name}`, { tags: ["a11y"] }, () => {
    beforeEach(async ({ browser }) => {
      await prepare(browser, display);
    });

    describe("未ログイン", () => {
      for (const { name, path } of [
        { name: "ランディング", path: "/" },
        { name: "使い方とよくある質問", path: "/docs/guide" },
        { name: "利用規約", path: "/terms" },
        { name: "プライバシーポリシー", path: "/privacy" },
        { name: "404", path: "/no-such-page" },
      ]) {
        test(name, async ({ app, browser }) => {
          await app.open(path);
          await expect(browser.locator("h1").first()).toBeAttached();
          await expectNoViolations(browser, name);
        });
      }

      test("ログインの同意ダイアログ", async ({ app, browser, screen }) => {
        await app.open("/");
        await screen.getByRole("button", "Google でログインして始める").tap();
        const dialog = screen.getByRole("dialog", "ログイン");
        await expect(dialog).toBeVisible();
        await waitForFadeIn(browser, "dialog[open]");
        await expectNoViolations(browser, "ログインの同意ダイアログ");
        await dialog.getByLabel("利用規約とプライバシーポリシーに同意する").check();
        await expect(dialog.getByRole("button", "Google でログイン")).toBeEnabled();
        await expectNoViolations(browser, "ログインの同意ダイアログ (同意済み)");
      });
    });

    describe("ログイン済み (板)", { session: "a11y" }, () => {
      boardTest("空の板", async ({ api, app, browser, screen }) => {
        await api.reset();
        await app.open("/board");
        await expect(screen.getByRole("button", "セクションを追加")).toBeVisible();
        await expectNoViolations(browser, "空の板");
      });

      boardTest("セクションのある板", async ({ api, app, browser, screen }) => {
        await api.reset([
          { content: "# 買い物\n- 牛乳\n- [ ] 卵\n- [x] パン" },
          {
            content:
              "## メモ\n**太字** と `code` と [リンク](https://example.com) と https://example.com\n\n> 引用",
          },
          { content: "```\nconst x = 1;\n```" },
        ]);
        // リンクのプレビューは、テストの中から外のサイトを取りに行かないよう、決まった返事にする
        await browser.route("**/api/link-preview", (route) =>
          route.fulfill({ json: { preview: { title: "Example Domain", siteName: null } } }),
        );
        await app.open("/board");
        await expect(screen.getByText("買い物").first()).toBeVisible();
        await expect(screen.getByText("Example Domain")).toBeVisible();
        await expectNoViolations(browser, "セクションのある板");

        // 編集中のセクションと、その下の書式のツールバー
        await screen.getByRole("group", /^セクション 3/).tap();
        await expect(screen.getByRole("toolbar", "セクション 3 の書式")).toBeVisible();
        await hideTooltips(browser, screen, { keepFocus: true });
        await expectNoViolations(browser, "書式のツールバー");
        await browser.keyboard.press("Escape");
        await expect(screen.getByRole("toolbar")).toBeHidden();

        // タグを選ぶポップオーバー (新しいタグを打ったところ) と、タグの付いた状態
        const tagButton = screen.getByRole("button", /セクション 1 のタグを選ぶ/);
        await tagButton.tap();
        await hideTooltips(browser, screen, { keepFocus: true });
        const picker = screen.getByRole("group", "セクション 1 のタグを選ぶ");
        const search = picker.getByLabel("タグを探すか、新しく作る");
        await search.fill("買い物");
        await expectNoViolations(browser, "タグを選ぶポップオーバー");
        await search.press("Enter");
        await expect(tagButton).toBeFocused();
        await hideTooltips(browser, screen);
        await expect(tagButton).toHaveAccessibleName(/^買い物 /);
        await expectNoViolations(browser, "タグの付いたセクション");

        // 登録済みのタグが並んだポップオーバーと、「…」で名前の変更・削除を開いたところ、削除の確認。
        // 最後に登録を消す
        await tagButton.tap();
        await hideTooltips(browser, screen, { keepFocus: true });
        await expect(picker.getByRole("button", "買い物")).toBeVisible();
        await expectNoViolations(browser, "登録済みのタグを選ぶポップオーバー");
        await picker.getByRole("button", "タグ「買い物」の名前を変える・削除する").tap();
        await expect(picker.getByLabel("タグ「買い物」の新しい名前")).toBeFocused();
        await expectNoViolations(browser, "タグの名前を変えているところ");
        await picker.getByRole("button", "削除").tap();
        await expectNoViolations(browser, "タグの削除の確認");
        await picker.getByRole("button", "削除する").tap();
        // 削除はサーバへ送るので、済んで行ごと無くなるのを待つ
        await expect(picker.getByLabel("タグ「買い物」の新しい名前")).toBeHidden();
        await expect(picker.getByRole("button", "買い物")).toBeHidden();
        await search.press("Escape");
        await expect(tagButton).toBeFocused();
        await hideTooltips(browser, screen);

        // タグで絞り込んだ板 (上の確認で登録を消したので、ここで登録し直して選ぶ)
        await tagButton.tap();
        await search.fill("買い物");
        await search.press("Enter");
        // 登録はサーバへ送るので、付くのを待ってから絞り込む
        await expect(tagButton).toHaveAccessibleName(/^買い物 /);
        // 付けたタグのタブは、タブを押したときに出る
        const filterBar = screen.getByRole("group", "タグで絞り込む");
        await filterBar.getByRole("button", "すべて").tap();
        await filterBar.getByRole("button", "買い物").tap();
        await hideTooltips(browser, screen);
        await expect(screen.getByText("const x = 1;")).toBeHidden();
        await expectNoViolations(browser, "タグで絞り込んだ板");
      });

      boardTest("ユーザーメニューとダイアログ", async ({ api, app, browser, screen }) => {
        await api.reset();
        await app.open("/board");
        await screen.getByRole("button", "A11y Check").tap();
        await expect(screen.getByRole("menu")).toBeVisible();
        await waitForFadeIn(browser, '[role="menu"]');
        await expectNoViolations(browser, "ユーザーメニュー");

        await screen.getByRole("menuitem", "アカウント削除").tap();
        await expect(screen.getByRole("dialog", "アカウント削除の確認")).toBeVisible();
        await waitForFadeIn(browser, "dialog[open]");
        await expectNoViolations(browser, "アカウント削除の確認");
      });

      // 最初の項目の強調は、キーボードで開いたときだけ出す (クリックで開いたときに出すと選んだように見える。Menu.tsx。HAY-15)
      boardTest(
        "ユーザーメニューはクリックで開くと項目を強調せず、キーボードで開くと最初の項目を強調する",
        async ({ api, app, browser, screen }) => {
          await api.reset();
          await app.open("/board");
          const target = screen.getByRole("button", "A11y Check");
          const firstItem = screen.getByRole("menuitem", "アカウントを追加");
          const firstItemCss = (property: string) =>
            cssOf(browser, '[role="menu"] [role="menuitem"]', property);
          const focusedItemBackground = cssOf(
            browser,
            '[role="menuitem"]:focus',
            "background-color",
          );
          const transparent = "rgba(0, 0, 0, 0)";

          await target.tap();
          await waitForFadeIn(browser, '[role="menu"]');
          await expect(firstItem).toBeFocused();
          await expect.poll(firstItemCss("background-color")).toBe(transparent);
          const cdp = await forceFocusVisible();
          await expect.poll(firstItemCss("background-color")).toBe(transparent);
          await expect.poll(firstItemCss("outline-style")).toBe("none");
          await cdp.detach();

          await browser.keyboard.press("ArrowDown");
          await expect(browser.locator('[role="menuitem"]:focus')).toHaveCount(1);
          await expect.poll(focusedItemBackground).not.toBe(transparent);

          await browser.keyboard.press("Escape");
          await expect(screen.getByRole("menu")).toBeHidden();
          await target.focus();
          await browser.keyboard.press("Enter");
          await waitForFadeIn(browser, '[role="menu"]');
          await expect(firstItem).toBeFocused();
          await expect.poll(firstItemCss("background-color")).not.toBe(transparent);
          await expect.poll(firstItemCss("outline-style")).not.toBe("none");
        },
      );
    });
  });
}
