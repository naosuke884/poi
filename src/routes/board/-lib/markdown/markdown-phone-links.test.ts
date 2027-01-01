import { describe, expect, it } from "vite-plus/test";

import { linkPhoneNumbers } from "./markdown-phone-links";
import { markdownHtml } from "./markdown-test";

const render = (source: string) => markdownHtml(source, [linkPhoneNumbers]);

/** 電話番号のリンクの [表示の文字, href] */
const phoneLinks = (source: string) =>
  [...render(source).matchAll(/<a href="(tel:[^"]*)">(.*?)<\/a>/g)].map((m) => [m[2], m[1]]);

describe("linkPhoneNumbers (電話番号を tel: のリンクにする)", () => {
  it("表示の文字は書いたままで、href には数字と先頭の + だけを入れる", () => {
    expect(render("電話 090-1234-5678 まで")).toBe(
      '<p>電話 <a href="tel:09012345678">090-1234-5678</a> まで</p>',
    );
  });

  it("0 から始まる 10〜11 桁の番号と、+81 から始まる番号をリンクにする", () => {
    expect(phoneLinks("0800-123-4567")).toEqual([["0800-123-4567", "tel:08001234567"]]);
    expect(phoneLinks("050-1234-5678")).toEqual([["050-1234-5678", "tel:05012345678"]]);
    expect(phoneLinks("03-1234-5678")).toEqual([["03-1234-5678", "tel:0312345678"]]);
    expect(phoneLinks("0120-123-456")).toEqual([["0120-123-456", "tel:0120123456"]]);
    expect(phoneLinks("09012345678")).toEqual([["09012345678", "tel:09012345678"]]);
    expect(phoneLinks("+81 90-1234-5678")).toEqual([["+81 90-1234-5678", "tel:+819012345678"]]);
    expect(phoneLinks("+81-3-1234-5678")).toEqual([["+81-3-1234-5678", "tel:+81312345678"]]);
  });

  it("日本語や記号に挟まれていてもリンクにする", () => {
    expect(phoneLinks("電話:090-1234-5678。")).toEqual([["090-1234-5678", "tel:09012345678"]]);
    expect(phoneLinks("(03-1234-5678)")).toEqual([["03-1234-5678", "tel:0312345678"]]);
  });

  it("日付・郵便番号・金額・時刻はリンクにしない", () => {
    expect(phoneLinks("2026-01-01 と 2026-10-1234 と 0000-00-00")).toEqual([]);
    expect(phoneLinks("〒060-0001")).toEqual([]);
    expect(phoneLinks("1,000,000,000 円と 0.0123456789")).toEqual([]);
    expect(phoneLinks("09:00-12:00")).toEqual([]);
  });

  it("桁の数が合わないものと、前後に数字が続くものはリンクにしない", () => {
    expect(phoneLinks("012345678 と 012345678901")).toEqual([]);
    expect(phoneLinks("1-090-1234-5678 と 090-1234-5678-9")).toEqual([]);
    expect(phoneLinks("A09012345678 と 09012345678b")).toEqual([]);
    expect(phoneLinks("+81 90-1234-56 と +81 90-1234-56789")).toEqual([]);
    expect(phoneLinks("0012345678 と ABC-0123456789 と #0312345678")).toEqual([]);
  });

  it("内線の付いた番号は、桁の数が番号の頭に合わないのでリンクにしない", () => {
    expect(phoneLinks("代表 03-1234-5678-2")).toEqual([]);
    expect(phoneLinks("0120-123-456-7")).toEqual([]);
    expect(phoneLinks("03-1234-56789 と 090-1234-567")).toEqual([]);
  });

  it("括弧で区切った番号と全角の数字はリンクにしない", () => {
    expect(phoneLinks("03(1234)5678")).toEqual([]);
    expect(phoneLinks("０９０－１２３４－５６７８")).toEqual([]);
  });

  it("URL とコードの中の数字はリンクにしない", () => {
    expect(phoneLinks("https://example.com/09012345678")).toEqual([]);
    expect(phoneLinks("`090-1234-5678`")).toEqual([]);
    expect(phoneLinks("```\n090-1234-5678\n```")).toEqual([]);
  });

  it("すでにリンクになっている文字の中は変えない", () => {
    expect(render("[090-1234-5678](https://example.com)")).toBe(
      '<p><a href="https://example.com">090-1234-5678</a></p>',
    );
  });

  it("強調・箇条書き・表の中の番号もリンクにする", () => {
    expect(phoneLinks("**090-1234-5678**")).toEqual([["090-1234-5678", "tel:09012345678"]]);
    expect(phoneLinks("- 店 03-1234-5678\n- 携帯 09012345678")).toEqual([
      ["03-1234-5678", "tel:0312345678"],
      ["09012345678", "tel:09012345678"],
    ]);
    expect(phoneLinks("| 店 | 番号 |\n| - | - |\n| A | 0120-123-456 |")).toEqual([
      ["0120-123-456", "tel:0120123456"],
    ]);
  });
});
