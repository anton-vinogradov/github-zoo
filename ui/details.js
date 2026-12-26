/* github-zoo — card detail panel (side pane on desktop, full-screen sheet on mobile). */

'use strict';

function kindTitle(item) {
  if (item.kind === 'discussion') return 'Обсуждение';
  return KIND_NAME[item.kind] || 'PR';
}

function reviewStateBadge(stateCode) {
  var map = {
    APPROVED: ['одобрил', 'good'],
    CHANGES_REQUESTED: ['просит правки', 'hot'],
    COMMENTED: ['прокомментировал', ''],
    DISMISSED: ['отклонено', ''],
    PENDING: ['не отправлено', '']
  };
  var pair = map[stateCode] || [stateCode || '—', ''];
  return '<span class="reason ' + pair[1] + '">' + esc(pair[0]) + '</span>';
}

function renderThreadsHtml(item) {
  var threads = (item.threads || []).filter(function (t) { return !t.resolved; });
  if (!threads.length) return '';
  var login = (state && state.login) || '';
  var list = threads.map(function (t) {
    var mineTurn = item.mine
      ? t.last_by !== login
      : (t.last_by !== login && t.opened_by === login);
    var loc = (t.path || 'файл') + (t.line ? ':' + t.line : '');
    return '<div class="thread' + (mineTurn && !t.outdated ? ' mine-turn' : '') + '">' +
      '<div class="path">' +
        '<span>' + esc(loc) + '</span>' +
        (t.outdated ? '<span class="label">устарел</span>' : '') +
      '</div>' +
      (t.excerpt ? '<p class="excerpt">' + esc(t.excerpt) + '</p>' : '') +
      '<div class="meta">' +
        esc('открыл ' + (t.opened_by || 'ghost') + ' · последним ' + (t.last_by || 'ghost') +
            ' ' + ago(t.last_at) + ' · ' + (t.count || 1) + ' ' +
            plural(t.count || 1, 'сообщение', 'сообщения', 'сообщений')) +
        (t.url
          ? ' · <a href="' + esc(t.url) + '" target="_blank" rel="noopener noreferrer">перейти</a>'
          : '') +
      '</div>' +
    '</div>';
  }).join('');
  return '<div class="dsection"><div class="over">Незакрытые треды (' + threads.length + ')</div>' + list + '</div>';
}

function renderDiscussionHtml(item) {
  if (item.kind !== 'discussion') return '';
  var last = item.last_comment;
  var login = (state && state.login) || '';
  var html = '';
  if (last) {
    var mineTurn = last.login !== login;
    html += '<div class="thread' + (mineTurn ? ' mine-turn' : '') + '">' +
      '<div class="path"><span>' +
        esc((last.login || 'ghost') + (last.reply ? ' — ответ в ветке' : '') + ' · ' + ago(last.at)) +
      '</span></div>' +
      (last.excerpt ? '<p class="excerpt">' + esc(last.excerpt) + '</p>' : '') +
      (last.url
        ? '<div class="meta"><a href="' + esc(last.url) + '" target="_blank" rel="noopener noreferrer">перейти</a></div>'
        : '') +
    '</div>';
  }
  var others = (item.participants || []).filter(function (p) { return p !== login; });
  html += '<dl class="kv">' +
    '<dt>Сообщений</dt><dd>' + esc(String(item.comments || 0) +
      (item.messages_truncated ? ' (показаны не все ветки)' : '')) + '</dd>' +
    (others.length ? '<dt>Кто ещё</dt><dd>' + esc(others.join(', ')) + '</dd>' : '') +
  '</dl>';
  return '<div class="dsection"><div class="over">Обсуждение</div>' + html + '</div>';
}

function renderCiHtml(ci) {
  if (!ci || !ci.total) return '';
  var parts = [];
  (ci.failed || []).forEach(function (c) {
    if (c.url) {
      parts.push('<a class="reason bad" href="' + esc(c.url) +
        '" target="_blank" rel="noopener noreferrer">' + esc(c.name) + ' ' + icon('external', 12) + '</a>');
    } else {
      parts.push('<span class="reason bad">' + esc(c.name) + '</span>');
    }
  });
  if (ci.pending) {
    parts.push('<span class="reason">' + esc('идёт: ' + ci.pending) + '</span>');
  }
  var passed = ci.total - ((ci.failed || []).length) - (ci.pending || 0);
  if (passed > 0) {
    parts.push('<span class="reason good">' + esc('прошло: ' + passed) + '</span>');
  }
  return '<div class="dsection"><div class="over">Проверки CI</div><div class="checks">' +
    parts.join('') + '</div></div>';
}

