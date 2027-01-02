import type { MarkdownPass, MdElement, MdNode, MdRoot } from "./markdown-tree";

export const shortenLinkLabels: MarkdownPass = (tree, source) => {
  const visit = (node: MdRoot | MdElement) => {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (child.tag === "a") {
        if (isBareUrl(source, child)) shortenLink(child);
      } else visit(child);
    }
  };
  visit(tree);
};

// [text](url) を縮めないのは、表示の文字が URL でも、書いた人がそう見せたい文字なため
function isBareUrl(source: string, a: MdElement): boolean {
  const [text, ...others] = a.children;
  if (text?.type !== "text" || others.length > 0 || a.from === undefined || a.to === undefined)
    return false;
  const written = source.slice(a.from, a.to);
  return written === text.value || written === `<${text.value}>`;
}

function shortenLink(a: MdElement) {
  const href = a.attrs.href;
  if (typeof href !== "string") return;
  const label = urlLabel(href);
  if (!label) return;
  a.attrs["data-link-label"] = "";
  const span = (attr: string, value: string): MdNode => ({
    type: "element",
    tag: "span",
    attrs: { [attr]: "" },
    children: [{ type: "text", value }],
  });
  a.children = label.rest
    ? [span("data-link-host", label.host), span("data-link-rest", label.rest)]
    : [span("data-link-host", label.host)];
}

const TRACKING_PARAM =
  /^(?:utm_.+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|yclid|igshid|mc_cid|mc_eid|si)$/;

const MAX_PATH_SEGMENTS = 3;

function urlLabel(href: string): { host: string; rest: string } | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const host = url.host.replace(/^www\./, "");
  const segments = url.pathname.split("/").filter(Boolean).map(decode);
  // パスの末尾を … で切らないのは、記事のスラッグや番号は末尾にあることが多いため
  const path =
    segments.length > MAX_PATH_SEGMENTS
      ? [...segments.slice(0, 2), "…", segments.at(-1)]
      : segments;
  // クエリを decode に通さないのは、URLSearchParams が %XX と + を戻した値を返すため
  const params = [...url.searchParams].filter(([key]) => !TRACKING_PARAM.test(key));
  const query = params.map(([key, value]) => (value ? `${key}=${value}` : key)).join("&");
  const rest =
    (path.length > 0 ? `/${path.join("/")}` : "") +
    (query ? `?${query}` : "") +
    (url.hash.length > 1 ? decode(url.hash) : "");
  return { host, rest };
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
