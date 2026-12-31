import type { TagIcon } from "@shared/constants";
import { createSignal, onCleanup, Show, untrack } from "solid-js";

import type { EditableSection } from "../../../-lib/data/board";
import type { Tag } from "../../../-lib/data/tags";
import type { EditAnchor } from "../../../-lib/editor/section-editor-view";
import type { PinDay } from "../../../-lib/pin";
import { copySectionText } from "../../../-lib/section-export";
import { DayTimer } from "./DayTimer";
import { LifeLabel } from "./LifeLabel";
import { MarkdownView } from "./MarkdownView";
import {
  SectionActions,
  SectionDeleteButton,
  SectionMoveDayButton,
  SectionPinButton,
  SectionTagButton,
  SectionTagLabel,
} from "./SectionActions";
import { SectionEditor, type SectionEditorHandle } from "./SectionEditor";
import { SectionTags } from "./SectionTags";
import { SectionToolbar } from "./SectionToolbar";

import classes from "./SectionRow.module.css";

/**
 * セクションへの操作 (Board が持つ)。どれも対象のセクションの key を受け取る。
 * エディタの境界 (先頭 / 末尾 / 最初 / 最後の行) の判定は SectionEditor が行い、ここは何をするかだけ
 */
export type SectionHandlers = {
  /** 入力 (空行をいくつ続けても、同じセクションの中の空行) */
  change(key: string, value: string): void;
  /** エディタにフォーカスが入った */
  startEditing(key: string): void;
  /** エディタからフォーカスが外れた */
  blur(key: string, anchor: EditAnchor | null): void;
  /** Esc で編集をやめた */
  exitEditing(key: string): void;
  /** 最初 / 最後の行で ↑↓ (隣へ移る)。移る先が無ければ false */
  arrowUpAtFirstLine(key: string): boolean;
  arrowDownAtLastLine(key: string): boolean;
  /** Markdown 表示のクリック / Enter で、その位置の編集へ */
  edit(key: string, pos: number): void;
  /** Markdown 表示のチェックボックスを押した (itemStart はその項目の元テキストの位置、checked は押した後の状態) */
  toggleTask(key: string, itemStart: number, checked: boolean): void;
  /** Markdown 表示にフォーカスがあるときの ↑↓ (隣の表示へ)。移る先が無ければ false */
  navigateView(key: string, dir: -1 | 1): boolean;
  /** 削除。viaKeyboard はキーボード (や支援技術) で押した (click の detail が 0) */
  remove(key: string, viaKeyboard: boolean): void;
  /** このセクションに書ける文字数 (エディタが入力のたびに聞く) */
  maxLength(key: string): number;
  /** タグ (の id) を付ける (null は外す) */
  setTag(key: string, tagId: string | null): void;
  /** ピンを留める / 外す (今日の棚にも明日の棚にも無ければ今日の棚へ、どちらかにあれば外す) */
  togglePin(key: string): void;
  /** 今日の棚から明日の棚へ送る */
  sendToTomorrow(key: string): void;
  /** 明日の棚から今日の棚へ戻す */
  backToToday(key: string): void;
  /**
   * 登録済みのタグをサーバから取り直す (別の端末での登録・削除を反映する)。結果は取り直した一覧。
   * 一覧そのものは BoardTagsContext から読む
   */
  reloadTags(): Promise<Tag[]>;
  /**
   * タグを登録する / 名前を変える / 登録を消す (消したタグはセクションからも外れる)。結果は変えた後の一覧。
   * 失敗したら、画面に出せる文言の Error
   */
  registerTag(name: string): Promise<Tag[]>;
  renameTag(tag: Tag, newName: string): Promise<Tag[]>;
  unregisterTag(id: string): Promise<Tag[]>;
};

/** key → 要素の控え (useSectionFocus)。描いている要素をここに登録する */
export type SectionRefs = {
  boxes: Map<string, HTMLDivElement>;
  views: Map<string, HTMLDivElement>;
  editors: Map<string, SectionEditorHandle>;
};

/**
 * map の key に、描いている間だけ登録する ref コールバックを返す (呼んだ部品が片付くときに外す)。
 * 外すのは自分が登録したものが残っているときだけ: 作り直すときは、新しい要素の登録が古い要素の片付けより先に来る
 */
function useRegister<T>(map: Map<string, T>, key: string) {
  let registered: T | undefined;
  // onSettled の返す片付けにはしない: 登録は ref (落ち着く前) で行うので、落ち着く前に消えたときも外せるように
  onCleanup(() => {
    if (registered !== undefined && map.get(key) === registered) map.delete(key);
  });
  return (el: T) => {
    registered = el;
    map.set(key, el);
  };
}

