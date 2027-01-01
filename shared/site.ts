import { MEMO_TTL_DAYS } from "./constants";
import { OAUTH_CONSENT_PATH, OAUTH_LOGIN_PATH } from "./mcp";

// サイトの名前と、検索結果・リンクのカードに出す文言。index.html の <title> / description / og:* と、
// ページを移ったときの document.title (src/lib/use-document-title.ts) で同じ文字列を使う
// (index.html は静的なので同じ文言を直書きしている。食い違いは worker/index.test.ts で検査する)
export const SITE_NAME = "poi";
export const SITE_ORIGIN = "https://poinote.app";

/**
 * トップ (ランディング) のタイトル。「poi」だけでは何のサービスか伝わらないので一言添える。
 * 「N 日で消えるメモ帳」にしないのは、処理したメモは自分で消す使い方と合わないため (HAY-233)
 */
export const TOP_TITLE = `${SITE_NAME} - メモの一時置き場`;

/**
 * 板のタイトル。使っている本人には説明は要らず、noindex で検索結果にも出ないので、トップのように一言添えず
 * 短くしてタブで見つけやすくする
 */
export const BOARD_TITLE = SITE_NAME;

/** トップの説明文 (meta description / og:description) */
export const TOP_DESCRIPTION = `後で片付けるつもりのメモを、とりあえず置いておく場所です。片付けたメモは簡単に消せて、消し忘れたメモも ${MEMO_TTL_DAYS} 日で自動で消えます。Markdown とタグに対応し、スマホのホーム画面に追加しても使えます。`;

/** 「利用規約 | poi」の形の文書のタイトル。ページ名が無ければトップのタイトル */
export const pageTitle = (name?: string) => (name ? `${name} | ${SITE_NAME}` : TOP_TITLE);

/**
 * トップ以外の公開ページの名前と説明文。名前は文書のタイトルと見出しに使う。
 * Worker は初期 HTML の <title> などをこれで書き換える (JS を実行しないクローラーにも区別できるように。issue #144)
 */
export const SUB_PAGES = {
  "/docs/guide": {
    name: "使い方とよくある質問",
    description: `${SITE_NAME} (メモの一時置き場) の使い方とよくある質問です。メモの書き方、メモが消えるしくみ、タグでの絞り込みを説明し、消えたメモは戻せるか、無料か、スマホで使えるかなどに答えます。`,
  },
  "/terms": {
    name: "利用規約",
    description: `${SITE_NAME} (メモの一時置き場) の利用規約です。`,
  },
  "/privacy": {
    name: "プライバシーポリシー",
    description: `${SITE_NAME} (メモの一時置き場) が取得する情報と、その使い方・保存・削除についての説明です。`,
  },
} as const satisfies Record<string, { name: string; description: string }>;

/**
 * ログインして使う画面のパス。検索結果に出しても未ログインの人はランディングへ戻されるだけなので、
 * sitemap に載せず noindex にする (issue #156)。MCP クライアントの接続の画面 (ログインと同意) も、クライアントから送られて来るだけなので同じ扱い
 */
export const APP_PATHS = ["/board", OAUTH_LOGIN_PATH, OAUTH_CONSENT_PATH] as const;

/** 検索エンジンに知らせるページのパス (sitemap.xml に載せる) */
export const INDEXED_PAGE_PATHS = [
  "/",
  ...(Object.keys(SUB_PAGES) as (keyof typeof SUB_PAGES)[]),
] as const;

/**
 * ビルド時に本文まで描いておくページと、その HTML のファイル名 (issue #157)。JS を実行しないクローラーや
 * リンクのプレビューにも本文を見せるため。vite-plugins/prerender-pages.ts が作り、Worker が初期 HTML として返す。
 * 利用規約・プライバシーポリシーは入れない: 検索の入口にならず、precache する HTML を増やすだけ
 */
export const PRERENDERED_PAGES = {
  "/": "landing.html",
  "/docs/guide": "docs/guide.html",
} as const satisfies Partial<Record<(typeof INDEXED_PAGE_PATHS)[number], string>>;

/**
 * ページのパス (src/routes のルートと同じ)。Worker はこれ以外のパスを 404 で返す
 * (ルートを足したらここにも足す。worker/site/pages.test.ts が src/router.tsx と突き合わせる)
 */
export const PAGE_PATHS = [...INDEXED_PAGE_PATHS, ...APP_PATHS];
