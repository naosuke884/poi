import { MEMO_TTL_DAYS } from "./constants";
import { OAUTH_CONSENT_PATH, OAUTH_LOGIN_PATH } from "./mcp";

export const SITE_NAME = "poi";
export const SITE_ORIGIN = "https://poinote.app";

// 「poi」だけにしないのは、何のサービスか伝わらないため。
// 「N 日で消えるメモ帳」にしないのは、処理したメモは自分で消す使い方と合わないため (HAY-233)
export const TOP_TITLE = `${SITE_NAME} - 溜まらないメモ帳`;

// トップのように一言添えないのは、使っている本人には説明は要らず、noindex で検索結果にも出ないため
// (短いほどタブで見つけやすい)
export const BOARD_TITLE = SITE_NAME;

export const TOP_DESCRIPTION = `後で片付けるつもりのメモを、とりあえず置いておく場所です。片付けたメモは簡単に消せて、消し忘れたメモも ${MEMO_TTL_DAYS} 日で自動で消えます。Markdown とタグに対応し、スマホのホーム画面に追加しても使えます。`;

export const pageTitle = (name?: string) => (name ? `${name} | ${SITE_NAME}` : TOP_TITLE);

export const SUB_PAGES = {
  "/docs/guide": {
    name: "使い方とよくある質問",
    description: `${SITE_NAME} (溜まらないメモ帳) の使い方とよくある質問です。メモの書き方、メモが消えるしくみ、タグでの絞り込みを説明し、消えたメモは戻せるか、無料か、スマホで使えるかなどに答えます。`,
  },
  "/terms": {
    name: "利用規約",
    description: `${SITE_NAME} (溜まらないメモ帳) の利用規約です。`,
  },
  "/privacy": {
    name: "プライバシーポリシー",
    description: `${SITE_NAME} (溜まらないメモ帳) が取得する情報と、その使い方・保存・削除についての説明です。`,
  },
} as const satisfies Record<string, { name: string; description: string }>;

// 検索結果に出さない (sitemap に載せず noindex にする) のは、出しても未ログインの人はランディングへ戻されるだけのため
// (issue #156)。MCP クライアントの接続の画面 (ログインと同意) も、クライアントから送られて来るだけなので同じ扱い
export const APP_PATHS = ["/board", OAUTH_LOGIN_PATH, OAUTH_CONSENT_PATH] as const;

export const INDEXED_PAGE_PATHS = [
  "/",
  ...(Object.keys(SUB_PAGES) as (keyof typeof SUB_PAGES)[]),
] as const;

// 利用規約・プライバシーポリシーを入れないのは、検索の入口にならず、precache する HTML を増やすだけのため
export const PRERENDERED_PAGES = {
  "/": "landing.html",
  "/docs/guide": "docs/guide.html",
} as const satisfies Partial<Record<(typeof INDEXED_PAGE_PATHS)[number], string>>;

export const PAGE_PATHS = [...INDEXED_PAGE_PATHS, ...APP_PATHS];
