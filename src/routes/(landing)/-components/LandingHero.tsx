import { MEMO_TTL_DAYS } from "@shared/constants";
import { Show } from "solid-js";

import { useInAppBrowser } from "@/lib/use-in-app-browser";

import { OpenInBrowserNotice } from "./OpenInBrowserNotice";

import classes from "./Landing.module.css";

export function LandingHero() {
  const inAppBrowser = useInAppBrowser();
  return (
    <div class={classes.hero}>
      <h1 class={classes.heroTitle} tabindex={-1}>
        溜まらないメモ帳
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
