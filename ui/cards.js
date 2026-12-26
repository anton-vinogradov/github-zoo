/* github-zoo — left rail, toolbar, card stream, search view and projects matrix. */

'use strict';

function icoBtn(act, glyphName, label, val) {
  return '<button type="button" class="iconbtn" data-do="' + esc(act) +
    '" data-val="' + esc(val === undefined ? '' : val) +
    '" aria-label="' + esc(label) + '" title="' + esc(label) + '">' +
    icon(glyphName, 17) + '</button>';
}

function control(act, glyphName, label, val, cls) {
  return '<button type="button" class="btn ' + (cls || '') + '" data-do="' + esc(act) +
    '" data-val="' + esc(val === undefined ? '' : val) + '">' +
    (glyphName ? icon(glyphName, 16) : '') + esc(label) + '</button>';
}

function countBadge(n) {
  return '<span class="count">' + esc(n) + '</span>';
}

function shownItems() {
  return ((state && state.items) || []).filter(function (c) { return !c.hidden; });
}

function hiddenItems() {
  return ((state && state.items) || []).filter(function (c) { return Boolean(c.hidden); });
}

function bareRepoName(repo) {
  var slash = String(repo || '').indexOf('/');
  return slash < 0 ? String(repo || '') : repo.slice(slash + 1);
}

function buildRepoLabeller(repoList) {
  var counts = {};
  (repoList || []).forEach(function (r) {
    var name = bareRepoName(r).toLowerCase();
    counts[name] = (counts[name] || 0) + 1;
  });
  var ownPrefix = (state && state.login) ? (state.login + '/') : '';
  return function (repo) {
    var r = String(repo || '');
    var name = bareRepoName(r);
    if (ownPrefix && r.indexOf(ownPrefix) === 0 && (counts[name.toLowerCase()] || 0) < 2) {
      return name;
    }
    return r;
  };
}

function currentLabelRepo(repo) {
  var allRepos = distinctRepos((state && state.items) || []);
  return buildRepoLabeller(allRepos)(repo);
}

function distinctRepos(items) {
  var map = {};
  var order = [];
  (items || []).forEach(function (it) {
    if (!it || !it.repo) return;
    if (!map[it.repo]) {
      map[it.repo] = { repo: it.repo, waiting: 0, fresh: 0 };
      order.push(map[it.repo]);
    }
    var entry = map[it.repo];
    if (!it.hidden && isCalling(it)) entry.waiting++;
    if (itemBucket(it) !== 'archive' && (it.updated || 0) > entry.fresh) {
      entry.fresh = it.updated || 0;
    }
  });
  order.sort(function (a, b) {
    return (b.waiting > 0) - (a.waiting > 0) ||
      b.fresh - a.fresh ||
      a.repo.localeCompare(b.repo);
  });
  return order.map(function (e) { return e.repo; });
}

function navItem(act, name, n, glyphName, active, tone, val) {
  var v = val === undefined ? '' : val;
  var titleText = v && v.indexOf('/') >= 0 ? v : name;
  return '<button type="button" class="nav ' + (active ? 'active' : '') +
    '" aria-pressed="' + Boolean(active) + '" data-do="' + esc(act) +
    '" data-val="' + esc(v) + '" title="' + esc(titleText) + '">' +
    '<span class="' + esc(tone || '') + '">' + icon(glyphName, 17) + '</span>' +
    '<span class="navlabel">' + esc(name) + '</span>' +
    (n === null || n === undefined ? '' : '<span class="num">' + esc(n) + '</span>') +
    '</button>';
}

function footBits() {
  if (!state) return ['загрузка…'];
  var bits = [];
  var s = state.summary || {};
  if (state.generated) bits.push('опрошено ' + ago(state.generated));
  else bits.push('первый опрос…');
  if (s.stale) bits.push(s.stale + ' залежалось');
  if (state.notification_count) {
    bits.push(state.notification_count + ' ' +
      plural(state.notification_count, 'уведомление', 'уведомления', 'уведомлений'));
  }
  if (state.login) bits.push('как ' + state.login);
  if (state.took) bits.push(state.took + ' с');
  var b = state.budget || {};
  if (b.remaining !== null && b.remaining !== undefined) {
    bits.push('лимит ' + b.remaining + '/' + (b.limit || 5000));
  }
  if (state.forks) {
    var forks = state.forks + ' ' + plural(state.forks, 'форк', 'форка', 'форков');
    if (state.forks_visible && state.forks_visible < state.forks) {
      forks += ' (видно ' + state.forks_visible + ')';
    }
    bits.push(forks);
  }
  if (state.stars) bits.push('★ ' + state.stars);
  var v = state.version || {};
  if (v.commit && v.commit !== 'unknown') {
    bits.push('версия ' + v.commit + (v.dirty ? ' (правки вне коммита)' : ''));
  }
  if (state.restored) bits.push('снимок с прошлого запуска');
  return bits;
}

