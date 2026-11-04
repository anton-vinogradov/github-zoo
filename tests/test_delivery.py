"""Telling silence apart from failure.

Three weeks without a message can mean nothing happened, or that the proxy
died on day one. Before this, the two looked identical: a failed send returned
False to nobody, the queue telegram.sh wrote was never read back, and a revoked
token froze the board without a word.
"""

import os
import socket
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "collector"))

import alerts as alerts_mod  # noqa: E402
import hub  # noqa: E402

TOKEN = "123456:secret-token"


def fake_telegram(tmp_path, body):
    """A stand-in for telegram.sh: a bash script with the given body."""
    path = tmp_path / "telegram"
    path.write_text("#!/usr/bin/env bash\n" + body + "\n", encoding="utf-8")
    path.chmod(0o755)
    return str(path)


def make(tmp_path, binary, monkeypatch, **root):
    monkeypatch.setenv("GITHUB_ZOO_TG_TOKEN", TOKEN)
    cfg = dict(root, telegram={"enabled": True, "chats": [1], "telegram_bin": binary,
                               "spool": str(tmp_path / "queue"),
                               "state_file": str(tmp_path / "state.json")})
    a = alerts_mod.Alerts(cfg)
    a.seeded = True
    return a


def recording(a):
    """Keep the real bookkeeping of `_send`, but capture instead of sending."""
    a.sent = []

    def send(text):
        a.sent.append(text)
        a._delivered(True, "", "")
        return True

    a._send = send
    return a


# ---------- a send leaves a trace ----------

def test_a_failed_send_is_remembered_and_shown(tmp_path, monkeypatch, capsys):
    binary = fake_telegram(tmp_path, f'''
echo "Chat 1: attempt 3 of 3 failed. curl error (exit 7) {TOKEN}" >&2
echo "Queued 1 failed delivery(s) in /q" >&2
exit 1''')
    a = make(tmp_path, binary, monkeypatch)
    assert a._send("hello") is False

    status = a.status()
    assert status["ok"] is False and status["failing_since"] > 0
    # The informative line, not the "Queued ..." after it, and never the token.
    assert "curl error (exit 7)" in status["error"]
    assert TOKEN not in status["error"]
    assert "curl error" in capsys.readouterr().err
    assert "Telegram не доставляет" in a.problem(status)


def test_the_next_good_send_clears_it(tmp_path, monkeypatch):
    flag = tmp_path / "works"
    binary = fake_telegram(tmp_path, f'[ -f "{flag}" ] || {{ echo "curl error" >&2; exit 1; }}')
    a = make(tmp_path, binary, monkeypatch)
    a._send("first")
    flag.touch()
    assert a._send("second") is True
    status = a.status()
    assert status["ok"] and status["failing_since"] == 0 and status["error"] == ""
    assert a.problem(status) == ""


def test_a_missing_token_is_a_failure_not_a_quiet_no(tmp_path, monkeypatch):
    """A credential that did not load used to switch alerts off silently."""
    a = make(tmp_path, fake_telegram(tmp_path, "exit 0"), monkeypatch)
    monkeypatch.delenv("GITHUB_ZOO_TG_TOKEN")
    assert a._send("hello") is False
    assert "Telegram не настроен" in a.status()["error"]


def test_delivery_health_survives_a_restart(tmp_path, monkeypatch):
    binary = fake_telegram(tmp_path, 'echo "curl error" >&2; exit 1')
    make(tmp_path, binary, monkeypatch)._send("hello")
    again = make(tmp_path, binary, monkeypatch)
    assert again.status()["failing_since"] > 0


# ---------- the queue is read back ----------

def test_the_queue_is_drained_and_then_reads_healthy(tmp_path, monkeypatch):
    queue = tmp_path / "queue"
    queue.mkdir()
    (queue / "q-1-1-1.msg").write_text("token=x\n", encoding="utf-8")
    binary = fake_telegram(tmp_path, '''
if [ "$3" = "-d" ]; then rm -f "$4"/q-*.msg; exit 0; fi
exit 1''')
    a = make(tmp_path, binary, monkeypatch)
    a.delivery["failing_since"] = time.time() - 600
    assert a.status()["queued"] == 1 and not a.status()["ok"]

    a.drain()
    assert a.status()["queued"] == 0
    assert a.status()["ok"]


def test_a_queue_emptied_by_refusal_is_not_a_delivery(tmp_path, monkeypatch):
    """telegram.sh -d also removes what Telegram refused for good. Taking the
    empty queue for success turned the board green under a blocked bot."""
    queue = tmp_path / "queue"
    queue.mkdir()
    (queue / "q-1-1-1.msg").write_text("token=x\n", encoding="utf-8")
    binary = fake_telegram(tmp_path, '''
rm -f "$4"/q-*.msg
echo "Dropping queue entry q-1-1-1.msg: Chat 1: Telegram error 403: Forbidden: bot was blocked by the user - permanent, not retrying." >&2
exit 0''')
    a = make(tmp_path, binary, monkeypatch)
    a.drain()
    status = a.status()
    assert status["queued"] == 0 and not status["ok"]
    assert "403" in status["error"] and "выброшено" in status["error"]


