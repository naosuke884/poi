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

/** 一覧の 1 行: 登録済みのタグか、打った名前で新しく作る行 */
type Item = { kind: "tag"; tag: Tag } | { kind: "create"; name: string };

/**
 * タグを選ぶ欄 (Notion のデータベースの「セレクト」プロパティと同じ形)。最前面に出し、マウスで操作する端末では
 * カードの上の行のタグのボタンの下に浮かせ、指で操作する端末では画面の下から出す (シート。外を押すと閉じる)。
 * 開いているかは SectionRow が持ち、開いている間だけ描く (開くたびに作り直すので、入力や選んだ行は残らない)。
 * - 上の欄: 付いているタグ (× で外す) と、タグを探す / 新しく作る入力欄
 * - 下の一覧: 登録済みのタグ (打った文字で絞り込む)。押すとそのタグを付けて閉じる。
 *   打った名前のタグが無ければ、最後に + の行が出る (押すと登録して付ける)
 * - 説明の文は画面に出さない (札・+・チェック・「…」で伝える。文が多いとうるさい)。使い方は読み上げの説明にだけ置く
 * - 入力欄で ↑↓ は一覧の中の行を選び、Enter でその行を実行する (何も打っていなければ何もしない)。
 *   最初の行が選ばれた状態で始まる (打って Enter で、いちばん近いタグか、作成)
 * - 各行の「…」で、その行の中で名前を変えたり (Enter で保存、Esc でやめる)、登録を消したりできる。
 *   名前を変えると付けていたセクションのタグも変わり、登録を消すと付けていたセクションからも外れる (元に戻せないので確かめる)
 * - Esc で閉じる (名前を変えている途中などなら、それをやめる)。外へフォーカスが移っても閉じる
 * - 登録・名前の変更・削除はサーバへ送るので、オフラインではできない (選ぶだけならできる)
 * - 一覧は板の持つもの (BoardTagsContext) をそのまま出す (開いている間に別の操作や取り直しで変わっても、すぐ反映する)
 */
