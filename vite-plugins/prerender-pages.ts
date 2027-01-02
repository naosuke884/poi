import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import solid from "@solidjs/vite-plugin";
import { build, type Plugin } from "vite";

export const LANDING_HTML = "landing.html";

/** src/prerender.tsx から import しないのは、型が tsconfig.node の外だから */
type PrerenderedPage = { file: string; markup: string; source: string };

type ChunkInfo = { moduleIds: string[]; imports: string[]; css: string[] };

/**
 * ページのルートのチャンクの CSS も head で読み込ませる。遅延読み込みのチャンクの CSS なので、入れないと JS が動くまで
 * スタイルの無い本文が見える
 */
export function prerenderPages(): Plugin {
  const chunks = new Map<string, ChunkInfo>();
  return {
    name: "poi:prerender-pages",
    apply: "build",
    applyToEnvironment: (environment) => environment.name === "client",
    generateBundle(_options, bundle) {
      chunks.clear();
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue;
        chunks.set(chunk.fileName, {
          moduleIds: chunk.moduleIds,
          imports: chunk.imports,
          css: [...(chunk.viteMetadata?.importedCss ?? [])],
        });
      }
    },
    async writeBundle(options) {
      const outDir = options.dir!;
      const root = this.environment.config.root;
      const pages = await renderPages(root);
      if (!pages.some((page) => page.file === LANDING_HTML)) {
        this.error(
          `PRERENDERED_PAGES の / が ${LANDING_HTML} でない (vite.config.ts の directoryIndex と食い違う)`,
        );
      }
      const index = await readFile(path.join(outDir, "index.html"), "utf8");
      if (!index.includes('<div id="root"></div>')) this.error("index.html に空の #root が無い");
      for (const page of pages) {
        const pageCss = routeCss(chunks, page.source);
        if (pageCss.length === 0)
          this.error(`${page.file} のルートのチャンクの CSS が見つからない`);
        const links = pageCss
          .filter((file) => !index.includes(`/${file}"`))
          .map((file) => `<link rel="stylesheet" crossorigin href="/${file}">`)
          .join("");
        const html = index
          .replace("</head>", `${links}</head>`)
          .replace('<div id="root"></div>', `<div id="root">${page.markup}</div>`);
        await assertCssModuleClasses(this, page, outDir, [...linkedCss(index), ...pageCss]);
        await mkdir(path.dirname(path.join(outDir, page.file)), { recursive: true });
        await writeFile(path.join(outDir, page.file), html);
      }
    },
  };
}

function routeCss(chunks: Map<string, ChunkInfo>, source: string): string[] {
  const base = `/${source}`;
  const isRouteModule = (id: string) =>
    base.endsWith("/") ? id.includes(base) : id.includes(`${base}.`) || id.includes(`${base}/`);
  const css = new Set<string>();
  const seen = new Set<string>();
  const visit = (fileName: string) => {
    const chunk = chunks.get(fileName);
    if (!chunk || seen.has(fileName)) return;
    seen.add(fileName);
    for (const file of chunk.css) css.add(file);
    for (const imported of chunk.imports) visit(imported);
  };
  for (const [fileName, chunk] of chunks) {
    if (chunk.moduleIds.some(isRouteModule)) visit(fileName);
  }
  return [...css];
}

const linkedCss = (html: string) =>
  [...html.matchAll(/<link rel="stylesheet"[^>]*href="\/([^"]+)"/g)].map(([, file]) => file!);

async function assertCssModuleClasses(
  context: { error: (message: string) => never },
  page: PrerenderedPage,
  outDir: string,
  cssFiles: string[],
) {
  const css = (
    await Promise.all(cssFiles.map((file) => readFile(path.join(outDir, file), "utf8")))
  ).join("");
  const classes = new Set(
    [...page.markup.matchAll(/class="([^"]*)"/g)].flatMap(([, list]) => list!.split(/\s+/)),
  );
  const missing = [...classes].filter((c) => /^_\w+_\w{5}_\d+$/.test(c) && !css.includes(`.${c}`));
  if (missing.length > 0) {
    context.error(`${page.file} のクラスが CSS に無い (クラス名の食い違い): ${missing.join(" ")}`);
  }
}

async function renderPages(root: string): Promise<PrerenderedPage[]> {
  // リポジトリの外に出さないのは、依存パッケージ (node_modules) を読み込めるようにするため
  const outDir = path.join(root, "node_modules/.tmp/prerender");
  try {
    await build({
      configFile: false,
      root,
      logLevel: "warn",
      resolve: { tsconfigPaths: true },
      plugins: [solid(), pwaRegisterStub()],
      build: {
        ssr: "src/prerender.tsx",
        outDir,
        emptyOutDir: true,
        rollupOptions: { output: { entryFileNames: "prerender.mjs" } },
      },
    });
    // 同じプロセスで 2 回目のビルド (watch など) をしても前回のモジュールを使い回さないよう、URL を毎回変える
    const url = `${pathToFileURL(path.join(outDir, "prerender.mjs")).href}?t=${Date.now()}`;
    const { renderPages } = (await import(url)) as {
      renderPages: () => Promise<PrerenderedPage[]>;
    };
    return await renderPages();
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

/** VitePWA の virtual:pwa-register/solid を使わないのは、Node では Service Worker を登録しないため */
function pwaRegisterStub(): Plugin {
  const id = "virtual:pwa-register/solid";
  return {
    name: "poi:pwa-register-stub",
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load: (resolved) =>
      resolved === `\0${id}`
        ? `export function useRegisterSW() {
  return { needRefresh: [() => false, () => {}], offlineReady: [() => false, () => {}], updateServiceWorker: async () => {} };
}`
        : undefined,
  };
}