def test_a_queue_telegram_still_refuses_stays_and_says_so(tmp_path, monkeypatch):
    queue = tmp_path / "queue"
    queue.mkdir()
    (queue / "q-1-1-1.msg").write_text("token=x\n", encoding="utf-8")
    a = make(tmp_path, fake_telegram(tmp_path, "exit 0"), monkeypatch)
    a.drain()
    assert a.status()["queued"] == 1
    assert "в очереди 1" in a.problem(a.status())


def test_nothing_queued_runs_nothing(tmp_path, monkeypatch):
    marker = tmp_path / "ran"
    a = make(tmp_path, fake_telegram(tmp_path, f'touch "{marker}"'), monkeypatch)
    a.drain()
    assert not marker.exists()


# ---------- a long polling outage is announced ----------

def test_an_hour_of_failed_polls_is_announced_once(tmp_path, monkeypatch):
    a = recording(make(tmp_path, "", monkeypatch))
    error = "GitHub отверг токен (401) — истёк или отозван"
    a.polling(error, time.time() - 120)
    assert a.sent == []                          # one bad poll is not news

    a.outage["since"] = time.time() - alerts_mod.OUTAGE_ALERT_AFTER - 1
    a.polling(error, time.time() - 4000)
    a.polling(error, time.time() - 4300)
    assert len(a.sent) == 1 and "401" in a.sent[0]

    a.polling("", time.time())
    assert len(a.sent) == 2 and "снова" in a.sent[1]


def test_a_short_outage_ends_as_quietly_as_it_began(tmp_path, monkeypatch):
    a = recording(make(tmp_path, "", monkeypatch))
    a.polling("GitHub временно недоступен (HTTP 503), пробую снова", time.time())
    a.polling("", time.time())
    assert a.sent == []
    assert a.outage == {"since": 0.0, "told": False}


# ---------- "still here" after days of nothing ----------

def at_digest_hour(a):
    a.cfg["digest_hour"] = datetime.fromtimestamp(time.time()).hour
    a.last_digest = 0
    return a


def test_days_of_silence_end_with_a_still_here(tmp_path, monkeypatch):
    a = at_digest_hour(recording(make(tmp_path, "", monkeypatch)))
    a.delivery["last_ok"] = time.time() - 3 * 86400
    a._maybe_digest([], {"you": 1, "calling": 0, "them": 10, "hidden": 8})
    assert len(a.sent) == 1
    assert "на связи" in a.sent[0] and "3 дн." in a.sent[0]
    assert "в работе у тебя — 1" in a.sent[0]


def test_a_recent_message_is_proof_enough(tmp_path, monkeypatch):
    a = at_digest_hour(recording(make(tmp_path, "", monkeypatch)))
    a.delivery["last_ok"] = time.time() - 86400
    a._maybe_digest([], {"you": 0})
    assert a.sent == []


def test_the_still_here_can_be_switched_off(tmp_path, monkeypatch):
    a = at_digest_hour(recording(make(tmp_path, "", monkeypatch, heartbeat_days=0)))
    a.delivery["last_ok"] = time.time() - 30 * 86400
    a._maybe_digest([], {"you": 0})
    assert a.sent == []


def test_the_upgrade_itself_does_not_say_still_here(tmp_path, monkeypatch):
    """A state file from before this knows no last delivery; counting from the
    epoch would greet the upgrade with "20 000 days of silence"."""
    (tmp_path / "state.json").write_text('{"announced": {}, "seeded": true}',
                                         encoding="utf-8")
    a = at_digest_hour(recording(make(tmp_path, "", monkeypatch)))
    a._maybe_digest([], {"you": 0})
    assert a.sent == []


# ---------- the systemd watchdog ----------

def test_the_watchdog_ping_reaches_systemd(monkeypatch):
    # A short directory: a unix socket path is limited to about 100 bytes.
    path = os.path.join(tempfile.mkdtemp(), "n")
    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as listener:
        listener.bind(path)
        monkeypatch.setenv("NOTIFY_SOCKET", path)
        hub.notify_systemd("WATCHDOG=1")
        assert listener.recv(64) == b"WATCHDOG=1"


def test_outside_systemd_the_ping_is_a_no_op(monkeypatch):
    monkeypatch.delenv("NOTIFY_SOCKET", raising=False)
    hub.notify_systemd("WATCHDOG=1")


# ---------- the settings page reaches Telegram without a restart ----------

def test_switching_alerts_on_takes_effect_at_once(tmp_path, monkeypatch):
    a = make(tmp_path, "", monkeypatch)
    a.cfg["enabled"] = False
    assert not a.enabled
    a.root["telegram"]["enabled"] = True
    assert a.enabled


def test_a_reset_settings_page_is_still_heard(tmp_path, monkeypatch):
    """The reset swaps in a fresh Telegram section; a reference kept from
    start-up went on reading the old one."""
    a = make(tmp_path, "", monkeypatch)
    fresh = dict(a.root, telegram=dict(a.cfg, enabled=False))
    a.root.clear()
    a.root.update(fresh)
    assert not a.enabled


def test_a_hung_telegram_is_a_recorded_failure(tmp_path, monkeypatch):
    monkeypatch.setattr(alerts_mod, "SEND_TIMEOUT", 1)
    a = make(tmp_path, fake_telegram(tmp_path, "sleep 5"), monkeypatch)
    assert a._send("hello") is False
    assert "не уложился" in a.status()["error"]