function railBody() {
  var board = shownItems();
  var hid = hiddenItems();
  var f = boardView.filters;
  var q = boardView.query.trim();
  var live = f.hidden ? hid : board;
  var base = searchCards(live, q);
  var reposHere = distinctRepos(live);
  if (f.repo && reposHere.indexOf(f.repo) < 0) reposHere.push(f.repo);
  var labeller = buildRepoLabeller(distinctRepos((state && state.items) || []));
  var filtered = Boolean(f.turn || f.repo || f.kind || f.unread || f.hidden);

  function countTurn(key) {
    var copy = { turn: key, repo: f.repo, kind: f.kind, unread: f.unread, hidden: f.hidden };
    return base.filter(function (c) { return inScope(c, copy); }).length;
  }

  var unreadScope = { turn: f.turn, repo: f.repo, kind: f.kind, unread: true, hidden: f.hidden };
  var unreadCount = base.filter(function (c) { return inScope(c, unreadScope); }).length;

  var turnHtml = TURN_KEYS.map(function (k) {
    var meta = TURNS[k];
    return navItem('turn', meta[0], countTurn(k), meta[1], f.turn === k, meta[2], k);
  }).join('');

  var repoHtml = reposHere.map(function (r) {
    var withoutRepo = { turn: f.turn, repo: '', kind: f.kind, unread: f.unread, hidden: f.hidden };
    var matches = base.filter(function (c) { return c.repo === r && inScope(c, withoutRepo); });
    var hasCall = !f.hidden && matches.some(function (c) { return itemBucket(c) === 'call'; });
    return navItem('repo', labeller(r), matches.length, 'repo', f.repo === r, hasCall ? 'orange' : '', r);
  }).join('');

  return '<div class="railbody">' +
    navItem('home', 'Все карточки', searchCards(board, q).length, 'stack', !filtered) +
    navItem('unread', 'Непрочитанные', unreadCount, 'mail', f.unread) +
    navItem('hidden', 'Скрытые', searchCards(hid, q).length, 'eyeoff', f.hidden) +
    '<div class="over">За кем ход</div>' +
    turnHtml +
    (reposHere.length
      ? '<div class="over">Репозитории</div>' + repoHtml +
        control('repos', 'more', 'Все репозитории ' + reposHere.length, '', 'flat')
      : '') +
    '</div>' +
    '<div class="rail-foot">' + esc(footBits().join(' · ')) + '</div>';
}

function activeFilterCount() {
  var f = boardView.filters;
  return (f.hidden ? 1 : 0) + (f.turn ? 1 : 0) + (f.repo ? 1 : 0) + (f.kind ? 1 : 0) + (f.unread ? 1 : 0);
}

function filterTags() {
  var f = boardView.filters;
  var tags = [];
  if (f.hidden) tags.push(['hidden', 'Скрытые']);
  if (f.turn && TURNS[f.turn]) tags.push(['turn', TURNS[f.turn][0]]);
  if (f.repo) tags.push(['repo', f.repo]);
  if (f.kind && KIND_NAME[f.kind]) tags.push(['kind', KIND_NAME[f.kind]]);
  if (f.unread) tags.push(['unread', 'Непрочитанные']);
  if (!tags.length) return '';
  return '<div class="tags">' + tags.map(function (pair) {
    return '<button type="button" data-do="remove" data-val="' + esc(pair[0]) +
      '" aria-label="Снять фильтр ' + esc(pair[1]) + '">' +
      esc(pair[1]) + icon('x', 14) + '</button>';
  }).join('') +
  (tags.length > 1 ? control('home', '', 'Сбросить всё', '', 'flat small') : '') +
  '</div>';
}

