import { Button } from "@/components/Button";

import { Modal } from "../../Modal";

import classes from "./modal-content.module.css";

// 見出しを付けずに aria-label も省かないのは、名前の無い「ダイアログ」と読み上げられるため (#123)
export function DeleteAccountConfirmModal(props: {
  opened: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal opened={props.opened} onClose={props.onClose} aria-label="アカウント削除の確認">
      <div class={classes.stack}>
        <p class={classes.text}>
          アカウントを削除しますか？
          <br />
          メモした内容はすべて消え、元に戻せません。
        </p>
        {/* 「削除する」を主ボタン (塗り + 初期フォーカス) にしないのは、取り返しがつかない操作のため */}
        <div class={classes.actions}>
          <Button
            variant="outline-danger"
            onClick={() => {
              props.onClose();
              props.onConfirm();
            }}
          >
            削除する
          </Button>
          <Button data-autofocus onClick={() => props.onClose()}>
            キャンセル
          </Button>
        </div>
      </div>
    </Modal>
  );
}
