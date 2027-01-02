import { createSignal } from "solid-js";

import { Button } from "@/components/Button";

import classes from "./Landing.module.css";
import typography from "@/components/typography.module.css";

// Safari / Chrome を直接開かず URL のコピーにとどめるのは、開く方法が OS やアプリごとに違って確実ではないため
export function OpenInBrowserNotice() {
  const [copyResult, setCopyResult] = createSignal("");
  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(`${location.origin}/`);
      setCopyResult("URL をコピーしました。Safari や Chrome に貼り付けて開いてください");
    } catch {
      setCopyResult("コピーできませんでした。画面のメニューから「ブラウザで開く」を選んでください");
    }
  };
  return (
    <div class={classes.notice}>
      <p class={[classes.text, classes.inAppNote]}>
        アプリ内のブラウザでは Google でログインできません。Safari や Chrome
        などのブラウザで開いてください。
      </p>
      <Button size="md" class={classes.copyButton} onClick={() => void copyUrl()}>
        URL をコピー
      </Button>
      {/* 空のときも消さないのは、消すと結果が読み上げられないため */}
      <p class={[typography.sm, classes.text]} role="status">
        {copyResult()}
      </p>
    </div>
  );
}
