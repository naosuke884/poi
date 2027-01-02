import { Show } from "solid-js";
import { useRegisterSW } from "virtual:pwa-register/solid";

import { BottomLeftNotice } from "@/components/BottomLeftNotice";
import { Button } from "@/components/Button";

import classes from "./PwaUpdateBanner.module.css";

/**
 * vite.config.ts の registerType を autoUpdate にしないのは、新 SW が即時有効化されて旧キャッシュが消え、
 * 開きっぱなしの旧ページが遅延読み込みするチャンクを失って壊れうるため
 */
export function PwaUpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError: (error) => console.error("[pwa] service worker registration failed", error),
  });

  return (
    <Show when={needRefresh()}>
      {/* 左下角に出さないのは、板の「削除の取り消し」通知 (Board.tsx) が使うため */}
      <BottomLeftNotice raised title="更新があります" onClose={() => setNeedRefresh(false)}>
        <Button size="xs" class={classes.reload} onClick={() => void updateServiceWorker(true)}>
          リロード
        </Button>
      </BottomLeftNotice>
    </Show>
  );
}
