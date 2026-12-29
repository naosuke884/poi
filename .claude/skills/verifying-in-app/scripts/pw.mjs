#!/usr/bin/env node
import { parseArgs } from "node:util";

// Headless browser for poi, launched inside the dev container.
//
// Uses the project's own playwright-core (node_modules), so its version always matches the Chromium
// in ~/.cache/ms-playwright (the ms-playwright volume). If launch fails because that Chromium is missing
// after a Playwright upgrade, run `npx playwright install chromium` (through dx from the host) once.
// The browser runs in this container, so http://localhost:5173 and cookies for "localhost" work as-is.
//
// CLI (quick screenshot):
//   node .claude/skills/verifying-in-app/scripts/pw.mjs <url> <out.png> [--state state.json] [--width 1280] [--height 800] [--full]
//
// Library (interaction scripts; import by absolute path):
//   import { openPage } from "<repo>/.claude/skills/verifying-in-app/scripts/pw.mjs";
//   const { page, browser } = await openPage({ storageState: "state.json" });
//   ... await browser.close();
import { chromium } from "playwright-core";

export async function openPage({
  storageState,
  viewport = { width: 1280, height: 800 },
  ...contextOptions
} = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    storageState,
    viewport,
    locale: "ja-JP",
    ...contextOptions,
  });
  const page = await context.newPage();
  page.on("pageerror", (err) => console.error(`[pageerror] ${err.message}`));
  page.on("console", (msg) => {
    // Solid's dev diagnostics ([STRICT_READ_UNTRACKED] ...) are console.warn, so forward warnings too
    const type = msg.type();
    if (type === "error" || type === "warning") console.error(`[console.${type}] ${msg.text()}`);
  });
  return { browser, context, page };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      state: { type: "string" },
      width: { type: "string", default: "1280" },
      height: { type: "string", default: "800" },
      full: { type: "boolean", default: false },
    },
  });
  const [url, out] = positionals;
  if (!url || !out) {
    console.error(
      "usage: pw.mjs <url> <out.png> [--state state.json] [--width N] [--height N] [--full]",
    );
    process.exit(2);
  }
  const { browser, page } = await openPage({
    storageState: values.state,
    viewport: { width: Number(values.width), height: Number(values.height) },
  });
  try {
    await page.goto(url, { waitUntil: "networkidle" });
    await page.screenshot({ path: out, fullPage: values.full });
    console.error(`saved ${out} (${page.url()})`);
  } finally {
    await browser.close();
  }
}
