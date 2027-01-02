import type { TagIcon } from "@shared/constants";
import { type Accessor, createEffect, createSignal, For, Show } from "solid-js";

import { TagIconSvg } from "@/components/TagIcon";

import type { Tag } from "../../-lib/data/tags";
import { sameFilter, type TagFilter } from "../../-lib/tag-filter";
import { ActionButton, CopyIcon } from "./ActionButton";

import classes from "./TagFilterBar.module.css";

/**
 * 「タグなし」をタグの後ろに置かないのは、タグが多いとき行の奥まで送らないと押せないため。
 * 端で札が切れるだけにせずぼかすのは、切れるだけでは続きがあると気づきにくいため
 */
export function TagFilterBar(props: {
  tags: Tag[];
  untagged: boolean;
  filter: TagFilter;
  onChange: (filter: TagFilter) => void;
  onCopy: () => Promise<void>;
  canCopy: boolean;
  ref?: (el: HTMLDivElement) => void;
}) {
  const Item = (item: { label: string; value: TagFilter; icon?: TagIcon }) => (
    <button
      type="button"
      class={classes.item}
      // 真偽値で渡さないのは、false で属性ごと消え、押していないことが伝わらないため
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
          {/* 「すべて」「タグなし」をタグと一緒に送らないのは、タグの奥まで送っても、すぐ全体に戻れるようにするため */}
          <div class={classes.fixed}>
            <Item label="すべて" value={{ kind: "all" }} />
            <Show when={props.untagged}>
              <Item label="タグなし" value={{ kind: "untagged" }} />
            </Show>
          </div>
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
              {/* 参照で対応させないのは、名前を変えたタグや取り直した一覧でボタンが作り直されるため */}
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
        {/* group の中に置かないのは、絞り込みのボタンの仲間ではないため */}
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
 * scrollIntoView を使わないのは、縦 (ページ) まで動かしてしまうため
 */
function useKeepPressedInView(el: Accessor<HTMLElement | undefined>, tags: Accessor<unknown>) {
  createEffect(tags, () => {
    const scroller = el();
    const pressed = scroller?.querySelector('[aria-pressed="true"]');
    if (!scroller || !pressed) return;
    const style = getComputedStyle(scroller);
    const box = scroller.getBoundingClientRect();
    const start = box.left + (parseFloat(style.scrollPaddingLeft) || 0);
    const end = box.right - (parseFloat(style.scrollPaddingRight) || 0);
    const item = pressed.getBoundingClientRect();
    if (item.left < start) scroller.scrollLeft -= start - item.left;
    else if (item.right > end) scroller.scrollLeft += item.right - end;
  });
}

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
 * 描くたびに付け直さないのは、板は 1 文字ごとに描き直すため。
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
      // 0 と比べないのは、端数のずれ (拡大表示など) で、端まで送っても 1px 残ることがあるため
      const start = scroller.scrollLeft > 1;
      const end = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1;
      setOverflow({ start, end });
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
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