function renderReviewsHtml(item) {
  var reviews = item.reviews || [];
  if (!reviews.length) return '';
  var recent = reviews.slice(-8);
  var rows = recent.map(function (r) {
    return '<dt>' + esc('@' + (r.login || 'ghost')) + '</dt>' +
      '<dd>' + reviewStateBadge(r.state) + ' · ' + esc(when(r.at)) + '</dd>';
  }).join('');
  return '<div class="dsection"><div class="over">Ревью</div><dl class="kv">' + rows + '</dl></div>';
}

function renderNotificationsHtml(item) {
  var notes = item.notifications || [];
  if (!notes.length) return '';
  var rows = notes.map(function (n) {
    return '<dt>' + esc(n.reason || 'уведомление') + '</dt>' +
      '<dd>' + esc(ago(n.updated) + (n.unread ? ' · непрочитано' : '')) + '</dd>';
  }).join('');
  return '<div class="dsection"><div class="over">Уведомления</div><dl class="kv">' + rows + '</dl></div>';
}

function renderMissingCardDetail(missingId, isNarrow) {
  var ghUrl = cardIdToGithubUrl(missingId);
  return '<div class="dhead">' +
    (isNarrow ? control('close', 'back', 'К списку', '', 'backlist') : '') +
    '<span class="over">Карточка не найдена</span>' +
    '<div class="tools">' +
      (isNarrow ? '' : icoBtn('close', 'x', 'Закрыть панель')) +
    '</div>' +
  '</div>' +
  '<div class="dbody">' +
    '<h2>Этой карточки нет в текущем снимке</h2>' +
    '<div class="hideinfo"><span class="mono">' + esc(missingId) + '</span></div>' +
    '<p style="margin:14px 0 20px;color:var(--body);line-height:1.5">Карточка не вошла в текущий снимок доски: возможно, она закрыта раньше порога done_days или относится к другому аккаунту.</p>' +
    (ghUrl
      ? '<a class="btn primary" href="' + esc(ghUrl) + '" target="_blank" rel="noopener noreferrer">' +
          'Открыть на GitHub ' + icon('external', 16) +
        '</a>'
      : '') +
  '</div>';
}

