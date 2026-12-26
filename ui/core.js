/* github-zoo — shared state, icons, search engine and formatting helpers.
   Loaded on both / and /settings. */

'use strict';

var KIND_ICON = { pr: '🔀', issue: '🐛', discussion: '💬' };
var KIND_NAME = { pr: 'PR', issue: 'Issue', discussion: 'Обсуждения' };
var HIDDEN_LABEL = { snooze: 'отложено', mute: 'заглушено', forever: 'скрыто навсегда' };

var TURNS = {
  call: ['Ждут тебя', 'inbox', 'orange', 'без тебя не сдвинется'],
  mine: ['Своя работа', 'branch', 'violet', 'твои ветки и сбои CI'],
  them: ['Ждём других', 'clock', 'blue', 'твоя часть сделана'],
  idle: ['Тихо', 'moon', 'muted', 'черновики и объявления'],
  done: ['Решено', 'tick', 'green', 'закрыто за последние дни'],
  archive: ['Старее месяца', 'archive', 'muted', 'порог ignore_days в конфиге']
};

var TURN_KEYS = ['call', 'mine', 'them', 'idle', 'done', 'archive'];

var HOT = { threads: 1, changes: 1, requested: 1, unanswered: 1, reply: 1, repushed: 1 };
var BAD = { ci: 1, incomplete: 1 };
var GOOD = { approved: 1, reviewed: 1, answered: 1, merged: 1, closed: 1 };

var SNOOZE_DEFAULT = { hours: 24, label: 'На день' };
var SNOOZE_PRESETS = [
  { hours: 1, label: 'На час' },
  { hours: 4, label: 'На 4 часа' },
  { hours: 24, label: 'На день' },
  { hours: 72, label: 'На 3 дня' },
  { hours: 168, label: 'На неделю' }
];
var MUTE_OPTIONS = [
  { forever: false, label: 'До нового события', said: 'Заглушено до новой активности' },
  { forever: true, label: 'Навсегда', said: 'Скрыто навсегда' }
];

var GLYPH = {
  search: 'M18 18l4 4 M20 11a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h.2M3 12h.2M3 19h.2',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  x: 'M6 6l12 12M6 18 18 6',
  close: 'M6 6l12 12M6 18 18 6',
  pr: 'M6 8v8M17 16V9q0-4-4-4h-1m3-3-3 3 3 3M9 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M20 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  issue: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  discussion: 'M3 4h15v11H8l-5 4zM10 19h6l4 3v-4h2V8',
  inbox: 'M2 14l4-10h12l4 10v6H2zM2 14h6l1 2h6l1-2h6',
  stack: 'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  archive: 'M3 4h18v4H3zM5 8v12h14V8m-9 4h4',
  branch: 'M6 3v12m3 3a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 18q9 0 9-9',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  bell: 'M5 10a7 7 0 1 1 14 0c0 4 2 6 2 7H3c0-1 2-3 2-7m5 10q2 3 4 0',
  mute: 'M4 4l16 16M5 10c0 4-2 5-2 7h13m4-3c-1-2-1-3-1-5A7 7 0 0 0 9 4m1 16q2 3 4 0',
  eyeoff: 'M3 3l18 18M6 6q-3 2-5 6 7 10 16 6M10 5q8-1 13 7l-3 4M9 9q-2 8 6 6',
  tick: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3.5 3.5 6.5-7',
  fail: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9l6 6m0-6-6 6',
  moon: 'M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m11 9h-2m-9 9v2M1 12h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  external: 'M14 3h7v7m0-7L10 14M10 5H4v15h15v-6',
  repo: 'M5 20V5q0-2 2-2h12v14H7q-2 0-2 2t2 2h12v-4M9 7h6',
  back: 'M20 12H4m6-6-6 6 6 6',
  down: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  left: 'M15 6l-6 6 6 6',
  filter: 'M3 7h5m5 0h8M3 17h10m5 0h3M8 4h5v6H8zM13 14h5v6h-5z',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5m0-9v.4',
  sort: 'M8 20V4L4 8M16 4v16l4-4',
  reset: 'M4 4v6h6M4 10a8.5 8.5 0 1 1 1 7',
  link: 'M10 14l4-4M8 11l-3 3a4 4 0 0 0 6 6l3-3m-4-10 3-3a4 4 0 0 1 6 6l-3 3',
  more: 'M5 12h.2m6.8 0h.2m6.8 0h.2',
  refresh: 'M20 4v6h-6M4 20v-6h6M5.8 9A8 8 0 0 1 19.3 8.5L20 10M4 14l.7 1.5A8 8 0 0 0 18.2 15',
  sliders: 'M4 6h16M4 12h16M4 18h16M9 4v4M15 10v4M10 16v4'
};

