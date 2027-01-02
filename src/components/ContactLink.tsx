import type { JSX } from "@solidjs/web";

import { CONTACT_EMAIL, CONTACT_URL } from "./contact";

export function ContactLink(props: { children?: JSX.Element; class?: string }) {
  return (
    <a href={CONTACT_URL} class={props.class}>
      {props.children ?? CONTACT_EMAIL}
    </a>
  );
}
