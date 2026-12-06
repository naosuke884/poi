import { revalidate } from "@solidjs/router";
import { Show } from "solid-js";

import { Alert } from "@/components/Alert";

import { useOnBackOnline, useOnline } from "../-lib/use-online";

import classes from "./OfflineBanner.module.css";

/**
 * navigator.onLine が false の間、ヘッダー下に「オフラインです」バナーを出す。
 * オフライン → オンラインに戻ったら revalidate() で表示中のページのデータを取り直し、
 * キャッシュから表示していた板を最新のデータで置き換える (キャッシュもその時点で上書きされる)。
 * 未保存分の再送は Board 側が online イベントで行う。
 *
 * ライブリージョンは中身と同時に挿入されると読み上げられないことが多いので、role="status" の入れ物は
 * 常にマウントしておき、中の Alert だけを出し入れする (#126)。オフラインは急ぎの知らせではないので
 * 割り込む alert にはしない。Alert の既定の role="alert" は入れ物と二重になるので、名前付きの note にする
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