function renderToolbar(r) {
  var q = boardView.query.trim();
  var f = boardView.filters;
  var title = q ? 'Результаты поиска' : f.hidden ? 'Скрытые карточки' : 'Очередь';
  var nf = activeFilterCount();
  var types = [['', 'Все'], ['pr', 'PR'], ['issue', 'Issue'], ['discussion', 'Обсуждения']];

  return '<div class="toolbar">' +
    (boardView.returnToProjects && !q ? control('backmatrix', 'back', 'К проектам', '', 'flat small') : '') +
    '<div class="headline"><h1>' + esc(title) + ' ' + countBadge(r.list.length) + '</h1>' +
      '<div class="tools">' +
        '<button type="button" class="btn filterbtn" data-do="filters" aria-label="Фильтры">' +
          icon('filter', 16) + '<span>Фильтры</span>' + (nf ? countBadge(nf) : '') +
        '</button>' +
        (!q ? control('sort', 'sort', boardView.sortTime ? 'По времени' : 'По действиям', '', 'sort') : '') +
        (q ? control('clear', 'back',
          (boardView.beforeSearch && boardView.beforeSearch.mode === 'matrix') ? 'К проектам' : 'К списку',
          '', 'small') : '') +
      '</div>' +
    '</div>' +
    '<div class="types">' + types.map(function (pair) {
      var key = pair[0], label = pair[1];
      return '<button type="button" data-do="kind" data-val="' + esc(key) +
        '" aria-pressed="' + (f.kind === key) + '">' +
        (key ? icon(key, 15) : '') + esc(label) + '</button>';
    }).join('') + '</div>' +
    filterTags() +
    '</div>';
}

