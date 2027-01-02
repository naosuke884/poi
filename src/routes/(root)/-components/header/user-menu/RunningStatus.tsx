import { Show } from "solid-js";

import { Loader } from "@/components/Loader";
import { VisuallyHidden } from "@/components/VisuallyHidden";

import { RUNNING_LABELS, type RunningAction } from "../../../-lib/use-account-actions";

// role="status" の入れ物を文言と一緒に出し入れしないのは、中身と同時に挿入されたライブリージョンは
// 読み上げられないことが多いため (#125)
export function RunningStatus(props: { action: RunningAction | null }) {
  return (
    <>
      <Show when={props.action}>
        <Loader size="xs" />
      </Show>
      <VisuallyHidden role="status" aria-live="polite">
        {props.action ? RUNNING_LABELS[props.action] : ""}
      </VisuallyHidden>
    </>
  );
}
