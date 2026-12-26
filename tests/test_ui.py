"""Reproducible UI logic checks for search, URL/card state and stream navigation.

Runs the plain browser scripts (`ui/core.js`, `ui/cards.js`, `ui/details.js`,
`ui/wiring.js`) inside Node's built-in `vm` sandbox — no npm packages and no
browser required — so CI checks the frontend rules alongside the collector.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(not NODE, reason="node is not installed")


def run_js(body: str) -> dict:
    harness = f"""
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const root = {json.dumps(str(ROOT))};

function makeEl(id = '') {{
  const classes = new Set();
  const attrs = new Map();
  const listeners = {{}};
  return {{
    id,
    value: '',
    hidden: false,
    inert: false,
    disabled: false,
    open: false,
    scrollTop: 0,
    innerHTML: '',
    textContent: '',
    className: '',
    title: '',
    dataset: {{}},
    classList: {{
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      toggle: (c, force) => {{
        const on = force === undefined ? !classes.has(c) : Boolean(force);
        if (on) classes.add(c); else classes.delete(c);
        return on;
      }},
      contains: c => classes.has(c),
    }},
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: k => attrs.has(k) ? attrs.get(k) : null,
    addEventListener: (ev, fn) => {{ (listeners[ev] ||= []).push(fn); }},
    dispatch: (ev, obj = {{}}) => (listeners[ev] || []).forEach(fn => fn(obj)),
    insertAdjacentHTML: () => {{}},
    querySelector: () => null,
    querySelectorAll: () => [],
    appendChild: () => {{}},
    focus: () => {{}},
    blur: () => {{}},
    select: () => {{}},
    showModal: function () {{ this.open = true; }},
    close: function () {{ this.open = false; }},
    scrollIntoView: () => {{}},
  }};
}}

const els = {{}};
const getEl = id => (els[id] ||= makeEl(id));
const headerEl = makeEl('app-header');
let narrow = false;
const historyStack = [{{ state: null, url: 'http://zoo.local/' }}];
let historyIdx = 0;
let pendingFetches = [];
let nextStateReply = {{ generated: 0, items: [], summary: {{}} }};

const locationObj = {{
  href: 'http://zoo.local/',
  origin: 'http://zoo.local',
  get hash() {{
    const idx = this.href.indexOf('#');
    return idx >= 0 ? this.href.slice(idx) : '';
  }},
  set hash(h) {{
    const base = this.href.split('#')[0];
    this.href = base + (h ? (h.startsWith('#') ? h : '#' + h) : '');
  }}
}};

const historyObj = {{
  get state() {{ return historyStack[historyIdx].state; }},
  pushState(st, _t, url) {{
    historyStack.splice(historyIdx + 1);
    historyStack.push({{ state: JSON.parse(JSON.stringify(st)), url }});
    historyIdx = historyStack.length - 1;
    locationObj.href = url;
  }},
  replaceState(st, _t, url) {{
    historyStack[historyIdx] = {{ state: JSON.parse(JSON.stringify(st)), url }};
    locationObj.href = url;
  }},
  back() {{
    if (historyIdx > 0) {{
      historyIdx--;
      locationObj.href = historyStack[historyIdx].url;
      winListeners.popstate?.forEach(fn => fn({{ state: historyStack[historyIdx].state }}));
    }}
  }}
}};

const winListeners = {{}};
const docListeners = {{}};

const sandbox = {{
  console,
  URLSearchParams,
  Date,
  Math,
  JSON,
  Number,
  String,
  Boolean,
  Array,
  Object,
  RegExp,
  setTimeout: () => 1,
  clearTimeout: () => {{}},
  setInterval: () => 1,
  clearInterval: () => {{}},
  localStorage: {{ getItem: () => null, setItem: () => {{}} }},
  location: locationObj,
  history: historyObj,
  window: null,
  fetch: (url, opts) => {{
    if (opts && opts.method === 'POST') {{
      return new Promise(resolve => pendingFetches.push({{ url, opts, resolve }}));
    }}
    return Promise.resolve({{ json: () => Promise.resolve(JSON.parse(JSON.stringify(nextStateReply))) }});
  }},
  document: {{
    title: 'github-zoo',
    activeElement: makeEl('body'),
    documentElement: {{
      getAttribute: () => 'dark',
      setAttribute: () => {{}},
    }},
    head: makeEl('head'),
    body: makeEl('body'),
    createElement: tag => (tag === 'canvas' ? {{ getContext: () => null }} : makeEl(tag)),
    createTextNode: s => String(s),
    getElementById: id => getEl(id),
    querySelector: sel => sel === '.app-header' ? headerEl : null,
    querySelectorAll: () => [],
    addEventListener: (ev, fn) => {{ (docListeners[ev] ||= []).push(fn); }},
  }},
}};
sandbox.window = {{
  matchMedia: () => ({{
    get matches() {{ return narrow; }},
    addEventListener: () => {{}},
  }}),
  addEventListener: (ev, fn) => {{ (winListeners[ev] ||= []).push(fn); }},
  confirm: () => true,
}};

