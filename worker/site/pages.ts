import {
  APP_PATHS,
  INDEXED_PAGE_PATHS,
  PAGE_PATHS,
  PRERENDERED_PAGES,
  SITE_ORIGIN,
} from "@shared/site";

import { applyPageHead, subPageHead } from "./head";
import { buildSitemap } from "./sitemap";

// src/router.tsx の転送だけにしないのは、サーバーが恒久的に転送しないと旧 URL の評価を引き継げないため (issue #142)
export const PAGE_REDIRECTS: Record<string, string> = {
  "/login": "/",
  "/guide": "/docs/guide",
  "/faq": "/docs/guide",
};

export type PageResolution =
  | { kind: "page"; status: 200 | 404 }
  | { kind: "redirect"; location: string; status: 301 | 302 }
  | { kind: "sitemap" }
  /** 拡張子付きのパスに HTML を返さないのは、スクリプトや画像として読まれてしまうため */
  | { kind: "missing" };

// 期限切れかどうかまで見ないのは、切れていれば板の loader がランディングへ戻し、Better Auth が Cookie を消すため。
// multiSession の session_token_multi-* を見ないのは、ログアウトで消えずに残ることがあるため
export function hasSessionCookie(cookie: string | null): boolean {
  return cookie !== null && /(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=[^;]/.test(cookie);
}

// 知らないパスを 200 で返さないのは、検索エンジンにソフト 404 とみなされるため (issue #141)。
// ログイン済みの人のトップからの転送をクライアントに任せないのは、ランディングを一瞬も見せないため (issue #156)
export function resolvePage(pathname: string, search = "", signedIn = false): PageResolution {
  if (pathname !== "/" && pathname.endsWith("/")) {
    return {
      kind: "redirect",
      location: `${pathname.replace(/\/+$/, "") || "/"}${search}`,
      status: 301,
    };
  }
  if (pathname === "/" && signedIn) {
    return { kind: "redirect", location: `${APP_PATHS[0]}${search}`, status: 302 };
  }
  const moved = PAGE_REDIRECTS[pathname];
  if (moved) return { kind: "redirect", location: `${moved}${search}`, status: 301 };
  if ((PAGE_PATHS as readonly string[]).includes(pathname)) return { kind: "page", status: 200 };
  if (pathname === "/sitemap.xml") return { kind: "sitemap" };
  if (/\.[a-z0-9]+$/i.test(pathname)) return { kind: "missing" };
  return { kind: "page", status: 404 };
}

// 元のリクエストを渡さないのは、条件付きリクエストのヘッダーで 304 が返ると本文を返せないため
async function fetchPageHtml(pathname: string, origin: string, assets: Fetcher): Promise<Response> {
  if (Object.hasOwn(PRERENDERED_PAGES, pathname)) {
    const file = PRERENDERED_PAGES[pathname as keyof typeof PRERENDERED_PAGES];
    const prerendered = await assets.fetch(new URL(`/${file}`, origin));
    if (prerendered.ok) return prerendered;
  }
  return assets.fetch(new URL("/index.html", origin));
}

export async function servePage(request: Request, assets: Fetcher): Promise<Response> {
  const url = new URL(request.url);
  const resolution = resolvePage(
    url.pathname,
    url.search,
    hasSessionCookie(request.headers.get("Cookie")),
  );
  switch (resolution.kind) {
    case "redirect": {
      const headers = new Headers({ Location: resolution.location });
      // キャッシュさせないのは、ログアウト後もトップが板へ飛ぶため
      if (resolution.status === 302) headers.set("Cache-Control", "no-store");
      return new Response(null, { status: resolution.status, headers });
    }
    case "sitemap":
      // リクエストの origin で書かないのは、検索エンジンに伝えるのは本番のページだから
      return new Response(buildSitemap(SITE_ORIGIN, INDEXED_PAGE_PATHS), {
        headers: {
          "Content-Type": "application/xml; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=3600",
        },
      });
    case "missing":
      return new Response("Not Found", { status: 404 });
    case "page": {
      const index = await fetchPageHtml(url.pathname, url.origin, assets);
      const headers = new Headers(index.headers);
      // 静的アセットの ETag を残さないのは、別の URL・ステータスで、本文も書き換えて返すことがあるため
      headers.delete("ETag");
      headers.delete("Content-Length");
      headers.delete("X-Robots-Tag");
      const head = resolution.status === 200 ? subPageHead(url.pathname) : undefined;
      const body = head ? applyPageHead(await index.text(), head) : index.body;
      if ((APP_PATHS as readonly string[]).includes(url.pathname)) {
        headers.set("X-Robots-Tag", "noindex");
      }
      if (url.pathname === "/") headers.append("Vary", "Cookie");
      return new Response(body, { status: resolution.status, headers });
    }
  }
}
