import { MEMO_TTL_DAYS } from "@shared/constants";
import { Show } from "solid-js";

import { useInAppBrowser } from "@/lib/use-in-app-browser";

import { OpenInBrowserNotice } from "./OpenInBrowserNotice";

import classes from "./Landing.module.css";

/** 見出し。ログインのボタンはヘッダーにある (アプリ内ブラウザでは、代わりに開き直す案内をここに出す) */
export function LandingHero() {
  const inAppBrowser = useInAppBrowser();
  return (
    <div class={classes.hero}>
      {/* ページを移ったときのフォーカス先 (#121。枠を出さないのは heroTitle で) */}
      <h1 class={classes.heroTitle} tabindex={-1}>
        メモの一時置き場
      </h1>
      <p class={classes.lead}>
        後で片付けるつもりのメモを、とりあえず置いておくアプリです。片付けたメモは簡単に消せて、消し忘れたメモも{" "}
        {MEMO_TTL_DAYS} 日で自動で消えます。
      </p>
      <Show when={inAppBrowser}>
        <OpenInBrowserNotice />
      </Show>
    </div>
  );
}
