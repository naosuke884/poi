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

const VIEWPORT_PADDING = 5;

const ITEM_SELECTOR = "[data-menu-item]:not(:disabled)";

type MenuContextValue = {
  closeAfterSelect: () => void;
};
const MenuContext = createContext<MenuContextValue | null>(null);

/**
 * Tab でフォーカスを閉じ込めて何もしない形にしないのは、APG のメニューボタンは閉じて次の要素へ進むため。
 * body 直下に描かないのは、ヘッダー (banner ランドマーク) の外に出るため。
 * popover 属性 + アンカー位置指定にしないのは、アンカー位置指定が Safari 26 からで、iPhone の古い Safari で位置が崩れるため
 */
export function Menu(props: {
  // 中身の文字をボタンの名前にしないのは、狭い画面で隠すため
  label: string;
  trigger: JSX.Element;
  onOpen?: () => void;
  children: JSX.Element;
}) {
  const [opened, setOpened] = createSignal(false);
  // :focus-visible で判定しないのは、Safari は子要素のあるボタンをタップしたあとの focus() を
  // :focus-visible とみなすため (WebKit 241408, HAY-15)
  const [pointerOpened, setPointerOpened] = createSignal(false);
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
    // 一覧を消してから移さないのは、項目にフォーカスがあるまま消すと、フォーカスが body に落ちるため
    if (options.returnFocus) trigger.focus();
  };

  return (
    <div ref={root} class={classes.root}>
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

function Dropdown(props: {
  id: string;
  labelledBy: string;
  flat: boolean;
  root: HTMLDivElement;
  onClose: () => void;
  onEscapeOrTab: () => void;
  onKeyMove: () => void;
  children: JSX.Element;
}) {
  let menu!: HTMLDivElement;

  onSettled(() => {
    menu.querySelector<HTMLElement>(ITEM_SELECTOR)?.focus();
  });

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

  // ボタンを外側に数えないのは、押した pointerdown で閉じ、続く click でまた開いてしまうため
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
        // preventDefault しないのは、ボタンへ戻したフォーカスから、ブラウザに次 (前) の要素へ進めさせるため
        props.onEscapeOrTab();
        return;
    }
    if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) props.onKeyMove();
  };

  return (
    // menuitem と見出し・区切りのほかの役割の要素を子に置かないのは、支援技術が構造を取り違えるため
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
  danger?: boolean;
  onClick?: (event: MouseEvent) => void;
};

function useItemProps(options: ItemOptions) {
  const ctx = useContext(MenuContext);
  return {
    role: "menuitem",
    tabindex: -1,
    "data-menu-item": "",
    get class() {
      return [classes.item, options.danger && classes.danger];
    },
    onMouseDown: (event: MouseEvent) => event.preventDefault(),
    onClick: (event: MouseEvent) => {
      options.onClick?.(event);
      ctx?.closeAfterSelect();
    },
  } as const;
}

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

export function MenuLink(props: { href: string; children: JSX.Element }) {
  const item = useItemProps({});
  return (
    <a href={props.href} {...item}>
      <span class={classes.itemLabel}>{props.children}</span>
    </a>
  );
}

export function MenuAnchor(props: { href: string; newTab?: boolean; children: JSX.Element }) {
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

export function MenuLabel(props: { children: JSX.Element }) {
  return <div class={classes.label}>{props.children}</div>;
}

export function MenuDivider() {
  return <div class={classes.divider} />;
}
