import "./fonts.css";
import "./tokens.css";
import "./global.css";
import { createRouter, intentPreload, useNavigate } from "@solidjs/router";
import { lazy } from "solid-js";

import { NotFound } from "./routes/(root)/-components/NotFound";
import { RootLayout } from "./routes/(root)/-components/RootLayout";
import { boardQuery } from "./routes/board/-lib/data/board-query";

// ブラウザでしか動かない処理をここに置かないのは、ビルド時のプリレンダー (prerender.tsx。issue #157) も使うため。
// ルートの表を @solidjs/router/fs で作らないのは、-components / (group) のようなディレクトリの決まりが文書に無いため

declare module "@solidjs/router" {
  interface RouteInfo {
    source?: string;
    preload?: () => Promise<unknown>;
  }
}

const LandingPage = lazy(() => import("./routes/(landing)/index"));
const GuidePage = lazy(() => import("./routes/(docs)/docs/guide"));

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
      // boardQuery をページのチャンクから読まないのは、板のデータをチャンクの読み込みと並行して取り始めるため (issue #110)
      preload: () => void boardQuery(),
    },
    {
      path: "/docs/guide",
      component: GuidePage,
      info: { source: "src/routes/(docs)/docs/guide", preload: () => GuidePage.preload() },
    },
    { path: "/oauth/login", component: lazy(() => import("./routes/oauth/login/index")) },
    { path: "/oauth/consent", component: lazy(() => import("./routes/oauth/consent/index")) },
    { path: "/terms", component: lazy(() => import("./routes/(docs)/terms")) },
    { path: "/privacy", component: lazy(() => import("./routes/(docs)/privacy")) },
    { path: "/login", component: () => <Redirect to="/" /> },
    { path: "/guide", component: () => <Redirect to="/docs/guide" /> },
    { path: "/faq", component: () => <Redirect to="/docs/guide#faq" /> },
    { path: "*404", component: NotFound },
  ],
  // data も先に取らないのは、離れてから 5 秒以内に開き直したときに古い板を見せうるため
  preloadLinks: intentPreload({ data: false }),
});

export const App = () => <Router>{(props) => <RootLayout>{props.children}</RootLayout>}</Router>;
