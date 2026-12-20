/**
 * セクションの持ち出し (コピー)。
 * コピーは Markdown のテキストをそのままクリップボードへ。絞り込みのバーからは、出ているセクションをまとめて 1 つのテキストにする
 */

export async function copySectionText(content: string): Promise<void> {
  await navigator.clipboard.writeText(content);
}

/**
 * 複数のセクションを、板の並びのまま 1 つのテキストにする。間は空行 1 つ。
 * 各セクションの頭と末尾の空行は落とす (板の上でカードの高さを揃えるために残した空行が、つなぎ目で何行も続かないように)。
 * 書いていない (空白だけの) セクションは入れない
 */
export function joinSectionsText(contents: readonly string[]): string {
  return contents
    .filter((c) => c.trim() !== "")
    .map((c) => c.replace(/^(?:[ \t]*\n)+/, "").trimEnd())
    .join("\n\n");
}
