import type { TagIcon } from "@shared/constants";
import { type Accessor, createEffect, createSignal, For, Show } from "solid-js";

import { TagIconSvg } from "@/components/TagIcon";

import type { Tag } from "../../-lib/data/tags";
import { sameFilter, type TagFilter } from "../../-lib/tag-filter";
import { ActionButton, CopyIcon } from "./ActionButton";

import classes from "./TagFilterBar.module.css";

/**
 * 板の上の絞り込み: 「すべて」「タグなし」と、タグごとのボタン (タグの札と同じ形)。押したものに当てはまるセクションだけを板に出す。
 * どのタグと「タグなし」を出すか (とその並び) は Board が決める (filterTabs)。
 * どれか 1 つが選ばれている (押してあるボタンは aria-pressed)。
 * 「タグなし」は「すべて」の隣に置く (タグの後ろに置くと、タグが多いとき行の奥まで送らないと押せない)。
 * 「すべて」「タグなし」は左に留め、区切り線の右のタグだけを横にスクロールする。その先にまだボタンがある端をぼかす
 * (端で札が切れるだけでは、続きがあると気づきにくい)。
 * 右端には、いま出ているセクションをまとめてコピーするボタンを留める (タグごとに読み返したメモを、そのまま別の場所へ持ち出せるように)。
 * タグが 1 つも無ければ Board はこれを出さない (タグを使わない人の板は今までどおり)。
 * ref は外側の要素 (Board は、フォーカスの行き先が無くなったときに選んでいるボタンへ移す)
 */
export function TagFilterBar(props: {
  /** 出すタグ (並べる順) */
  tags: Tag[];
  /** 「タグなし」を出すか */
  untagged: boolean;
  filter: TagFilter;
  onChange: (filter: TagFilter) => void;
  /** いま出ているセクションをまとめてクリップボードへ */
  onCopy: () => Promise<void>;
  /** コピーできるもの (書いてある、出ているセクション) があるか */
  canCopy: boolean;
  ref?: (el: HTMLDivElement) => void;
}) {
  // タグの札と同じ形のボタン。選んでいるものだけを札の灰色で塗る
  const Item = (item: { label: string; value: TagFilter; icon?: TagIcon }) => (
    <button
      type="button"
      class={classes.item}
      // 真偽値で渡すと false で属性ごと消え、押していないことが伝わらない (ただのボタンになる)
      aria-pressed={sameFilter(props.filter, item.value) ? "true" : "false"}
      onClick={() => props.onChange(item.value)}
    >
      <Show when={item.value.kind === "tag"}>
        <TagIconSvg icon={item.icon} size={14} />
      </Show>
      {item.label}
    </button>
  );
  let scroller: HTMLDivElement | undefined;
  const tags = () => props.tags;
  const overflow = useScrollEdges(() => scroller, tags);
  useKeepPressedInView(() => scroller, tags);
  useKeepFocusOnReorder(() => scroller, tags);
  // 読み上げ用の対象の名前。何をまとめてコピーするのかを、選んでいる絞り込みで言う (板の空の表示と同じ言い方)
  const target = () => {
    const filter = props.filter;
    return filter.kind === "all"
      ? "すべて"
      : filter.kind === "untagged"
        ? "タグなし"
        : `「${props.tags.find((t) => t.id === filter.tagId)?.name ?? ""}」`;
  };
  const copyShown = async () => {
    await props.onCopy();
    return "コピーしました";
  };
  return (
    <div ref={(el) => props.ref?.(el)} class={classes.root}>
      <div class={classes.bar}>
        <div role="group" aria-label="タグで絞り込む" class={classes.group}>
          {/* 「すべて」「タグなし」は送らずに左に留める (タグの奥まで送っても、すぐ全体に戻れるように) */}
          <div class={classes.fixed}>
            <Item label="すべて" value={{ kind: "all" }} />
            <Show when={props.untagged}>
              <Item label="タグなし" value={{ kind: "untagged" }} />
            </Show>
          </div>
          {/* 出すタグが無いとき (どのタグにもメモが無い) は、何とも区切らない線だけが残らないようにする */}
          <Show when={props.tags.length > 0}>
            <div class={classes.divider} />
          </Show>
          <div
            class={classes.tags}
            data-more-start={overflow().start ? "" : undefined}
            data-more-end={overflow().end ? "" : undefined}
          >
            <div
              ref={(el) => {
                scroller = el;
              }}
              class={classes.scroller}
            >
              {/* id で対応させる: 名前を変えたタグや取り直した一覧でも、ボタンは作り直さずに中身だけ変える */}
              <For each={props.tags} keyed={(tag) => tag.id}>
                {(tag) => (
                  <span class={classes.slot}>
                    <Item
                      label={tag().name}
                      value={{ kind: "tag", tagId: tag().id }}
                      icon={tag().icon}
                    />
                  </span>
                )}
              </For>
            </div>
          </div>
        </div>
        {/* 絞り込みのボタンの仲間ではないので、group の外に置く (aria-pressed も付けない) */}
        <div class={[classes.divider, classes.dividerEnd]} />
        <div class={classes.copy}>
          <ActionButton
            size="md"
            tooltip="まとめてコピー"
            label={`${target()}のメモをまとめてコピー`}
            disabled={!props.canCopy}
            run={copyShown}
          >
            <CopyIcon />
          </ActionButton>
        </div>
      </div>
    </div>
  );
}

