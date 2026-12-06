import type { Root } from "hast";
import { urlAttributes } from "html-url-attributes";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { type PluggableList, type Processor, unified } from "unified";
import { visit } from "unist-util-visit";

import { rehypeBlankLines } from "./markdown-blank-lines";
import { BOARD_REMARK_PLUGINS } from "./markdown-disable";
import { rehypeHeadingMarks } from "./markdown-heading-marks";
import { rehypeLinkLabels } from "./markdown-link-labels";
import { rehypeSourcePositions } from "./markdown-source-offset";

/** Markdown を hast にするときに通すプラグイン */
export type MarkdownPlugins = { remark: PluggableList; rehype: PluggableList };

/** 板の表示 (MarkdownView) のプラグイン */
export const BOARD_MARKDOWN_PLUGINS: MarkdownPlugins = {
  remark: BOARD_REMARK_PLUGINS,
  rehype: [rehypeSourcePositions, rehypeBlankLines, rehypeHeadingMarks, rehypeLinkLabels],
};

// 書いてよいプロトコル。これ以外 (javascript: など) の URL は空にする (React 版で使っていた react-markdown 10 の既定と同じ)
const SAFE_PROTOCOL = /^(https?|ircs?|mailto|xmpp)$/i;

const processors = new WeakMap<MarkdownPlugins, Processor<never, never, Root>>();

function processorFor(plugins: MarkdownPlugins) {
  let processor = processors.get(plugins);
  if (!processor) {
    // 型は使い方 (runSync が hast の Root を返す) に合わせる。unified の型はプラグインの列からは辿れない
    processor = unified()
      .use(remarkParse)
      .use(plugins.remark)
      .use(remarkRehype, { allowDangerousHtml: true })
      .use(plugins.rehype)
      .freeze() as unknown as Processor<never, never, Root>;
    processors.set(plugins, processor);
  }
  return processor;
}

/**
 * Markdown を表示用の hast にする。生の HTML は要素にせず文字のまま見せ、http(s)・mailto など以外のプロトコルの
 * URL は空にする (React 版で使っていた react-markdown 10 の既定のうち、板が頼っていたもの)。
 * plugins は表示 (MarkdownView) と同じものが既定。一部のプラグインだけで確かめるときに変える
 */
export function toSafeHast(content: string, plugins = BOARD_MARKDOWN_PLUGINS): Root {
  const processor = processorFor(plugins);
  // 元のテキストも渡す: 見出しの記号やリンクの表示を作るプラグインは file.value から読む
  const tree = processor.runSync(processor.parse(content), content) as Root;
  visit(tree, (node, index, parent) => {
    if (node.type === "raw" && parent && typeof index === "number") {
      parent.children[index] = { type: "text", value: node.value };
      return index;
    }
    if (node.type !== "element") return;
    for (const [name, tags] of Object.entries(urlAttributes)) {
      if (!Object.hasOwn(node.properties, name)) continue;
      if (tags === null || tags.includes(node.tagName)) {
        node.properties[name] = safeUrl(String(node.properties[name] || ""));
      }
    }
  });
  return tree;
}

/** URL を、プロトコルが安全なもの (または相対) ならそのまま、そうでなければ空にする */
function safeUrl(value: string): string {
  const colon = value.indexOf(":");
  const questionMark = value.indexOf("?");
  const numberSign = value.indexOf("#");
  const slash = value.indexOf("/");
  if (
    // プロトコルが無ければ相対
    colon === -1 ||
    // 最初の : が ? # / より後なら、それはプロトコルではない
    (slash !== -1 && colon > slash) ||
    (questionMark !== -1 && colon > questionMark) ||
    (numberSign !== -1 && colon > numberSign) ||
    SAFE_PROTOCOL.test(value.slice(0, colon))
  ) {
    return value;
  }
  return "";
}
