"""A successful release is the only path from the deployment host to main."""

import io
import json
from pathlib import Path
import shutil
import subprocess
from urllib.error import URLError

import pytest

from scripts import deploy_main


ROOT = Path(__file__).resolve().parents[1]
VERSION = {"commit": "abcdef1", "deployed": "2026-01-01T00:00:00+0000", "dirty": False}


@pytest.fixture
def api(monkeypatch):
    responses = {
        "/api/state": {"generated": 11, "polling": False, "version": VERSION},
        "/api/settings": {"schema": ["poll_seconds"], "version": VERSION},
        "/healthz": {"ok": True},
        "/": (ROOT / "index.html").read_bytes(),
        "/settings": (ROOT / "settings.html").read_bytes(),
        "/style.css": (ROOT / "style.css").read_bytes(),
    }
    for path in (ROOT / "ui").glob("*.js"):
        responses[f"/ui/{path.name}"] = path.read_bytes()

    def get(url, timeout):
        path = url.removeprefix("http://127.0.0.1:8817")
        response = responses[path]
        if isinstance(response, list):
            response = response.pop(0)
        if isinstance(response, Exception):
            raise response
        if isinstance(response, bytes):
            return io.BytesIO(response)
        return io.BytesIO(json.dumps(response).encode())

    monkeypatch.setattr(deploy_main, "urlopen", get)
    monkeypatch.setattr(deploy_main.time, "sleep", lambda seconds: None)
    monkeypatch.setattr(deploy_main.subprocess, "run", lambda *args, **kwargs: None)
    return responses


def test_waits_for_the_new_collectors_first_successful_poll(api):
    fresh = api["/api/state"]
    polls = [URLError("starting"), dict(fresh, restored=True), dict(fresh, generated=9),
             dict(fresh, polling=True), fresh]
    api["/api/state"] = polls
    deploy_main.verify("8817", VERSION, started=10)
    assert not polls


@pytest.mark.parametrize("endpoint, change", [
    ("/api/state", {"error": "failed"}),
    ("/api/state", {"warnings": ["incomplete"]}),
    ("/api/state", {"version": dict(VERSION, dirty=True)}),
    ("/api/settings", {"version": dict(VERSION, commit="old")}),
    ("/healthz", {"ok": False}),
])
def test_unhealthy_or_mismatched_release_fails_verification(api, endpoint, change):
    api[endpoint].update(change)
    with pytest.raises(RuntimeError):
        deploy_main.verify("8817", VERSION, started=10)


def test_restored_snapshot_alone_times_out(api, monkeypatch):
    api["/api/state"]["restored"] = True
    clock = iter([0, 1, 181])
    monkeypatch.setattr(deploy_main.time, "monotonic", lambda: next(clock))
    with pytest.raises(TimeoutError):
        deploy_main.verify("8817", VERSION, started=10)


def test_stale_dashboard_fails_verification(api):
    api["/"] = b"previous release"
    with pytest.raises(RuntimeError, match="index.html"):
        deploy_main.verify("8817", VERSION, started=10)


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


@pytest.fixture
def checkout(tmp_path, monkeypatch):
    """Use real local Git refs and replace the remote deployment with its exit status."""
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", "/dev/null")
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    monkeypatch.setenv("GIT_ALLOW_PROTOCOL", "file")
    git("init", "-q", "-b", "main")
    git("config", "user.name", "Test")
    git("config", "user.email", "test@example.invalid")
    git("config", "github-zoo.autoPushHost", "dashboard")
    git("commit", "-qm", "base", "--allow-empty")
    git("clone", "-q", "--bare", ".", ".git/origin")
    git("remote", "add", "origin", ".git/origin")
    git("init", "-q", "--bare", ".git/server")
    git("config", "url..git/server.insteadOf", "dashboard:/opt/github-zoo")
    shutil.copy2(ROOT / "deploy.sh", ".")
    Path("scripts").mkdir()
    shutil.copy2(ROOT / "scripts/deploy_main.py", "scripts")
    git("add", "deploy.sh", "scripts")
    git("commit", "-qm", "release")

    # The outer pytest process runs the suite. Never run it recursively.
    tools = tmp_path / ".git/bin"
    tools.mkdir()
    for name in ("shellcheck", "node", "python3"):
        path = tools / name
        path.write_text("#!/bin/sh\nexit 0\n")
        path.chmod(0o755)
    ssh = tools / "ssh"
    ssh.write_text("""#!/bin/sh
case "$2" in
  *'remote get-url origin') echo .git/origin ;;
  *'python3 - '*)
    git --git-dir=.git/origin rev-parse main >.git/before-check
    exit "$CHECK_RESULT" ;;
  *) exit 99 ;;
esac
""")
    ssh.chmod(0o755)
    return {"PATH": f"{tools}:/usr/bin:/bin", "GIT_ALLOW_PROTOCOL": "file",
            "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null"}


@pytest.mark.parametrize("check_result", ["0", "1"])
def test_origin_only_advances_after_a_successful_server_check(checkout, check_result):
    old = git("--git-dir=.git/origin", "rev-parse", "main")
    release = git("rev-parse", "HEAD")
    result = subprocess.run(["./deploy.sh"], env=dict(checkout, CHECK_RESULT=check_result))
    assert git("--git-dir=.git/server", "rev-parse", f"refs/deploy/{release}") == release
    assert Path(".git/before-check").read_text().strip() == old
    assert (result.returncode == 0) == (check_result == "0")
    assert git("--git-dir=.git/origin", "rev-parse", "main") == (release if check_result == "0" else old)
