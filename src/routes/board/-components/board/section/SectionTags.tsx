import { normalizeTag, TAG_MAX_LENGTH } from "@shared/constants";
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Match,
  onSettled,
  Show,
  Switch,
  useContext,
} from "solid-js";

import { Button } from "@/components/Button";
import { CheckIcon, PlusIcon, Svg, XIcon } from "@/components/TablerIcon";
import { TagIconSvg } from "@/components/TagIcon";
import { VisuallyHidden } from "@/components/VisuallyHidden";

import type { Tag } from "../../../-lib/data/tags";
import { BoardTagsContext } from "../../../-lib/use-board-tags";
import { useTopLayerPanel } from "../../../-lib/use-top-layer-panel";
import type { SectionHandlers } from "./SectionRow";

import classes from "./SectionTags.module.css";

type TagHandlers = Pick<
  SectionHandlers,
  "reloadTags" | "registerTag" | "renameTag" | "unregisterTag"
>;

type Item = { kind: "tag"; tag: Tag } | { kind: "create"; name: string };

/**
 * 説明の文を画面に出さないのは、文が多いとうるさいため
 */
export function SectionTags(props: {
  subject: string;
  tagId: string | null;
  handlers: TagHandlers;
  onSelect: (tagId: string | null) => void;
  onClose: (refocus: boolean) => void;
}) {
  const tags = useContext(BoardTagsContext);
  const current = () => tags().find((t) => t.id === props.tagId);
  const [query, setQuery] = createSignal("");
  const [active, setActive] = createSignal(0);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [editing, setEditing] = createSignal<string | null>(null);
  const [draft, setDraft] = createSignal("");
  const [confirming, setConfirming] = createSignal(false);
  let input: HTMLInputElement | undefined;
  let renameInput: HTMLInputElement | undefined;
  const listId = createUniqueId();
  let popover: HTMLDivElement | undefined;
  let pressedOutside = false;
  useTopLayerPanel(() => popover);

  let closed = false;
  // autofocus にしないのは、描いた後に差し込んだ要素では効かないため
  onSettled(() => {
    input?.focus();
    props.handlers.reloadTags().catch(() => {});
    return () => {
      closed = true;
    };
  });

  const newName = createMemo(() => normalizeTag(query()));
  const items = createMemo((): Item[] => {
    const needle = newName() ?? "";
    const closeness = (name: string) => (name === needle ? 0 : name.startsWith(needle) ? 1 : 2);
    const matches = tags()
      .filter((t) => t.name.includes(needle))
      .toSorted((a, b) => closeness(a.name) - closeness(b.name));
    const name = newName();
    return [
      ...matches.map((tag): Item => ({ kind: "tag", tag })),
      ...(name !== null && matches[0]?.name !== name ? [{ kind: "create" as const, name }] : []),
    ];
  });
  const activeIndex = () => Math.min(active(), items().length - 1);
  // 打つたびに伝えないのは、1 文字ごとや変換の途中にも読まれてうるさいため
  const [announced, setAnnounced] = createSignal("");

  const run = async (action: () => Promise<Tag[]>): Promise<Tag[] | null> => {
    setBusy(true);
    setError(null);
    try {
      return await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "失敗しました");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const select = (id: string | null) => {
    props.onSelect(id);
    // 登録の返事を待つ間に閉じられていたらフォーカスを動かさないのは、利用者はもう別の場所を操作しているため
    if (!closed) props.onClose(true);
  };

  const runItem = async (item: Item) => {
    if (busy()) return;
    if (item.kind === "tag") {
      select(item.tag.id);
      return;
    }
    // 押した「作成」にフォーカスを残さないのは、処理中に押せなくなり、外へ出たものとして閉じるため
    input?.focus();
    const { registerTag } = props.handlers;
    const list = await run(() => registerTag(item.name));
    const created = list?.find((t) => t.name === item.name);
    if (created) select(created.id);
  };

  // 入力欄へ移さずに閉じないのは、消える入力欄やボタンにフォーカスが残るため
  const leaveEdit = () => {
    input?.focus();
    setEditing(null);
    setConfirming(false);
  };

  const startEdit = (tag: Tag) => {
    setError(null);
    setConfirming(false);
    setEditing(tag.id);
    setDraft(tag.name);
  };

  const rename = async (tag: Tag) => {
    const renamed = normalizeTag(draft());
    if (renamed === null || busy()) return;
    if (renamed === tag.name) {
      leaveEdit();
      return;
    }
    const { renameTag } = props.handlers;
    if (await run(() => renameTag(tag, renamed))) leaveEdit();
  };

  const unregister = async (id: string) => {
    // 「削除する」にフォーカスを残さないのは、処理中に押せなくなり、外へ出たものとして閉じるため
    input?.focus();
    const { unregisterTag } = props.handlers;
    if (await run(() => unregisterTag(id))) leaveEdit();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // 変換中の Esc で閉じたり名前の変更をやめたりしないのは、変換を取り消したいだけのため
    if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    // 板に伝えないのは、板の Esc が編集をやめるため
    e.stopPropagation();
    if (editing() !== null) leaveEdit();
    else props.onClose(true);
  };

  const onInputKeyDown = (e: KeyboardEvent) => {
    // isComposing だけで見ないのは、Safari は確定の後に keyCode 229 の keydown を送るため
    if (e.isComposing || e.keyCode === 229) return;
    const list = items();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (list.length === 0) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      const next = (activeIndex() + step + list.length) % list.length;
      setActive(next);
      const item = list[next]!;
      if (newName() !== null) {
        setAnnounced(
          item.kind === "tag" ? `「${item.tag.name}」を付ける` : `「${item.name}」を作って付ける`,
        );
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      // 何も打っていないときに最初の行を付けないのは、選ぶつもりが分からないため
      const item = list[activeIndex()];
      if (newName() !== null && item) void runItem(item);
    } else if (e.key === "Backspace" && query() === "" && current()) {
      props.onSelect(null);
    }
  };

  const onFocusOut = (e: FocusEvent & { currentTarget: HTMLDivElement }) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null) || !document.hasFocus()) return;
    props.onClose(false);
  };

  const CreateRow = (row: { name: string; highlighted: boolean }) => (
    <li class={classes.row} data-active={row.highlighted ? "" : undefined}>
      <button
        type="button"
        class={classes.option}
        disabled={busy()}
        onClick={() => void runItem({ kind: "create", name: row.name })}
      >
        <PlusIcon size={14} />
        <span class={classes.pill}>{row.name}</span>
        <VisuallyHidden>を作る</VisuallyHidden>
      </button>
    </li>
  );

  const TagRow = (row: { tag: Tag; highlighted: boolean }) => {
    const selected = () => row.tag.id === current()?.id;
    return (
      <li class={classes.row} data-active={row.highlighted ? "" : undefined}>
        <button
          type="button"
          class={classes.option}
          aria-pressed={selected() ? "true" : "false"}
          onClick={() => void runItem({ kind: "tag", tag: row.tag })}
        >
          <span class={classes.pill}>
            <TagIconSvg icon={row.tag.icon} size={14} />
            {row.tag.name}
          </span>
          <Show when={selected()}>
            <CheckIcon size={18} />
          </Show>
        </button>
        <button
          type="button"
          class={classes.more}
          aria-label={`タグ「${row.tag.name}」の名前を変える・削除する`}
          disabled={busy()}
          onClick={() => startEdit(row.tag)}
        >
          <DotsIcon />
        </button>
      </li>
    );
  };

  const EditRow = (row: { tag: Tag }) => {
    let field: HTMLInputElement | undefined;
    onSettled(() => {
      field?.focus();
    });
    return (
      <li class={[classes.row, classes.editRow]}>
        <input
          ref={(el) => {
            field = el;
            renameInput = el;
          }}
          class={classes.rename}
          type="text"
          value={draft()}
          maxlength={TAG_MAX_LENGTH}
          aria-label={`タグ「${row.tag.name}」の新しい名前`}
          aria-describedby={`${listId}-rename-hint`}
          autocomplete="off"
          autocapitalize="off"
          enterkeyhint="done"
          onFocus={(e) => e.currentTarget.select()}
          onInput={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            void rename(row.tag);
          }}
        />
        <span id={`${listId}-rename-hint`} hidden>
          Enter で名前を変える、Esc でやめる
        </span>
        <Show
          when={confirming()}
          fallback={
            <button
              type="button"
              class={classes.delete}
              disabled={busy()}
              onClick={() => setConfirming(true)}
            >
              <TrashIcon />
              削除
            </button>
          }
        >
          <ConfirmDelete tag={row.tag} />
        </Show>
      </li>
    );
  };

  const ConfirmDelete = (row: { tag: Tag }) => {
    let cancel: HTMLButtonElement | undefined;
    onSettled(() => {
      cancel?.focus();
    });
    return (
      <span class={classes.confirm}>
        <Button
          size="xs"
          variant="outline-danger"
          loading={busy()}
          onClick={() => void unregister(row.tag.id)}
        >
          削除する
        </Button>
        <Button
          ref={(el) => {
            cancel = el;
          }}
          size="xs"
          variant="default"
          onClick={() => {
            // 押したボタンにフォーカスを残さないのは、ボタンが消えるため
            renameInput?.focus();
            setConfirming(false);
          }}
        >
          キャンセル
        </Button>
      </span>
    );
  };

  return (
    // 操作できる role にしないのは、キーボード操作は中のボタンと入力欄が受け、ここは Esc と外へ出たことを拾うだけのため
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={(el) => {
        popover = el;
      }}
      role="group"
      aria-label={`${props.subject} のタグを選ぶ`}
      class={classes.popover}
      // Popover API の無い環境で付けないのは、最前面には出せず、jsdom はこの属性だけで隠れた要素として扱うため
      popover={supportsPopover() ? "manual" : undefined}
      onKeyDown={onKeyDown}
      onFocusOut={onFocusOut}
      // 中を押したときにフォーカスを動かさせないのは、Safari などはボタンを押してもフォーカスを移さず、
      // 入力欄からフォーカスが外れたこと (外へ出た扱い) で、押す前にポップオーバーが閉じるため
      onMouseDown={(e) => {
        const target = e.target as HTMLElement;
        pressedOutside = target === e.currentTarget;
        if (target instanceof HTMLInputElement) return;
        const scrollable =
          target.id === listId &&
          (target.scrollHeight > target.clientHeight || target.scrollWidth > target.clientWidth);
        if (scrollable && (e.offsetX >= target.clientWidth || e.offsetY >= target.clientHeight))
          return;
        e.preventDefault();
      }}
      // 外へフォーカスが移ったら閉じる仕組みに任せないのは、シートの外を押してもフォーカスは動かないため。
      // 暗くするのを popover の ::backdrop にしないのは、それが押した操作を後ろのページへ通してしまうため。
      // click だけで決めないのは、中から外へ引きずって離しても click はこの要素に来るため
      onClick={(e) => {
        if (pressedOutside && e.target === e.currentTarget) props.onClose(true);
      }}
    >
      <div class={classes.panel}>
        <div class={classes.field}>
          <Show when={current()}>
            {(tag) => (
              <span class={classes.pill}>
                <TagIconSvg icon={tag().icon} size={14} />
                {tag().name}
                <button
                  type="button"
                  class={classes.pillRemove}
                  aria-label={`タグ「${tag().name}」を外す`}
                  onClick={() => {
                    props.onSelect(null);
                    input?.focus();
                  }}
                >
                  <XIcon size={12} />
                </button>
              </span>
            )}
          </Show>
          <input
            ref={(el) => {
              input = el;
            }}
            class={classes.search}
            type="text"
            value={query()}
            maxlength={TAG_MAX_LENGTH}
            placeholder="タグ…"
            aria-label="タグを探すか、新しく作る"
            aria-describedby={`${listId}-hint`}
            aria-controls={listId}
            autocomplete="off"
            autocapitalize="off"
            enterkeyhint="done"
            onInput={(e) => {
              setQuery(e.currentTarget.value);
              setActive(0);
              setAnnounced("");
            }}
            onKeyDown={onInputKeyDown}
          />
        </div>
        <span id={`${listId}-hint`} hidden>
          名前を打つと、いちばん近いタグが選ばれる。↑↓ で選び直して Enter
          で付ける。無い名前は最後の作る行で作って付ける
        </span>
        <VisuallyHidden role="status">{announced()}</VisuallyHidden>

        <ul id={listId} class={classes.list}>
          {/* 参照で対応させないのは、取り直した一覧や名前の変更で行が作り直され、行の中にあったフォーカスが
            body に落ちて、外へ出たものとして閉じるため */}
          <For each={items()} keyed={(item) => (item.kind === "tag" ? item.tag.id : "create")}>
            {(item, index) => {
              const highlighted = () => newName() !== null && index() === activeIndex();
              const created = () => {
                const it = item();
                return it.kind === "create" ? it.name : null;
              };
              const tag = () => {
                const it = item();
                return it.kind === "tag" ? it.tag : null;
              };
              return (
                <Switch>
                  <Match when={created()}>
                    {(name) => <CreateRow name={name()} highlighted={highlighted()} />}
                  </Match>
                  <Match when={tag()}>
                    {(t) => (
                      <Show
                        when={editing() === t().id}
                        fallback={<TagRow tag={t()} highlighted={highlighted()} />}
                      >
                        <EditRow tag={t()} />
                      </Show>
                    )}
                  </Match>
                </Switch>
              );
            }}
          </For>
        </ul>
        <Show when={error() !== null}>
          <p role="alert" class={classes.error}>
            {error()}
          </p>
        </Show>
      </div>
    </div>
  );
}

const supportsPopover = () => typeof HTMLElement.prototype.showPopover === "function";

function DotsIcon() {
  return (
    <Svg size={16}>
      <path d="M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
      <path d="M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
      <path d="M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
    </Svg>
  );
}

function TrashIcon() {
  return (
    <Svg size={14}>
      <path d="M4 7l16 0" />
      <path d="M10 11l0 6" />
      <path d="M14 11l0 6" />
      <path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12" />
      <path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3" />
    </Svg>
  );
}