function icon(name, size) {
  size = size || 17;
  var w = name === 'more' ? 3.5 : 1.8;
  return '<svg aria-hidden="true" width="' + size + '" height="' + size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + w +
    '" stroke-linecap="round" stroke-linejoin="round"><path d="' + (GLYPH[name] || '') + '"/></svg>';
}

function esc(s) {
  return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/* ---------- shared state ---------- */

var state = null;

function startFilters() {
  return { turn: '', repo: '', kind: '', unread: false, hidden: false };
}

var boardView = {
  filters: startFilters(),
  mode: 'queue',
  query: '',
  selectedId: null,
  missingCardId: null,
  showHidden: false,
  sortTime: false,
  returnToProjects: false,
  beforeSearch: null,
  previousScroll: 0,
  matrixScroll: 0,
  expanded: {},
  folded: { archive: true, orphans: true },
  coldCardPending: false
};

function isSnapshotReady() {
  return Boolean(state && state.generated);
}

/* ---------- dom ---------- */

function h(tag, attrs, children) {
  var el = document.createElement(tag);
  if (attrs) Object.keys(attrs).forEach(function (k) {
    if (k === 'class') el.className = attrs[k];
    else if (k === 'text') el.textContent = attrs[k];
    else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), attrs[k]);
    else if (attrs[k] !== null && attrs[k] !== undefined) el.setAttribute(k, attrs[k]);
  });
  (children || []).forEach(function (c) {
    if (c === null || c === undefined) return;
    el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  });
  return el;
}

/* ---------- formatting ---------- */

function plural(n, one, few, many) {
  var mod10 = n % 10, mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function days(n) {
  n = Math.floor(n);
  if (n <= 0) return 'сегодня';
  if (n < 31) return n + ' ' + plural(n, 'день', 'дня', 'дней');
  var m = Math.round(n / 30.4);
  if (m < 18) return m + ' ' + plural(m, 'месяц', 'месяца', 'месяцев');
  var y = (n / 365).toFixed(n < 730 ? 1 : 0);
  return y + ' ' + plural(Math.round(y), 'год', 'года', 'лет');
}

function shortWait(ts, waitingDays) {
  if (ts) {
    var sec = Math.max(0, Date.now() / 1000 - ts);
    if (sec < 3600) return Math.max(1, Math.round(sec / 60)) + ' мин';
    if (sec < 86400) return Math.round(sec / 3600) + ' ч';
    var d = Math.floor(sec / 86400);
    if (d < 31) return d + ' дн.';
    return days(d);
  }
  if (waitingDays !== undefined && waitingDays !== null) {
    if (waitingDays < 1) return Math.max(1, Math.round(waitingDays * 24)) + ' ч';
    return Math.floor(waitingDays) + ' дн.';
  }
  return '—';
}

function ago(ts) {
  if (!ts) return '—';
  var sec = Date.now() / 1000 - ts;
  if (sec < 3600) return Math.max(1, Math.round(sec / 60)) + ' мин назад';
  if (sec < 86400) return Math.round(sec / 3600) + ' ч назад';
  return days(sec / 86400) + ' назад';
}

function ageDays(ts, fallbackDays) {
  if (ts) return Math.max(0, (Date.now() / 1000 - ts) / 86400);
  if (fallbackDays !== undefined && fallbackDays !== null) return Math.max(0, Number(fallbackDays));
  return 0;
}

function when(ts) {
  if (!ts) return '—';
  var d = new Date(ts * 1000);
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: '2-digit' });
}

function untilText(ts) {
  if (!ts) return 'Отложено';
  var d = new Date(ts * 1000);
  return 'До ' + d.toLocaleString('ru-RU', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
  });
}

/* ---------- classification & search ---------- */

