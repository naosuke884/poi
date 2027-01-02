import { revalidate } from "@solidjs/router";
import { Show } from "solid-js";

import { Alert } from "@/components/Alert";

import { useOnBackOnline, useOnline } from "../-lib/use-online";

import classes from "./OfflineBanner.module.css";

/**
 * role="status" の入れ物を Alert と一緒に出し入れしないのは、中身と同時に挿入されたライブリージョンは
 * 読み上げられないことが多いため (#126)。割り込む alert にしないのは、オフラインは急ぎの知らせではないため。
 * Alert の既定の role="alert" のままにしないのは、入れ物と二重になるため
 */
export function OfflineBanner() {
  const online = useOnline();
  useOnBackOnline(() => revalidate());

  return (
    <div role="status">
      <Show when={!online()}>
        <Alert tone="attention" title="オフラインです" role="note" class={classes.alert}>
          表示しているのは前回取得した内容です。編集はオンラインに戻ってから保存されます。
        </Alert>
      </Show>
    </div>
  );
}
