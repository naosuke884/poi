#!/bin/sh
# push するコミットの差分を AI にレビューさせ、重大な指摘があれば非 0 で終わる。
# lefthook の pre-push から、git の pre-push フックと同じ標準入力
# (`<local ref> <local sha> <remote ref> <remote sha>` の行)を受け取って呼ばれる。
#
# git はホストで動くので、このスクリプトもホストで動く。ホストに Node や jq が無くても動くよう、
# POSIX sh と git だけで書く(timeout コマンドも macOS には無いので使わない)。
set -eu

cd "$(git rev-parse --show-toplevel)"

TIMEOUT_SECONDS=900
ZERO_SHA=0000000000000000000000000000000000000000

fail() {
  echo "review: $*" >&2
  echo "review: push を止めました。" >&2
  exit 1
}

command -v claude >/dev/null 2>&1 || fail "claude コマンドが見つかりません。"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM
: >"$tmp/diff"

while read -r local_ref local_sha remote_ref remote_sha; do
  [ -n "$local_sha" ] || continue
  # ブランチの削除は、レビューするコードが無い
  [ "$local_sha" = "$ZERO_SHA" ] && continue

  if [ "$remote_sha" != "$ZERO_SHA" ] && git cat-file -e "$remote_sha^{commit}" 2>/dev/null; then
    base=$remote_sha
  else
    base=$(git merge-base origin/main "$local_sha" 2>/dev/null) \
      || fail "$local_ref と origin/main の分岐点が見つかりません。git fetch してから push し直してください。"
  fi

  {
    echo "### $local_ref -> $remote_ref ($base..$local_sha)"
    git log --format='commit %H%n%n%B' "$base..$local_sha"
    # lockfile は生成物で、依存を上げると数万行になり、AI の入力の上限を超えて push が止まるので渡さない
    git diff "$base" "$local_sha" -- . ':(exclude)package-lock.json'
  } >>"$tmp/diff"
done

[ -s "$tmp/diff" ] || exit 0

prompt='標準入力は、git push しようとしているコミットのメッセージと差分です。これをレビューしてください。
リポジトリのファイルは読めます。まず AGENTS.md を読み、必要に応じて差分の周りのコードも読んでください。

止めるべき指摘は次の 2 種類だけです。
- バグ: 差分が入れる、あるいは悪化させる誤り(誤動作、クラッシュ、データの消失、セキュリティの穴など)で、具体的な入力や状態で再現できるもの
- AGENTS.md の規約への明らかな違反(コミットメッセージの書式を含む)

好み、細かい改善案、差分より前からある問題、確信の持てない推測は、止めるべき指摘に含めないでください。

指摘ごとに、ファイルと行、何が問題か、どういうときに起きるかを日本語で短く書いてください。
最後の行には、止めるべき指摘が 1 つでもあれば「VERDICT: FAIL」、無ければ「VERDICT: PASS」とだけ書いてください。'

echo "review: push する差分を AI がレビューしています(数分かかります)..." >&2

# AI を呼ぶのはここだけ。読み取りの道具だけを渡す。
# プロジェクトの設定(.claude/settings.json)を読ませないのは、その SessionStart のフックやプラグインを
# レビューのたびに動かさないため
claude -p "$prompt" \
  --tools "Read,Grep,Glob" \
  --strict-mcp-config \
  --setting-sources user \
  --no-session-persistence \
  <"$tmp/diff" >"$tmp/out" 2>"$tmp/err" &
pid=$!

# timeout コマンドの代わり。時間切れなら claude を止め、印のファイルを残す
(
  sleep "$TIMEOUT_SECONDS"
  touch "$tmp/timed_out"
  kill "$pid" 2>/dev/null
) >/dev/null 2>&1 &
# ↑ 出力をつながないのは、残った sleep が lefthook の出力のパイプを開いたままにし、push を待たせないため
watchdog=$!

status=0
wait "$pid" || status=$?
kill "$watchdog" 2>/dev/null || true
wait "$watchdog" 2>/dev/null || true

[ -e "$tmp/timed_out" ] && fail "レビューが ${TIMEOUT_SECONDS} 秒で終わりませんでした。"
if [ "$status" -ne 0 ]; then
  cat "$tmp/err" >&2
  fail "claude が終了コード $status で失敗しました。"
fi

cat "$tmp/out"

# claude -p は指摘があっても 0 で終わるので、合否は出力の最後の VERDICT 行で決める
verdict=$(grep -E '^[[:space:]]*VERDICT: (PASS|FAIL)[[:space:]]*$' "$tmp/out" | tail -n 1 | tr -d '[:space:]')
case $verdict in
  VERDICT:PASS) exit 0 ;;
  VERDICT:FAIL) fail "重大な指摘があります。直してから push し直してください。" ;;
  *) fail "レビューの結果(VERDICT の行)を読み取れませんでした。" ;;
esac
