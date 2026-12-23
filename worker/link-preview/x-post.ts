// X (旧 Twitter) の投稿のプレビュー。投稿のページの HTML は、どの投稿でも題名が「X」だけで見分けられないので、
// oEmbed (投稿を埋め込むための API。認証なしで投稿者の名前と本文の HTML を返す) から題名を作る

import { clean, type LinkPreview } from "./parse-preview";

const X_HOST_RE = /^(?:(?:www|mobile)\.)?(?:x|twitter)\.com$/;
/** /<ユーザー>/status/<ID> と /i/status/<ID> (後ろに /photo/1 などが付いてもよい) */
const POST_PATH_RE = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,20})(?:\/|$)/;

const OEMBED_ENDPOINT = "https://publish.x.com/oembed";

/** url が X の投稿なら、その投稿の oEmbed を問い合わせる URL。投稿でなければ null */
export function xPostOembedUrl(url: URL): string | null {
  if (!X_HOST_RE.test(url.hostname.toLowerCase().replace(/\.+$/, ""))) return null;
  const match = POST_PATH_RE.exec(url.pathname);
  if (!match) return null;
  const [, user, id] = match;
  // クエリや /photo/1 は落とす (投稿を決めるのはユーザーと ID だけ)
  const post = `https://x.com/${user}/status/${id}`;
  const query = new URLSearchParams({ url: post, omit_script: "1", dnt: "true" });
  return `${OEMBED_ENDPOINT}?${query.toString()}`;
}

/**
 * oEmbed の応答から題名 (「投稿者の名前: 本文の冒頭」、本文が無ければ名前だけ) を作る。名前が無ければ null。
 * 本文は html の最初の <p> の中身 (その後ろは「— 名前 (@ユーザー) 日付」の署名)。
 * 画像や動画の投稿で本文の末尾に付く pic.x.com / pic.twitter.com のリンクは、本文ではないので落とす
 */
export function parseXOembed(body: unknown): LinkPreview | null {
  if (typeof body !== "object" || body === null) return null;
  const { author_name: author, html } = body as Record<string, unknown>;
  if (typeof author !== "string") return null;
  // clean は文字参照を戻すので、ただの文字列の名前は & を書き換えてから渡す (名前の「&lt;」を「<」にしない)
  const name = author.replaceAll("&", "&amp;");
  if (clean(name) === "") return null;
  const text = typeof html === "string" ? postText(html) : "";
  return { title: clean(clean(text) === "" ? name : `${name}: ${text}`), siteName: "X" };
}

/** 埋め込み用の HTML から、本文の文字 (タグを除き、改行は空白にしたもの。文字参照は残す) を取り出す */
function postText(html: string): string {
  const paragraph = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1] ?? "";
  return paragraph
    .replace(/<a\b[^>]*>\s*(?:https?:\/\/)?pic\.(?:x|twitter)\.com\/[^<]*<\/a>/gi, "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "");
}
