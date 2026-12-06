import { Dynamic } from "@solidjs/web";
import { For } from "solid-js";

import { useFigureSequence } from "../-lib/use-figure-sequence";
import { DeleteFigure, DevicesFigure, ExpiryFigure, TagFilterFigure } from "./FeatureFigures";

import classes from "./Landing.module.css";

// 特徴。見出しは「何ができるか」を短く言い切るだけにし、中身は図の動きで見せる (説明の文は置かない)。
// 日数はヒーローのリードにあるので、ここでは繰り返さない。
// 実装の言葉 (PWA 等) は避け、細かい決まり (Markdown、オフライン、タグの上限) は使い方とよくある質問のページに任せる (HAY-53)。
// ヒーローの言い換えにならないよう、消し方・消え方の中身・絞り込み・どこからでも開けることの順に並べる。
// 自分で消すのを先に置き、自動で消えるのはその後にする: 片付けたメモは自分で消すのが先で、自動で消えるのは消し忘れたときの保険 (HAY-233)
const FEATURES = [
  { id: "feature-delete", title: "ワンクリックで消せる", Figure: DeleteFigure },
  { id: "feature-expiry", title: "置きっぱなしのメモは古い順に消える", Figure: ExpiryFigure },
  { id: "feature-tags", title: "タグで絞り込める", Figure: TagFilterFigure },
  { id: "feature-devices", title: "どの端末でも開ける", Figure: DevicesFigure },
];

/** 特徴を一つずつ節にする。見出しの下に、それが起きるところを見せる図を置く (図は上から順に動く) */
export function FeatureSections() {
  const turns = useFigureSequence(FEATURES.length);
  // 番は描く前に図と組にしておく: <For> の index() から引くと、図の effect がそれを追わずに読むことになる (開発時に警告が出る)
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
