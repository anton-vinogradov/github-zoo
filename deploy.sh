#!/usr/bin/env bash
# Deploy the working tree, or publish a checked main commit on the configured host.
#
#   GITHUB_ZOO_HOST=user@dashboard ./deploy.sh
#   ./deploy.sh user@dashboard
#
# The host is never written down here: this repository is public, and the CI
# refuses any commit that names a real address.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
auto_host=""
if [[ -e .git ]]; then
  auto_host="$(git config --local --default '' --get github-zoo.autoPushHost)"
fi
HOST="${1:-${GITHUB_ZOO_HOST:-$auto_host}}"
if [ -z "$HOST" ]; then
  echo "куда выкладывать? GITHUB_ZOO_HOST=user@host ./deploy.sh" >&2
  exit 2
fi
DIR="${GITHUB_ZOO_DIR:-/opt/github-zoo}"
port="${GITHUB_ZOO_PORT:-8817}"

fail() { echo "✗ $*" >&2; exit 1; }

check_checkout() {
  local changes
  changes="$(git status --porcelain --untracked-files=normal)"
  [[ -z "$changes" && "$(git branch --show-current)" == main && "$(git rev-parse HEAD)" == "$revision" ]] ||
    fail "Нужна чистая ветка main с проверяемым коммитом $revision"
}

origin_main() {
  git ls-remote --exit-code origin refs/heads/main | cut -f1
}

if [[ "$HOST" == "$auto_host" ]]; then
  auto_dir="$(git config --local --default /opt/github-zoo --get github-zoo.autoPushDir)"
  auto_port="$(git config --local --default 8817 --get github-zoo.autoPushPort)"
  [[ "$DIR" == "$auto_dir" && "$port" == "$auto_port" ]] ||
    fail "Каталог или порт отличаются от настроек автопуша"
  [[ "$HOST" != -* && "$DIR" =~ ^/[a-zA-Z0-9_./-]+$ && "$port" =~ ^[0-9]+$ ]] ||
    fail "Проверьте адрес сервера, каталог и порт"
  revision="$(git rev-parse HEAD)"
  check_checkout
  url="$(git remote get-url origin)"
  [[ "$(git remote get-url --push --all origin)" == "$url" ]] ||
    fail "Для чтения и записи origin нужен один и тот же URL"
  base="$(origin_main)"
  git merge-base --is-ancestor "$base" "$revision" ||
    fail "Локальная main отстаёт или расходится с origin/main. Сначала обновите ветку"

  # A later commit can remove a token without removing it from the pushed history.
  commits="$(git rev-list "$base..$revision")"
  pattern='10\.(88|77|66|67)\.[0-9]+\.[0-9]+|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,}|[0-9]{8,10}:AA[A-Za-z0-9_-]{30,}'
  for sha in $commits; do
    if git grep -qIE "$pattern" "$sha" -- || [[ $? != 1 ]] || [[ "$(git log -1 --format=%B "$sha")" =~ $pattern ]]; then
      fail "Проверьте коммит $sha на токены и адреса перед публикацией"
    fi
  done
  command -v node >/dev/null || fail "Для тестов интерфейса нужен Node.js"
  if [[ -x .venv/bin/python3 ]]; then export PATH="$ROOT/.venv/bin:$PATH"; fi
  python3 -c 'import json; json.load(open("collector/config.example.json"))'
fi

echo "== проверки перед выкладкой"
if command -v shellcheck >/dev/null 2>&1; then
  shellcheck --shell=bash install.sh deploy.sh
  echo "   shellcheck: чисто"
elif [[ "$HOST" == "$auto_host" ]]; then
  fail "Для автопуша нужен ShellCheck"
else
  echo "   shellcheck не установлен — пропускаю (CI всё равно проверит)"
fi
if python3 -c "import pytest" 2>/dev/null; then
  python3 -m pytest tests/ -q
elif [[ "$HOST" == "$auto_host" ]]; then
  fail "Для автопуша нужен pytest"
else
  echo "   pytest не установлен — пропускаю (CI всё равно проверит)"
fi
python3 -m compileall -q collector

if [[ "$HOST" == "$auto_host" ]]; then
  check_checkout
  # The host receives the exact commit via SSH. GitHub credentials stay here.
  # shellcheck disable=SC2029
  server_url="$(ssh "$HOST" "git -C '$DIR' remote get-url origin")"
  [[ "$server_url" == "$url" ]] || fail "На сервере другой origin"
  echo "== выкладываю $revision на $HOST:$DIR"
  git -c push.followTags=false push "$HOST:$DIR" "$revision:refs/deploy/$revision"
  # shellcheck disable=SC2029
  ssh "$HOST" "cd '$DIR' && python3 - '$revision' '$port'" < scripts/deploy_main.py

  echo "== сервер прошёл проверки, публикую $revision"
  check_checkout
  [[ "$(git remote get-url --push --all origin)" == "$url" && "$(origin_main)" == "$base" ]] ||
    fail "После выкладки изменился origin или main. Публикация остановлена"
  git -c push.followTags=false -c remote.origin.mirror=false push origin "$revision:refs/heads/main"
  [[ "$(origin_main)" == "$revision" ]] || fail "Не удалось подтвердить публикацию в main"
  echo "== готово, на сервере и в origin/main один коммит $revision"
  exit 0
fi

commit="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
dirty=""
if ! git diff --quiet HEAD 2>/dev/null; then
  dirty=" +правки-вне-коммита"
  echo "   ⚠ рабочее дерево грязное: выкладывается код, которого нет в коммите"
fi
stamp="$(date +%Y-%m-%dT%H:%M:%S%z)"

echo "== выкладываю на $HOST:$DIR"
# The paths expand here on purpose: they name a directory on that host, and
# this side is the only one that knows which host was asked for.
# shellcheck disable=SC2029
tar czf - collector ui index.html settings.html style.css install.sh \
  --exclude='collector/config.json' --exclude='__pycache__' \
  | ssh "$HOST" "tar xzf - -C '$DIR'"
# shellcheck disable=SC2029
printf '%s\n' "$commit$dirty" "$stamp" | ssh "$HOST" "cat > '$DIR/VERSION'"

echo "== юнит и перезапуск"
# install.sh rather than a bare restart: the unit is generated there and has to
# match the code — the watchdog it declares is fed by this code and would
# restart, every hour, a version that does not feed it.
# shellcheck disable=SC2029
ssh "$HOST" "sudo -n env GZ_KEEP_VERSION=1 '$DIR/install.sh'"

# A service that starts and a dashboard that answers are different claims.
# shellcheck disable=SC2029
if ssh "$HOST" "curl -sf --max-time 15 http://127.0.0.1:$port/api/state >/dev/null"; then
  echo "== готово: $commit$dirty, дашборд отвечает"
else
  echo "== ВНИМАНИЕ: сервис поднялся, но /api/state не отвечает" >&2
  exit 1
fi
