import {
  APP_PATHS,
  BOARD_TITLE,
  pageTitle,
  SITE_ORIGIN,
  SUB_PAGES,
  TOP_DESCRIPTION,
} from "@shared/site";

export type PageHead = { title: string; description: string; url: string };

export function subPageHead(pathname: string): PageHead | undefined {
  // 板の canonical をトップのままにしないのは、noindex と食い違うため (issue #156)
  if ((APP_PATHS as readonly string[]).includes(pathname)) {
    return { title: BOARD_TITLE, description: TOP_DESCRIPTION, url: `${SITE_ORIGIN}${pathname}` };
  }
  if (!Object.hasOwn(SUB_PAGES, pathname)) return undefined;
  const page = SUB_PAGES[pathname as keyof typeof SUB_PAGES];
  return {
    title: pageTitle(page.name),
    description: page.description,
    url: `${SITE_ORIGIN}${pathname}`,
  };
}

const escapeAttr = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

// HTMLRewriter を使わないのは、index.html は小さく形も決まっていて、文字列で置き換えれば Vitest の node 環境でもそのまま試せるため
export function applyPageHead(html: string, head: PageHead): string {
  const title = escapeAttr(head.title);
  const description = escapeAttr(head.description);
  const url = escapeAttr(head.url);
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(")/, `$1${description}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${title}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${description}$2`)
    .replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${url}$2`)
    .replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${url}$2`);
}
