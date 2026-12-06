import type { TagIcon } from "@shared/constants";
import { memo, type Ref, type RefObject, useEffect, useRef, useState } from "react";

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
export const TagFilterBar = memo(TagFilterBarView, (prev, next) => {
  // 板は 1 文字打つごとに描き直す。選べるタグ (tags) は中身が変わったときだけ作り直されるので、同じ配列なら描き直さない
  // (タグの数だけボタンとアイコンがある)。filter は選ぶたびに作り直されるので中身で比べる
  return (
    prev.tags === next.tags &&
    prev.untagged === next.untagged &&
    sameFilter(prev.filter, next.filter) &&
    prev.onChange === next.onChange &&
    prev.onCopy === next.onCopy &&
    prev.canCopy === next.canCopy &&
    prev.ref === next.ref
  );
});

function TagFilterBarView({
  tags,
  untagged,
  filter,
  onChange,
  onCopy,
  canCopy,
  ref,
}: {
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
  ref?: Ref<HTMLDivElement>;
}) {
  // タグの札と同じ形のボタン。選んでいるものだけを札の灰色で塗る
  const item = (label: string, value: TagFilter, icon?: TagIcon) => (
    <button
      type="button"
      className={classes.item}
      aria-pressed={sameFilter(filter, value)}
      onClick={() => onChange(value)}
    >
      {value.kind === "tag" && <TagIconSvg icon={icon} size={14} />}
      {label}
    </button>
  );
  const { ref: scrollerRef, overflow } = useScrollEdges(tags);
  useKeepPressedInView(scrollerRef, tags);
  // 読み上げ用の対象の名前。何をまとめてコピーするのかを、選んでいる絞り込みで言う (板の空の表示と同じ言い方)
  const target =
    filter.kind === "all"
      ? "すべて"
      : filter.kind === "untagged"
        ? "タグなし"
        : `「${tags.find((t) => t.id === filter.tagId)?.name ?? ""}」`;
  return (
    <div ref={ref} className={classes.root}>
      <div className={classes.bar}>
        <div role="group" aria-label="タグで絞り込む" className={classes.group}>
          {/* 「すべて」「タグなし」は送らずに左に留める (タグの奥まで送っても、すぐ全体に戻れるように) */}
          <div className={classes.fixed}>
            {item("すべて", { kind: "all" })}
            {untagged && item("タグなし", { kind: "untagged" })}
          </div>
          {/* 出すタグが無いとき (どのタグにもメモが無い) は、何とも区切らない線だけが残らないようにする */}
          {tags.length > 0 && <div className={classes.divider} />}
          <div
            className={classes.tags}
            data-more-start={overflow.start ? "" : undefined}
            data-more-end={overflow.end ? "" : undefined}
          >
            <div ref={scrollerRef} className={classes.scroller}>
              {tags.map((tag) => (
                <span key={tag.id} className={classes.slot}>
                  {item(tag.name, { kind: "tag", tagId: tag.id }, tag.icon)}
                </span>
              ))}
            </div>
          </div>
        </div>
        {/* 絞り込みのボタンの仲間ではないので、group の外に置く (aria-pressed も付けない) */}
        <div className={`${classes.divider} ${classes.dividerEnd}`} />
        <div className={classes.copy}>
          <ActionButton
            size="md"
            tooltip="まとめてコピー"
            label={`${target}のメモをまとめてコピー`}
            disabled={!canCopy}
            run={async () => {
              await onCopy();
              return "コピーしました";
            }}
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
function useKeepPressedInView(ref: RefObject<HTMLDivElement | null>, tags: unknown) {
  useEffect(() => {
    const el = ref.current;
    const pressed = el?.querySelector('[aria-pressed="true"]');
    if (!el || !pressed) return;
    // 端のぼかし (scroll-padding で同じ幅を取ってある) の下に入らない所まで送る
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    const start = box.left + (parseFloat(style.scrollPaddingLeft) || 0);
    const end = box.right - (parseFloat(style.scrollPaddingRight) || 0);
    const item = pressed.getBoundingClientRect();
    if (item.left < start) el.scrollLeft -= start - item.left;
    else if (item.right > end) el.scrollLeft += item.right - end;
  }, [ref, tags]);
}

/**
 * 横にスクロールする要素の、左右にまだ隠れたぶんがあるか (スクロール・大きさ・中身が変わるたびに見直す)。
 * content は中身 (並べるタグ)。中身が変わったときだけ作り直される配列で、板は 1 文字ごとに描き直すので、そのたびに付け直さない
 */
function useScrollEdges(content: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ start: false, end: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      // 端数のずれ (拡大表示など) で、端まで送っても 1px 残ることがある
      const start = el.scrollLeft > 1;
      const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setOverflow((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    // ResizeObserver の無い環境 (テストの jsdom) では、スクロールのたびの見直しだけにする
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(el);
    for (const child of el.children) observer?.observe(child);
    return () => {
      el.removeEventListener("scroll", update);
      observer?.disconnect();
    };
  }, [content]);
  return { ref, overflow };
}
