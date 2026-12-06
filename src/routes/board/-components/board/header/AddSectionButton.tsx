import { Button } from "@/components/Button";
import { PlusIcon } from "@/components/TablerIcon";

import { keepEditorFocus } from "../../../-lib/keep-editor-focus";

import classes from "./AddSectionButton.module.css";

/**
 * ヘッダーの「セクションを追加」ボタン (PC 幅 = sm 以上のみ。狭い画面では Board の右下固定ボタン)。
 * Board が編集できるときだけ HeaderSlot に出す。
 * 塗りつぶしだと板の画面でいちばん強い要素になり、書いた内容と主役を取り合うので light にする
 */
export function AddSectionButton(props: { onClick: () => void }) {
  return (
    <Button
      size="xs"
      variant="light"
      class={classes.wideOnly}
      leftSection={<PlusIcon size={16} />}
      onMouseDown={keepEditorFocus}
      onClick={() => props.onClick()}
    >
      セクションを追加
    </Button>
  );
}
