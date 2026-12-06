import type { ReactNode } from "react";

import { CONTACT_EMAIL, CONTACT_URL } from "./contact";

/** 問い合わせ先 (CONTACT_EMAIL) へのメールリンク。children を省略するとアドレスをそのまま表示する */
export function ContactLink({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <a href={CONTACT_URL} className={className}>
      {children ?? CONTACT_EMAIL}
    </a>
  );
}
