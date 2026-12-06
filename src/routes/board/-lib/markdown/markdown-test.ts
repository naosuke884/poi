import type { Root, RootContent } from "hast";
import { toHtml } from "hast-util-to-html";
import type { PluggableList } from "unified";

import { BOARD_REMARK_PLUGINS } from "./markdown-disable";
import { toSafeHast } from "./pipeline";

/**
 * source を表示と同じ手順 (toSafeHast) で、rehype のプラグインは rehype だけを通して HTML にする。
 * 空要素は <br/> の形、< は &lt; で書く (どちらでも同じ DOM だが、期待する文字列の書き方をそろえる)
 */
export function markdownHtml(
  source: string,
  rehype: PluggableList = [],
  remark: PluggableList = BOARD_REMARK_PLUGINS,
): string {
  return toHtml(toSafeHast(source, { remark, rehype }), {
    closeSelfClosing: true,
    tightSelfClosing: true,
    characterReferences: { useNamedReferences: true },
  });
}

/**
 * source を表示と同じ手順 (toSafeHast) で DOM にする。HTML の文字列を経由せず hast のノードを 1 つずつ作る:
 * innerHTML だと隣り合う文字のノードが 1 つにまとまり、画面に描いたときとノードの区切りが変わる
 */
export function markdownDom(
  source: string,
  rehype: PluggableList = [],
  remark: PluggableList = BOARD_REMARK_PLUGINS,
): HTMLElement {
  const root = document.createElement("div");
  root.append(...toNodes(toSafeHast(source, { remark, rehype })));
  return root;
}

function toNodes(node: Root | RootContent): Node[] {
  switch (node.type) {
    case "root":
      return node.children.flatMap(toNodes);
    case "text":
      return [document.createTextNode(node.value)];
    case "element": {
      // 属性の名前と値の対応 (className → class など) は hast-util-to-html に任せ、要素だけを作る
      const template = document.createElement("template");
      template.innerHTML = toHtml({ ...node, children: [] });
      const el = template.content.firstElementChild!;
      el.append(...node.children.flatMap(toNodes));
      return [el];
    }
    default:
      return [];
  }
}
