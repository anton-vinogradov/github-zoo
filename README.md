# github-zoo

One board for every open pull request, issue and discussion that involves you —
sorted by the only question that matters: **whose move is it?**

[По-русски](README.ru.md)

GitHub can already list what is open. That list is not useful, because
everything on it looks equally alive. A pull request that has waited three
weeks for a reviewer sits next to one with a question you never answered, and
both are sorted by a timestamp that moves whenever a bot touches them.

github-zoo sorts by obligation instead:

| bucket | meaning |
| --- | --- |
| **waiting on you** | someone else moved towards you — an unanswered review thread, a review someone asked you for, changes requested, an issue or reply waiting on your answer |
| **your work** | your own branch needs attention — a red CI build, or a pull request nobody has picked up for review yet |
| **waiting on them** | your part is done; only age is worth watching |
| **quiet** | drafts and announcements nobody is waiting on |
| **done** | merged or closed in the last `done_days` — what actually shipped |
| **older than a month** | no movement in `ignore_days` — real, but not today's problem, and folded away |

That last bucket is why the board stays readable. Without it the top of the
list was a 2019 review request that is technically still pending. Nothing is
thrown away — the count is always visible and one click opens it.

**Queue** and **Projects** show the same cards from two angles: the queue groups
them by whose move it is (folding repeated CI failures on the same repository
into one expandable row), while the projects table breaks every repository down
across the six buckets so one click opens that exact slice. Search (`/`) checks
the whole board at once — by `#number`, `owner/repo#number`, `@author`, branch,
a pasted GitHub URL or an issue-tracker link — showing matches inside the active
filters first and matches outside them right below, while keeping hidden cards
behind an explicit toggle.

## What it watches

* **Pull requests** you wrote, reviewed, commented on, were asked to review, or
  were assigned — anywhere on GitHub, not just in your own repositories.
* **Review threads inside them.** This is where work actually gets forgotten,
  so it is the strongest signal on the board: an unresolved thread where
  someone else spoke last is your move. Threads whose lines were rewritten by a
  later push are ignored — they cannot be answered any more.
* **CI status** per pull request, so a red build on your own branch shows up as
  work rather than as a notification you scrolled past.
* **Issues**, including ones opened on your repositories that you have not
  answered — the classic thing that quietly ages out.
* **Discussions**, both yours and ones you wrote in elsewhere — including the
  replies nested under each comment, which is where the answers actually are.
  A thread here had 7 comments and 59 replies, so reading only the top level
  reported a message from weeks earlier and called it quiet. If you wrote in a
  discussion and someone answered after you, that is your move.
* **What you finished.** An open-only board cannot answer "what did I get
  done": three pull requests merged on Thursday simply vanish from it. Merged,
  closed and "not planned" are three different endings and say three different
  things. This is also where most homeless notifications went — a notice about
  a merged pull request now has a card to attach to.
* **Your notification inbox**, minus the noise. `ci_activity` is dropped by
  default: on a busy upstream it is 200 of 280 notifications. A notification
  with no matching item — usually a merged pull request — gets its own section
  instead of disappearing.

The tab icon is the part of this you see most: a blue octopus when nobody is
waiting on you, an orange one when somebody is. By default only **waiting on
you** cards count, while your own unreviewed pull requests and red builds sit
under **your work** and do not colour the tab — the same rule as Telegram
(switching `notify_own_work` on in `/settings` counts your own work as
**waiting on you** across the board, the tab icon and Telegram together). The
count sits in the page title, for when the tab strip is too narrow to show an
icon clearly.

Anything can be quietened, in three ways that promise different things:

* **snoozed** for an hour, four hours, a day (the default), three days or a
  week. Cancelled when something **real** happens: an answer from a human who
  is not you, an approval, changes requested, a new thread. A CI bot posting a
  build link does not count, and neither does your own push — using GitHub's
  `updatedAt` for this meant a snooze lasted four minutes on an active pull
  request.
* **muted until something happens** — back on the board at the next real
  activity.
* **muted for good** — the 2019 pull request that will never be merged, where
  activity is not news but the reason it kept coming back.

The last two used to be one button called "muted", which did the first thing
and read like the second.

## Telegram

