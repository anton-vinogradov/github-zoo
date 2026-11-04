"""Telegram alerting for github-zoo.

The dashboard only helps while someone is looking at it, and the whole point of
this project is the things you stopped looking at. So the interesting events
get pushed:

* something new landed in your court — a review request, an answer to your
  question, a red build on your branch;
* a morning digest of what is still waiting, because a single item that has sat
  in "your move" for a week never re-announces itself otherwise.

Delivery reuses telegram.sh: on this host Telegram is only reachable through a
local SOCKS proxy, and telegram.sh already holds that setting plus a
store-and-forward queue for when the proxy is down.

Alerting is edge-triggered per item. A pull request that has been waiting for
your answer since Tuesday must not send a message every poll cycle, so state
lives on disk and only transitions are announced.

Silence is the failure this cannot afford: a quiet week and a broken proxy look
the same from the outside. So every send leaves a trace, a long polling outage
is announced, and after days of nothing a short "still here" arrives.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import time
from datetime import datetime
from pathlib import Path

import secrets

from rules import own_work_only

KIND_ICON = {"pr": "🔀", "issue": "🐛", "discussion": "💬"}

# A queued "your move" two days late is still worth reading; after that the
# board and the digest have said it better.
QUEUE_MAX_AGE = 2 * 86400
# A drain replays one entry at a time, each within curl's --max-time 60, so
# this covers a handful of entries even through a proxy that hangs.
DRAIN_TIMEOUT = 300
# Above telegram.sh's own worst case — three attempts of curl's --max-time 60
# from telegram.sh.conf plus two pauses, 184 s — so that it is the one that
# gives up, and gives up into its queue.
SEND_TIMEOUT = 240
# GitHub has bad hours and the retries absorb them; an hour of failed polls is
# a token or a network that will not fix itself.
OUTAGE_ALERT_AFTER = 3600


class Alerts:
    def __init__(self, cfg: dict):
        # The whole config, not just the Telegram section: the switch for own
        # work lives at the top level with the other watch_* settings, and
        # reading it per call lets the settings page change it without a
        # restart.
        self.root = cfg
        self.binary = self.cfg.get("telegram_bin", "/opt/telegram.sh-repo/telegram")
        self.spool = self.cfg.get("spool", "")
        self.dashboard_url = (self.cfg.get("dashboard_url") or "").rstrip("/")
        self.state_path = self.cfg.get("state_file",
                                       "/var/lib/github-zoo/alerts-state.json")
        # The first poll after a restart knows nothing about what was already
        # announced, and would otherwise report every open item at once.
        # Seeding means the first pass records, and announcing starts after it.
        self.seeded = False
        self.lock = threading.Lock()
        self.announced: dict[str, str] = {}
        self.last_digest = 0.0
        self.delivery = {"last_ok": 0.0, "failing_since": 0.0, "error": ""}
        self.outage = {"since": 0.0, "told": False}
        self._load()
        # Silence is counted from the first run that knows how to count it,
        # not from the epoch — otherwise the upgrade itself says "still here".
        if not self.delivery["last_ok"]:
            self.delivery["last_ok"] = time.time()

    @property
    def cfg(self) -> dict:
        # Looked up every time, like the switch above: the settings page edits
        # this section in place, and its reset swaps in a fresh one, so a
        # reference taken at start-up would keep "off" off until a restart.
        return self.root.get("telegram") or {}

    @property
    def enabled(self) -> bool:
        return bool(self.cfg.get("enabled") and self.cfg.get("chats"))

    def _load(self) -> None:
        try:
            data = json.loads(open(self.state_path, encoding="utf-8").read())
            self.announced = data.get("announced") or {}
            self.last_digest = data.get("last_digest") or 0
            self.seeded = bool(data.get("seeded"))
            self.delivery.update(data.get("delivery") or {})
            self.outage.update(data.get("outage") or {})
        except (OSError, ValueError):
            pass

    def _save(self) -> None:
        try:
            os.makedirs(os.path.dirname(self.state_path), exist_ok=True)
            tmp = self.state_path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump({"announced": self.announced, "seeded": self.seeded,
                           "last_digest": self.last_digest, "delivery": self.delivery,
                           "outage": self.outage}, fh, ensure_ascii=False)
            os.replace(tmp, self.state_path)
        except OSError:
            pass

    # ---------- delivery ----------

    def _send(self, text: str) -> bool:
        token = secrets.load(self.cfg, "token") or os.environ.get("GITHUB_ZOO_TG_TOKEN", "")
        chats = self.cfg.get("chats") or []
        if not text:
            return False
        if not token or not chats or not os.path.exists(self.binary):
            # A missing credential used to switch alerts off without a word.
            self._delivered(False, "", "Telegram не настроен: " + self._setup_problem())
            return False
        cmd = [self.binary, "-t", token, "-a", "3", "-p"]
        for chat in chats:
            cmd += ["-c", str(chat)]
        if self.spool:
            cmd += ["-q", self.spool]
        # Plain text on purpose: repository and branch names are full of
        # underscores and brackets, and one unbalanced Markdown entity makes
        # Telegram reject the whole message.
        cmd += [text]
        try:
            done = subprocess.run(cmd, capture_output=True, timeout=SEND_TIMEOUT, text=True)
        except subprocess.TimeoutExpired:
            # Killed mid-retry, telegram.sh never reaches its own queueing, so
            # this one message is gone; at least it is not gone without a word.
            self._delivered(False, token, f"telegram.sh не уложился в {SEND_TIMEOUT} с")
            return False
        except (subprocess.SubprocessError, OSError) as err:
            # A failed notification must never disturb polling.
            self._delivered(False, token, f"telegram.sh не запустился: {err}")
            return False
        self._delivered(done.returncode == 0, token, done.stderr or done.stdout)
        return done.returncode == 0

    def _delivered(self, ok: bool, token: str, detail: str) -> None:
        """Remember how the last send went, and say so in the journal."""
        now = time.time()
        with self.lock:
            if ok:
                if self.delivery["failing_since"]:
                    print("github-zoo: Telegram снова доставляет, сбой длился "
                          f"{_duration(now - self.delivery['failing_since'])}", flush=True)
                self.delivery.update(last_ok=now, failing_since=0.0, error="")
            else:
                reason = _reason(detail, token) or "telegram.sh вернул ошибку"
                print(f"github-zoo: Telegram не доставил: {reason}",
                      file=sys.stderr, flush=True)
                self.delivery["failing_since"] = self.delivery["failing_since"] or now
                self.delivery["error"] = reason
            self._save()

    def _setup_problem(self) -> str:
        if not self.cfg.get("chats"):
            return "не задан chat в конфиге"
        if not os.path.exists(self.binary):
            return f"нет {self.binary}"
        return f"токен: {secrets.describe(self.cfg, 'token')}"

    def queued(self) -> int:
        if not self.spool:
            return 0
        try:
            return sum(1 for _ in Path(self.spool).glob("q-*.msg"))
        except OSError:
            return 0

    def drain(self) -> None:
        """Re-deliver what telegram.sh queued while Telegram was unreachable.

        `-q` only ever wrote the queue. Nothing read it back, so a message that
        met a dead proxy would have waited there for good, while the config
        promised it would survive the outage. Run before new alerts, so what
        happened first arrives first.
        """
        before = self.queued()
        if not self.enabled or not before:
            return
        try:
            done = subprocess.run([self.binary, "-a", "1", "-d", self.spool,
                                   "-x", str(QUEUE_MAX_AGE)],
                                  capture_output=True, timeout=DRAIN_TIMEOUT, text=True)
        except subprocess.TimeoutExpired:
            print(f"github-zoo: очередь Telegram не разобрана за {DRAIN_TIMEOUT} с",
                  file=sys.stderr, flush=True)
            return
        except (subprocess.SubprocessError, OSError) as err:
            print(f"github-zoo: очередь Telegram не разобрана: {err}",
                  file=sys.stderr, flush=True)
            return
        # An emptied queue is not a delivered one: telegram.sh also removes
        # what Telegram refused for good (a blocked bot, a revoked token) and
        # what expired, and reading either as success turned the board green
        # while nothing was getting through.
        dropped = [line for line in (done.stderr or "").splitlines()
                   if line.startswith(("Dropping", "Expired"))]
        left = self.queued()
        if dropped:
            self._delivered(False, "", f"не доставлено и выброшено из очереди: {len(dropped)}; "
                                       + dropped[-1])
        elif not left:
            self._delivered(True, "", "")
        if left:
            with self.lock:
                self.delivery["error"] = f"в очереди {left}, Telegram не принимает"
                self._save()

    def status(self) -> dict:
        """Delivery health, for the board, /healthz and the journal."""
        with self.lock:
            out = dict(self.delivery)
        out["enabled"] = self.enabled
        out["queued"] = self.queued()
        out["ok"] = not out["failing_since"] and not out["queued"]
        return out

    def problem(self, status: dict) -> str:
        """One line for the board's warning banner, or "" when all is well."""
        if not status["enabled"] or status["ok"]:
            return ""
        queued = f" · в очереди {status['queued']}" if status["queued"] else ""
        if status["failing_since"]:
            return (f"Telegram не доставляет уже {_duration(time.time() - status['failing_since'])}: "
                    f"{status['error']}{queued}")
        return f"Telegram: в очереди {status['queued']}, ещё не доставлены"

    # ---------- edge detection ----------

    def process(self, items: list[dict], summary: dict) -> None:
        """Announce items that have just become your move."""
        if not self.enabled:
            return

        current = {}
        hidden = set()
        for item in items:
            verdict = item.get("verdict") or {}
            if item.get("hidden"):
                hidden.add(item["id"])
                continue
            if verdict.get("turn") == "you" and self._worth_saying(verdict):
                current[item["id"]] = _fingerprint(item, verdict)

        with self.lock:
            fresh = [i for i in items
                     if i["id"] in current
                     and self.announced.get(i["id"]) != current[i["id"]]]
            # A snoozed card is not "gone" — forgetting it means the moment the
            # snooze expires it looks new again and gets announced a second
            # time, which is exactly what a snooze was meant to prevent.
            cleared = [key for key in self.announced
                       if key not in current and key not in hidden]

            for key in cleared:
                self.announced.pop(key, None)
            for item in items:
                if item["id"] in current:
                    self.announced[item["id"]] = current[item["id"]]

            first_run = not self.seeded
            self.seeded = True
            self._save()

        if first_run:
            self._send(f"🐙 github-zoo запущен. Сейчас твоего хода ждут: "
                       f"{summary.get('you', 0)}." + self._footer())
            return

        if fresh:
            self._send(self._text(fresh, summary))

        self._maybe_digest(items, summary)

    def _text(self, fresh: list[dict], summary: dict) -> str:
        head = ("🐙 Твой ход" if len(fresh) == 1
                else f"🐙 Твой ход: {len(fresh)} новых")
        lines = [head, ""]
        for item in sorted(fresh, key=lambda i: -(i.get("verdict") or {}).get("priority", 0))[:10]:
            lines.extend(self._line(item))
        if len(fresh) > 10:
            lines.append(f"…и ещё {len(fresh) - 10}")
        lines.append("")
        lines.append(f"всего ждёт тебя: {summary.get('you', 0)}")
        return "\n".join(lines) + self._footer()

    def _line(self, item: dict) -> list[str]:
        verdict = item.get("verdict") or {}
        why = "; ".join(r["text"] for r in (verdict.get("reasons") or [])[:2])
        icon = KIND_ICON.get(item.get("kind"), "•")
        return [f"{icon} {item['repo']}#{item['number']} — {item['title'][:70]}",
                f"   {why}",
                f"   {item['url']}", ""]

    def forks(self, forks: list[dict]) -> None:
        """Announce forks of your own repositories.

        Sent unconditionally rather than edge-tracked like the rest: the store
        only ever hands over forks it has not seen before, and a fork happens
        once. There is nothing to act on, which is why it is a message and not
        a card — somebody took your project, and that is worth knowing the day
        it happens rather than months later by accident.
        """
        if not self.enabled or not forks:
            return
        head = ("🍴 Твой проект форкнули" if len(forks) == 1
                else f"🍴 Новых форков: {len(forks)}")
        lines = [head, ""]
        for fork in forks[:10]:
            lines.append(f"{fork['name']} — форк {fork['parent']}")
            stars = f" · ★{fork['stars']}" if fork.get("stars") else ""
            lines.append(f"   автор {fork['owner']}{stars}")
            lines.append(f"   {fork['url']}")
            lines.append("")
        if len(forks) > 10:
            lines.append(f"…и ещё {len(forks) - 10}")
        self._send("\n".join(lines) + self._footer())

    def stars(self, gained: list[dict], total: int) -> None:
        """Announce new stars, with who and the running total.

        The total is the point: one more star means little on its own, and
        "36 across your projects" is the number that says whether anything is
        actually growing.
        """
        if not self.enabled or not gained:
            return
        added = sum(g["added"] for g in gained)
        lines = ["⭐ Новая звезда" if added == 1 else f"⭐ Новых звёзд: {added}", ""]
        for hit in gained[:10]:
            who = ", ".join(hit["who"]) if hit.get("who") else "кто-то"
            plus = "" if hit["added"] == 1 else f" (+{hit['added']})"
            lines.append(f"{hit['repo']} — теперь {hit['count']}{plus}")
            lines.append(f"   поставил {who}")
            if hit.get("url"):
                lines.append(f"   {hit['url']}/stargazers")
            lines.append("")
        if len(gained) > 10:
            lines.append(f"…и ещё {len(gained) - 10} репозиториев")
        lines.append(f"Всего по проектам: {total}")
        self._send("\n".join(lines) + self._footer())

    def activity(self, events: list[dict], items: list[dict]) -> None:
        """Things that happen *to* your work without becoming your move.

        Your pull request being approved is the single most useful message this
        thing can send — it means "you can merge now" — and it was silent,
        because approval moves an item towards done rather than towards you.
        Same for a comment on your own pull request: worth reading, not
        necessarily worth acting on, and therefore never announced.

        Changes-requested is deliberately absent: that one does become your
        move and is already covered by the main alert, and sending both would
        mean two messages for one event.
        """
        if not self.enabled or not events:
            return
        by_id = {i["id"]: i for i in items}
        icon = {"approved": "✅", "commented": "💬"}
        titles = {"approved": "Твой PR одобрили", "commented": "Комментарий в твоём"}

        lines: list[str] = []
        count = 0
        for event in events:
            kind = event.get("kind")
            if kind not in icon:
                continue
            item = by_id.get(event["id"])
            if not item or item.get("hidden"):
                continue
            count += 1
            who = event.get("detail") or ""
            lines.append(f"{icon[kind]} {item['repo']}#{item['number']} — {item['title'][:60]}")
            if kind == "approved":
                lines.append(f"   одобрил {who} — можно мержить" if who
                             else "   одобрен — можно мержить")
            else:
                lines.append(f"   написал {who}" if who else "   новый комментарий")
            lines.append(f"   {item['url']}")
            lines.append("")
        if not count:
            return
        head = ("🐙 Событие в твоих PR" if count == 1
                else f"🐙 Событий в твоих PR: {count}")
        self._send("\n".join([head, ""] + lines).rstrip() + self._footer())

    def _worth_saying(self, verdict: dict) -> bool:
        return bool(self.root.get("notify_own_work", False)) or not own_work_only(verdict)

    def _maybe_digest(self, items: list[dict], summary: dict) -> None:
        """One reminder a day about what is still sitting there."""
        now = time.time()
        hour = datetime.fromtimestamp(now).hour
        if hour != self.cfg.get("digest_hour", 10) or now - self.last_digest < 20 * 3600:
            return
        waiting = [i for i in items
                   if (i.get("verdict") or {}).get("turn") == "you" and not i.get("hidden")
                   and self._worth_saying(i["verdict"])]
        if not waiting:
            self._maybe_heartbeat(summary, now)
            with self.lock:
                self.last_digest = now
                self._save()
            return
        waiting.sort(key=lambda i: -(i.get("verdict") or {}).get("waiting_days", 0))
        lines = [f"🐙 Ждут твоего хода: {len(waiting)}", ""]
        for item in waiting[:12]:
            verdict = item["verdict"]
            lines.append(f"{KIND_ICON.get(item['kind'], '•')} {item['repo']}#{item['number']}"
                         f" — {int(verdict.get('waiting_days', 0))} д — {item['title'][:60]}")
        if len(waiting) > 12:
            lines.append(f"…и ещё {len(waiting) - 12}")
        if summary.get("stale"):
            lines.append("")
            lines.append(f"из них залежались: {summary['stale']}")
        self._send("\n".join(lines) + self._footer())
        with self.lock:
            self.last_digest = now
            self._save()

    def _maybe_heartbeat(self, summary: dict, now: float) -> None:
        """After days with nothing to say, say that this is still running.

        Otherwise the only way to tell a quiet week from a dead proxy is to go
        and look, and the point of alerts is not having to.
        """
        days = float(self.root.get("heartbeat_days", 3))
        quiet = now - self.delivery["last_ok"]
        # An hour of slack: the digest runs once a day at the same hour, and
        # "exactly three days" would otherwise slip to four by a few seconds.
        if days <= 0 or quiet < days * 86400 - 3600:
            return
        own = max(0, summary.get("you", 0) - summary.get("calling", 0))
        self._send(f"🐙 github-zoo на связи: {int(quiet // 86400)} дн. без новостей.\n"
                   f"На доске: ждут других — {summary.get('them', 0)}, "
                   f"в работе у тебя — {own}, скрыто — {summary.get('hidden', 0)}."
                   + self._footer())

    def polling(self, error: str, data_at: float) -> None:
        """Say once when polling has failed for an hour, and once when it is back.

        A revoked token freezes the board and silences Telegram, and that
        silence reads exactly like "nothing happened".
        """
        if not self.enabled:
            return
        now = time.time()
        with self.lock:
            since, told = self.outage["since"], self.outage["told"]
            if error and not since:
                self.outage = {"since": now, "told": False}
            elif not error and since:
                self.outage = {"since": 0.0, "told": False}
            elif error and not told and now - since >= OUTAGE_ALERT_AFTER:
                self.outage["told"] = True
            else:
                return
            self._save()
        if error and since and not told:
            age = f"{_duration(now - data_at)} назад" if data_at else "давно"
            self._send(f"⚠️ github-zoo не может опросить GitHub уже {_duration(now - since)}: "
                       f"{error}\nДанные на доске получены {age}." + self._footer())
        elif not error and told:
            self._send(f"✅ github-zoo снова опрашивает GitHub, сбой длился "
                       f"{_duration(now - since)}." + self._footer())

    def _footer(self) -> str:
        return f"\n\nдашборд: {self.dashboard_url}" if self.dashboard_url else ""

    # ---------- diagnostics ----------

    def test(self) -> tuple[bool, str]:
        if not self.cfg.get("chats"):
            return False, "не задан chat в конфиге"
        if not os.path.exists(self.binary):
            return False, f"нет {self.binary}"
        if not secrets.load(self.cfg, "token"):
            return False, f"токен: {secrets.describe(self.cfg, 'token')}"
        sent = self._send("🐙 github-zoo: проверка связи — алерты работают" + self._footer())
        return (True, "отправлено") if sent else (False, self.delivery["error"]
                                                   or "telegram.sh вернул ошибку")


