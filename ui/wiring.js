/* github-zoo — live API wiring, URL/History synchronization and keyboard controls. */

'use strict';

var inputEl = document.getElementById('q');
var clearBtnEl = document.getElementById('btn-clear-q');
var kbdEl = document.getElementById('q-kbd');
var tipsEl = document.getElementById('tips');
var railEl = document.getElementById('rail');
var mainEl = document.getElementById('main');
var panelEl = document.getElementById('panel');
var modalEl = document.getElementById('modal');
var statusEl = document.getElementById('status');
var refreshBtnEl = document.getElementById('btn-refresh');
var themeBtnEl = document.getElementById('btn-theme');
var headerEl = document.querySelector('.app-header');

var narrowMedia = window.matchMedia('(max-width: 1140px)');
var pinCardInUrl = false;
var currentExamples = [];
var lastNavItems = [];
var firstPollTimer = null;

function isNarrow() {
  return narrowMedia.matches;
}

function setOverlay(open) {
  var lock = Boolean(open && isNarrow());
  mainEl.inert = lock;
  railEl.inert = lock;
  if (headerEl) headerEl.inert = lock;
}

/* ---------- URL hash & History API ---------- */

function parseUrlHash() {
  var raw = String(location.hash || '').replace(/^#/, '');
  if (!raw) return false;
  var params = new URLSearchParams(raw);
  if (!params.toString()) return false;

  var f = startFilters();
  var turn = params.get('turn') || '';
  if (TURNS[turn]) {
    f.turn = turn;
    delete boardView.folded[turn];
  }
  if (params.get('repo')) f.repo = params.get('repo');
  var kind = params.get('kind') || '';
  if (KIND_NAME[kind]) f.kind = kind;
  if (params.get('unread') === '1' || params.get('unread') === 'true') f.unread = true;
  if (params.get('hidden') === '1' || params.get('hidden') === 'true') f.hidden = true;

  boardView.filters = f;
  boardView.mode = params.get('view') === 'projects' ? 'matrix' : 'queue';
  boardView.query = params.get('q') || '';
  boardView.showHidden = params.get('sh') === '1' || params.get('sh') === 'true';
  boardView.sortTime = params.get('sort') === 'time';
  if (inputEl) inputEl.value = boardView.query;

  var cardId = params.get('card') || '';
  boardView.missingCardId = null;
  if (cardId) {
    boardView.selectedId = cardId;
    boardView.coldCardPending = true;
    pinCardInUrl = true;
  }
  return true;
}

function cloneSetMap(obj) {
  var out = {};
  Object.keys(obj || {}).forEach(function (k) {
    if (obj[k]) out[k] = true;
  });
  return out;
}

function effectiveUrlCard() {
  if (!pinCardInUrl && !isNarrow()) return null;
  return boardView.selectedId || boardView.missingCardId || null;
}

function snapshotHistory(cardOverride) {
  var card = cardOverride !== undefined ? cardOverride : effectiveUrlCard();
  return {
    board: true,
    card: card,
    missingCardId: card && boardView.missingCardId === card ? card : null,
    pinCard: Boolean(pinCardInUrl || card),
    filters: {
      turn: boardView.filters.turn,
      repo: boardView.filters.repo,
      kind: boardView.filters.kind,
      unread: boardView.filters.unread,
      hidden: boardView.filters.hidden
    },
    mode: boardView.mode,
    query: boardView.query,
    showHidden: boardView.showHidden,
    scroll: mainEl ? mainEl.scrollTop : 0,
    beforeSearch: boardView.beforeSearch,
    returnToProjects: boardView.returnToProjects,
    previousScroll: boardView.previousScroll,
    matrixScroll: boardView.matrixScroll,
    sortTime: boardView.sortTime,
    expanded: cloneSetMap(boardView.expanded),
    folded: cloneSetMap(boardView.folded)
  };
}

function buildHashUrl(snap) {
  var params = new URLSearchParams();
  var f = snap.filters;
  if (f.turn) params.set('turn', f.turn);
  if (f.repo) params.set('repo', f.repo);
  if (f.kind) params.set('kind', f.kind);
  if (f.unread) params.set('unread', '1');
  if (f.hidden) params.set('hidden', '1');
  if (snap.query && snap.query.trim()) params.set('q', snap.query.trim());
  if (snap.showHidden && snap.query && snap.query.trim()) params.set('sh', '1');
  if (snap.sortTime) params.set('sort', 'time');
  if (snap.mode === 'matrix') params.set('view', 'projects');
  if (snap.card) params.set('card', snap.card);
  var base = location.href.split('#')[0];
  var qs = params.toString();
  return base + (qs ? '#' + qs : '');
}

function recordHistory(push, cardOverride) {
  if (!isSnapshotReady()) return;
  var snap = snapshotHistory(cardOverride);
  var prevOpened = Boolean(history.state && history.state.opened);
  snap.opened = Boolean(push || (snap.card && isNarrow() && prevOpened));
  var url = buildHashUrl(snap);
  if (push) history.pushState(snap, '', url);
  else history.replaceState(snap, '', url);
}

function restoreHistory(snap) {
  if (!snap || !snap.board) return;
  boardView.filters = {
    turn: (snap.filters && snap.filters.turn) || '',
    repo: (snap.filters && snap.filters.repo) || '',
    kind: (snap.filters && snap.filters.kind) || '',
    unread: Boolean(snap.filters && snap.filters.unread),
    hidden: Boolean(snap.filters && snap.filters.hidden)
  };
  boardView.mode = snap.mode === 'matrix' ? 'matrix' : 'queue';
  boardView.query = snap.query || '';
  if (inputEl) inputEl.value = boardView.query;

  var requestedCard = snap.card || null;
  pinCardInUrl = Boolean(snap.pinCard || requestedCard);
  boardView.missingCardId = null;
  if (requestedCard) {
    boardView.selectedId = requestedCard;
    boardView.coldCardPending = true;
  } else {
    boardView.selectedId = null;
    boardView.coldCardPending = false;
  }

  boardView.showHidden = Boolean(snap.showHidden);
  boardView.beforeSearch = snap.beforeSearch || null;
  boardView.returnToProjects = Boolean(snap.returnToProjects);
  boardView.previousScroll = snap.previousScroll || 0;
  boardView.matrixScroll = snap.matrixScroll || 0;
  boardView.sortTime = Boolean(snap.sortTime);
  boardView.expanded = cloneSetMap(snap.expanded);
  boardView.folded = cloneSetMap(snap.folded);
  hideTips();
  renderBoard(false, { skipRecord: true });
  if (mainEl) mainEl.scrollTop = snap.scroll || 0;
  recordHistory(false);
  if ((boardView.selectedId || boardView.missingCardId) && isNarrow()) {
    var closeBtn = panelEl.querySelector('[data-do="close"]');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }
}

function resolveColdCard() {
  if (!boardView.coldCardPending || !isSnapshotReady()) return;
  boardView.coldCardPending = false;
  var targetId = boardView.selectedId;
  if (!targetId) return;
  if (boardView.mode === 'matrix') boardView.mode = 'queue';

  var target = findItemById(targetId);
  if (!target) {
    boardView.missingCardId = targetId;
    boardView.selectedId = null;
    pinCardInUrl = true;
    return;
  }

  boardView.missingCardId = null;
  pinCardInUrl = true;
  if (target.hidden && !boardView.filters.hidden) {
    if (boardView.query.trim()) {
      boardView.showHidden = true;
    } else if (!activeFilterCount()) {
      boardView.filters.hidden = true;
    }
  }
  var bucket = itemBucket(target);
  delete boardView.folded[bucket];
  var sig = ciClusterSignature(target);
  if (sig) boardView.expanded[sig] = true;
}

/* ---------- rendering ---------- */

function buildSearchExamples() {
  var items = shownItems();
  var out = [];
  var seen = {};
  function add(q, hint, glyphName, label) {
    if (!q || seen[q]) return;
    seen[q] = true;
    out.push({ q: q, hint: hint, glyph: glyphName, label: label || q });
  }

  for (var i = 0; i < items.length; i++) {
    var m = /\b([A-Z][A-Z0-9]+-\d+)\b/.exec(items[i].title || '');
    if (m) { add(m[1], 'По ключу задачи', 'search'); break; }
  }
  if (items.length) {
    add('#' + items[0].number, 'Точный номер во всех проектах', 'search');
  } else {
    add('#27', 'Точный номер во всех проектах', 'search');
  }
  if (items.some(function (c) { return c.ci && c.ci.failed && c.ci.failed.length; })) {
    add('CI красный', 'Карточки со сбоем проверок', 'fail');
  }
  for (var j = 0; j < items.length; j++) {
    if (items[j].author && (!state || items[j].author !== state.login)) {
      add('@' + items[j].author, 'Все карточки автора', 'search');
      break;
    }
  }
  if (items.length && items[0].url) {
    add(items[0].url, 'Прямой переход по ссылке GitHub', 'link', 'Ссылка на #' + items[0].number);
  }
  currentExamples = out.slice(0, 5);
  if (!tipsEl) return;
  if (!currentExamples.length) {
    tipsEl.innerHTML = '';
    return;
  }
  tipsEl.innerHTML = '<div class="over">Примеры поиска</div>' + currentExamples.map(function (ex, idx) {
    return '<button type="button" data-do="example" data-val="' + idx + '">' +
      icon(ex.glyph, 17) + '<b>' + esc(ex.label) + '</b><span>' + esc(ex.hint) + '</span></button>';
  }).join('');
}

function syncThemeButton() {
  var isLight = document.documentElement.getAttribute('data-theme') === 'light';
  if (themeBtnEl) themeBtnEl.innerHTML = icon(isLight ? 'moon' : 'sun', 19);
}

function syncRefreshTitle() {
  if (!refreshBtnEl) return;
  var base = 'Опросить GitHub заново';
  if (state && state.generated) base = 'Опрошено ' + ago(state.generated) + ' — опросить заново';
  refreshBtnEl.title = base;
}

function renderBoard(resetScroll, opts) {
  if (resetScroll === undefined) resetScroll = true;
  opts = opts || {};

  var ready = isSnapshotReady();
  if (ready && boardView.coldCardPending) resolveColdCard();

  var isProjects = boardView.mode === 'matrix';
  var r = computeResults();
  var streamView = isProjects ? { html: '', navItems: [] } : buildStreamView(r);
  lastNavItems = streamView.navItems;

  if (isProjects) {
    boardView.selectedId = null;
    boardView.missingCardId = null;
    pinCardInUrl = false;
  } else if (ready) {
    if (boardView.missingCardId) {
      var arrived = findItemById(boardView.missingCardId);
      if (arrived) {
        boardView.selectedId = arrived.id;
        boardView.missingCardId = null;
      }
    }
    if (boardView.selectedId) {
      var itemInSnapshot = findItemById(boardView.selectedId);
      var inVisibleRows = lastNavItems.some(function (c) { return c.id === boardView.selectedId; });
      if (!itemInSnapshot) {
        if (pinCardInUrl) {
          boardView.missingCardId = boardView.selectedId;
          boardView.selectedId = null;
        } else {
          boardView.selectedId = null;
        }
      } else if (!inVisibleRows && !pinCardInUrl && !opts.preserveOpenCard) {
        boardView.selectedId = null;
      }
    }
    if (!boardView.selectedId && !boardView.missingCardId && !pinCardInUrl &&
        !isNarrow() && lastNavItems.length && !opts.noAutoSelect && !boardView.query.trim()) {
      boardView.selectedId = lastNavItems[0].id;
    }
  }

  var activeItem = !isProjects && ready && boardView.selectedId ? findItemById(boardView.selectedId) : null;
  var showMissing = !isProjects && ready && !activeItem && Boolean(boardView.missingCardId);
  var hasPanel = Boolean(activeItem || showMissing);

  document.body.classList.toggle('haspanel', hasPanel);
  document.body.classList.toggle('projects', isProjects);

  ['queue', 'matrix'].forEach(function (m) {
    var btn = document.querySelector('[data-do="' + m + '"]');
    if (btn) btn.setAttribute('aria-pressed', String(boardView.mode === m));
  });

  if (clearBtnEl) clearBtnEl.hidden = !boardView.query;
  if (kbdEl) kbdEl.hidden = Boolean(boardView.query);
  syncThemeButton();
  syncRefreshTitle();
  buildSearchExamples();

  var prevMainScroll = mainEl.scrollTop;
  var prevPanelScroll = panelEl.scrollTop;

  railEl.hidden = isProjects;
  railEl.innerHTML = isProjects ? '' : railBody();

  if (isProjects) {
    mainEl.innerHTML = renderMatrix();
  } else {
    // Re-build stream HTML only if auto-selection changed selectedId after streamView was built.
    if (activeItem && !streamView.html.includes('chosen') &&
        lastNavItems.some(function (c) { return c.id === activeItem.id; })) {
      streamView = buildStreamView(r);
      lastNavItems = streamView.navItems;
    }
    mainEl.innerHTML = renderToolbar(r) + '<div class="stream">' + streamView.html + '</div>';
  }

  if (statusEl) {
    statusEl.textContent = isProjects ? 'Проекты' : ('Карточек в списке — ' + r.list.length);
  }

  panelEl.hidden = !hasPanel;
  if (activeItem) {
    var inScopeList = r.list.some(function (c) { return c.id === activeItem.id; });
    panelEl.innerHTML = renderDetail(activeItem, lastNavItems, isNarrow(), inScopeList);
  } else if (showMissing) {
    panelEl.innerHTML = renderMissingCardDetail(boardView.missingCardId, isNarrow());
  } else {
    panelEl.innerHTML = '';
  }
  panelEl.scrollTop = opts.preservePanelScroll ? prevPanelScroll : 0;

  if (resetScroll) mainEl.scrollTop = 0;
  else mainEl.scrollTop = prevMainScroll;

  setOverlay(hasPanel);
  if (!opts.skipRecord && ready) recordHistory(false);
}

/* ---------- card selection & closing ---------- */

function selectItem(id) {
  var item = findItemById(id);
  if (!item) return;
  var enteringMobile = isNarrow() && !boardView.selectedId && !boardView.missingCardId;
  if (enteringMobile) recordHistory(false, null);

  boardView.selectedId = id;
  boardView.missingCardId = null;
  pinCardInUrl = true;
  document.body.classList.add('haspanel');

  var rows = mainEl.querySelectorAll('.row[data-do="open"]');
  for (var i = 0; i < rows.length; i++) {
    var active = rows[i].getAttribute('data-val') === id;
    rows[i].classList.toggle('chosen', active);
    rows[i].setAttribute('aria-pressed', String(active));
  }

  var r = computeResults();
  var inScopeList = r.list.some(function (c) { return c.id === item.id; });
  panelEl.hidden = false;
  panelEl.innerHTML = renderDetail(item, lastNavItems, isNarrow(), inScopeList);
  panelEl.scrollTop = 0;
  setOverlay(true);
  recordHistory(enteringMobile, id);

  if (isNarrow()) {
    var closeBtn = panelEl.querySelector('[data-do="close"]');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }
}

function closeItem() {
  if (isNarrow() && history.state && history.state.opened) {
    history.back();
    return;
  }
  var prevId = boardView.selectedId;
  boardView.selectedId = null;
  boardView.missingCardId = null;
  pinCardInUrl = false;
  panelEl.hidden = true;
  panelEl.innerHTML = '';
  document.body.classList.remove('haspanel');
  setOverlay(false);
  recordHistory(false, null);

  if (prevId) {
    var rows = mainEl.querySelectorAll('.row[data-do="open"]');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].getAttribute('data-val') === prevId) {
        rows[i].classList.remove('chosen');
        rows[i].setAttribute('aria-pressed', 'false');
        rows[i].focus({ preventScroll: true });
        break;
      }
    }
  }
}

