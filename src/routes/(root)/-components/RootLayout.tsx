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

export function RootLayout(props: { children?: JSX.Element }) {
  useFocusOnNavigate();
  return (
    <HeaderSlotProvider>
      <SkipLink />
      <AppHeader />
      <main id="main" tabindex={-1} class={classes.main}>
        <div class={classes.page}>
          <OfflineBanner />
          <Errored
            fallback={(error, reset) => <RouteErrorFallback error={error()} reset={reset} />}
          >
            {/* 読み込み中の表示を置かないのは、移るときはルーターが次のページのチャンクとデータが揃うまで
                前のページを出したままにし、出番は最初の表示で一瞬ちらつくことしかないため */}
            <Loading>{props.children}</Loading>
          </Errored>
        </div>
      </main>
      <PwaUpdateBanner />
    </HeaderSlotProvider>
  );
}