/**
 * 並びが変わったとき (tags が作り直されたとき)、選んでいるタグのボタンが見えるように横に送る。
 * 並べ直すのはタブを押したときだけだが、送らないと、奥まで送って押したタグが先頭へ動いたときに、
 * スクロールの外へ隠れて何で絞り込んでいるか見えなくなる。
 * scrollIntoView を使わないのは、縦 (ページ) まで動かしてしまうため
 */
function useKeepPressedInView(el: Accessor<HTMLElement | undefined>, tags: Accessor<unknown>) {
  createEffect(tags, () => {
    const scroller = el();
    const pressed = scroller?.querySelector('[aria-pressed="true"]');
    if (!scroller || !pressed) return;
    // 端のぼかし (scroll-padding で同じ幅を取ってある) の下に入らない所まで送る
    const style = getComputedStyle(scroller);
    const box = scroller.getBoundingClientRect();
    const start = box.left + (parseFloat(style.scrollPaddingLeft) || 0);
    const end = box.right - (parseFloat(style.scrollPaddingRight) || 0);
    const item = pressed.getBoundingClientRect();
    if (item.left < start) scroller.scrollLeft -= start - item.left;
    else if (item.right > end) scroller.scrollLeft += item.right - end;
  });
}

/**
 * 並びが変わったとき、並べ替えで動いたボタンにあったフォーカスを戻す。
 * 並べ替えでは要素を付け直して動かすので、そこにあったフォーカスが body に落ちる
 * (押したタブが前へ動いたとき、続けてキーボードで操作できなくなる)。
 * 並べ替える前のフォーカスは、一覧を見直すとき (画面を書き換える前) に読んでおく
 */
function useKeepFocusOnReorder(el: Accessor<HTMLElement | undefined>, tags: Accessor<unknown>) {
  createEffect(
    () => (tags(), document.activeElement),
    (before) => {
      const lost = document.activeElement === null || document.activeElement === document.body;
      if (lost && before instanceof HTMLElement && before.isConnected && el()?.contains(before)) {
        before.focus({ preventScroll: true });
      }
    },
  );
}

/**
 * 横にスクロールする要素 (el) の、左右にまだ隠れたぶんがあるか (スクロール・大きさ・中身が変わるたびに見直す)。
 * content は中身 (並べるタグ)。中身が変わったときだけ作り直される配列で、板は 1 文字ごとに描き直すので、そのたびに付け直さない。
 * 付けるのを最初の 1 回だけにしないのは、中身が変わって増えた子の大きさの変化も拾うため
 */
function useScrollEdges(el: Accessor<HTMLElement | undefined>, content: Accessor<unknown>) {
  const [overflow, setOverflow] = createSignal(
    { start: false, end: false },
    { equals: (a, b) => a.start === b.start && a.end === b.end },
  );
  createEffect(content, () => {
    const scroller = el();
    if (!scroller) return;
    const update = () => {
      // 端数のずれ (拡大表示など) で、端まで送っても 1px 残ることがある
      const start = scroller.scrollLeft > 1;
      const end = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1;
      setOverflow({ start, end });
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    // ResizeObserver の無い環境 (テストの jsdom) では、スクロールのたびの見直しだけにする
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(scroller);
    for (const child of scroller.children) observer?.observe(child);
    return () => {
      scroller.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  });
  return overflow;
}