/* ---------- dialogs & live server actions ---------- */

function showDialog(title, html) {
  modalEl.innerHTML = '<div class="dlgtitle"><h2 id="modal-title">' + esc(title) + '</h2>' +
    icoBtn('dismiss', 'x', 'Закрыть') + '</div><div class="dlgcontent">' + html + '</div>';
  modalEl.showModal();
}

function examplesOpen() {
  return Boolean(tipsEl && !tipsEl.hidden && currentExamples.length);
}

function hideTips() {
  if (tipsEl) tipsEl.hidden = true;
}

function showProblems() {
  var box = document.getElementById('alert');
  if (!box || !state) return;
  var problems = [];
  var age = Date.now() / 1000 - (state.generated || 0);

  if (state.error) {
    problems.push(state.error + (state.generated ? ' · данные от ' + ago(state.generated) : ''));
  }
  (state.warnings || []).forEach(function (w) { problems.push(w); });
  if (!state.error && state.generated && age > 3600) {
    problems.push('данные устарели: последний удачный опрос ' + ago(state.generated));
  }
  var budget = state.budget || {};
  if (budget.remaining !== null && budget.remaining !== undefined && budget.remaining < 500) {
    problems.push('лимит GitHub на исходе: осталось ' + budget.remaining);
  }

  if (!problems.length) {
    box.classList.add('hidden');
    return;
  }
  box.className = 'alert board-alert ' + (state.error ? 'bad' : 'warn');
  box.textContent = problems.join(' · ');
}

