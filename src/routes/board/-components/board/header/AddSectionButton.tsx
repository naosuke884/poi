import { Button } from "@/components/Button";
import { PlusIcon } from "@/components/TablerIcon";

import { keepEditorFocus } from "../../../-lib/keep-editor-focus";

import classes from "./AddSectionButton.module.css";

/**
 * 塗りつぶしにしないのは、板の画面でいちばん強い要素になり、書いた内容と主役を取り合うため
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