Optional. When somebody else moves towards you — answers in a thread, asks
for a review, requests changes — a message goes out; once a day a digest
lists what is still waiting. The state of your own work ("nobody is
reviewing this", red CI on your own branch) stays on the board by default:
you already know it while you are working on it.

It reports what happens *to* your work without ever becoming your move:
**your pull request was approved** — the message that means "you can merge now"
— and **somebody commented on it**. Approval is tracked by who gave it rather
than by GitHub's `reviewDecision`, because that field only moves for reviewers
with write access: where a colleague reviews and a committer merges, a real
approval leaves it empty. Neither makes a card yours to act on, so
both used to pass in silence. Your own comments do not count, and
changes-requested is left out because that one is already your move and covered
by the main alert.

It also reports the two things GitHub never tells you about: **someone forking
your project** (no notification exists for that at all) and **someone starring
it** — with who did it and the running total across your projects. Both stay
quiet on the first run: years of existing forks and stars are not news, and a
message per item on install day teaches you to mute the bot.

A caveat GitHub itself creates: `forkCount` and the list of forks disagree.
One repository here reports 15 forks and lists 4 — the rest belong to deleted
or suspended accounts, counted for ever and never listed, the same through
REST. New forks still show up, so nothing is missed; the dashboard just says
both numbers rather than looking like it lost eleven. Delivery goes through
[telegram.sh](https://github.com/fabianonline/telegram.sh), which already holds
the proxy settings and an offline queue on hosts that need them.

Silence has to mean "nothing happened", not "nothing got through". Every send
is logged, and a failed one stays on the board as a warning until delivery
works again; what telegram.sh queued during an outage goes out on the next
poll. An hour of failed polls — a revoked token, a dead network — is announced,
and so is the recovery. After three days without a single message
(`heartbeat_days`) the digest hour brings a short "still here" with the board's
numbers. And the poll loop feeds the systemd watchdog: a poll that hangs gets
the service restarted instead of a board that quietly stops moving.

## Install

On any Linux host with `python3` and systemd:

```bash
git clone https://github.com/anton-vinogradov/github-zoo.git
cd github-zoo
sudo ./install.sh
```

Then create a token with **repo**, **read:org** and **notifications** scopes at
<https://github.com/settings/tokens>, and store it encrypted:

```bash
printf %s 'ghp_your_token' | sudo systemd-creds encrypt --name=github-token - \
    /etc/github-zoo.d/github-token.cred
sudo ./install.sh
```

`systemd-creds` binds the ciphertext to that machine (to the TPM where there is
one) and hands the plaintext to the service in a tmpfs only it can read.
Nothing readable sits on disk. A token in the config file, by contrast, is a
token in every backup.

Edit `/etc/github-zoo.json` and restart. The dashboard is on port 8817.

Running it on a laptop needs none of that: with no token configured it borrows
the one `gh` is already using.

## Updating

```bash
GITHUB_ZOO_HOST=user@host ./deploy.sh
```

By default the script copies the working tree to the host without publishing to Git.
It records the release in `VERSION`, runs `install.sh` and checks that the API responds.

### Push to main after a successful deployment

Enable automatic pushes once in the local clone you deploy from.
Both clones need a clean `main` branch and the same `origin` URL.
Locally you need ShellCheck, Node.js, Python 3 with pytest and write access to `origin`.
The SSH user on the host must be able to run the installer with `sudo -n`.

```bash
git config --local github-zoo.autoPushHost user@host
```

For each release, commit your changes on local `main` and run `./deploy.sh`.
The script tests and deploys that commit. It waits for a new GitHub poll
without errors or warnings and checks the service, API and dashboard files.
Only then does local Git push the verified commit to `origin/main` without rewriting history.

If installation or verification fails, the script tries to restore the previous release.
If the push fails, the verified release stays on the host. Compare the branches,
resolve the problem and run `./deploy.sh` again.

Automatic pushes apply to the configured host, directory `/opt/github-zoo` and port `8817`.
If you set `GITHUB_ZOO_DIR` or `GITHUB_ZOO_PORT`, use `git config --local` to store the same
values in `github-zoo.autoPushDir` and `github-zoo.autoPushPort`.
To disable automatic pushes, run `git config --local --unset github-zoo.autoPushHost`.

## Cost

GraphQL bills by node count against 5000 points an hour. A full poll of ~30
pull requests costs about 60, but the expensive half (threads and CI) is
fetched only for items whose `updatedAt` moved, so a steady-state poll costs
about 5. The notification inbox is fetched conditionally and answers `304` —
free — when nothing changed. At the default 300-second interval this uses
roughly 1% of the budget.

## Configuration

Thresholds are on the **settings page** — `/settings`, linked from the header.
Changing one recomputes the board immediately, because a threshold is a
question about the cards already collected rather than about GitHub. Bounds are
enforced on the server; a page cannot be trusted to be the thing enforcing
them. Overrides live in their own file and never rewrite the config, so
"Сбросить" always gets you back.

Everything the page must not touch — the token, the Telegram chat, the paths —
stays in `/etc/github-zoo.json`, created from `collector/config.example.json`,
which documents every field inline. The ones worth knowing:

| field | default | meaning |
| --- | --- | --- |
| `poll_seconds` | 300 | how often to ask GitHub |
| `repush_is_your_move` | `false` | put "new commits since your review" back in "your move" |
| `stale_days` | 14 | how long your move may wait before it is called stale |
| `ignore_days` | 30 | untouched for this long → out of the way (shown on request) |
| `done_days` | 7 | how long merged and closed work stays on the board; 0 turns it off |
| `unreviewed_days` | 3 | your pull request with no reviewer this long → ask for one |
| `extra_searches` | `[]` | extra GitHub search strings to include |
| `notifications_include_ci` | `false` | let CI notifications back in |

## Layout

```
collector/   hub.py (HTTP + poll loop), collect.py (queries), rules.py (whose
             move), store.py (history), acks.py (snooze), alerts.py (Telegram)
ui/          core.js, cards.js, details.js, wiring.js
tests/       what the rules must mean
```

Standard library only — no venv on the host, no build step for the page.

## Licence

MIT.