function load(opts) {
  opts = opts || {};
  var isBg = Boolean(opts.background);
  return api('/api/state').then(function (data) {
    var wasReady = isSnapshotReady();
    state = data;
    var nowReady = isSnapshotReady();
    showProblems();
    showWaiting(calling(state.summary));

    if (!nowReady) {
      renderBoard(false, { skipRecord: true });
      clearTimeout(firstPollTimer);
      firstPollTimer = setTimeout(function () {
        if (!isSnapshotReady()) load({ background: true });
      }, 2000);
      return;
    }

    if (!wasReady) {
      if (history.state && history.state.board) {
        restoreHistory(history.state);
      } else {
        renderBoard(true);
      }
    } else {
      renderBoard(false, {
        preservePanelScroll: isBg,
        preserveOpenCard: isBg,
        noAutoSelect: !boardView.selectedId
      });
    }
  }).catch(function () {
    toast('дашборд не отвечает', 'warn');
  });
}

function runServerAction(path, body, okText, closeCardAfter) {
  var actionItemId = (body && body.id) ? String(body.id) : null;
  api(path, body).then(function (r) {
    if (r && r.ok) {
      toast(okText);
      return load({ background: true }).then(function () {
        if (closeCardAfter && actionItemId && boardView.beforeSearch &&
            boardView.beforeSearch.selectedId === actionItemId) {
          var pf = boardView.beforeSearch.filters || boardView.filters;
          var updated = findItemById(actionItemId);
          if (!updated || Boolean(updated.hidden) !== Boolean(pf.hidden) || !inScope(updated, pf)) {
            boardView.beforeSearch.selectedId = null;
            boardView.beforeSearch.pinCard = false;
          }
        }
        var stillSelected = Boolean(
          closeCardAfter &&
          actionItemId &&
          boardView.selectedId === actionItemId &&
          !boardView.missingCardId
        );
        if (!stillSelected) return;
        if (isNarrow() && history.state && history.state.opened) {
          boardView.selectedId = null;
          pinCardInUrl = false;
          history.back();
        } else {
          boardView.selectedId = null;
          pinCardInUrl = false;
          renderBoard(false, { noAutoSelect: true });
        }
      });
    }
    toast((r && r.error) || 'не получилось', 'warn');
  }).catch(function () {
    toast('сервер не ответил', 'warn');
  });
}

