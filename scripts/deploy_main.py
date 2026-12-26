"""Apply a staged release in the dashboard's Git checkout over SSH."""

import fcntl
import json
from pathlib import Path
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


def clean_main():
    if git("branch", "--show-current") != "main" or git("status", "--porcelain"):
        raise RuntimeError("На сервере нужна чистая ветка main")
    return git("rev-parse", "HEAD")


def install(port):
    commit = git("rev-parse", "--short", "HEAD")
    deployed = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    marker = Path(".git/VERSION.new")
    marker.write_text(f"{commit}\n{deployed}\n", encoding="utf-8")
    marker.replace("VERSION")
    started = time.time()
    subprocess.run(["sudo", "-n", "env", "GZ_KEEP_VERSION=1", f"GZ_DIR={Path.cwd()}",
                    f"GZ_PORT={port}", "./install.sh"], check=True)
    return {"commit": commit, "deployed": deployed, "dirty": False}, started


def verify(port, version, started):
    def read(path):
        with urlopen(f"http://127.0.0.1:{port}{path}", timeout=10) as response:
            return response.read()

    # A restored snapshot already names this release, even before its first poll.
    deadline = time.monotonic() + 180
    while time.monotonic() < deadline:
        # The collector checks its GitHub credentials before opening the HTTP port.
        try:
            state = json.loads(read("/api/state"))
        except (URLError, TimeoutError):
            time.sleep(2)
            continue
        if state.get("error"):
            raise RuntimeError("Сборщик сообщил об ошибке")
        if not state.get("restored") and not state["polling"] and state["generated"] >= started:
            break
        time.sleep(2)
    else:
        raise TimeoutError("За три минуты не было свежего опроса GitHub")

    if state.get("version") != version or state.get("warnings"):
        raise RuntimeError("Проверьте версию и предупреждения в /api/state")
    settings = json.loads(read("/api/settings"))
    if settings.get("version") != version or not settings.get("schema"):
        raise RuntimeError("Настройки не соответствуют выложенной версии")
    health = json.loads(read("/healthz"))
    if not health.get("ok") or health.get("error"):
        raise RuntimeError("Сервис не прошёл проверку /healthz")
    pages = {"/": "index.html", "/settings": "settings.html", "/style.css": "style.css"}
    for path in Path("ui").glob("*.js"):
        pages[f"/{path}"] = str(path)
    for route, filename in pages.items():
        body = read(route)
        if not body or body != Path(filename).read_bytes():
            raise RuntimeError(f"Ответ на {route} отличается от {filename}")
    subprocess.run(["systemctl", "is-active", "--quiet", "github-zoo.service"], check=True)


def deploy(revision, port):
    previous = clean_main()
    # A previous release may have passed its checks while the push failed.
    git("merge-base", "--is-ancestor", previous, revision)
    git("merge", "--ff-only", revision)
    try:
        git("update-ref", "-d", f"refs/deploy/{revision}", revision)
        verify(port, *install(port))
        if clean_main() != revision:
            raise RuntimeError("Во время проверки на сервере изменился HEAD")
    except Exception:
        if previous != revision and clean_main() == revision:
            print(f"Проверка не прошла, возвращаю {previous}", file=sys.stderr)
            git("reset", "--keep", previous)
            install(port)
        raise


if __name__ == "__main__":
    with open(".git/github-zoo-deploy.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        deploy(*sys.argv[1:])
