#!/usr/bin/env bash
#   scripts/dev-server.sh start    # 起動 (既に応答していれば何もしない)
#   scripts/dev-server.sh stop     # 止める (このスクリプトで起動したものだけ)
#   scripts/dev-server.sh restart
#   scripts/dev-server.sh status
#   scripts/dev-server.sh logs     # ログを追う (Ctrl+C で抜ける)
set -euo pipefail

cd "$(dirname "$0")/.."

PORT=5173
LOG="${DEV_SERVER_LOG:-/tmp/poi-dev-server.log}"
PIDFILE="${DEV_SERVER_PIDFILE:-/tmp/poi-dev-server.pid}"

# プロセスではなく HTTP で見るのは、vite が起動していても workerd が落ちるとリクエストが返らなくなるため
responding() {
  curl -s -o /dev/null --max-time 3 "http://localhost:${PORT}/"
}

SUPERVISOR_NAME=poi-dev-server

# コンテナを再起動すると /tmp の PIDFILE は残ったまま pid だけ別のプロセスに再利用されうるので、生存だけでなく中身も見る
supervisor_pid() {
  local pid
  pid=$(cat "$PIDFILE" 2>/dev/null || true)
  if [[ -n "$pid" ]] && tr '\0' '\n' <"/proc/${pid}/cmdline" 2>/dev/null | grep -qx "$SUPERVISOR_NAME"; then
    echo "$pid"
  fi
}

start() {
  if responding; then
    echo "dev server is already responding on :${PORT}"
    return 0
  fi
  if [[ -n "$(supervisor_pid)" ]]; then
    echo "dev server is starting (or hung); see ${LOG}, or run: $0 restart" >&2
    return 1
  fi
  if [[ ! -d node_modules ]]; then
    echo "[dev-server] node_modules が無いので npm ci します" | tee -a "$LOG"
    npm ci >>"$LOG" 2>&1
  fi
  # setsid で新しいプロセスグループにしないと、呼び出し元のセッション終了 (SIGHUP) で止まり、
  # stop でグループ (npm → vite → workerd) をまとめて止めることもできない
  setsid bash -c '
    while :; do
      echo "[dev-server] $(date -Is) starting npm run dev"
      npm run dev
      rc=$?
      echo "[dev-server] $(date -Is) exited (${rc}); restarting in 2s"
      sleep 2
    done
  ' "$SUPERVISOR_NAME" >>"$LOG" 2>&1 </dev/null &
  echo $! >"$PIDFILE"
  for _ in $(seq 1 60); do
    if responding; then
      echo "dev server is up: http://localhost:${PORT}/ (log: ${LOG})"
      return 0
    fi
    sleep 1
  done
  echo "dev server did not respond within 60s; see ${LOG}" >&2
  return 1
}

stop() {
  local pid
  pid=$(supervisor_pid)
  if [[ -z "$pid" ]]; then
    echo "dev server (started by this script) is not running"
    rm -f "$PIDFILE"
    return 0
  fi
  # 別ユーザー (コンテナ起動時の root など) が起動したものは止められないので、黙って成功扱いにしない
  if ! kill -TERM -- "-${pid}"; then
    echo "failed to stop dev server (pid ${pid}); it may have been started by another user" >&2
    return 1
  fi
  # ループ本体ではなくグループ全体が消えたかで待つのは、ループ本体は TERM ですぐ死ぬため
  for _ in $(seq 1 10); do
    kill -0 -- "-${pid}" 2>/dev/null || break
    sleep 1
  done
  kill -KILL -- "-${pid}" 2>/dev/null || true
  rm -f "$PIDFILE"
  echo "dev server stopped"
}

status() {
  local pid
  pid=$(supervisor_pid)
  if responding; then
    echo "responding on :${PORT}${pid:+ (supervisor pid ${pid})}"
  elif [[ -n "$pid" ]]; then
    echo "supervisor running (pid ${pid}) but :${PORT} is not responding; see ${LOG}"
    return 1
  else
    echo "not running"
    return 1
  fi
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  restart) stop; start ;;
  status) status ;;
  logs) exec tail -n 50 -F "$LOG" ;;
  *)
    echo "usage: $0 {start|stop|restart|status|logs}" >&2
    exit 2
    ;;
esac
