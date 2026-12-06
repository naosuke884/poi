/**
 * セクションの持ち出し (コピー / スクショ)。
 * - コピーは Markdown のテキストをそのままクリップボードへ。絞り込みのバーからは、出ているセクションをまとめて 1 つのテキストにする
 * - スクショは Markdown 表示の DOM の写しを PNG にする (modern-screenshot: DOM → SVG foreignObject → canvas)。
 *   画像は横にスクロールできないので、写しではコードを折り返し、広い表は上限まで画像を広げて収める。
 *   ページの背景色と余白を付け、端末の devicePixelRatio (最低 2) で描く。
 *   Inter (同梱 woff2) はライブラリが @font-face を埋め込む。日本語はシステムフォントなので画面と同じ見た目になる
 * - 画像はクリップボードに入れる (ClipboardItem。そのまま Slack / LINE などに貼れる)。
 *   対応していない環境 (Firefox の古い版など) や書き込みが拒否されたときはファイルとしてダウンロードする。
 *   Safari はユーザー操作から離れた (await 後の) clipboard.write を拒否するので、Blob の Promise を
 *   ClipboardItem に渡してクリック時点で書き込みを始める
 */

import { TRAILING_BLANK_LINES } from "./markdown/markdown-blank-lines";

export async function copySectionText(content: string): Promise<void> {
  await navigator.clipboard.writeText(content);
}

/**
 * 複数のセクションを、板の並びのまま 1 つのテキストにする。間は空行 1 つ。
 * 各セクションの頭と末尾の空行は落とす (板の上でカードの高さを揃えるために残した空行が、つなぎ目で何行も続かないように)。
 * 書いていない (空白だけの) セクションは入れない
 */
export function joinSectionsText(contents: readonly string[]): string {
  return contents
    .filter((c) => c.trim() !== "")
    .map((c) => c.replace(/^(?:[ \t]*\n)+/, "").trimEnd())
    .join("\n\n");
}

// 画像の余白 (px)
const PAD_Y = 16;
const PAD_X = 20;
// 表に合わせて広げる画像の幅 (余白を除く) の上限 (px)。チャットは画像を列の幅に縮めて見せ、文字は画像の幅に
// 反比例して小さくなる。PC のカードで撮った画像 (886px) の 3/4 の大きさ (本文 16px が 12px 相当) までに留める
const MAX_CAPTURE_WIDTH = 1200;
// canvas の面積の上限 (iOS Safari は 4096 x 4096 px を超える canvas を描けず、空白の画像になる)。
// 広い表を入れた長いセクションを 3 倍で描くと超えるので、超えるときは倍率を下げる
const MAX_CANVAS_PIXELS = 4096 * 4096;

export async function renderSectionImage(el: HTMLElement): Promise<Blob> {
  // スクショを撮るときだけ読み込む (初期バンドルに入れない)
  const { domToBlob } = await import("modern-screenshot");
  // 読み込みを待つ間にセクションが編集状態になると Markdown 表示は外れる (unmount)。外れた要素は
  // 大きさ 0 で描かれて空白の画像が「成功」として届いてしまうので、ここで失敗にする
  if (!el.isConnected) throw new Error("セクションが編集中になったので画像にできません");
  const background = getComputedStyle(document.body).backgroundColor;
  const copy = layOutForCapture(el);
  try {
    // 末尾の空行の空き (表示の高さを編集中に合わせるためだけのもの) は画像に入れない (下に何も無い帯ができる)
    const trailing = copy.querySelector<HTMLElement>(TRAILING_BLANK_LINES);
    const box = copy.getBoundingClientRect();
    const width = Math.ceil(box.width) + PAD_X * 2;
    const height =
      Math.ceil(box.height - (trailing?.getBoundingClientRect().height ?? 0)) + PAD_Y * 2;
    return await domToBlob(copy, {
      type: "image/png",
      scale: Math.min(
        Math.max(2, window.devicePixelRatio || 1),
        Math.sqrt(MAX_CANVAS_PIXELS / (width * height)),
      ),
      backgroundColor: background,
      style: { padding: `${PAD_Y}px ${PAD_X}px`, boxSizing: "border-box" },
      filter: (node) => node !== trailing,
      // 余白の分だけ広げる (指定しないと元の要素の大きさで切られて余白の分だけ右下が欠ける)
      width,
      height,
    });
  } finally {
    copy.remove();
  }
}

/**
 * 画像にする写しを、表示の隣 (文字の色などを同じく受け継ぐ位置) の画面の外に置き、画像向けに並べ直す。
 * 表示そのものを並べ直さないのは、撮り終わるまでの間カードの見た目が変わってしまうため。
 * 撮った後に写しの中で並べ直さないのは、modern-screenshot が各要素の幅と高さを px で写し取るため
 */
function layOutForCapture(el: HTMLElement): HTMLElement {
  // offsetWidth は整数に丸めるので、端数を切り捨てた幅だと画面では収まる行が画像で折り返すことがある
  const base = el.getBoundingClientRect().width;
  const max = Math.max(base, MAX_CAPTURE_WIDTH);
  const copy = el.cloneNode(true) as HTMLElement;
  copy.dataset.capture = "";
  copy.inert = true;
  Object.assign(copy.style, {
    // absolute だと、コードを折り返して表示より高くなった写しの分だけ、撮る間ページが縦に伸びる
    position: "fixed",
    top: "0",
    left: "-100000px",
    width: `${max}px`,
  });
  el.after(copy);
  // 表が折り返さずに収まる幅は、上限まで広げた中で測る。表示の幅のままの scrollWidth では、表は
  // 折り返せるところ (空白や記号) で折り返して縮んだ後なので、本来の幅より狭く出る
  const left = copy.getBoundingClientRect().left;
  const tables = [...copy.querySelectorAll("table")];
  const needed = tables.map((t) => {
    const r = t.getBoundingClientRect();
    return Math.ceil(r.left - left + Math.max(r.width, t.scrollWidth));
  });
  copy.style.width = `${Math.min(Math.max(base, ...needed), max)}px`;
  if (tables.some((t) => t.scrollWidth > t.clientWidth)) copy.dataset.captureWrapCells = "";
  return copy;
}

/** 画像をクリップボードへ。返り値は届け先 (clipboard / download) */
export async function deliverImage(blob: Promise<Blob>): Promise<"clipboard" | "download"> {
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return "clipboard";
    } catch (e) {
      // 拒否された / 未対応 (Promise を受け付けない古い実装など) → ダウンロードへ
      console.warn("clipboard.write failed; falling back to download", e);
    }
  }
  download(await blob, `poi-${fileStamp()}.png`);
  return "download";
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  // click の処理が始まる前に revoke すると失敗する (特に Safari) ので少し待つ
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ファイル名用 YYYYMMDD-HHMMSS (端末のタイムゾーン)
function fileStamp(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}` +
    `-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  );
}