function isCalling(item) {
  var v = (item && item.verdict) || {};
  var turn = v.turn || 'idle';
  if (turn !== 'you') return false;
  return v.calling !== undefined ? Boolean(v.calling) : true;
}

function itemBucket(item) {
  var v = (item && item.verdict) || {};
  var turn = v.turn || 'idle';
  if (turn === 'you') return isCalling(item) ? 'call' : 'mine';
  if (TURNS[turn]) return turn;
  return 'idle';
}

function githubRef(query) {
  var q = String(query || '').trim();
  var match = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([a-z0-9][a-z0-9_-]*\/(?!\.\.?(?:\/|$))[a-z0-9._-]+)\/(pull|issues|discussions)\/(\d+)(?:[/?#].*)?$/i.exec(q);
  if (!match) return null;
  var kindMap = { pull: 'pr', issues: 'issue', discussions: 'discussion' };
  return {
    repo: match[1].toLowerCase(),
    kind: kindMap[match[2].toLowerCase()],
    number: Number(match[3])
  };
}

function cardIdToGithubUrl(cardId) {
  var m = /^([a-z0-9][a-z0-9_-]*\/(?!\.\.?(?:$|#))[a-z0-9._-]+)#(d?)(\d+)$/i.exec(String(cardId || '').trim());
  if (!m) return '';
  var seg = m[2].toLowerCase() === 'd' ? '/discussions/' : '/issues/';
  return 'https://github.com/' + m[1] + seg + m[3];
}

function terms(query) {
  var q = String(query || '').trim();
  var key = /^https?:\/\/[^/\s]+\/(?:[^\s?#]*\/)?([a-z][a-z0-9]+-\d+)(?:[/?#].*)?$/i.exec(q);
  return (key ? key[1] : q)
    .toLowerCase()
    .replace(/(\S)#(?=d?\d)/g, '$1 #')
    .split(/\s+/)
    .filter(Boolean);
}

function itemHaystack(item) {
  var v = item.verdict || {};
  var reasons = (v.reasons || []).map(function (r) { return r.text; }).join(' ');
  var labels = (item.labels || []).map(function (l) { return l.name; }).join(' ');
  var ci = item.ci;
  var failed = ((ci && ci.failed) || []).map(function (c) { return c.name; }).join(' ');
  var ciStateText = '';
  if (ci && ci.failed && ci.failed.length) ciStateText = 'ci красный сбой проверок упал';
  else if (ci && ci.pending) ciStateText = 'ci идёт ждём проверки';
  else if (ci && ci.total) ciStateText = 'ci прошёл зелёный';
  var approvals = (item.approvals || []).join(' ');
  var bucket = TURNS[itemBucket(item)][0];
  return [
    item.id,
    item.repo,
    item.title,
    item.author,
    item.base_ref || '',
    item.head_ref || '',
    item.kind,
    item.kind === 'discussion' ? 'обсуждение обсуждения' : '',
    bucket,
    reasons,
    labels,
    failed,
    ciStateText,
    approvals
  ].join(' ').toLowerCase();
}

function searchCards(items, query) {
  var list = items || [];
  var ref = githubRef(query);
  if (ref) {
    return list.filter(function (item) {
      return item.repo.toLowerCase() === ref.repo &&
        item.kind === ref.kind &&
        Number(item.number) === ref.number;
    });
  }
  var words = terms(query);
  if (!words.length) return list;
  return list.filter(function (item) {
    var text = itemHaystack(item);
    return words.every(function (word) {
      if (/^#d\d+$/.test(word)) {
        return item.kind === 'discussion' && Number(item.number) === Number(word.slice(2));
      }
      if (/^#\d+$/.test(word)) {
        return Number(item.number) === Number(word.slice(1));
      }
      if (/^\d+$/.test(word)) {
        return Number(item.number) === Number(word) ||
          (words.length > 1 && String(item.title || '').toLowerCase().split(/\D+/).indexOf(word) >= 0);
      }
      if (word.charAt(0) === '@') {
        var who = word.slice(1);
        if (!who) return true;
        return String(item.author || '').toLowerCase().indexOf(who) === 0;
      }
      if (word.indexOf('/') >= 0) {
        var repoLow = String(item.repo || '').toLowerCase();
        var branchLow = (String(item.base_ref || '') + ' ' + String(item.head_ref || '')).toLowerCase();
        return repoLow === word ||
          String(item.title || '').toLowerCase().indexOf(word) >= 0 ||
          branchLow.indexOf(word) >= 0;
      }
      return text.indexOf(word) >= 0;
    });
  });
}

function inScope(item, f) {
  var v = item.verdict || {};
  return (!f.turn || itemBucket(item) === f.turn) &&
    (!f.repo || item.repo === f.repo) &&
    (!f.kind || item.kind === f.kind) &&
    (!f.unread || Boolean(v.unread));
}

function itemSortTimestamp(item) {
  var v = (item && item.verdict) || {};
  var bucket = itemBucket(item);
  if (bucket === 'done') return item.closed_at || v.waiting_since || item.updated || 0;
  if (bucket === 'archive') {
    if (item.updated) return item.updated;
    if (v.abandoned_days !== undefined && v.abandoned_days !== null) {
      return Date.now() / 1000 - v.abandoned_days * 86400;
    }
    return v.waiting_since || 0;
  }
  return v.waiting_since || item.updated || 0;
}

function sortByRecency(list) {
  return list.slice().sort(function (a, b) {
    return itemSortTimestamp(b) - itemSortTimestamp(a);
  });
}

function computeResults() {
  var all = (state && state.items) || [];
  var q = boardView.query.trim();
  var f = boardView.filters;
  var matches = searchCards(all, q);
  if (boardView.sortTime) matches = sortByRecency(matches);
  var local = [], outside = [], hidden = [];
  for (var i = 0; i < matches.length; i++) {
    var c = matches[i];
    var isHid = Boolean(c.hidden);
    if (isHid && !f.hidden) {
      hidden.push(c);
    } else if (isHid === Boolean(f.hidden) && inScope(c, f)) {
      local.push(c);
    } else if (q) {
      outside.push(c);
    }
  }
  var list = local.concat(outside);
  if (q && boardView.showHidden) list = list.concat(hidden);
  return { list: list, local: local, outside: outside, hidden: hidden };
}

function findItemById(id) {
  if (!id || !state || !state.items) return null;
  for (var i = 0; i < state.items.length; i++) {
    if (state.items[i].id === id) return state.items[i];
  }
  return null;
}

/* ---------- server & tab indicator ---------- */

function api(path, body) {
  return fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  }).then(function (r) { return r.json(); });
}

var FAVICON_IDLE = '#4b8fd9';
var FAVICON_WAITING = '#e8942a';
var FAVICON_FONT = '"Apple Color Emoji","Noto Color Emoji","Segoe UI Emoji",sans-serif';

function paintFavicon(count) {
  count = count || 0;
  if (paintFavicon.last === count) return;
  paintFavicon.last = count;

  var size = 64;
  var canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;
  var colour = count ? FAVICON_WAITING : FAVICON_IDLE;

  ctx.font = Math.round(size * 0.86) + 'px ' + FAVICON_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🐙', size / 2, size / 2 + size * 0.04);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';

  if (!_hasInk(ctx, size)) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
    ctx.fill();
  }

  var link = document.querySelector('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.type = 'image/png';
  link.href = canvas.toDataURL('image/png');
}

function _hasInk(ctx, size) {
  try {
    var data = ctx.getImageData(0, 0, size, size).data;
    for (var i = 3; i < data.length; i += 4) {
      if (data[i] > 0) return true;
    }
  } catch (err) {
    return true;
  }
  return false;
}

function setTitle(count) {
  var base = document.title.replace(/^\(\d+\+?\)\s*/, '');
  document.title = count ? '(' + (count > 99 ? '99+' : count) + ') ' + base : base;
}

function calling(summary) {
  summary = summary || {};
  return summary.calling !== undefined ? summary.calling : summary.you;
}

function showWaiting(count) {
  paintFavicon(count);
  setTitle(count);
}

function toast(text, kind) {
  var floating = document.getElementById('toast');
  if (floating) {
    floating.textContent = text;
    floating.className = kind ? kind : '';
    floating.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { floating.hidden = true; }, 3600);
    return;
  }
  var box = document.getElementById('alert');
  if (!box) return;
  box.className = 'alert' + (kind ? ' ' + kind : '');
  box.textContent = text;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(function () { box.classList.add('hidden'); }, 6000);
}
