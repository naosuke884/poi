import { describe, expect, it } from "vite-plus/test";

import { TITLE_MAX_LENGTH } from "./parse-preview";
import { parseXOembed, xPostOembedUrl } from "./x-post";

const postOf = (oembed: string | null) =>
  oembed === null ? null : new URL(oembed).searchParams.get("url");

describe("xPostOembedUrl", () => {
  it("x.com と twitter.com の投稿 (www. と mobile. も) を、その投稿の oEmbed の問い合わせにする", () => {
    for (const host of ["x.com", "twitter.com", "www.x.com", "mobile.twitter.com", "X.com"]) {
      const oembed = xPostOembedUrl(new URL(`https://${host}/alice/status/123`));
      expect(oembed?.startsWith("https://publish.x.com/oembed?")).toBe(true);
      expect(postOf(oembed)).toBe("https://x.com/alice/status/123");
    }
  });

  it("クエリや /photo/1 の付いた URL、/i/status/<ID> の形でも、投稿だけを問い合わせる", () => {
    expect(postOf(xPostOembedUrl(new URL("https://x.com/alice/status/123?s=20&t=abc")))).toBe(
      "https://x.com/alice/status/123",
    );
    expect(postOf(xPostOembedUrl(new URL("https://x.com/alice/status/123/photo/1")))).toBe(
      "https://x.com/alice/status/123",
    );
    expect(postOf(xPostOembedUrl(new URL("https://x.com/i/status/123")))).toBe(
      "https://x.com/i/status/123",
    );
  });

  it("投稿でない X のページやほかのサイトは null", () => {
    for (const url of [
      "https://x.com/alice",
      "https://x.com/home",
      "https://x.com/alice/status/",
      "https://x.com/alice/statusx/123",
      "https://notx.com/alice/status/123",
      "https://x.com.example/alice/status/123",
      "https://example.com/alice/status/123",
    ]) {
      expect(xPostOembedUrl(new URL(url))).toBeNull();
    }
  });
});

describe("parseXOembed", () => {
  const html = (p: string) =>
    `<blockquote class="twitter-tweet"><p lang="ja" dir="ltr">${p}</p>&mdash; 山田 (@yamada) <a href="https://twitter.com/yamada/status/1?ref_src=twsrc%5Etfw">January 1, 2026</a></blockquote>\n`;

  it("投稿者の名前と本文を題名にし、改行は空白に、リンクは文字だけにする", () => {
    expect(
      parseXOembed({
        author_name: "山田",
        html: html(
          'おはよう &amp; こんにちは<br><br>次の行 <a href="https://twitter.com/hashtag/poi">#poi</a>',
        ),
      }),
    ).toEqual({ title: "山田: おはよう & こんにちは 次の行 #poi", siteName: "X" });
  });

  it("本文の無い投稿 (画像だけ) は、投稿者の名前だけにする", () => {
    expect(
      parseXOembed({
        author_name: "山田",
        html: html('<a href="https://t.co/abc">pic.twitter.com/abc</a>'),
      }),
    ).toEqual({ title: "山田", siteName: "X" });
    expect(
      parseXOembed({
        author_name: "山田",
        html: html('写真 <a href="https://t.co/x">pic.x.com/x</a>'),
      }),
    ).toEqual({ title: "山田: 写真", siteName: "X" });
  });

  it("長い本文は今の題名の上限で切る", () => {
    const { title } = parseXOembed({ author_name: "山田", html: html("あ".repeat(500)) })!;
    expect(title).toHaveLength(TITLE_MAX_LENGTH);
    expect(title.startsWith("山田: あ")).toBe(true);
    expect(title.endsWith("…")).toBe(true);
  });

  it("名前の中の文字参照のような文字は、そのまま見せる", () => {
    expect(parseXOembed({ author_name: "A &lt; B", html: html("本文") })!.title).toBe(
      "A &lt; B: 本文",
    );
  });

  it("投稿者の名前が無い・空の応答は null", () => {
    expect(parseXOembed({ html: html("本文") })).toBeNull();
    expect(parseXOembed({ author_name: "  ", html: html("本文") })).toBeNull();
    expect(parseXOembed({ error: "Not found" })).toBeNull();
    expect(parseXOembed(null)).toBeNull();
    expect(parseXOembed("X")).toBeNull();
  });
});