vm.createContext(sandbox);
for (const rel of ['ui/core.js', 'ui/cards.js', 'ui/details.js']) {{
  vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), sandbox, {{ filename: rel }});
}}

function bootWiring(initialUrl) {{
  if (initialUrl) locationObj.href = initialUrl;
  historyStack[0] = {{ state: null, url: locationObj.href }};
  historyIdx = 0;
  vm.runInContext(fs.readFileSync(path.join(root, 'ui/wiring.js'), 'utf8'), sandbox, {{ filename: 'ui/wiring.js' }});
}}

(async () => {{
  const out = await (async () => {{ {body} }})();
  process.stdout.write(JSON.stringify(out));
}})().catch(err => {{
  console.error(err);
  process.exit(1);
}});
"""
    res = subprocess.run([NODE, "-e", harness], check=True, capture_output=True, text=True)
    return json.loads(res.stdout)


def test_github_ref_parses_dot_prefixed_repositories_and_anchors():
    got = run_js("""
      return {
        dotRepo: sandbox.githubRef('https://github.com/demo-zoo/.github/pull/271#discussion_r9'),
        disc: sandbox.githubRef('https://github.com/o/r/discussions/12?x=1'),
        rejectTraversal: sandbox.githubRef('https://github.com/o/../pull/1'),
      };
    """)
    assert got["dotRepo"] == {"repo": "demo-zoo/.github", "kind": "pr", "number": 271}
    assert got["disc"] == {"repo": "o/r", "kind": "discussion", "number": 12}
    assert got["rejectTraversal"] is None


def test_ci_red_search_finds_foreign_review_pr_without_ci_verdict_reason():
    got = run_js("""
      const items = [
        {
          id: 'apache/ignite#390', kind: 'pr', repo: 'apache/ignite', number: 390,
          title: 'Foreign PR awaiting review', author: 'mira',
          ci: { state: 'FAILURE', failed: [{ name: 'Tests', url: '' }], pending: 0, total: 2 },
          verdict: { turn: 'you', calling: true, reasons: [{ code: 'requested', text: 'у тебя запросили ревью', weight: 50 }] }
        },
        {
          id: 'apache/ignite#391', kind: 'pr', repo: 'apache/ignite', number: 391,
          title: 'Green PR', author: 'mira',
          ci: { state: 'SUCCESS', failed: [], pending: 0, total: 2 },
          verdict: { turn: 'you', calling: true, reasons: [{ code: 'requested', text: 'у тебя запросили ревью', weight: 50 }] }
        }
      ];
      return sandbox.searchCards(items, 'CI красный').map(c => c.id);
    """)
    assert got == ["apache/ignite#390"]


def test_ci_clusters_use_full_failed_set_not_first_three_checks():
    got = run_js("""
      const mk = (num, fourth) => ({
        id: 'me/r#' + num, kind: 'pr', repo: 'me/r', number: num, title: 'T' + num, author: 'me',
        ci: {
          state: 'FAILURE',
          failed: ['a', 'b', 'c', fourth].map(name => ({ name, url: '' })),
          pending: 0, total: 4
        },
        verdict: { turn: 'you', calling: false, reasons: [{ code: 'ci', text: 'CI красный', weight: 35 }] }
      });
      return {
        x: sandbox.ciClusterSignature(mk(1, 'X')),
        y: sandbox.ciClusterSignature(mk(2, 'Y')),
        z: sandbox.ciClusterSignature(mk(3, 'Z')),
        label: sandbox.ciClusterTitle(mk(1, 'X')),
      };
    """)
    assert len({got["x"], got["y"], got["z"]}) == 3
    assert got["label"] == "a, b, c и ещё 1"


def test_arrow_navigation_matches_rendered_bucket_and_cluster_order():
    got = run_js("""
      const now = 1785600000;
      const items = [
        // Higher server priority in 'done' than 'them', which previously broke prev/next order:
        { id: 'me/r#41', kind: 'pr', repo: 'me/r', number: 41, title: 'Merged', author: 'me',
          closed_at: now - 60, verdict: { turn: 'done', priority: 29.9, reasons: [{ code: 'merged', text: 'смержен', weight: 30 }] } },
        { id: 'me/r#1', kind: 'pr', repo: 'me/r', number: 1, title: 'Call', author: 'alex',
          verdict: { turn: 'you', calling: true, priority: 70, reasons: [{ code: 'requested', text: 'ревью', weight: 50 }] } },
        { id: 'me/r#25', kind: 'pr', repo: 'me/r', number: 25, title: 'CI 1', author: 'me',
          ci: { failed: [{ name: 'Check' }], total: 1 },
          verdict: { turn: 'you', calling: false, priority: 55, reasons: [{ code: 'ci', text: 'CI красный', weight: 35 }] } },
        { id: 'me/r#26', kind: 'pr', repo: 'me/r', number: 26, title: 'CI 2', author: 'me',
          ci: { failed: [{ name: 'Check' }], total: 1 },
          verdict: { turn: 'you', calling: false, priority: 54, reasons: [{ code: 'ci', text: 'CI красный', weight: 35 }] } },
        { id: 'me/r#27', kind: 'pr', repo: 'me/r', number: 27, title: 'CI 3', author: 'me',
          ci: { failed: [{ name: 'Check' }], total: 1 },
          verdict: { turn: 'you', calling: false, priority: 53, reasons: [{ code: 'ci', text: 'CI красный', weight: 35 }] } },
        { id: 'me/r#13897', kind: 'pr', repo: 'me/r', number: 13897, title: 'Waiting author', author: 'alex',
          verdict: { turn: 'them', priority: -20, reasons: [{ code: 'reviewed', text: 'ждём автора', weight: 8 }] } },
      ];
      nextStateReply = { generated: now, login: 'me', items, summary: { calling: 1, you: 4, them: 1, done: 1 } };
      bootWiring('http://zoo.local/');
      await new Promise(r => setImmediate(r));
      const collapsedOrder = sandbox.buildStreamView(sandbox.computeResults()).navItems.map(c => c.id);
      const sig = sandbox.ciClusterSignature(items[2]);
      sandbox.boardView.expanded[sig] = true;
      sandbox.renderBoard(false);
      const expandedOrder = sandbox.buildStreamView(sandbox.computeResults()).navItems.map(c => c.id);
      sandbox.selectItem('me/r#27');
      sandbox.onAction('next', '');
      return { collapsedOrder, expandedOrder, after27: sandbox.boardView.selectedId };
    """)
    assert got["collapsedOrder"] == ["me/r#1", "me/r#13897", "me/r#41"]
    assert got["expandedOrder"] == ["me/r#1", "me/r#25", "me/r#26", "me/r#27", "me/r#13897", "me/r#41"]
    assert got["after27"] == "me/r#13897"


def test_cold_card_survives_unpopulated_first_poll_and_out_of_filter_scope():
    got = run_js("""
      nextStateReply = { generated: 0, items: [], summary: {} };
      bootWiring('http://zoo.local/#turn=call&card=demo-zoo%2Fignite%23271');
      await new Promise(r => setImmediate(r));
      const hashDuringBoot = locationObj.hash;

      nextStateReply = {
        generated: 1785600000,
        login: 'me',
        items: [
          { id: 'demo-zoo/ignite#d27', kind: 'discussion', repo: 'demo-zoo/ignite', number: 27, title: 'Other call item', author: 'alex',
            verdict: { turn: 'you', calling: true, reasons: [{ code: 'reply', text: 'ответ', weight: 40 }] } },
          { id: 'demo-zoo/ignite#271', kind: 'pr', repo: 'demo-zoo/ignite', number: 271, title: 'Moved to them', author: 'alex',
            verdict: { turn: 'them', calling: false, reasons: [{ code: 'reviewed', text: 'ждём автора', weight: 8 }] } },
        ],
        summary: { calling: 1, you: 1, them: 1 }
      };
      await sandbox.load({ background: true });
      return {
        hashDuringBoot,
        selectedAfterReady: sandbox.boardView.selectedId,
        panelHtml: getEl('panel').innerHTML,
        hashAfterReady: locationObj.hash,
      };
    """)
    assert "card=demo-zoo%2Fignite%23271" in got["hashDuringBoot"]
    assert got["selectedAfterReady"] == "demo-zoo/ignite#271"
    assert "#271" in got["panelHtml"]
    assert "вне текущих фильтров" in got["panelHtml"]
    assert "card=demo-zoo%2Fignite%23271" in got["hashAfterReady"]


def test_missing_cold_card_explains_absence_without_substituting_another_card():
    got = run_js("""
      nextStateReply = {
        generated: 1785600000,
        login: 'me',
        items: [
          { id: 'demo-zoo/ignite#d27', kind: 'discussion', repo: 'demo-zoo/ignite', number: 27, title: 'Other item', author: 'alex',
            verdict: { turn: 'you', calling: true, reasons: [{ code: 'reply', text: 'ответ', weight: 40 }] } },
        ],
        summary: { calling: 1, you: 1 }
      };
      bootWiring('http://zoo.local/#turn=call&card=demo-zoo%2Fignite%23999');
      await new Promise(r => setImmediate(r));
      return {
        selectedId: sandbox.boardView.selectedId,
        missingCardId: sandbox.boardView.missingCardId,
        panelHidden: getEl('panel').hidden,
        panelHtml: getEl('panel').innerHTML,
        hash: locationObj.hash,
      };
    """)
    assert got["selectedId"] is None
    assert got["missingCardId"] == "demo-zoo/ignite#999"
    assert got["panelHidden"] is False
    assert "Этой карточки нет в текущем снимке" in got["panelHtml"]
    assert "https://github.com/demo-zoo/ignite/issues/999" in got["panelHtml"]
    assert "card=demo-zoo%2Fignite%23999" in got["hash"]


def test_delayed_snooze_response_does_not_close_newly_selected_card():
    got = run_js("""
      nextStateReply = {
        generated: 1785600000,
        login: 'me',
        items: [
          { id: 'demo-zoo/ignite#271', kind: 'pr', repo: 'demo-zoo/ignite', number: 271, title: 'First', author: 'alex',
            verdict: { turn: 'you', calling: true, reasons: [{ code: 'requested', text: 'ревью', weight: 50 }] } },
          { id: 'demo-zoo/ignite#d27', kind: 'discussion', repo: 'demo-zoo/ignite', number: 27, title: 'Second', author: 'alex',
            verdict: { turn: 'you', calling: true, reasons: [{ code: 'reply', text: 'ответ', weight: 40 }] } },
        ],
        summary: { calling: 2, you: 2 }
      };
      bootWiring('http://zoo.local/');
      await new Promise(r => setImmediate(r));
      sandbox.selectItem('demo-zoo/ignite#271');
      sandbox.onAction('do-snooze', 'demo-zoo/ignite#271|24');
      // Switch to #d27 while POST /api/snooze is still in flight:
      sandbox.selectItem('demo-zoo/ignite#d27');
      nextStateReply.items[0].hidden = 'snooze';
      pendingFetches[0].resolve({ json: () => Promise.resolve({ ok: true }) });
      await new Promise(r => setImmediate(r));
      await new Promise(r => setImmediate(r));
      return {
        selectedId: sandbox.boardView.selectedId,
        panelHidden: getEl('panel').hidden,
        hash: locationObj.hash,
      };
    """)
    assert got["selectedId"] == "demo-zoo/ignite#d27"
    assert got["panelHidden"] is False
    assert "card=demo-zoo%2Fignite%23d27" in got["hash"]


def test_settings_signals_stale_rotting_notifications_and_archive_inactivity():
    got = run_js("""
      const now = Math.floor(Date.now() / 1000);
      const rottingItem = {
        id: 'o/r#10', kind: 'pr', repo: 'o/r', number: 10, title: 'Rotting', author: 'alex',
        updated: now - 35 * 86400,
        verdict: { turn: 'them', waiting_since: now - 35 * 86400, waiting_days: 35, rotting: true,
                   reasons: [{ code: 'reviewed', text: 'ждём автора', weight: 8 }] }
      };
      const archiveItem = {
        id: 'o/r#11', kind: 'pr', repo: 'o/r', number: 11, title: 'Archived', author: 'alex',
        updated: now - 50 * 86400,
        verdict: { turn: 'archive', would_be: 'them', waiting_since: now - 120 * 86400,
                   waiting_days: 120, abandoned_days: 50,
                   reasons: [{ code: 'reviewed', text: 'ждём автора', weight: 8 }] }
      };
      sandbox.state = {
        generated: now, login: 'me', items: [rottingItem, archiveItem],
        notification_count: 14,
        summary: { calling: 0, you: 0, them: 1, archive: 1, stale: 3 }
      };
      return {
        foot: sandbox.footBits().join(' · '),
        rottingRow: sandbox.renderRow(rottingItem, false, {}, r => r),
        archiveDetail: sandbox.renderDetail(archiveItem, [archiveItem], false, true),
      };
    """)
    assert "3 залежалось" in got["foot"]
    assert "14 уведомлений" in got["foot"]
    assert "time rotting" in got["rottingRow"]
    assert "<dt>Без активности</dt><dd>2 месяца" in got["archiveDetail"]
    assert "<dt>Ход ждёт</dt><dd>4 месяца" in got["archiveDetail"]


def test_hidden_from_projects_and_folding_active_turn_section():
    got = run_js("""
      const now = 1785600000;
      nextStateReply = {
        generated: now,
        login: 'me',
        items: [
          { id: 'me/r#1', kind: 'pr', repo: 'me/r', number: 1, title: 'Call 1', author: 'alex',
            verdict: { turn: 'you', calling: true, reasons: [{ code: 'requested', text: 'ревью', weight: 50 }] } },
          { id: 'me/r#2', kind: 'pr', repo: 'me/r', number: 2, title: 'Snoozed', author: 'alex',
            hidden: 'snooze', hidden_until: now + 3600,
            verdict: { turn: 'you', calling: true, reasons: [{ code: 'requested', text: 'ревью', weight: 50 }] } },
        ],
        summary: { calling: 1, you: 1 }
      };
      bootWiring('http://zoo.local/');
      await new Promise(r => setImmediate(r));

      // Скрытые -> Проекты -> Скрытые · 1 must open Скрытые карточки (filters.hidden === true)
      sandbox.onAction('hidden', '');
      sandbox.onAction('matrix', '');
      sandbox.onAction('hidden', '');
      const hiddenAfterMatrix = sandbox.boardView.filters.hidden;
      const returnToProjects = sandbox.boardView.returnToProjects;

      // Selecting turn=call and clicking its sectionhead must toggle aria-expanded to false and hide rows
      sandbox.onAction('home', '');
      sandbox.onAction('turn', 'call');
      const expandedBefore = getEl('main').innerHTML.includes('aria-expanded="true"');
      sandbox.onAction('fold', 'call');
      const mainAfterFold = getEl('main').innerHTML;
      return {
        hiddenAfterMatrix,
        returnToProjects,
        expandedBefore,
        collapsedHeader: mainAfterFold.includes('data-val="call" aria-expanded="false"'),
        hasOpenRowAfterFold: mainAfterFold.includes('data-do="open"'),
      };
    """)
    assert got["hiddenAfterMatrix"] is True
    assert got["returnToProjects"] is True
    assert got["expandedBefore"] is True
    assert got["collapsedHeader"] is True
    assert got["hasOpenRowAfterFold"] is False


def test_background_refresh_under_unread_filter_keeps_open_card_and_hidden_search_no_false_dup():
    got = run_js("""
      const now = 1785600000;
      nextStateReply = {
        generated: now,
        login: 'me',
        items: [
          { id: 'me/r#10', kind: 'pr', repo: 'me/r', number: 10, title: 'First unread', author: 'alex',
            base_ref: 'main', head_ref: 'feat-10',
            verdict: { turn: 'you', calling: true, unread: 1, reasons: [{ code: 'requested', text: 'ревью', weight: 50 }] } },
          { id: 'me/r#11', kind: 'pr', repo: 'me/r', number: 11, title: 'Second unread', author: 'alex',
            base_ref: 'main', head_ref: 'feat-11',
            verdict: { turn: 'you', calling: true, unread: 1, reasons: [{ code: 'requested', text: 'ревью', weight: 50 }] } },
          { id: 'me/r#12', kind: 'pr', repo: 'me/r', number: 12, title: 'Unique hidden title', author: 'alex',
            base_ref: 'main', head_ref: 'feat-12', hidden: 'snooze', hidden_until: now + 3600,
            verdict: { turn: 'them', calling: false, unread: 0, reasons: [{ code: 'reviewed', text: 'ждём', weight: 8 }] } },
        ],
        summary: { calling: 2, you: 2, unread: 2 }
      };
      bootWiring('http://zoo.local/#unread=1');
      await new Promise(r => setImmediate(r));
      const autoSelected = sandbox.boardView.selectedId;

      // Background poll clears unread on #10 while user is reading it on desktop:
      nextStateReply.items[0].verdict.unread = 0;
      nextStateReply.summary.unread = 1;
      await sandbox.load({ background: true });
      const selectedAfterBg = sandbox.boardView.selectedId;
      const panelAfterBg = getEl('panel').innerHTML;

      // Searching unique hidden PR and revealing hidden cards must not render duplicate-title branchtag:
      sandbox.onAction('home', '');
      sandbox.changeQuery('#12');
      sandbox.onAction('include', '');
      const hiddenSearchHtml = getEl('main').innerHTML;

      return { autoSelected, selectedAfterBg, panelAfterBg, hiddenSearchHtml };
    """)
    assert got["autoSelected"] == "me/r#10"
    assert got["selectedAfterBg"] == "me/r#10"
    assert "вне текущих фильтров" in got["panelAfterBg"]
    assert 'data-do="open" data-val="me/r#12"' in got["hiddenSearchHtml"]
    assert "feat-12 → main" not in got["hiddenSearchHtml"]


def test_clearing_search_after_hiding_or_restoring_card_drops_stale_before_search_selection():
    got = run_js("""
      const now = Math.floor(Date.now() / 1000);
      nextStateReply = {
        generated: now,
        login: 'me',
        items: [
          { id: 'demo-zoo/ignite#271', kind: 'pr', repo: 'demo-zoo/ignite', number: 271, title: 'Target', author: 'alex',
            verdict: { turn: 'you', calling: true, priority: 80, reasons: [{ code: 'requested', text: 'ревью', weight: 50 }] } },
          { id: 'demo-zoo/ignite#13947', kind: 'pr', repo: 'demo-zoo/ignite', number: 13947, title: 'Neighbor', author: 'alex',
            verdict: { turn: 'you', calling: true, priority: 70, reasons: [{ code: 'threads', text: 'тред', weight: 40 }] } },
          { id: 'demo-zoo/ignite#387', kind: 'pr', repo: 'demo-zoo/ignite', number: 387, title: 'Snoozed', author: 'alex',
            hidden: 'snooze', hidden_until: now + 3600,
            verdict: { turn: 'them', calling: false, priority: -1, reasons: [{ code: 'reviewed', text: 'ждём', weight: 8 }] } },
        ],
        summary: { calling: 2, you: 2, them: 1 }
      };
      bootWiring('http://zoo.local/');
      await new Promise(r => setImmediate(r));

      // 1. Select #271 in queue, scroll to 180, search #271, mute forever, clear search:
      getEl('main').scrollTop = 180;
      sandbox.selectItem('demo-zoo/ignite#271');
      sandbox.changeQuery('#271');
      sandbox.selectItem('demo-zoo/ignite#271');
      sandbox.onAction('do-mute', 'demo-zoo/ignite#271|1');
      nextStateReply.items[0].hidden = 'forever';
      pendingFetches.pop().resolve({ json: () => Promise.resolve({ ok: true }) });
      await new Promise(r => setImmediate(r));
      await new Promise(r => setImmediate(r));
      sandbox.changeQuery('');
      const afterMuteClear = {
        selectedId: sandbox.boardView.selectedId,
        hash: locationObj.hash,
        scroll: getEl('main').scrollTop,
        hiddenFilter: sandbox.boardView.filters.hidden,
      };

      // 2. Reverse: in Скрытые, select #387, search #387, restore (#387 -> unhidden), clear search:
      sandbox.onAction('hidden', '');
      sandbox.selectItem('demo-zoo/ignite#387');
      sandbox.changeQuery('#387');
      sandbox.selectItem('demo-zoo/ignite#387');
      sandbox.onAction('restore', 'demo-zoo/ignite#387');
      delete nextStateReply.items[2].hidden;
      pendingFetches.pop().resolve({ json: () => Promise.resolve({ ok: true }) });
      await new Promise(r => setImmediate(r));
      await new Promise(r => setImmediate(r));
      sandbox.changeQuery('');
      const afterRestoreClear = {
        selectedId: sandbox.boardView.selectedId,
        hash: locationObj.hash,
        hiddenFilter: sandbox.boardView.filters.hidden,
      };

      // 3. Preserving unrelated card: select #13947 in queue, search #387, snooze #387, clear search:
      sandbox.onAction('home', '');
      sandbox.selectItem('demo-zoo/ignite#13947');
      sandbox.changeQuery('#387');
      sandbox.selectItem('demo-zoo/ignite#387');
      sandbox.onAction('do-snooze', 'demo-zoo/ignite#387|24');
      nextStateReply.items[2].hidden = 'snooze';
      pendingFetches.pop().resolve({ json: () => Promise.resolve({ ok: true }) });
      await new Promise(r => setImmediate(r));
      await new Promise(r => setImmediate(r));
      sandbox.changeQuery('');
      const afterOtherSnoozeClear = {
        selectedId: sandbox.boardView.selectedId,
        hash: locationObj.hash,
      };

      return { afterMuteClear, afterRestoreClear, afterOtherSnoozeClear };
    """)
    assert got["afterMuteClear"]["selectedId"] == "demo-zoo/ignite#13947"
    assert got["afterMuteClear"]["hash"] == ""
    assert got["afterMuteClear"]["scroll"] == 180
    assert got["afterMuteClear"]["hiddenFilter"] is False
    assert got["afterRestoreClear"]["selectedId"] == "demo-zoo/ignite#271"
    assert got["afterRestoreClear"]["hash"] == "#hidden=1"
    assert got["afterRestoreClear"]["hiddenFilter"] is True
    assert got["afterOtherSnoozeClear"]["selectedId"] == "demo-zoo/ignite#13947"
    assert "card=demo-zoo%2Fignite%2313947" in got["afterOtherSnoozeClear"]["hash"]


def test_archive_time_sort_and_detail_use_raw_activity_timestamp_consistently():
    got = run_js("""
      const now = Math.floor(Date.now() / 1000);
      const mk = (num, actDays, waitDays) => ({
        id: 'o/r#' + num, kind: 'pr', repo: 'o/r', number: num, title: 'Arc ' + num, author: 'alex',
        updated: now - actDays * 86400,
        verdict: {
          turn: 'archive',
          would_be: 'them',
          waiting_since: now - waitDays * 86400,
          waiting_days: waitDays,
          abandoned_days: Math.round(actDays),
          priority: 1,
          reasons: [{ code: 'reviewed', text: 'ждём автора', weight: 8 }]
        }
      });
      const items = [mk(1, 45.8, 45.8), mk(2, 50, 120), mk(3, 80, 80), mk(4, 49.8, 49.8)];
      nextStateReply = { generated: now, login: 'me', items, summary: { archive: 4 } };
      bootWiring('http://zoo.local/#turn=archive&sort=time');
      await new Promise(r => setImmediate(r));
      const r = sandbox.computeResults();
      return {
        sortedIds: r.list.map(c => c.id),
        rowTimes: r.list.map(c => sandbox.rowTimeHtml(c, false)),
        detail45: sandbox.renderDetail(items[0], r.list, false, true),
        detail50: sandbox.renderDetail(items[1], r.list, false, true),
      };
    """)
    assert got["sortedIds"] == ["o/r#1", "o/r#4", "o/r#2", "o/r#3"]
    assert ">1 месяц<" in got["rowTimes"][0]
    assert ">2 месяца<" in got["rowTimes"][1]
    assert ">2 месяца<" in got["rowTimes"][2]
    assert ">3 месяца<" in got["rowTimes"][3]
    assert "<dt>Без активности</dt><dd>1 месяц" in got["detail45"]
    assert "<dt>Активность</dt><dd>1 месяц назад</dd>" in got["detail45"]
    assert "Ход ждёт" not in got["detail45"]
    assert "<dt>Без активности</dt><dd>2 месяца" in got["detail50"]
    assert "<dt>Ход ждёт</dt><dd>4 месяца" in got["detail50"]