function renderDetail(item, navItems, isNarrow, inCurrentScope) {
  var v = item.verdict || {};
  var bucket = itemBucket(item);
  var meta = TURNS[bucket];
  var index = -1;
  for (var i = 0; i < navItems.length; i++) {
    if (navItems[i].id === item.id) { index = i; break; }
  }

  var turnText = meta[0];
  if (bucket === 'archive' && v.would_be) {
    var wb = v.would_be === 'you' ? 'Твой ход' : v.would_be === 'them' ? 'Ждём других' : v.would_be;
    turnText += ' (был бы «' + wb + '»)';
  }

  var reasons = (v.reasons || []).filter(function (r) { return r.code !== 'unread'; });
  var primary = primaryReason(item);
  var whyTone = primary
    ? (BAD[primary.code] ? 'red' : HOT[primary.code] ? 'orange' : GOOD[primary.code] ? 'green' : meta[2])
    : meta[2];
  var whyHtml = '';
  if (reasons.length === 1) {
    whyHtml = '<div class="why ' + whyTone + '"><b>' + esc(reasons[0].text) + '</b></div>';
  } else if (reasons.length > 1) {
    var headReason = primary && primary.code !== 'unread' ? primary : reasons[0];
    var restReasons = reasons.filter(function (r) { return r !== headReason; });
    whyHtml = '<div class="why ' + whyTone + '"><b>' + esc(headReason.text) + '</b>' +
      (restReasons.length
        ? '<ul>' + restReasons.map(function (r) { return '<li>' + esc(r.text) + '</li>'; }).join('') + '</ul>'
        : '') +
      '</div>';
  }

  var scopeBanner = inCurrentScope === false && !item.hidden
    ? '<div class="hideinfo">Карточка вне текущих фильтров выборки</div>'
    : '';

  var hideBanner = '';
  if (item.hidden) {
    var hideDesc = item.hidden === 'snooze'
      ? ('Отложено · ' + untilText(item.hidden_until))
      : item.hidden === 'forever'
        ? 'Скрыто навсегда'
        : 'Заглушено до нового события';
    hideBanner = '<div class="hideinfo">' + esc(hideDesc) + '</div>';
  }

  var unreadCount = v.unread || 0;
  var unreadHtml = unreadCount
    ? '<div class="unreadnote" aria-label="Не прочитано">' + icon('mail', 16) + ' ' +
        esc(unreadCount + ' ' + plural(unreadCount,
          'непрочитанное уведомление',
          'непрочитанных уведомления',
          'непрочитанных уведомлений')) + '</div>'
    : '';

  var labelPills = [];
  if (item.draft) labelPills.push('<span class="label">черновик</span>');
  if (item.private) labelPills.push('<span class="label">private</span>');
  (item.labels || []).forEach(function (l) {
    labelPills.push('<span class="label">' + esc(l.name) + '</span>');
  });

  var dtWait = bucket === 'done' ? 'Закрыто' : bucket === 'archive' ? 'Без активности' : 'Ждёт';
  var ddWait;
  var extraTurnWaitRow = '';
  if (bucket === 'done') {
    ddWait = ago(item.closed_at || v.waiting_since) + ' (' + when(item.closed_at || v.waiting_since) + ')';
  } else if (bucket === 'archive') {
    var idleDays = ageDays(item.updated, v.abandoned_days);
    ddWait = days(idleDays) + (item.updated ? ' (с ' + when(item.updated) + ')' : '');
    var waitDays = ageDays(v.waiting_since, v.waiting_days);
    var separateTurnSince = (item.updated && v.waiting_since)
      ? Math.abs(item.updated - v.waiting_since) >= 86400
      : Boolean(v.waiting_since && Math.abs(waitDays - idleDays) >= 1);
    if (separateTurnSince) {
      extraTurnWaitRow = '<dt>Ход ждёт</dt><dd>' +
        esc(days(waitDays) + ' (с ' + when(v.waiting_since) + ')') + '</dd>';
    }
  } else {
    var pressureNote = v.stale ? ' · залежалось' : v.rotting ? ' · протух' : '';
    var curWaitDays = ageDays(v.waiting_since || item.updated, v.waiting_days);
    ddWait = days(curWaitDays) +
      (v.waiting_since ? ' (с ' + when(v.waiting_since) + ')' : '') +
      pressureNote;
  }

  var branchRow = '';
  if (item.kind === 'pr' && (item.head_ref || item.base_ref)) {
    var brText = (item.head_ref && item.base_ref)
      ? (item.head_ref + ' → ' + item.base_ref)
      : (item.head_ref || ('→ ' + item.base_ref));
    branchRow = '<dt>Ветка</dt><dd class="mono">' + esc(brText) + '</dd>';
  }

  var kvRows =
    '<dt>Автор</dt><dd><button type="button" class="textlink" data-do="author" data-val="' +
      esc(item.author || 'ghost') + '">@' + esc(item.author || 'ghost') + '</button></dd>' +
    branchRow +
    '<dt>' + esc(dtWait) + '</dt><dd>' + esc(ddWait) + '</dd>' +
    extraTurnWaitRow +
    (item.updated ? '<dt>Активность</dt><dd>' + esc(ago(item.updated)) + '</dd>' : '') +
    (item.created ? '<dt>Создано</dt><dd>' + esc(when(item.created)) + '</dd>' : '') +
    (item.approvals && item.approvals.length
      ? '<dt>Одобрили</dt><dd>' + esc(item.approvals.join(', ')) + '</dd>'
      : '') +
    (item.assignees && item.assignees.length
      ? '<dt>Назначено</dt><dd>' + esc(item.assignees.join(', ')) + '</dd>'
      : '') +
    (item.review_requests && item.review_requests.length
      ? '<dt>Ревью просят у</dt><dd>' + esc(item.review_requests.join(', ')) + '</dd>'
      : '');

  return '<div class="dhead">' +
    (isNarrow ? control('close', 'back', 'К списку', '', 'backlist') : '') +
    '<span class="over">' + esc(kindTitle(item) + ' #' + item.number) + '</span>' +
    '<div class="tools">' +
      (index > 0 ? icoBtn('prev', 'left', 'Предыдущая карточка') : '') +
      (index >= 0 && index < navItems.length - 1 ? icoBtn('next', 'right', 'Следующая карточка') : '') +
      (isNarrow ? '' : icoBtn('close', 'x', 'Закрыть карточку')) +
    '</div>' +
  '</div>' +
  '<div class="dbody">' +
    '<div class="drepo">' + icon('repo', 16) + ' <span>' + esc(item.repo) + '</span></div>' +
    '<h2>' + esc(item.title) + '</h2>' +
    '<span class="turn ' + meta[2] + '">' + icon(meta[1], 16) + ' ' + esc(turnText) + '</span>' +
    (labelPills.length ? '<div class="dlabels">' + labelPills.join('') + '</div>' : '') +
    unreadHtml +
    scopeBanner +
    hideBanner +
    whyHtml +
    renderThreadsHtml(item) +
    renderDiscussionHtml(item) +
    renderCiHtml(item.ci) +
    renderReviewsHtml(item) +
    renderNotificationsHtml(item) +
    '<dl class="kv">' + kvRows + '</dl>' +
    '<a class="btn primary" href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer">' +
      'Открыть на GitHub ' + icon('external', 16) +
    '</a>' +
    '<div class="secondary">' +
      (item.hidden
        ? control('restore', 'reset', 'Вернуть на доску', item.id)
        : control('snooze', 'clock', 'Отложить', item.id) + control('mute', 'mute', 'Скрыть', item.id)) +
    '</div>' +
  '</div>';
}
