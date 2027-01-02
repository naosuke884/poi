// 投稿のページの HTML から題名を取らないのは、どの投稿でも題名が「X」だけで見分けられないため

import { clean, type LinkPreview } from "./parse-preview";

const X_HOST_RE = /^(?:(?:www|mobile)\.)?(?:x|twitter)\.com$/;
const POST_PATH_RE = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,20})(?:\/|$)/;

const OEMBED_ENDPOINT = "https://publish.x.com/oembed";

export function xPostOembedUrl(url: URL): string | null {
  if (!X_HOST_RE.test(url.hostname.toLowerCase().replace(/\.+$/, ""))) return null;
  const match = POST_PATH_RE.exec(url.pathname);
  if (!match) return null;
  const [, user, id] = match;
  const post = `https://x.com/${user}/status/${id}`;
  const query = new URLSearchParams({ url: post, omit_script: "1", dnt: "true" });
  return `${OEMBED_ENDPOINT}?${query.toString()}`;
}

export function parseXOembed(body: unknown): LinkPreview | null {
  if (typeof body !== "object" || body === null) return null;
  const { author_name: author, html } = body as Record<string, unknown>;
  if (typeof author !== "string") return null;
  // 名前をそのまま clean に渡さないのは、clean が文字参照を戻して、名前の「&lt;」を「<」にするため
  const name = author.replaceAll("&", "&amp;");
  if (clean(name) === "") return null;
  const text = typeof html === "string" ? postText(html) : "";
  return { title: clean(clean(text) === "" ? name : `${name}: ${text}`), siteName: "X" };
}

function postText(html: string): string {
  const paragraph = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1] ?? "";
  return paragraph
    .replace(/<a\b[^>]*>\s*(?:https?:\/\/)?pic\.(?:x|twitter)\.com\/[^<]*<\/a>/gi, "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "");
}
