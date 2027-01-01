import type { JSX } from "@solidjs/web";
import {
  children,
  createContext,
  createSignal,
  createUniqueId,
  onSettled,
  Show,
  useContext,
} from "solid-js";

import classes from "./Menu.module.css";

/** 画面の端からこれだけ離して出す */
const VIEWPORT_PADDING = 5;

const ITEM_SELECTOR = "[data-menu-item]:not(:disabled)";

type MenuContextValue = {
  /** 項目を選んだあとに閉じ、ボタンにフォーカスを戻す */
  closeAfterSelect: () => void;
};
const MenuContext = createContext<MenuContextValue | null>(null);

/**
 * ボタンと、その下に開く項目の一覧 (role="menu")。操作はメニューボタンの作法 (WAI-ARIA APG) に従う:
 * ↑↓ で項目を移り (端で反対側へ回る。使えない項目は飛ばす)、Home / End で最初 / 最後、
 * Esc で閉じてボタンへ戻る。Tab では閉じて、ボタンから次 (Shift+Tab なら前) の要素へ進む
 * (フォーカスを閉じ込めて Tab では何もしない形にしないのは、APG のメニューボタンは閉じて進むため)。
 * 外側を押しても閉じる。
 *
 * body 直下ではなくボタンの隣に描くので、ヘッダー (banner ランドマーク) の中に入る。
 * 位置は CSS でボタンの下の中央に置き、画面からはみ出す分だけ JS で横にずらす。
 * popover 属性 + アンカー位置指定にしないのは、アンカー位置指定が Safari 26 からで、iPhone の古い Safari で位置が崩れるため
 */
export function Menu(props: {
  /** ボタンの名前 (読み上げ用。中身の文字は狭い画面で隠すので aria-label にする) */
  label: string;
  /** ボタンの中身 (アイコンや名前) */
  trigger: JSX.Element;
  /** 開くたびに呼ぶ */
  onOpen?: () => void;
  children: JSX.Element;
}) {
  const [opened, setOpened] = createSignal(false);
  // ポインターで開いたあいだ true。最初の項目 (アカウントを追加) の強調を消す (Menu.module.css の .flat)。
  // Safari は子要素のあるボタンをタップすると、その後の focus() を :focus-visible とみなす
  // (WebKit 241408)。iPhone ではホーム画面から開いた直後のタップがこれに当たり、
  // 一度テキストを編集すると以降は当たらなくなる。:focus-visible では判定できない (HAY-15)
  const [pointerOpened, setPointerOpened] = createSignal(false);
  // 開く click の前に、ポインターかキーかを pointerdown / keydown で覚えておく
  let openedByPointer = false;
  let root!: HTMLDivElement;
  let trigger!: HTMLButtonElement;
  const triggerId = createUniqueId();
  const menuId = createUniqueId();

  const open = () => {
    setOpened(true);
    setPointerOpened(openedByPointer);
    openedByPointer = false;
    props.onOpen?.();
  };
  const close = (options: { returnFocus: boolean }) => {
    setOpened(false);
    // 閉じる前に移す: 項目にフォーカスがあるまま消すと、フォーカスが body に落ちる
    if (options.returnFocus) trigger.focus();
  };

  return (
    <div ref={root} class={classes.root}>
      {/* button にしてキーボード (Tab → Enter / Space) でも開けるようにする */}
      <button
        ref={trigger}
        id={triggerId}
        type="button"
        class={classes.trigger}
        aria-label={props.label}
        aria-haspopup="menu"
        aria-expanded={opened() ? "true" : "false"}
        aria-controls={opened() ? menuId : undefined}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          openedByPointer = true;
        }}
        onKeyDown={(event) => {
          // Enter / Space は続けて click が来る。ポインターのあとでも、キーで開いた扱いにする
          if (event.key === "Enter" || event.key === " ") openedByPointer = false;
        }}
        onClick={() => (opened() ? close({ returnFocus: false }) : open())}
      >
        <span class={classes.triggerContent}>{props.trigger}</span>
      </button>
      <Show when={opened()}>
        <MenuContext value={{ closeAfterSelect: () => close({ returnFocus: true }) }}>
          <Dropdown
            id={menuId}
            labelledBy={triggerId}
            flat={pointerOpened()}
            root={root}
            onClose={() => setOpened(false)}
            onEscapeOrTab={() => close({ returnFocus: true })}
            onKeyMove={() => setPointerOpened(false)}
          >
            {props.children}
          </Dropdown>
        </MenuContext>
      </Show>
    </div>
  );
}