export function SectionTags(props: {
  /** 読み上げ用の対象の名前 (「セクション 3」) */
  subject: string;
  /** 付いているタグの id (無ければ null) */
  tagId: string | null;
  handlers: TagHandlers;
  /** タグ (の id) を付ける (null は外す) */
  onSelect: (tagId: string | null) => void;
  /** 閉じる。refocus は、フォーカスをタグのボタンへ戻すか (中の操作で閉じたとき) */
  onClose: (refocus: boolean) => void;
}) {
  const tags = useContext(BoardTagsContext);
  const current = () => tags().find((t) => t.id === props.tagId);
  const [query, setQuery] = createSignal("");
  // 入力欄の Enter で実行する行 (一覧の何番目か)
  const [active, setActive] = createSignal(0);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  // 「…」で開いている行 (名前の変更と削除) と、そこで打っている名前
  const [editing, setEditing] = createSignal<string | null>(null);
  const [draft, setDraft] = createSignal("");
  // 登録を消してよいか確かめている
  const [confirming, setConfirming] = createSignal(false);
  let input: HTMLInputElement | undefined;
  // 「…」で開いた行の、名前の入力欄
  let renameInput: HTMLInputElement | undefined;
  const listId = createUniqueId();
  let popover: HTMLDivElement | undefined;
  // シートの外 (暗くした所) で押し始めたか
  let pressedOutside = false;
  useTopLayerPanel(() => popover);

  // 閉じたか (登録の返事を待つ間に、外を押して閉じられることがある。タグを付けた拍子にこのセクションが
  // 絞り込みから外れ、その反映で閉じられることもある)
  let closed = false;
  // 開いたらすぐ打てるように入力欄へ (autofocus は描いた後に差し込んだ要素では効かない)。
  // あわせて一覧を取り直す (別の端末で登録・削除されたタグを反映する。取れなければ手元の一覧のまま)
  onSettled(() => {
    input?.focus();
    props.handlers.reloadTags().catch(() => {});
    return () => {
      closed = true;
    };
  });

  // 探すのも登録する形 (先頭の # や余分な空白を落とした形) で。入力欄は TAG_MAX_LENGTH 文字までなので、
  // null になるのは空のときだけ (すべてを出す)
  const newName = createMemo(() => normalizeTag(query()));
  const items = createMemo((): Item[] => {
    const needle = newName() ?? "";
    // 打った名前と同じもの、打った名前で始まるもの、含むものの順 (Enter で付く最初の行を、いちばん近いタグにする)
    const closeness = (name: string) => (name === needle ? 0 : name.startsWith(needle) ? 1 : 2);
    const matches = tags()
      .filter((t) => t.name.includes(needle))
      .toSorted((a, b) => closeness(a.name) - closeness(b.name));
    const name = newName();
    return [
      ...matches.map((tag): Item => ({ kind: "tag", tag })),
      // 同じ名前のタグがあれば先頭に並んでいる (closeness)
      ...(name !== null && matches[0]?.name !== name ? [{ kind: "create" as const, name }] : []),
    ];
  });
  const activeIndex = () => Math.min(active(), items().length - 1);
  // ↑↓ で選び直した Enter の行き先 (読み上げ用。選んでいる行は見た目だけで示すので)。打つたびには伝えない
  // (1 文字ごとや変換の途中にも読まれてうるさい。打った直後はいちばん近い行で、それは案内の文で伝えている)
  const [announced, setAnnounced] = createSignal("");

  /** サーバへの操作を 1 つ実行する。失敗したら文言を出す。成功したら変えた後の一覧を、失敗したら null を返す */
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
    // 登録の返事を待つ間に閉じられていたら、タグは付けるがフォーカスは動かさない
    // (利用者はもう別の場所を操作しているので、そこからフォーカスを奪わない)
    if (!closed) props.onClose(true);
  };

  const runItem = async (item: Item) => {
    if (busy()) return;
    if (item.kind === "tag") {
      select(item.tag.id);
      return;
    }
    // 押した「作成」は処理中に押せなくなるので、先にフォーカスを入力欄へ移しておく
    // (フォーカスのあるボタンが押せなくなると、外へ出たものとして閉じてしまう)
    input?.focus();
    const { registerTag } = props.handlers;
    const list = await run(() => registerTag(item.name));
    // 作ったタグ (や、同じ名前で別の場所が先に作っていたタグ) の id は、返ってきた一覧から名前で探す
    const created = list?.find((t) => t.name === item.name);
    if (created) select(created.id);
  };

  /** 「…」で開いた行を閉じる。消える入力欄やボタンにフォーカスを残さないよう、先に入力欄へ移す */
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
    // 「削除する」は処理中に押せなくなるので、先にフォーカスを入力欄へ移しておく (leaveEdit と同じ理由)
    input?.focus();
    const { unregisterTag } = props.handlers;
    if (await run(() => unregisterTag(id))) leaveEdit();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // 日本語入力の変換中の Esc は、変換の取り消しだけにする (閉じたり、名前の変更をやめたりしない)
    if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    // 板の Esc (編集をやめる) などに伝えない
    e.stopPropagation();
    if (editing() !== null) leaveEdit();
    else props.onClose(true);
  };

  const onInputKeyDown = (e: KeyboardEvent) => {
    // 日本語入力の確定の Enter や変換中の ↑↓ は、入力欄に任せる (Safari は確定の後に keyCode 229 の keydown を送る)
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
      // 何も打っていないときは、選ぶつもりが分からないので何もしない (一覧から押してもらう)
      const item = list[activeIndex()];
      if (newName() !== null && item) void runItem(item);
    } else if (e.key === "Backspace" && query() === "" && current()) {
      // 空の入力欄で Backspace は、付いているタグを外す (Notion と同じ)
      props.onSelect(null);
    }
  };

  const onFocusOut = (e: FocusEvent & { currentTarget: HTMLDivElement }) => {
    // 中での移動と、ウィンドウごとフォーカスを失ったとき (別のタブへ) は閉じない
    if (e.currentTarget.contains(e.relatedTarget as Node | null) || !document.hasFocus()) return;
    props.onClose(false);
  };

  /** 打った名前で新しく作る行 */
  const CreateRow = (row: { name: string; highlighted: boolean }) => (
    <li class={classes.row} data-active={row.highlighted ? "" : undefined}>
      <button
        type="button"
        class={classes.option}
        disabled={busy()}
        onClick={() => void runItem({ kind: "create", name: row.name })}
      >
        {/* 「作成」の文字は出さず、+ と札で見せる (読み上げには名前で伝える) */}
        <PlusIcon size={14} />
        <span class={classes.pill}>{row.name}</span>
        <VisuallyHidden>を作る</VisuallyHidden>
      </button>
    </li>
  );

  /** 登録済みのタグの行。押すとそのタグを付けて閉じる。「…」で名前の変更と削除の行 (EditRow) にする */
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

  /** 「…」で開いた行: 名前の変更 (Enter で保存、Esc でやめる) と登録の削除 */
  const EditRow = (row: { tag: Tag }) => {
    let field: HTMLInputElement | undefined;
    // 「…」を押したら、そのまま打てるように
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

  /** 登録を消してよいかの確かめ */
  const ConfirmDelete = (row: { tag: Tag }) => {
    let cancel: HTMLButtonElement | undefined;
    // 確かめる行が出たら、押し間違えても消えない方へフォーカスを移す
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
            // 押したボタンは消えるので、先にフォーカスを名前の入力欄へ移す (leaveEdit と同じ理由)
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
    // キーボード操作は中のボタンと入力欄が受ける。ここは Esc と、外へ出たことを拾うだけ
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={(el) => {
        popover = el;
      }}
      role="group"
      aria-label={`${props.subject} のタグを選ぶ`}
      class={classes.popover}
      // Popover API の無い環境では付けない (付けても最前面には出せず、jsdom はこの属性だけで隠れた要素として扱う)
      popover={supportsPopover() ? "manual" : undefined}
      onKeyDown={onKeyDown}
      onFocusOut={onFocusOut}
      // 中を押してもフォーカスを入力欄から動かさない (入力欄を押したときは除く)。Safari などはボタンを押しても
      // フォーカスを移さず、入力欄からフォーカスが外れたこと (外へ出た扱い) で、押す前にポップオーバーが閉じてしまう
      // 入力欄 (カーソルを置く) と、一覧のスクロールバー (内側の大きさの外を押した) は除く
      onMouseDown={(e) => {
        const target = e.target as HTMLElement;
        pressedOutside = target === e.currentTarget;
        if (target instanceof HTMLInputElement) return;
        // スクロールバーは、一覧があふれているときに、内側 (clientWidth / clientHeight) の外にある
        const scrollable =
          target.id === listId &&
          (target.scrollHeight > target.clientHeight || target.scrollWidth > target.clientWidth);
        if (scrollable && (e.offsetX >= target.clientWidth || e.offsetY >= target.clientHeight))
          return;
        e.preventDefault();
      }}
      // シートの外 (この要素が画面を覆って暗くしている所) を押したら閉じる (押してもフォーカスは動かないので、
      // 外へフォーカスが移ったら閉じる仕組みでは閉じない)。
      // 暗くするのを popover の ::backdrop にしないのは、それが押した操作を後ろのページへ通してしまうため
      // 押したのも離したのも外のときだけ (中から外へ引きずって離すと、click はこの要素に来る)
      onClick={(e) => {
        if (pressedOutside && e.target === e.currentTarget) props.onClose(true);
      }}
    >
      <div class={classes.panel}>
        {/* 付いているタグと、探す / 作る入力欄 (Notion と同じく、同じ枠の中に並べる) */}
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
          {/* タグの id (作る行は "create") で対応させる: 取り直した一覧や名前の変更でも行を作り直さない
            (作り直すと、行の中にあったフォーカスが body に落ち、外へ出たものとして閉じてしまう) */}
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
