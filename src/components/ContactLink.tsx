import type { JSX } from "@solidjs/web";

import { CONTACT_EMAIL, CONTACT_URL } from "./contact";

/** 問い合わせ先 (CONTACT_EMAIL) へのメールリンク。children を省略するとアドレスをそのまま表示する */
export function ContactLink(props: { children?: JSX.Element; class?: string }) {
  return (
    <a href={CONTACT_URL} class={props.class}>
      {props.children ?? CONTACT_EMAIL}
    </a>
  );
}
