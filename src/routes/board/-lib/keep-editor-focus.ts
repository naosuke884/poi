// 押したボタンにフォーカスを移さないのは、編集中のエディタ (SectionEditor) が blur すると Markdown 表示に切り替わって
// レイアウトが動き、クリックが押したボタンから外れるため
export const keepEditorFocus = (e: { preventDefault(): void }) => e.preventDefault();