/**
 * 板の 1 セクション: 上の行 (残り日数 + ピン / タグ / コピー / 削除) と、本文。タグを選ぶ欄は上の行の下に開く。
 * 本文は編集中ならエディタ (SectionEditor)、それ以外は Markdown 表示 (空のセクションは常にエディタ)。
 * Board は key で対応させて並べるので (issue #114)、入力で section が新しいオブジェクトになっても作り直されず、
 * 変わったところだけが描き変わる
 */
export function SectionRow(props: {
  section: EditableSection;
  /** 画面に出ている中で何番目か (0 始まり。読み上げの名前「セクション N」に使う) */
  index: number;
  editing: boolean;
  readOnly: boolean;
  /** エディタのプレースホルダ (セクションが 1 つだけのとき) */
  placeholder: string | undefined;
  /**
   * 付いているタグの名前とアイコン。付いていないか、登録に無い id (別の場所で登録を消された) なら undefined
   * (タグなしとして見せる)
   */
  tagName: string | undefined;
  tagIcon: TagIcon | undefined;
  /** どの棚に留まっているか (外れる時刻を過ぎていれば null) */
  pin: PinDay | null;
  /**
   * 棚 (留めているメモの並び) のどこに描くか。棚の外なら undefined。
   * head は棚の先頭のカードで、その上に棚の頭 (タイマーとメモの数) を描く。place は棚の最後のカードかどうか。
   * size はその棚のカードの数
   */
  shelf: { day: PinDay; head: boolean; place: "middle" | "last"; size: number } | undefined;
  /** 今の時刻 (棚の頭のタイマーに使う) */
  now: number;
  handlers: SectionHandlers;
  refs: SectionRefs;
}) {
  // 並びの中での対応に使う key は、この行が描いている間は変わらない
  const key = untrack(() => props.section.key);
  // 控えの入れ物は板が開いている間は同じ
  const refs = untrack(() => props.refs);
  const h = (): SectionHandlers => props.handlers;
  const label = () => `セクション ${props.index + 1}`;
  const empty = () => props.section.content.trim() === "";
  // タグを選ぶポップオーバーを開いているか。開くのはカードの上の行のタグのボタンで、閉じたらフォーカスをそこへ戻せるよう控えておく
  const [pickingTag, setPickingTag] = createSignal(false);
  let tagButton: HTMLButtonElement | undefined;
  let pinButton: HTMLButtonElement | undefined;
  let moveDayButton: HTMLButtonElement | undefined;
  // 空のセクションは保存されないので、タグも付けられない (付けても残らない)
  const canTag = () => !props.readOnly && !empty();
  // Markdown 表示を出しているか (編集中と空のセクションはエディタ)
  const showView = () => (props.readOnly || !props.editing) && !empty();

  const registerBox = useRegister(refs.boxes, key);
  /** Markdown 表示 (描いている間だけ views に登録する) */
  const View = () => {
    const register = useRegister(refs.views, key);
    return (
      <MarkdownView
        content={props.section.content}
        aria-label={label()}
        onEdit={props.readOnly ? undefined : (pos) => h().edit(key, pos)}
        onToggleTask={
          props.readOnly
            ? undefined
            : (itemStart, checked) => h().toggleTask(key, itemStart, checked)
        }
        onNavigate={props.readOnly ? undefined : (dir) => h().navigateView(key, dir)}
        ref={register}
      />
    );
  };
  /** エディタ (描いている間だけ editors に登録する) */
  const Editor = () => {
    const register = useRegister(refs.editors, key);
    return (
      <SectionEditor
        aria-label={label()}
        // Tab がインデントに使われて外へ出ないので、抜け方 (Esc) を読み上げでも案内する。
        // 名前に入れるとフォーカスのたびに読まれるので説明 (aria-describedby) にする (#127)
        description="Esc で編集をやめる"
        placeholder={props.placeholder}
        value={props.section.content}
        onChange={(value) => h().change(key, value)}
        onFocus={() => h().startEditing(key)}
        onBlur={(anchor) => h().blur(key, anchor)}
        onArrowUpAtFirstLine={() => h().arrowUpAtFirstLine(key)}
        onArrowDownAtLastLine={() => h().arrowDownAtLastLine(key)}
        onEscape={() => h().exitEditing(key)}
        getMaxLength={() => h().maxLength(key)}
        readOnly={props.readOnly}
        ref={register}
      />
    );
  };

  return (
    // 棚の面は、留めているカードの外側 (data-section) を 1 枚ずつ塗ってつなげて描く (Board.module.css)。
    // 棚を 1 つの要素で囲まないのは、囲むと棚に出入りするカードが別の親へ移って作り直され、
    // 編集中のエディタとフォーカスが失われるため
    <div
      data-section
      data-shelf={props.shelf?.place}
      data-shelf-day={props.shelf?.day}
      data-shelf-head={props.shelf?.head ? "" : undefined}
      ref={registerBox}
      class={classes.section}
    >
      {/* 棚の頭: 棚の残りで減るタイマーとメモの数。棚の先頭のカードの上に、同じ面の上に描く */}
      <Show when={props.shelf?.head && props.shelf}>
        {(shelf) => (
          <div class={classes.shelfHead}>
            <DayTimer now={props.now} day={shelf().day} count={shelf().size} />
          </div>
        )}
      </Show>
      {/* カード: 上の行 (残り日数と操作) と本文をひとまとまりの面に載せる。
          外側 (data-section) はスクロールの位置合わせを受け持つ */}
      <div class={[classes.card, props.editing && !props.readOnly && classes.editingCard]}>
        {/* 上の行: 左に残り日数、右端にタグ / コピー / 削除 */}
        <div class={classes.topRow}>
          <LifeLabel expiresAt={props.section.expiresAt} />
          <span class={classes.spacer} />
          {/* ピンは書いてあるメモだけ (空のセクションは保存されないので、留めても残らない)。閲覧のみでは出さない */}
          <Show when={canTag() && props.pin}>
            {(pin) => (
              <SectionMoveDayButton
                subject={label()}
                pin={pin()}
                onClick={() => {
                  // 押したボタンは逆向きに変わるので、続けて押して戻さないよう、
                  // 先にフォーカスを同じメモのピンへ移しておく (カードが動いても useFocusAcrossMoves がそこへ戻す)。
                  // マウスで押したときはボタンにフォーカスが無く、編集中のエディタに残っている (keepEditorFocus) ので動かさない
                  if (moveDayButton !== undefined && document.activeElement === moveDayButton) {
                    pinButton?.focus();
                  }
                  if (pin() === "today") h().sendToTomorrow(key);
                  else h().backToToday(key);
                }}
                ref={(el) => {
                  moveDayButton = el;
                }}
              />
            )}
          </Show>
          <Show when={canTag()}>
            <SectionPinButton
              subject={label()}
              pin={props.pin}
              onClick={() => h().togglePin(key)}
              ref={(el) => {
                pinButton = el;
              }}
            />
          </Show>
          {/* 閲覧のみでも、付いているタグは見せる (押せない札)。空のセクションには出さない */}
          <Show when={props.readOnly && !empty() && props.tagName !== undefined}>
            <SectionTagLabel tag={props.tagName!} icon={props.tagIcon} />
          </Show>
          <Show when={canTag()}>
            <SectionTagButton
              subject={label()}
              tag={props.tagName ?? null}
              icon={props.tagIcon}
              expanded={pickingTag()}
              onClick={() => {
                if (!pickingTag()) {
                  setPickingTag(true);
                  return;
                }
                // 閉じるときは、先にフォーカスをこのボタンへ (ボタンは押してもフォーカスを取らないので、ポップオーバーの中に
                // あったフォーカスがポップオーバーと一緒に消え、body に落ちる)。開閉を切り替える (!open) にしないのは、
                // フォーカスを移したときにポップオーバーが「外へ出た」として先に閉じ、切り替えでまた開くため
                tagButton?.focus();
                setPickingTag(false);
              }}
              ref={(el) => {
                tagButton = el;
              }}
            />
          </Show>
          <Show when={!empty()}>
            <SectionActions
              subject={label()}
              onCopy={() => copySectionText(props.section.content)}
            />
          </Show>
          <Show when={!props.readOnly}>
            <SectionDeleteButton
              subject={label()}
              onDelete={(viaKeyboard) => h().remove(key, viaKeyboard)}
            />
          </Show>
          {/* タグを選ぶ欄。マウスの端末では上の行の右端の下に浮かせる (位置の基準は上の行) */}
          <Show when={pickingTag() && canTag()}>
            <SectionTags
              subject={label()}
              tagId={props.section.tagId}
              handlers={h()}
              onSelect={(tag) => h().setTag(key, tag)}
              onClose={(refocus) => {
                setPickingTag(false);
                if (refocus) tagButton?.focus();
              }}
            />
          </Show>
        </div>
        <Show when={showView()} fallback={<Editor />}>
          <View />
        </Show>
        {/* 編集中だけ、本文の下に書式のツールバーを出す */}
        <Show when={props.editing && !props.readOnly}>
          <SectionToolbar
            subject={label()}
            run={(command) => refs.editors.get(key)?.run(command)}
          />
        </Show>
      </div>
    </div>
  );
}
