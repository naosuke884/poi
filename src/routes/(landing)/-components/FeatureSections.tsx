import { Dynamic } from "@solidjs/web";
import { For } from "solid-js";

import { useFigureSequence } from "../-lib/use-figure-sequence";
import { DeleteFigure, DevicesFigure, ExpiryFigure, TagFilterFigure } from "./FeatureFigures";

import classes from "./Landing.module.css";

// 日数を書かないのは、ヒーローのリードにあって繰り返しになるため。
// 自動で消えることを先に置かないのは、片付けたメモは自分で消すのが先で、自動で消えるのは消し忘れたときの保険だから (HAY-233)
const FEATURES = [
  { id: "feature-delete", title: "ワンクリックで消せる", Figure: DeleteFigure },
  { id: "feature-expiry", title: "置きっぱなしのメモは古い順に消える", Figure: ExpiryFigure },
  { id: "feature-tags", title: "タグで絞り込める", Figure: TagFilterFigure },
  { id: "feature-devices", title: "どの端末でも開ける", Figure: DevicesFigure },
];

export function FeatureSections() {
  const turns = useFigureSequence(FEATURES.length);
  // 番を <For> の index() から引かないのは、図の effect がそれを追わずに読むことになり、開発時に警告が出るため
  const features = FEATURES.map((feature, index) => ({ ...feature, turn: turns[index]! }));
  return (
    <For each={features}>
      {(feature) => (
        <section aria-labelledby={feature.id} class={classes.feature}>
          <h2 id={feature.id} class={classes.sectionTitle}>
            {feature.title}
          </h2>
          <Dynamic component={feature.Figure} turn={feature.turn} />
        </section>
      )}
    </For>
  );
}
