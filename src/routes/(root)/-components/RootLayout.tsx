import type { JSX } from "@solidjs/web";
import { Errored, Loading } from "solid-js";

import { HeaderSlotProvider } from "@/components/HeaderSlot";

import { useFocusOnNavigate } from "../-lib/use-focus-on-navigate";
import { AppHeader } from "./header/AppHeader";
import { OfflineBanner } from "./OfflineBanner";
import { PwaUpdateBanner } from "./PwaUpdateBanner";
import { RouteErrorFallback } from "./RouteErrorFallback";
import { SkipLink } from "./SkipLink";

import classes from "./RootLayout.module.css";

/** どのページにも共通の外枠 (ヘッダーと本文の列)。ページは children として本文の列に入る */
export function RootLayout(props: { children?: JSX.Element }) {
  // ページを移ったら新しいページの h1 へフォーカスを移す (読み上げで遷移が分かるように)
  useFocusOnNavigate();
  return (
    // ページがヘッダーに自分用の操作を出せるようにする (HeaderSlot)
    <HeaderSlotProvider>
      <SkipLink />
      <AppHeader />
      <main id="main" tabindex={-1} class={classes.main}>
        <div class={classes.page}>
          <OfflineBanner />
          {/* ページのデータの読み込みの失敗 (オフラインでキャッシュも無い場合など) の共通表示 */}
          <Errored
            fallback={(error, reset) => <RouteErrorFallback error={error()} reset={reset} />}
          >
            {/* 読み込み中の表示は置かない: 移るときはルーターが次のページのチャンクとデータが揃うまで
                前のページを出したままにするので、出番は最初の表示で一瞬ちらつくことしかない */}
            <Loading>{props.children}</Loading>
          </Errored>
        </div>
      </main>
      <PwaUpdateBanner />
    </HeaderSlotProvider>
  );
}
