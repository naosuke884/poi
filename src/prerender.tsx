import { PRERENDERED_PAGES } from "@shared/site";
import { createRequestEvent, renderToStream } from "@solidjs/web";
import { provideRequestEvent } from "@solidjs/web/storage";

import { App, Router } from "./router";

export type PrerenderedPage = {
  file: string;
  markup: string;
  source: string;
};

export async function renderPages(): Promise<PrerenderedPage[]> {
  const pages: PrerenderedPage[] = [];
  for (const [pathname, file] of Object.entries(PRERENDERED_PAGES)) {
    const event = createRequestEvent(new Request(new URL(pathname, "https://poi.invalid")));
    // renderToString にしないのは、遅延読み込みのページ (lazy) が読み終わるのを待たずに投げるため。
    // ハイドレーション用のインラインスクリプトを出さないのは、CSP の script-src 'self' に引っかかるため。
    // onError を省かないのは、描画が投げても HTML は返ってきて、エラーの表示がそのままページの初期 HTML になるため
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
