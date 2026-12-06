import { PRERENDERED_PAGES } from "@shared/site";
import { createRequestEvent, renderToStream } from "@solidjs/web";
import { provideRequestEvent } from "@solidjs/web/storage";

import { App, Router } from "./router";

export type PrerenderedPage = {
  /** dist/client に出すファイル名 */
  file: string;
  /** #root に入れる HTML */
  markup: string;
  /** 描いたルートのソースのディレクトリかファイル名の語幹 ("src/routes/(docs)/docs/guide" の形)。そのルートのチャンクの CSS を探すのに使う */
  source: string;
};

/**
 * ビルド時に Node で呼び、ランディングや使い方などのページを HTML にする (vite-plugins/prerender-pages.ts。issue #157)。
 * 未ログインで初めて開いた人と同じ描画 (ヘッダーのユーザーメニューはセッション確認中の表示) になる。
 * ブラウザでは main.tsx が同じものを描いて置き換える
 */
export async function renderPages(): Promise<PrerenderedPage[]> {
  const pages: PrerenderedPage[] = [];
  for (const [pathname, file] of Object.entries(PRERENDERED_PAGES)) {
    // サーバーではルーターは履歴ではなく、リクエストの URL を今のパスとして描く
    const event = createRequestEvent(new Request(new URL(pathname, "https://poi.invalid")));
    // renderToString は使わない: 遅延読み込みのページ (lazy) が読み終わるのを待たずに投げる。
    // await した renderToStream は、すべての読み込みが済んでから HTML 全体を返す。
    // noScripts: ハイドレーション用のインラインスクリプトを出さない (CSP の script-src 'self' に引っかかる)。
    // manifest: サーバーで lazy を描くのに要る。CSS は prerender-pages.ts がチャンクをたどって集めるので空にする
    // onError: 描画中に投げたもの (Errored のエラー表示に替わったものを含む)。投げても HTML は返ってくるので、
    // 聞かずにいるとエラーの表示がそのままページの初期 HTML になる
    const errors: unknown[] = [];
    const markup = await provideRequestEvent(event, () =>
      renderToStream(() => <App />, {
        noScripts: true,
        manifest: {},
        onError: (error) => errors.push(error),
      }),
    );
    if (errors.length > 0) {
      throw new Error(`${pathname} の描画が失敗した`, { cause: errors[0] });
    }
    if (event.response.status !== undefined) {
      throw new Error(`${pathname} の描画が転送した (${event.response.status})`);
    }
    const source = Router.match(pathname).at(-1)?.info?.source;
    if (source === undefined) throw new Error(`${pathname} のルートに info.source が無い`);
    pages.push({ file, markup: String(markup), source });
  }
  return pages;
}
