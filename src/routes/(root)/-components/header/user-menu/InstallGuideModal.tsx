import { createSignal, Show } from "solid-js";

import { promptInstall } from "@/lib/install-prompt";
import { useMediaQuery } from "@/lib/use-media-query";

import { isIos } from "../../../-lib/is-ios";
import { useInstallState } from "../../../-lib/use-install-state";
import { Modal } from "../../Modal";

import list from "./InstallGuideModal.module.css";
import classes from "./modal-content.module.css";

/**
 * PC に出さないのは、ヘッダーが狭くないし、ブラウザのアドレスバーにインストールボタンが出るため。
 * 状態をメニューの項目に持たせないのは、メニューは閉じると中身ごとアンマウントされ、Modal も一緒に消えるため
 */
export function useInstallApp() {
  const touch = useMediaQuery("(hover: none) and (pointer: coarse)");
  const installState = useInstallState();
  const [guideOpened, setGuideOpened] = createSignal(false);

  return {
    available: () => touch() && !installState().installed,
    start: () => {
      void promptInstall().then((prompted) => {
        if (!prompted) setGuideOpened(true);
      });
    },
    guide: { opened: guideOpened, onClose: () => setGuideOpened(false) },
  };
}

export function InstallGuideModal(props: { opened: boolean; onClose: () => void }) {
  return (
    <Modal opened={props.opened} onClose={props.onClose} title="ホーム画面に追加">
      <div class={classes.stack}>
        <ol class={list.steps}>
          <Show
            when={isIos()}
            fallback={
              <>
                <li>ブラウザのメニュー (⋮ など) を開く</li>
                <li>「ホーム画面に追加」または「アプリをインストール」を選ぶ</li>
              </>
            }
          >
            <li>画面下 (または上) の共有ボタン (□ に ↑) をタップ</li>
            <li>メニューを下にたどって「ホーム画面に追加」を選ぶ</li>
            <li>右上の「追加」をタップ</li>
          </Show>
        </ol>
        <p class={classes.muted}>
          追加するとアプリのように全画面で開けて、オフラインでも前回の板を読めます。
        </p>
      </div>
    </Modal>
  );
}
