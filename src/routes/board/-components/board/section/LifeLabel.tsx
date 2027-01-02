import { DAY_MS } from "@shared/constants";
import { Show } from "solid-js";

import classes from "./LifeLabel.module.css";
import typography from "@/components/typography.module.css";

type LifeProps = {
  expiresAt: string | null;
  now?: number;
};

function lifeOf({ expiresAt, now = Date.now() }: LifeProps) {
  if (expiresAt === null) return null;
  const end = new Date(expiresAt).getTime();
  const left = Math.max(0, end - now);
  // 切り捨てないのは、期限は日単位で付くため
  const days = Math.ceil(left / DAY_MS);
  return { days, soon: days <= 1 };
}

export function LifeLabel(props: LifeProps) {
  const life = () => lifeOf(props);
  return (
    <Show
      when={life()}
      fallback={<p class={[typography.xs, typography.muted, classes.label]}>新しいセクション</p>}
    >
      {(l) => (
        <p
          class={[
            typography.xs,
            l().soon ? classes.soon : typography.muted,
            classes.label,
            classes.days,
          ]}
        >
          あと {l().days} 日
        </p>
      )}
    </Show>
  );
}