function triggerRefresh() {
  if (!refreshBtnEl || refreshBtnEl.disabled) return;
  refreshBtnEl.disabled = true;
  refreshBtnEl.classList.add('spinning');
  api('/api/refresh', {}).then(function () {
    toast('Опрашиваю GitHub…');
    var before = state && state.generated;
    var tries = 0;
    var timer = setInterval(function () {
      load({ background: true }).then(function () {
        if ((state && state.generated) !== before || ++tries > 20) {
          clearInterval(timer);
          refreshBtnEl.disabled = false;
          refreshBtnEl.classList.remove('spinning');
        }
      });
    }, 1500);
  }).catch(function () {
    toast('не получилось запустить опрос', 'warn');
    refreshBtnEl.disabled = false;
    refreshBtnEl.classList.remove('spinning');
  });
}

/* ---------- UI transitions ---------- */

function changeQuery(val) {
  hideTips();
  var prior = boardView.beforeSearch;
  if (!prior && val.trim()) {
    boardView.beforeSearch = {
      mode: boardView.mode,
      selectedId: boardView.selectedId,
      missingCardId: boardView.missingCardId,
      pinCard: pinCardInUrl,
      scroll: mainEl.scrollTop
    };
    if (boardView.mode === 'matrix') {
      boardView.beforeSearch.filters = {
        turn: boardView.filters.turn,
        repo: boardView.filters.repo,
        kind: boardView.filters.kind,
        unread: boardView.filters.unread,
        hidden: boardView.filters.hidden
      };
      boardView.beforeSearch.returnToProjects = boardView.returnToProjects;
      boardView.filters = startFilters();
      boardView.returnToProjects = false;
    }
  }
  boardView.query = val;
  if (inputEl.value !== val) inputEl.value = val;
  boardView.showHidden = false;

  if (!val.trim() && prior) {
    if (prior.filters) {
      boardView.filters = prior.filters;
      boardView.returnToProjects = Boolean(prior.returnToProjects);
    }
    var nextSelected = isNarrow() ? null : prior.selectedId;
    var nextPin = isNarrow() ? false : Boolean(prior.pinCard);
    if (nextSelected) {
      var priorItem = findItemById(nextSelected);
      if (!priorItem || Boolean(priorItem.hidden) !== Boolean(boardView.filters.hidden)) {
        nextSelected = null;
        nextPin = false;
      }
    }
    boardView.mode = prior.mode;
    boardView.selectedId = nextSelected;
    boardView.missingCardId = isNarrow() ? null : (prior.missingCardId || null);
    pinCardInUrl = nextPin;
    boardView.beforeSearch = null;
    boardView.query = '';
    inputEl.value = '';
    renderBoard(false);
    mainEl.scrollTop = prior.scroll || 0;
    recordHistory(false);
    return;
  }
  if (!val.trim()) {
    boardView.query = '';
    inputEl.value = '';
    renderBoard(false);
    return;
  }
  boardView.mode = 'queue';
  boardView.selectedId = null;
  boardView.missingCardId = null;
  pinCardInUrl = false;
  renderBoard(true);
}