/** 開いている間だけ描く一覧。描いた直後に最初の項目へフォーカスを移し、はみ出す分だけ横にずらす */
function Dropdown(props: {
  id: string;
  labelledBy: string;
  /** 最初の項目の強調を消す (ポインターで開いたとき) */
  flat: boolean;
  /** メニュー全体 (ボタンを含む)。この外を押したら閉じる */
  root: HTMLDivElement;
  /** 外側を押したとき (フォーカスは押した先に任せる) */
  onClose: () => void;
  /** Esc / Tab。閉じてボタンへフォーカスを戻す */
  onEscapeOrTab: () => void;
  /** 修飾キー以外のキーを押したとき */
  onKeyMove: () => void;
  children: JSX.Element;
}) {
  let menu!: HTMLDivElement;

  // 開いたら最初の (使える) 項目へフォーカスを移す。最初の矢印キーの前にフォーカスが項目にあるようにする
  onSettled(() => {
    menu.querySelector<HTMLElement>(ITEM_SELECTOR)?.focus();
  });

  // ボタンの中央の下に置いた一覧が画面からはみ出すなら、その分だけ横にずらす
  onSettled(() => {
    const place = () => {
      menu.style.setProperty("--menu-shift", "0px");
      const rect = menu.getBoundingClientRect();
      const width = document.documentElement.clientWidth;
      const overRight = rect.right - (width - VIEWPORT_PADDING);
      const overLeft = VIEWPORT_PADDING - rect.left;
      const shift = overRight > 0 ? -overRight : overLeft > 0 ? overLeft : 0;
      menu.style.setProperty("--menu-shift", `${shift}px`);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  });

  // 外側を押したら閉じる (フォーカスは押した先に任せる)。ボタンも内側に数える。
  // 外側に数えると、押した pointerdown で閉じ、続く click でまた開いてしまう
  onSettled(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && props.root.contains(event.target)) return;
      props.onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  });

  const onKeyDown = (event: KeyboardEvent) => {
    const items = [...menu.querySelectorAll<HTMLElement>(ITEM_SELECTOR)];
    const current = items.findIndex((item) => item === document.activeElement);
    const focusAt = (index: number) => {
      event.preventDefault();
      items[index]?.focus();
    };
    switch (event.key) {
      case "ArrowDown":
        focusAt(current === -1 ? 0 : (current + 1) % items.length);
        break;
      case "ArrowUp":
        focusAt(current === -1 ? 0 : (current - 1 + items.length) % items.length);
        break;
      case "Home":
        focusAt(0);
        break;
      case "End":
        focusAt(items.length - 1);
        break;
      case "Escape":
        event.preventDefault();
        props.onEscapeOrTab();
        return;
      case "Tab":
        // preventDefault しない: ボタンへ戻したフォーカスから、ブラウザが次 (前) の要素へ進める
        props.onEscapeOrTab();
        return;
    }
    // ポインターで開いたあとでも、キーで項目を動かし始めたら強調を戻す (修飾キーだけでは戻さない)
    if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) props.onKeyMove();
  };

  return (
    // 子は menuitem と見出し・区切りだけにする。menu の子に他の役割の要素があると支援技術が構造を取り違える
    <div
      ref={menu}
      id={props.id}
      role="menu"
      aria-labelledby={props.labelledBy}
      aria-orientation="vertical"
      tabindex={-1}
      class={[classes.dropdown, props.flat && classes.flat]}
      onKeyDown={onKeyDown}
    >
      {props.children}
    </div>
  );
}

type ItemOptions = {
  /** 赤い文字にする (ログアウトやアカウント削除) */
  danger?: boolean;
  onClick?: (event: MouseEvent) => void;
};

/** 項目に共通の属性。button / a に展開する */
function useItemProps(options: ItemOptions) {
  const ctx = useContext(MenuContext);
  return {
    role: "menuitem",
    // 項目は Tab では辿らず、矢印キーで移る
    tabindex: -1,
    "data-menu-item": "",
    get class() {
      return [classes.item, options.danger && classes.danger];
    },
    // 押してもフォーカスを動かさない (ボタンへ戻すのは閉じるときにまとめて行う)
    onMouseDown: (event: MouseEvent) => event.preventDefault(),
    onClick: (event: MouseEvent) => {
      options.onClick?.(event);
      ctx?.closeAfterSelect();
    },
  } as const;
}

/** 押すと処理を行う項目 */
export function MenuItem(
  props: ItemOptions & { disabled?: boolean; leftSection?: JSX.Element; children: JSX.Element },
) {
  const item = useItemProps(props);
  const leftSection = children(() => props.leftSection);
  return (
    <button type="button" disabled={props.disabled} {...item}>
      <Show when={leftSection()}>
        <span class={classes.itemSection}>{leftSection()}</span>
      </Show>
      <span class={classes.itemLabel}>{props.children}</span>
    </button>
  );
}

/** アプリ内のページへの項目 (ルーターが移る) */
export function MenuLink(props: { href: string; children: JSX.Element }) {
  const item = useItemProps({});
  return (
    <a href={props.href} {...item}>
      <span class={classes.itemLabel}>{props.children}</span>
    </a>
  );
}

/** アプリの外 (mailto: など) への項目 */
export function MenuAnchor(props: {
  href: string;
  /** 新しいタブで開く (外部のサイト) */
  newTab?: boolean;
  children: JSX.Element;
}) {
  const item = useItemProps({});
  return (
    <a
      href={props.href}
      target={props.newTab ? "_blank" : undefined}
      rel={props.newTab ? "noopener noreferrer" : undefined}
      {...item}
    >
      <span class={classes.itemLabel}>{props.children}</span>
    </a>
  );
}

/** 項目の上に出す小さな見出し (操作できない) */
export function MenuLabel(props: { children: JSX.Element }) {
  return <div class={classes.label}>{props.children}</div>;
}

export function MenuDivider() {
  return <div class={classes.divider} />;
}
