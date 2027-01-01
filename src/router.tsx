import "./fonts.css";
import "./tokens.css";
import "./global.css";
import { createRouter, intentPreload, useNavigate } from "@solidjs/router";
import { lazy } from "solid-js";

import { NotFound } from "./routes/(root)/-components/NotFound";
import { RootLayout } from "./routes/(root)/-components/RootLayout";
import { boardQuery } from "./routes/board/-lib/data/board-query";

// アプリの木 (ルーター)。ブラウザ (main.tsx) と、ビルド時にランディングなどを HTML にする
// プリレンダー (prerender.tsx。issue #157) の両方が使うので、ブラウザでしか動かない処理はここに置かない。
// ルートの表は手で書く: @solidjs/router のファイルからルートを作る仕組み (@solidjs/router/fs) は、
// -components / (group) のようなディレクトリの決まりが文書に無いため使わない

declare module "@solidjs/router" {
  interface RouteInfo {
    /** ルートのソースのディレクトリかファイル名の語幹。プリレンダーがページの CSS を探すのに使う */
    source?: string;
    /** ページのコードを先に読む。プリレンダーした HTML を置き換える前に済ませ、空の画面を挟まない (main.tsx) */
    preload?: () => Promise<unknown>;
  }
}

const LandingPage = lazy(() => import("./routes/(landing)/index"));
const GuidePage = lazy(() => import("./routes/(docs)/docs/guide"));

/** 同じアプリの中で別のパスへ置き換える (Worker が先に 301 で返すので、Service Worker の index.html から来たときだけ使われる) */
function Redirect(props: { to: string }) {
  // oxlint-disable-next-line solid/reactivity -- 開いた時点で一度だけ移る。to が後から変わることは無い
  useNavigate()(props.to, { replace: true });
  return null;
}

export const Router = createRouter({
  routes: [
    {
      path: "/",
      component: LandingPage,
      info: { source: "src/routes/(landing)/", preload: () => LandingPage.preload() },
    },
    {
      path: "/board",
      component: lazy(() => import("./routes/board/index")),
      // 板のデータはページのチャンクの読み込みと並行して取り始める (issue #110)。そのため boardQuery は
      // ページのチャンクではなくこのファイル (最初に読むチャンク) から読む
      preload: () => void boardQuery(),
    },
    {
      path: "/docs/guide",
      component: GuidePage,
      info: { source: "src/routes/(docs)/docs/guide", preload: () => GuidePage.preload() },
    },
    // MCP クライアントの接続の前のログインと、接続の同意 (shared/mcp.ts の OAUTH_LOGIN_PATH / OAUTH_CONSENT_PATH)
    { path: "/oauth/login", component: lazy(() => import("./routes/oauth/login/index")) },
    { path: "/oauth/consent", component: lazy(() => import("./routes/oauth/consent/index")) },
    { path: "/terms", component: lazy(() => import("./routes/(docs)/terms")) },
    { path: "/privacy", component: lazy(() => import("./routes/(docs)/privacy")) },
    { path: "/login", component: () => <Redirect to="/" /> },
    { path: "/guide", component: () => <Redirect to="/docs/guide" /> },
    { path: "/faq", component: () => <Redirect to="/docs/guide#faq" /> },
    { path: "*404", component: NotFound },
  ],
  // ホバー・フォーカスではページのコードだけ先に読む。板のデータはクリックしてから取る
  // (data も先に取ると、離れてから 5 秒以内に開き直したときに古い板を見せうる)
  preloadLinks: intentPreload({ data: false }),
});

/** ルーターを含むアプリ全体。ブラウザ (main.tsx) とビルド時のプリレンダー (prerender.tsx) の両方が使う */
export const App = () => <Router>{(props) => <RootLayout>{props.children}</RootLayout>}</Router>;