function highlight(text) {
  var raw = String(text === null || text === undefined ? '' : text);
  var q = boardView.query.trim();
  if (!q || githubRef(q)) return esc(raw);
  var words = terms(q)
    .map(function (w) { return w.replace(/^@/, '').replace(/^#d(?=\d)/, '#'); })
    .filter(Boolean)
    .map(function (w) { return w.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&'); });
  if (!words.length) return esc(raw);
  var re = new RegExp('(' + words.join('|') + ')', 'ig');
  return raw.split(re).map(function (part, idx) {
    return idx % 2 ? '<mark>' + esc(part) + '</mark>' : esc(part);
  }).join('');
}

function primaryReason(item) {
  var reasons = (item.verdict && item.verdict.reasons) || [];
  var best = null;
  for (var i = 0; i < reasons.length; i++) {
    var r = reasons[i];
    if (r.code === 'unread') continue;
    if (!best || (r.weight || 0) > (best.weight || 0)) best = r;
  }
  return best || reasons[0] || null;
}

function stateLabel(item) {
  if (item.hidden) {
    if (item.hidden === 'snooze') {
      return '<span class="badge muted">' + icon('clock', 13) + ' ' + esc(untilText(item.hidden_until)) + '</span>';
    }
    if (item.hidden === 'forever') {
      return '<span class="badge muted">' + icon('mute', 13) + ' Навсегда</span>';
    }
    return '<span class="badge muted">' + icon('eyeoff', 13) + ' До нового события</span>';
  }
  var bucket = itemBucket(item);
  var r = primaryReason(item);
  if (!r) {
    return '<span class="badge ' + TURNS[bucket][2] + '">' + esc(TURNS[bucket][0]) + '</span>';
  }
  var tone = BAD[r.code] ? 'red' : HOT[r.code] ? 'orange' : GOOD[r.code] ? 'green' : TURNS[bucket][2];
  var text = r.text || TURNS[bucket][0];
  if (r.code === 'ci' && text.length > 34) {
    var nFail = (item.ci && item.ci.failed && item.ci.failed.length) || 1;
    text = 'CI красный (' + nFail + ')';
  }
  return '<span class="badge ' + tone + '">' + esc(text) + '</span>';
}

function ciIcon(item) {
  var ci = item.ci;
  if (!ci || !ci.total) return '';
  var failed = (ci.failed && ci.failed.length) || 0;
  var pending = ci.pending || 0;
  var spec = failed
    ? ['fail', 'red', 'CI: упало ' + failed + ' из ' + ci.total]
    : pending
      ? ['clock', 'orange', 'CI: идёт ' + pending + ' из ' + ci.total]
      : ['tick', 'green', 'CI: прошёл (' + ci.total + ')'];
  return '<span class="ci ' + spec[1] + '" role="img" aria-label="' + esc(spec[2]) +
    '" title="' + esc(spec[2]) + '">' + icon(spec[0], 15) + '</span>';
}

function duplicateTitleMap(list) {
  var counts = {};
  (list || []).forEach(function (c) {
    var key = c.repo + '\n' + String(c.title || '').trim().toLowerCase();
    counts[key] = (counts[key] || 0) + 1;
  });
  return counts;
}

function branchBadgeHtml(item, dupMap) {
  if (item.kind !== 'pr') return '';
  var base = item.base_ref || '';
  var head = item.head_ref || '';
  if (!base && !head) return '';
  var dupKey = item.repo + '\n' + String(item.title || '').trim().toLowerCase();
  var isDup = dupMap && dupMap[dupKey] > 1;
  var nonDefaultBase = base && base !== 'main' && base !== 'master' && base !== 'trunk';
  if (isDup && (head || base)) {
    var full = (head && base) ? (head + ' → ' + base) : (head || ('→ ' + base));
    return '<span class="branchtag" title="Ветки PR">' + highlight(full) + '</span>';
  }
  if (nonDefaultBase) {
    return '<span class="branchtag" title="Целевая ветка">' + highlight('→ ' + base) + '</span>';
  }
  return '';
}

function extraSubline(item, searched) {
  var v = item.verdict || {};
  var failedList = (item.ci && item.ci.failed) || [];
  var failedNames = failedList.map(function (c) { return c.name; }).join(', ');
  if (!searched) {
    var r = primaryReason(item);
    if (r && r.code === 'ci' && failedNames) {
      return '<span class="whyfound">' + esc(failedNames) + '</span>';
    }
    return '';
  }
  var snippets = [];
  (v.reasons || []).forEach(function (reason) {
    var hText = highlight(reason.text);
    if (hText.indexOf('<mark>') >= 0) snippets.push(hText);
  });
  if (failedNames) {
    var ciPhrase = 'CI красный: ' + failedNames;
    var hCi = highlight(ciPhrase);
    if (hCi.indexOf('<mark>') >= 0 && snippets.join(' ').indexOf(failedNames) < 0) {
      snippets.push(hCi);
    }
  }
  if (item.approvals && item.approvals.length) {
    var hApp = highlight('одобрил ' + item.approvals.join(', '));
    if (hApp.indexOf('<mark>') >= 0) snippets.push(hApp);
  }
  (item.labels || []).forEach(function (lab) {
    var hLab = highlight(lab.name);
    if (hLab.indexOf('<mark>') >= 0) snippets.push(hLab);
  });
  return snippets.length ? '<span class="whyfound">' + snippets.slice(0, 2).join(' · ') + '</span>' : '';
}

function rowTimeHtml(item, showBucketName) {
  var v = item.verdict || {};
  var bucket = itemBucket(item);
  var prefix = showBucketName ? (TURNS[bucket][0] + ' · ') : '';
  var waitStr;
  if (bucket === 'done') {
    waitStr = ago(item.closed_at || v.waiting_since);
  } else if (bucket === 'archive') {
    waitStr = shortWait(item.updated, v.abandoned_days);
  } else {
    waitStr = shortWait(v.waiting_since || item.updated, v.waiting_days);
  }
  var cls = 'time' + (v.stale ? ' stale' : v.rotting ? ' rotting' : '');
  var titleAttr = v.stale
    ? ' title="Твой ход залежался"'
    : v.rotting
      ? ' title="Чужой ход без ответа дольше порога rot_days"'
      : '';
  return '<span class="' + cls + '"' + titleAttr + '>' + esc(prefix + waitStr) + '</span>';
}

function renderRow(item, exact, dupMap, labeller) {
  var v = item.verdict || {};
  var active = boardView.selectedId === item.id;
  var q = boardView.query.trim();
  var searched = Boolean(q) && !githubRef(q);
  var repoText = q ? item.repo : (labeller ? labeller(item.repo) : currentLabelRepo(item.repo));
  var unreadCount = v.unread || 0;

  return '<div class="entry">' +
    '<button type="button" class="row ' + (active ? 'chosen ' : '') + (exact ? 'exact' : '') +
      '" data-do="open" data-val="' + esc(item.id) + '" aria-pressed="' + active + '">' +
      '<span class="sym ' + esc(item.kind) + '">' + icon(item.kind, 18) + '</span>' +
      '<span class="item">' +
        '<span class="metaline">' +
          '<strong>' + highlight('#' + item.number) + '</strong> ' +
          '<span class="rname" title="' + esc(item.repo) + '">' + highlight(repoText) + '</span>' +
          '<span class="author">' + highlight('@' + (item.author || 'ghost')) + '</span>' +
          branchBadgeHtml(item, dupMap) +
          (item.draft ? '<span class="branchtag">черновик</span>' : '') +
          (item.private ? '<span class="branchtag">private</span>' : '') +
          ciIcon(item) +
          (unreadCount
            ? '<span class="unread" aria-label="Не прочитано">' + icon('mail', 13) + ' ' + esc(unreadCount) + '</span>'
            : '') +
        '</span>' +
        '<span class="title">' + highlight(item.title) + '</span>' +
        extraSubline(item, searched) +
      '</span>' +
      '<span class="tail">' + stateLabel(item) + rowTimeHtml(item, Boolean(q)) + '</span>' +
    '</button>' +
    '<a class="openlink" href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer"' +
      ' aria-label="Открыть ' + esc(item.repo) + ' #' + esc(item.number) + ' на GitHub"' +
      ' title="Открыть на GitHub">' + icon('external', 16) + '</a>' +
  '</div>';
}

function ciClusterSignature(item) {
  if (boardView.filters.repo || item.hidden) return '';
  if (itemBucket(item) !== 'mine') return '';
  var v = item.verdict || {};
  if (v.unread) return '';
  var ci = item.ci;
  if (!ci || !ci.failed || !ci.failed.length) return '';
  var reasons = v.reasons || [];
  for (var i = 0; i < reasons.length; i++) {
    if (reasons[i].weight && reasons[i].code !== 'ci') return '';
  }
  var fullNames = ci.failed.map(function (c) { return c.name; }).slice().sort().join('\u0001');
  return item.repo + '|ci|' + fullNames;
}

function ciClusterTitle(item) {
  var failed = (item.ci && item.ci.failed) || [];
  if (!failed.length) return 'CI красный';
  var head = failed.slice(0, 3).map(function (c) { return c.name; }).join(', ');
  if (failed.length > 3) head += ' и ещё ' + (failed.length - 3);
  return head;
}

function buildBucketRowsHtml(list, dupMap, labeller, navItems) {
  if (boardView.filters.repo) {
    return list.map(function (c) {
      navItems.push(c);
      return renderRow(c, false, dupMap, labeller);
    }).join('');
  }
  var clusters = {};
  list.forEach(function (c) {
    var sig = ciClusterSignature(c);
    if (!sig) return;
    if (!clusters[sig]) clusters[sig] = [];
    clusters[sig].push(c);
  });

  return list.map(function (c) {
    var sig = ciClusterSignature(c);
    var series = sig ? clusters[sig] : null;
    if (!series || series.length < 3) {
      navItems.push(c);
      return renderRow(c, false, dupMap, labeller);
    }
    if (series[0] !== c) return '';
    var open = Boolean(boardView.expanded[sig]);
    var checkText = ciClusterTitle(c);
    var repoText = labeller ? labeller(c.repo) : currentLabelRepo(c.repo);
    var innerHtml = '';
    if (open) {
      innerHtml = series.map(function (item) {
        navItems.push(item);
        return renderRow(item, false, dupMap, labeller);
      }).join('');
    }
    return '<button type="button" class="row series" data-do="expand" data-val="' + esc(sig) +
      '" aria-expanded="' + open + '">' +
      '<span class="sym red">' + icon('stack', 19) + '</span>' +
      '<span class="item">' +
        '<span class="metaline"><strong>' + series.length + ' PR</strong> ' +
          '<span class="rname" title="' + esc(c.repo) + '">' + esc(repoText) + '</span>' +
        '</span>' +
        '<span class="title">' + esc(checkText) + '</span>' +
      '</span>' +
      '<span class="tail">' +
        '<span class="badge red">CI красный</span>' +
        '<span class="time">' + (open ? 'Свернуть' : 'Показать все') + ' ' +
          icon(open ? 'down' : 'right', 14) + '</span>' +
      '</span>' +
    '</button>' + innerHtml;
  }).join('');
}

function buildSearchView(r, navItems) {
  var q = boardView.query.trim();
  var ref = githubRef(q);
  var dupMap = duplicateTitleMap(r.list);
  var labeller = buildRepoLabeller(distinctRepos((state && state.items) || []));

  function emitRows(items) {
    return items.map(function (c) {
      navItems.push(c);
      return renderRow(c, Boolean(ref), dupMap, labeller);
    }).join('');
  }
  function emitGroup(title, items) {
    if (!items.length) return '';
    return '<section class="searchgroup"><h2>' + esc(title) + ' ' + countBadge(items.length) +
      '</h2>' + emitRows(items) + '</section>';
  }

  var includeBtn = control(
    'include',
    'eyeoff',
    boardView.showHidden ? 'Убрать скрытые' : ('Показать скрытые · ' + r.hidden.length)
  );

  if (!r.list.length) {
    if (r.hidden.length) {
      return '<div class="empty">' + icon('eyeoff', 32) +
        '<h2>Нашлось среди скрытых</h2>' +
        '<p>Просмотр не вернёт карточки в очередь.</p>' +
        includeBtn + '</div>';
    }
    if (ref) {
      var pathMap = { pr: 'pull', issue: 'issues', discussion: 'discussions' };
      var url = 'https://github.com/' + ref.repo + '/' + pathMap[ref.kind] + '/' + ref.number;
      return '<div class="empty">' + icon('link', 32) +
        '<h2>Этой карточки нет на доске</h2>' +
        '<p>' + esc(ref.repo + ' #' + ref.number) + '</p>' +
        '<a class="btn primary" target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' +
          'Открыть на GitHub ' + icon('external', 16) +
        '</a></div>';
    }
    return '<div class="empty">' + icon('search', 32) +
      '<h2>Ничего не найдено</h2>' +
      '<p>Поиск проверил все карточки доски. Проверь номер или попробуй другие слова.</p>' +
      control('clear', 'x', 'Очистить поиск') + '</div>';
  }

  var visibleBlock = r.outside.length
    ? emitGroup('По выбранным фильтрам', r.local) +
      emitGroup(boardView.filters.hidden ? 'За пределами выборки' : 'Вне фильтров', r.outside)
    : emitRows(r.local);

  return '<div class="flatlist">' +
    visibleBlock +
    (r.hidden.length ? '<div class="extend">' + includeBtn + '</div>' : '') +
    (boardView.showHidden ? emitGroup('Скрытые', r.hidden) : '') +
  '</div>';
}

function visibleOrphans() {
  if (!state || !state.orphan_notifications || !state.orphan_notifications.length) return [];
  var f = boardView.filters;
  if (f.hidden || f.turn || f.kind) return [];
  return state.orphan_notifications.filter(function (n) {
    if (f.repo && n.repo !== f.repo) return false;
    if (f.unread && !n.unread) return false;
    return true;
  });
}

function renderOrphansSection(notes) {
  if (!notes.length) return '';
  var open = !boardView.folded.orphans;
  var rowsHtml = !open ? '' : notes.map(function (n) {
    var sym = n.kind === 'Issue' ? 'issue' : n.kind === 'PullRequest' ? 'pr' : 'discussion';
    var seg = n.kind === 'Discussion' ? '/discussions/' : n.kind === 'PullRequest' ? '/pull/' : '/issues/';
    var url = n.number ? ('https://github.com/' + n.repo + seg + n.number) : '';
    return '<div class="entry">' +
      '<div class="row" style="cursor:default">' +
        '<span class="sym ' + sym + '">' + icon(n.number ? sym : 'bell', 18) + '</span>' +
        '<span class="item">' +
          '<span class="metaline">' +
            (n.number ? '<strong>#' + esc(n.number) + '</strong> ' : '') +
            '<span class="rname">' + esc(n.repo) + '</span>' +
            '<span class="branchtag">' + esc(n.reason || 'уведомление') + '</span>' +
          '</span>' +
          '<span class="title">' + esc(n.title || '') + '</span>' +
          '<span class="orphan-actions">' +
            (url
              ? '<a class="btn small" target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' +
                  'Открыть ' + icon('external', 14) + '</a>'
              : '') +
            '<button type="button" class="btn small" data-do="read-orphan" data-val="' + esc(n.id) + '">' +
              icon('tick', 14) + 'Прочитано</button>' +
          '</span>' +
        '</span>' +
        '<span class="tail"><span class="time">' + esc(ago(n.updated)) + '</span></span>' +
      '</div>' +
    '</div>';
  }).join('');

  return '<section class="group">' +
    '<button type="button" class="sectionhead" data-do="fold" data-val="orphans" aria-expanded="' + open + '">' +
      '<span class="muted">' + icon('bell', 17) + '</span>' +
      'Уведомления без карточки ' + countBadge(notes.length) +
      icon(open ? 'down' : 'right', 15) +
    '</button>' +
    rowsHtml +
  '</section>';
}

function buildStreamView(r) {
  var navItems = [];
  if (!state) {
    return {
      html: '<div class="empty">' + icon('clock', 32) +
        '<h2>Загружаю доску…</h2><p>Получаю последний снимок с сервера.</p></div>',
      navItems: navItems
    };
  }
  if (!state.generated) {
    return {
      html: '<div class="empty">' + icon('clock', 32) +
        '<h2>Первый опрос GitHub ещё идёт…</h2>' +
        '<p>Доска заполнится автоматически, как только сборщик завершит первый проход.</p></div>',
      navItems: navItems
    };
  }
  if (boardView.query.trim()) {
    return { html: buildSearchView(r, navItems), navItems: navItems };
  }

  var orphans = visibleOrphans();
  var dupMap = duplicateTitleMap(r.list);
  var labeller = buildRepoLabeller(distinctRepos((state && state.items) || []));
  var f = boardView.filters;

  if (!r.list.length && !orphans.length) {
    var zeroCall = f.turn === 'call' && !f.repo && !f.kind && !f.unread && !f.hidden;
    return {
      html: '<div class="empty">' + icon(zeroCall ? 'tick' : 'search', 32) +
        '<h2>' + (zeroCall ? 'Сейчас никто не ждёт твоего ответа' : 'Карточек не найдено') + '</h2>' +
        '<p>' + (zeroCall ? 'Свою работу можно разобрать отдельно.' : 'Попробуй снять один из фильтров.') + '</p>' +
        (zeroCall ? control('turn', 'branch', 'Своя работа', 'mine') : control('home', 'reset', 'Сбросить фильтры')) +
      '</div>',
      navItems: navItems
    };
  }

  if (f.hidden && !boardView.sortTime) {
    var groups = [
      ['Отложено', function (c) { return c.hidden === 'snooze'; }],
      ['До нового события', function (c) { return c.hidden === 'mute'; }],
      ['Навсегда', function (c) { return c.hidden === 'forever'; }]
    ];
    var hidHtml = groups.map(function (spec) {
      var items = r.list.filter(spec[1]);
      if (!items.length) return '';
      return '<section class="searchgroup"><h2>' + esc(spec[0]) + ' ' + countBadge(items.length) +
        '</h2>' + items.map(function (c) {
          navItems.push(c);
          return renderRow(c, false, dupMap, labeller);
        }).join('') +
        '</section>';
    }).join('');
    return { html: hidHtml, navItems: navItems };
  }

  if (boardView.sortTime) {
    var flatHtml = '<div class="flatlist">' +
      r.list.map(function (c) {
        navItems.push(c);
        return renderRow(c, false, dupMap, labeller);
      }).join('') +
      renderOrphansSection(orphans) +
    '</div>';
    return { html: flatHtml, navItems: navItems };
  }

  var sections = TURN_KEYS.map(function (k) {
    var matches = r.list.filter(function (c) { return itemBucket(c) === k; });
    if (!matches.length) return '';
    var meta = TURNS[k];
    var open = !boardView.folded[k];
    return '<section class="group">' +
      '<button type="button" class="sectionhead" data-do="fold" data-val="' + esc(k) +
        '" aria-expanded="' + open + '">' +
        '<span class="' + meta[2] + '">' + icon(meta[1], 17) + '</span>' +
        esc(meta[0]) + ' ' + countBadge(matches.length) +
        icon(open ? 'down' : 'right', 15) +
      '</button>' +
      (open ? buildBucketRowsHtml(matches, dupMap, labeller, navItems) : '') +
    '</section>';
  }).join('');

  return {
    html: sections + renderOrphansSection(orphans) +
      '<div class="mobile-foot">' + esc(footBits().join(' · ')) + '</div>',
    navItems: navItems
  };
}

function renderList(r) {
  return buildStreamView(r).html;
}

function renderMatrix() {
  if (!state || !state.generated) {
    return '<div class="matrix"><div class="empty">' + icon('clock', 32) +
      '<h2>Загружаю проекты…</h2></div></div>';
  }
  var items = shownItems();
  var hidCount = hiddenItems().length;
  var repoList = distinctRepos(items);

  function cell(repo, turnKey) {
    var n = items.filter(function (c) {
      return (!repo || c.repo === repo) && (!turnKey || itemBucket(c) === turnKey);
    }).length;
    var label = turnKey ? TURNS[turnKey][0] : 'Всего';
    if (!n) return '<span class="blank">—</span>';
    var tone = turnKey ? TURNS[turnKey][2] : 'total';
    return '<button type="button" class="cell ' + tone + '" data-do="cell" data-val="' +
      esc((repo || '') + '|' + (turnKey || '')) + '" aria-label="' +
      esc((repo || 'Все проекты') + ' · ' + label + ' · ' + n) + '">' +
      '<span class="mobilelabel">' + esc(label) + '</span><b>' + n + '</b></button>';
  }

  function line(repo) {
    var slash = repo.indexOf('/');
    var owner = slash >= 0 ? repo.slice(0, slash) : '';
    var name = slash >= 0 ? repo.slice(slash + 1) : repo;
    var hasCall = repo && items.some(function (c) { return c.repo === repo && itemBucket(c) === 'call'; });
    return '<div class="mrow ' + (!repo ? 'footrow' : '') + '">' +
      '<button type="button" data-do="cell" data-val="' + esc((repo || '') + '|') + '" class="project">' +
        (repo
          ? '<span class="projecticon ' + (hasCall ? 'orange' : '') + '">' + icon('repo', 18) + '</span>' +
            '<span class="pname"><b>' + esc(name) + '</b>' + (owner ? '<small>' + esc(owner) + '</small>' : '') + '</span>'
          : 'Все проекты') +
      '</button>' +
      TURN_KEYS.map(function (k) { return cell(repo, k); }).join('') +
      cell(repo, '') +
    '</div>';
  }

  if (!repoList.length) {
    return '<div class="matrix">' +
      '<div class="headline"><h1>Проекты ' + countBadge(0) + '</h1></div>' +
      '<div class="empty">' + icon('stack', 32) +
        '<h2>' + (hidCount ? 'Все карточки сейчас скрыты' : 'Активных проектов пока нет') + '</h2>' +
        (hidCount ? '<p>В скрытых лежит ' + hidCount + '.</p>' + control('hidden', 'eyeoff', 'Открыть скрытые · ' + hidCount) : '') +
      '</div></div>';
  }

  return '<div class="matrix">' +
    '<div class="headline"><h1>Проекты ' + countBadge(repoList.length) + '</h1>' +
      (hidCount ? control('hidden', 'eyeoff', 'Скрытые · ' + hidCount, '', 'flat small') : '') +
    '</div>' +
    '<p>Выбери число, чтобы открыть эти карточки в очереди. Скрытые карточки сюда не входят.</p>' +
    '<div class="table">' +
      '<div class="mrow mhead"><span>Репозиторий</span>' +
        TURN_KEYS.map(function (k) {
          return '<span><i class="' + TURNS[k][2] + '">' + icon(TURNS[k][1], 18) + '</i>' + esc(TURNS[k][0]) + '</span>';
        }).join('') +
        '<span>Всего</span>' +
      '</div>' +
      repoList.map(line).join('') +
      line('') +
    '</div>' +
    '<div class="mobile-foot">' + esc(footBits().join(' · ')) + '</div>' +
  '</div>';
}