function resetScope() {
  boardView.selectedId = null;
  boardView.missingCardId = null;
  pinCardInUrl = false;
  boardView.coldCardPending = false;
  boardView.showHidden = false;
  boardView.expanded = {};
  boardView.folded = { archive: boardView.filters.turn !== 'archive', orphans: true };
  if (boardView.beforeSearch) {
    boardView.beforeSearch = { mode: 'queue', selectedId: null, missingCardId: null, pinCard: false, scroll: 0 };
  }
  renderBoard(true);
}

function showMatrix(fromCell) {
  if (boardView.mode === 'queue') boardView.previousScroll = mainEl.scrollTop;
  boardView.mode = 'matrix';
  boardView.query = '';
  if (inputEl) inputEl.value = '';
  boardView.showHidden = false;
  boardView.beforeSearch = null;
  boardView.selectedId = null;
  boardView.missingCardId = null;
  pinCardInUrl = false;
  renderBoard(true);
  if (fromCell) {
    mainEl.scrollTop = boardView.matrixScroll;
    recordHistory(false);
  }
}

function onAction(act, v) {
  if (modalEl.open && act !== 'snooze' && act !== 'mute') modalEl.close();
  if (act === 'dismiss') return;

  if (act === 'refresh') { triggerRefresh(); return; }
  if (act === 'theme') {
    var nextTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', nextTheme);
    try { localStorage.setItem('gz-theme', nextTheme); } catch (err) { /* private mode */ }
    syncThemeButton();
    return;
  }
  if (act === 'matrix' || act === 'backmatrix') {
    if (boardView.beforeSearch && boardView.beforeSearch.mode === 'matrix') changeQuery('');
    else showMatrix(act === 'backmatrix');
    return;
  }
  if (act === 'queue') {
    if (boardView.beforeSearch && boardView.beforeSearch.mode === 'matrix') {
      changeQuery('');
      onAction('queue', '');
      return;
    }
    if (boardView.mode === 'matrix') {
      boardView.mode = 'queue';
      renderBoard(false);
      mainEl.scrollTop = boardView.previousScroll;
      recordHistory(false);
    } else if (boardView.query.trim()) {
      changeQuery('');
    } else {
      mainEl.scrollTop = 0;
    }
    return;
  }
  if (act === 'filters') {
    showDialog('Фильтры', railBody());
    return;
  }
  if (act === 'repos') {
    var f = boardView.filters;
    var pool = searchCards(f.hidden ? hiddenItems() : shownItems(), boardView.query.trim())
      .filter(function (c) {
        return inScope(c, { turn: f.turn, repo: '', kind: f.kind, unread: f.unread, hidden: f.hidden });
      });
    var repoList = distinctRepos(pool);
    var html = navItem('repo', 'Все репозитории', pool.length, 'stack', !f.repo, '', '') +
      repoList.map(function (r) {
        var count = pool.filter(function (c) { return c.repo === r; }).length;
        var hasCall = !f.hidden && pool.some(function (c) { return c.repo === r && itemBucket(c) === 'call'; });
        return navItem('repo', r, count, 'repo', f.repo === r, hasCall ? 'orange' : '', r);
      }).join('');
    showDialog('Репозитории', html);
    return;
  }
  if (act === 'cell') {
    boardView.matrixScroll = mainEl.scrollTop;
    var parts = String(v || '').split('|');
    boardView.filters = { turn: parts[1] || '', repo: parts[0] || '', kind: '', unread: false, hidden: false };
    boardView.returnToProjects = true;
    boardView.mode = 'queue';
    resetScope();
    return;
  }
  if (act === 'home') {
    boardView.filters = startFilters();
    boardView.mode = 'queue';
    boardView.returnToProjects = false;
    resetScope();
    return;
  }
  if (act === 'hidden') {
    var fromMatrix = boardView.mode === 'matrix';
    var nextHidden = fromMatrix ? true : !boardView.filters.hidden;
    if (fromMatrix) boardView.matrixScroll = mainEl.scrollTop;
    boardView.filters = startFilters();
    boardView.filters.hidden = nextHidden;
    boardView.mode = 'queue';
    boardView.returnToProjects = fromMatrix;
    resetScope();
    return;
  }
  if (act === 'turn' || act === 'repo' || act === 'kind') {
    boardView.filters[act] = boardView.filters[act] === v ? '' : v;
    resetScope();
    return;
  }
  if (act === 'remove') {
    boardView.filters[v] = startFilters()[v];
    resetScope();
    return;
  }
  if (act === 'unread') {
    boardView.filters.unread = !boardView.filters.unread;
    resetScope();
    return;
  }
  if (act === 'include') {
    boardView.showHidden = !boardView.showHidden;
    boardView.selectedId = null;
    boardView.missingCardId = null;
    pinCardInUrl = false;
    renderBoard(false);
    return;
  }
  if (act === 'example') {
    var ex = currentExamples[Number(v)];
    if (ex) changeQuery(ex.q);
    return;
  }
  if (act === 'author') {
    changeQuery('@' + v);
    return;
  }
  if (act === 'clear') {
    changeQuery('');
    return;
  }
  if (act === 'sort') {
    boardView.sortTime = !boardView.sortTime;
    boardView.expanded = {};
    boardView.folded = { archive: boardView.filters.turn !== 'archive', orphans: true };
    boardView.selectedId = null;
    boardView.missingCardId = null;
    pinCardInUrl = false;
    renderBoard(true);
    return;
  }
  if (act === 'fold') {
    if (boardView.folded[v]) {
      delete boardView.folded[v];
    } else {
      boardView.folded[v] = true;
      var cur = findItemById(boardView.selectedId);
      if (cur && itemBucket(cur) === v && !pinCardInUrl) {
        boardView.selectedId = null;
      }
    }
    renderBoard(false);
    return;
  }
  if (act === 'expand') {
    if (boardView.expanded[v]) {
      delete boardView.expanded[v];
      var sel = findItemById(boardView.selectedId);
      if (sel && ciClusterSignature(sel) === v && !pinCardInUrl) {
        boardView.selectedId = null;
      }
    } else {
      boardView.expanded[v] = true;
    }
    renderBoard(false);
    return;
  }
  if (act === 'open') { selectItem(v); return; }
  if (act === 'close') { closeItem(); return; }
  if (act === 'prev' || act === 'next') {
    var curIdx = -1;
    for (var i = 0; i < lastNavItems.length; i++) {
      if (lastNavItems[i].id === boardView.selectedId) { curIdx = i; break; }
    }
    if (curIdx < 0) return;
    var target = lastNavItems[curIdx + (act === 'next' ? 1 : -1)];
    if (!target) return;
    boardView.selectedId = target.id;
    boardView.missingCardId = null;
    pinCardInUrl = true;
    renderBoard(false);
    var chosenEl = mainEl.querySelector('.chosen');
    if (chosenEl) chosenEl.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (act === 'snooze') {
    var itemId = v || boardView.selectedId;
    if (!itemId) return;
    var snoozeBtns = SNOOZE_PRESETS.map(function (p) {
      return control('do-snooze', 'clock', p.label, itemId + '|' + p.hours, 'option');
    }).join('');
    showDialog('Отложить карточку',
      '<p>Карточка вернётся в очередь в выбранное время или раньше, если другой человек напишет комментарий, оставит ревью или откроет тред.</p>' +
      snoozeBtns);
    return;
  }
  if (act === 'mute') {
    var muteId = v || boardView.selectedId;
    if (!muteId) return;
    var muteBtns = MUTE_OPTIONS.map(function (o) {
      return control('do-mute', 'mute', o.label, muteId + '|' + (o.forever ? '1' : '0'), 'option');
    }).join('');
    showDialog('Скрыть карточку',
      '<p>Вернуть карточку можно в разделе «Скрытые» или на странице настроек.</p>' +
      muteBtns);
    return;
  }
  if (act === 'do-snooze') {
    var sp = String(v).split('|');
    var sHours = Number(sp[1]) || 24;
    var preset = SNOOZE_PRESETS.filter(function (p) { return p.hours === sHours; })[0] || SNOOZE_DEFAULT;
    runServerAction('/api/snooze', { id: sp[0], hours: sHours }, 'Отложено · ' + preset.label.toLowerCase(), true);
    return;
  }
  if (act === 'do-mute') {
    var mp = String(v).split('|');
    var forever = mp[1] === '1';
    runServerAction('/api/mute', { id: mp[0], forever: forever },
      forever ? 'Скрыто навсегда' : 'Заглушено до новой активности', true);
    return;
  }
  if (act === 'restore') {
    var restoreId = v || boardView.selectedId;
    if (!restoreId) return;
    runServerAction('/api/unhide', { id: restoreId }, 'Карточка снова на доске', true);
    return;
  }
  if (act === 'read-orphan') {
    if (!v) return;
    runServerAction('/api/read', { thread: v }, 'Отмечено прочитанным', false);
  }
}

/* ---------- event listeners & initialization ---------- */

function wireIcons() {
  var nodes = document.querySelectorAll('[data-icon]');
  for (var i = 0; i < nodes.length; i++) {
    nodes[i].insertAdjacentHTML('afterbegin', icon(nodes[i].getAttribute('data-icon'), 18));
  }
}

function wireEvents() {
  inputEl.addEventListener('input', function () {
    changeQuery(inputEl.value);
  });
  inputEl.addEventListener('focus', function () {
    if (!boardView.query.trim() && currentExamples.length) tipsEl.hidden = false;
  });
  inputEl.addEventListener('click', function () {
    if (!boardView.query.trim() && currentExamples.length) tipsEl.hidden = false;
  });

  document.addEventListener('click', function (e) {
    if (e.target !== inputEl) hideTips();
    if (e.target === modalEl) { modalEl.close(); return; }
    var btn = e.target.closest('[data-do]');
    if (btn) onAction(btn.getAttribute('data-do'), btn.getAttribute('data-val') || '');
  });

  document.addEventListener('focusin', function (e) {
    if (!e.target.closest('.searchbox')) hideTips();
  });

  document.addEventListener('keydown', function (e) {
    if (modalEl.open || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/' && document.activeElement !== inputEl && !(headerEl && headerEl.inert)) {
      e.preventDefault();
      inputEl.focus();
      inputEl.select();
      return;
    }
    if (e.key === 'Escape') {
      if (examplesOpen()) {
        e.preventDefault();
        hideTips();
        inputEl.blur();
      } else if (boardView.selectedId !== null || boardView.missingCardId !== null) {
        e.preventDefault();
        closeItem();
      } else if (boardView.query.trim()) {
        e.preventDefault();
        changeQuery('');
      } else if (document.activeElement === inputEl) {
        inputEl.blur();
      }
      return;
    }
    if (document.activeElement !== inputEl || !boardView.query.trim()) return;
    var matches = Array.prototype.slice.call(mainEl.querySelectorAll('.entry .row[data-do="open"]'));
    var idx = -1;
    for (var i = 0; i < matches.length; i++) {
      if (matches[i].classList.contains('pick')) { idx = i; break; }
    }
    if (matches.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      var step = e.key === 'ArrowDown' ? 1 : -1;
      var next = idx < 0
        ? (e.key === 'ArrowDown' ? 0 : matches.length - 1)
        : (idx + step + matches.length) % matches.length;
      if (idx >= 0) matches[idx].classList.remove('pick');
      matches[next].classList.add('pick');
      matches[next].scrollIntoView({ block: 'center' });
      if (statusEl) {
        var pickedItem = findItemById(matches[next].getAttribute('data-val'));
        if (pickedItem) {
          statusEl.textContent = (next + 1) + ' из ' + matches.length + ': #' +
            pickedItem.number + ' ' + (pickedItem.title || '');
        }
      }
      return;
    }
    if (e.key === 'Enter' && (idx >= 0 || matches.length === 1)) {
      e.preventDefault();
      var chosen = matches[Math.max(0, idx)];
      if (!chosen) return;
      chosen.classList.remove('pick');
      selectItem(chosen.getAttribute('data-val'));
      inputEl.blur();
    }
  });

  narrowMedia.addEventListener('change', function () {
    if (isNarrow() && !pinCardInUrl) boardView.selectedId = null;
    renderBoard(false);
  });

  window.addEventListener('popstate', function (e) {
    if (e.state && e.state.board) {
      restoreHistory(e.state);
    } else {
      boardView.filters = startFilters();
      boardView.mode = 'queue';
      boardView.query = '';
      if (inputEl) inputEl.value = '';
      boardView.selectedId = null;
      boardView.missingCardId = null;
      boardView.showHidden = false;
      boardView.sortTime = false;
      boardView.beforeSearch = null;
      boardView.returnToProjects = false;
      boardView.coldCardPending = false;
      boardView.expanded = {};
      boardView.folded = { archive: true, orphans: true };
      pinCardInUrl = false;
      parseUrlHash();
      renderBoard(false);
    }
  });
}

(function start() {
  try {
    var saved = localStorage.getItem('gz-theme');
    if (saved === 'light' || saved === 'dark') {
      document.documentElement.setAttribute('data-theme', saved);
    }
  } catch (err) { /* private mode */ }
  wireIcons();
  parseUrlHash();
  wireEvents();
  renderBoard(true, { skipRecord: true });
  load();
  setInterval(function () { load({ background: true }); }, 60000);
})();