def _fingerprint(item: dict, verdict: dict) -> str:
    """What must change before this counts as a new thing to announce.

    Just "is it my move" is too coarse — a pull request that goes from one
    unanswered thread to three has genuinely changed and deserves a nudge —
    while including the timestamp would re-announce on every poll.
    """
    codes = ",".join(sorted(r["code"] for r in verdict.get("reasons") or []))
    threads = sum(1 for t in item.get("threads") or []
                  if not t.get("resolved") and not t.get("outdated"))
    return f"{codes}|{threads}|{item.get('comments', 0)}"


def _reason(detail: str, token: str) -> str:
    """The line of telegram.sh output that says what went wrong.

    Its last line is the uninformative "Queued 1 failed delivery", so the last
    one naming an error wins. The token is masked in case a future version
    of telegram.sh ever prints its URL.
    """
    lines = [line.strip() for line in (detail or "").splitlines() if line.strip()]
    if token:
        lines = [line.replace(token, "***") for line in lines]
    errors = [line for line in lines if "error" in line.lower()]
    return ((errors or lines or [""])[-1])[:300]


def _duration(seconds: float) -> str:
    if seconds < 3600:
        return f"{max(1, int(seconds // 60))} мин"
    if seconds < 2 * 86400:
        return f"{int(seconds // 3600)} ч"
    return f"{int(seconds // 86400)} дн."
