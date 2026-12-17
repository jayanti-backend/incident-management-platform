/* Incident Console — vanilla SPA. All user text is set via textContent (never innerHTML). */
(function () {
  'use strict';

  var ORDER = ['investigating', 'identified', 'monitoring', 'resolved', 'closed'];
  var SEVS = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];
  var THEMES = ['office', 'console'];
  var ICON = { created: '\u2605', status_change: '\u21C4', update: '\u270E', responder: '+', action: '\u2610', postmortem: '\uD83D\uDCDD' };
  var STATUS_BTN = {
    investigating: ['Investigating', 'btn--secondary'],
    identified: ['Identified', 'btn--secondary'],
    monitoring: ['Monitoring', 'btn--secondary'],
    resolved: ['\u2713 Resolve', 'btn--primary'],
    closed: ['Close', 'btn--danger']
  };
  var DETAIL_REFRESH_MS = 15000;
  var DASH_REFRESH_MS = 10000;

  var app = document.getElementById('app');
  var refreshTimer = null;
  var routeToken = 0;

  // ---------- helpers ----------
  function $(id) { return document.getElementById(id); }

  // h('div', {class:'x', onclick: fn}, child, 'text', [children])
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'text') el.textContent = v;
        else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
        else el.setAttribute(k, v === true ? '' : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(el, x); }); return; }
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function fill(el) { clear(el); for (var i = 1; i < arguments.length; i++) append(el, arguments[i]); return el; }

  function api(method, path, body) {
    var opts = { method: method, headers: {} };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch('/api' + path, opts).then(function (res) {
      return res.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) { data = null; }
        if (!res.ok) {
          var err = new Error((data && data.error) || ('HTTP ' + res.status));
          err.status = res.status;
          throw err;
        }
        return data;
      });
    }, function () {
      var err = new Error('Network error \u2014 is the server reachable?');
      err.status = 0;
      throw err;
    });
  }

  // ---------- toasts (aria-live region; errors also announced assertively) ----------
  function toast(kind, title, msg) {
    var close = h('button', { class: 'toast__close', type: 'button', 'aria-label': 'Dismiss notification', text: '\u00d7' });
    var el = h('div', { class: 'toast toast--' + kind },
      h('span', { class: 'toast__icon', 'aria-hidden': 'true', text: kind === 'error' ? '!' : (kind === 'info' ? 'i' : '\u2713') }),
      h('div', null, h('div', { class: 'toast__title', text: title }), msg ? h('div', { class: 'toast__msg', text: msg }) : null),
      close);
    function dismiss() { el.classList.add('is-leaving'); setTimeout(function () { el.remove(); }, 220); }
    close.addEventListener('click', dismiss);
    $('toasts').appendChild(el);
    if (kind === 'error') { $('sr-alert').textContent = ''; setTimeout(function () { $('sr-alert').textContent = title + (msg ? '. ' + msg : ''); }, 50); }
    setTimeout(dismiss, kind === 'error' ? 9000 : 4000);
  }
  function fail(title) {
    return function (err) {
      var msg = err && err.message ? err.message + (err.status ? ' (' + err.status + ')' : '') : String(err);
      if (err && err.status === 429) msg = 'Too many requests \u2014 wait a few seconds and retry.';
      toast('error', title || 'Request failed', msg);
    };
  }

  function isActive(status) { return status !== 'resolved' && status !== 'closed'; }
  function pad(n) { return String(n).padStart(2, '0'); }
  function fmtTime(iso) { var d = new Date(iso); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fmtDateTime(iso) {
    if (!iso) return '\u2014';
    var d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ', ' + fmtTime(iso);
  }
  function fmtDate(iso) { return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
  function rel(iso) {
    var s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    if (s < 172800) return 'yesterday';
    return fmtDate(iso);
  }
  function elapsed(from, to) {
    var m = Math.max(0, Math.floor(((to ? new Date(to) : new Date()) - new Date(from)) / 60000));
    if (m < 60) return m + 'm';
    if (m < 1440) return Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
    return Math.floor(m / 1440) + 'd ' + Math.floor((m % 1440) / 60) + 'h';
  }
  function ageText(inc) {
    if (inc.resolvedAt) return 'resolved in ' + elapsed(inc.createdAt, inc.resolvedAt);
    return 'open ' + elapsed(inc.createdAt);
  }
  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/);
    return ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0][1] || ''))).toUpperCase();
  }
  function badge(sev, lg) { return h('span', { class: 'badge badge--' + String(sev).toLowerCase() + (lg ? ' badge--lg' : ''), text: sev }); }
  function pill(status, lg) { return h('span', { class: 'pill pill--' + status + (lg ? ' pill--lg' : ''), text: status }); }
  function val(id) { return $(id).value.trim(); }
  function submitBtn(form) { return form.querySelector('button[type="submit"]'); }
  function busy(form, on) {
    [].forEach.call(form.querySelectorAll('button, input, textarea, select'), function (b) { b.disabled = on; });
    var sb = submitBtn(form);
    if (sb) sb.classList.toggle('is-loading', !!on);
    form.setAttribute('aria-busy', on ? 'true' : 'false');
  }
  function isTyping(el) {
    el = el || document.activeElement;
    if (!el) return false;
    var t = el.tagName;
    return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || el.isContentEditable;
  }
  function ctrlEnterSubmit(textarea, form) {
    textarea.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); }
    });
  }
  function author() { return (localStorage.getItem('ic.author') || '').trim(); }

  var refreshFn = null; // current page's poll function (paused while tab hidden)
  function stopRefresh() { if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; } refreshFn = null; }
  function startRefresh(fn, ms) {
    refreshFn = fn;
    refreshTimer = setInterval(function () { if (document.visibilityState === 'visible') fn(); }, ms);
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && refreshFn) refreshFn(); });

  // ---------- theme ----------
  function applyTheme(name) {
    if (THEMES.indexOf(name) < 0) name = THEMES[0];
    document.documentElement.setAttribute('data-theme', name);
    var next = THEMES[(THEMES.indexOf(name) + 1) % THEMES.length];
    var btn = $('theme-btn');
    btn.textContent = name === 'office' ? '\u2615 Office' : '\u25A3 Console';
    btn.setAttribute('aria-label', 'Theme: ' + name + '. Switch to ' + next);
    btn.title = 'Switch to ' + next + ' theme';
  }
  var storedTheme = null;
  try { storedTheme = localStorage.getItem('ic.theme'); } catch (e) { storedTheme = null; }
  applyTheme(storedTheme || 'office');
  $('theme-btn').addEventListener('click', function () {
    var cur = document.documentElement.getAttribute('data-theme');
    var next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
    try { localStorage.setItem('ic.theme', next); } catch (e) { /* private mode */ }
    applyTheme(next);
  });

  // ---------- mascot mood ----------
  var MOOD_TEXT = { calm: 'looks calm \u2014 no active incidents', worried: 'looks worried \u2014 incidents are active', panic: 'is panicking \u2014 a SEV1 is active' };
  function setMood(mood) {
    var m = $('mascot');
    if (!m || m.getAttribute('data-mood') === mood) return;
    m.setAttribute('data-mood', mood);
    m.setAttribute('aria-label', 'Pager the office plant ' + MOOD_TEXT[mood]);
  }
  function moodFrom(active, sev1Active) { return sev1Active > 0 ? 'panic' : (active > 0 ? 'worried' : 'calm'); }

  // ---------- modals: focus trap, Esc, restore focus ----------
  var openStack = [];
  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  function openDialog(backdrop, focusEl) {
    if (openStack.some(function (o) { return o.el === backdrop; })) return;
    openStack.push({ el: backdrop, ret: document.activeElement });
    backdrop.classList.remove('hidden');
    document.body.classList.add('is-modal-open');
    setTimeout(function () { (focusEl || backdrop.querySelector(FOCUSABLE)).focus(); }, 0);
  }
  function closeDialog(backdrop) {
    var i = -1;
    openStack.forEach(function (o, j) { if (o.el === backdrop) i = j; });
    if (i < 0) return;
    var entry = openStack.splice(i, 1)[0];
    backdrop.classList.add('hidden');
    if (!openStack.length) document.body.classList.remove('is-modal-open');
    if (entry.ret && entry.ret.focus && document.contains(entry.ret)) entry.ret.focus();
  }
  function topDialog() { return openStack.length ? openStack[openStack.length - 1].el : null; }
  [$('modal'), $('help-modal')].forEach(function (bd) {
    bd.addEventListener('click', function (e) { if (e.target === bd || e.target.closest('[data-close]')) closeDialog(bd); });
  });
  document.addEventListener('keydown', function (e) {
    var top = topDialog();
    if (!top) return;
    if (e.key === 'Escape') { e.preventDefault(); closeDialog(top); return; }
    if (e.key === 'Tab') {
      var items = [].filter.call(top.querySelectorAll(FOCUSABLE), function (x) { return x.offsetParent !== null; });
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (!top.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    }
  });

  // ---------- declare modal ----------
  var modal = $('modal');
  function openModal() {
    $('declare-form').reset();
    $('m-sev').value = 'SEV2';
    $('m-title').classList.remove('is-invalid'); $('m-title').removeAttribute('aria-invalid'); $('m-title-err').classList.add('hidden');
    if (!$('m-commander').value) $('m-commander').value = author();
    openDialog(modal, $('m-title'));
  }
  function closeModal() { closeDialog(modal); }
  $('declare-btn').addEventListener('click', openModal);
  $('help-btn').addEventListener('click', function () { openDialog($('help-modal')); });
  $('declare-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.currentTarget;
    var title = val('m-title');
    if (!title) { $('m-title').classList.add('is-invalid'); $('m-title').setAttribute('aria-invalid', 'true'); $('m-title-err').classList.remove('hidden'); $('m-title').focus(); return; }
    $('m-title').classList.remove('is-invalid'); $('m-title').removeAttribute('aria-invalid'); $('m-title-err').classList.add('hidden');
    var body = { title: title, severity: $('m-sev').value, service: val('m-service'), commander: val('m-commander'), description: val('m-desc') };
    busy(form, true);
    api('POST', '/incidents', body).then(function (inc) {
      busy(form, false);
      closeModal();
      toast('success', 'Incident declared \u2014 sticky note pinned', inc.title);
      location.hash = '#/incidents/' + encodeURIComponent(inc.id);
    }).catch(function (err) { busy(form, false); fail('Could not declare incident')(err); });
  });

  // ---------- keyboard shortcuts ----------
  var gPending = 0;
  document.addEventListener('keydown', function (e) {
    if (topDialog() || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    var k = e.key;
    if (gPending && Date.now() - gPending < 1200) {
      gPending = 0;
      if (k === 'd' || k === 'D') { e.preventDefault(); location.hash = '#/'; }
      return;
    }
    if (k === 'g' || k === 'G') { gPending = Date.now(); return; }
    if (k === 'n' || k === 'N') { e.preventDefault(); openModal(); }
    else if (k === '?') { e.preventDefault(); openDialog($('help-modal')); }
    else if (k === '/') {
      e.preventDefault();
      var s = $('search');
      if (s) s.focus();
      else { pendingSearchFocus = true; location.hash = '#/'; }
    }
  });
  var pendingSearchFocus = false;

  // ---------- router ----------
  function route() {
    stopRefresh();
    routeToken++;
    var hash = location.hash || '#/';
    var m = hash.match(/^#\/incidents\/([^/?#]+)/);
    window.scrollTo(0, 0);
    if (m) renderDetail(decodeURIComponent(m[1]), routeToken);
    else renderDashboard(routeToken);
  }
  window.addEventListener('hashchange', route);

  // ---------- dashboard ----------
  var filters = { status: '', severity: '', q: '' };

  function matchesQ(inc, q) {
    if (!q) return true;
    q = q.toLowerCase();
    return [inc.title, inc.service, inc.description, inc.commander].some(function (f) { return String(f || '').toLowerCase().indexOf(q) >= 0; });
  }

  function renderDashboard(token) {
    document.title = 'Incidents \u00b7 Incident Console';
    var statusSel = h('select', { class: 'select', 'aria-label': 'Filter by status', onchange: function () { filters.status = this.value; load(); } },
      h('option', { value: '', text: 'All statuses' }), ORDER.map(function (s) { return h('option', { value: s, text: s }); }));
    var sevSel = h('select', { class: 'select', 'aria-label': 'Filter by severity', onchange: function () { filters.severity = this.value; load(); } },
      h('option', { value: '', text: 'All severities' }), SEVS.map(function (s) { return h('option', { value: s, text: s }); }));
    statusSel.value = filters.status; sevSel.value = filters.severity;
    var qTimer = null;
    var search = h('input', { class: 'input', id: 'search', type: 'search', placeholder: 'Search title, service, commander\u2026  ( / )', 'aria-label': 'Search incidents', maxlength: '200',
      oninput: function () { var v = this.value; clearTimeout(qTimer); qTimer = setTimeout(function () { filters.q = v.trim(); load(); }, 250); },
      onkeydown: function (e) { if (e.key === 'Escape') { this.value = ''; filters.q = ''; load(); this.blur(); } } });
    search.value = filters.q;
    var count = h('span', { class: 'filter-bar__count', role: 'status', text: '' });
    var stats = h('div', { class: 'grid grid--stats' }, statTile('active', 'Active', '\u2026', 'not resolved / closed'), statTile('total', 'Total', '\u2026', 'all time'), statTile('sev1', 'SEV1 active', '\u2026', 'page everyone'), statTile('mttr', 'MTTR', '\u2026', 'mean time to resolve'));
    var list = h('div', { class: 'incident-list', 'aria-busy': 'true' }, [0, 1, 2].map(function () { return h('div', { class: 'skeleton skeleton--card', 'aria-hidden': 'true' }); }));
    var emptyTitle = h('div', { class: 'empty__title', text: 'All quiet on the office floor' });
    var emptyText = h('div', { class: 'empty__text', text: '' });
    var empty = h('div', { class: 'empty hidden' }, h('div', { class: 'empty__icon', 'aria-hidden': 'true', text: '\u2615' }), emptyTitle, emptyText,
      h('div', { class: 'row' },
        h('button', { class: 'btn btn--primary btn--sm', type: 'button', onclick: openModal, text: 'Declare incident' }),
        h('button', { class: 'btn btn--secondary btn--sm', type: 'button', onclick: clearFilters, text: 'Clear filters' })));

    function clearFilters() { filters.status = ''; filters.severity = ''; filters.q = ''; statusSel.value = ''; sevSel.value = ''; search.value = ''; load(); }

    fill(app,
      h('div', { class: 'page__head' }, h('div', null, h('h1', { class: 'page__title', text: 'Incidents' }), h('p', { class: 'page__subtitle', text: 'Live status across all services \u00b7 refreshes every 10s' }))),
      stats,
      h('div', { class: 'filter-bar', role: 'search' }, search, statusSel, sevSel,
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', text: 'Clear', onclick: clearFilters }),
        h('span', { class: 'filter-bar__spacer' }), count),
      list, empty);

    if (pendingSearchFocus) { pendingSearchFocus = false; search.focus(); }

    var errShown = false;
    function load() {
      var qs = [];
      if (filters.status) qs.push('status=' + encodeURIComponent(filters.status));
      if (filters.severity) qs.push('severity=' + encodeURIComponent(filters.severity));
      if (filters.q) qs.push('q=' + encodeURIComponent(filters.q));
      var p1 = api('GET', '/stats');
      var p2 = api('GET', '/incidents' + (qs.length ? '?' + qs.join('&') : ''));
      var p3 = qs.length ? api('GET', '/incidents?severity=SEV1') : p2;
      Promise.all([p1, p2, p3]).then(function (r) {
        if (token !== routeToken) return;
        errShown = false;
        var st = r[0], q = filters.q;
        // client-side q filter too: harmless with v2 server, keeps search working on a v1 server
        var items = (r[1] || []).filter(function (i) { return matchesQ(i, q); });
        var sev1 = (r[2] || []).filter(function (i) { return i.severity === 'SEV1' && isActive(i.status); }).length;
        var mttaMeta = st.mttaMinutes != null ? 'MTTA ' + st.mttaMinutes + ' min' : 'mean time to resolve';
        fill(stats,
          statTile('active', 'Active', st.active, 'not resolved / closed'),
          statTile('total', 'Total', st.total, 'all time'),
          statTile('sev1', 'SEV1 active', sev1, sev1 ? 'page everyone' : 'none right now'),
          statTile('mttr', 'MTTR', st.mttrMinutes == null ? '\u2014' : st.mttrMinutes, mttaMeta, st.mttrMinutes == null ? null : 'min'));
        setMood(moodFrom(st.active, sev1));
        list.setAttribute('aria-busy', 'false');
        fill(list, items.map(incidentCard));
        count.textContent = items.length + ' incident' + (items.length === 1 ? '' : 's');
        var filtered = !!(filters.status || filters.severity || filters.q);
        emptyTitle.textContent = filtered ? 'No sticky notes match' : 'All quiet on the office floor';
        emptyText.textContent = filtered ? 'Nothing matches these filters. Try clearing them.' : 'No incidents yet. Pager the plant is enjoying the sunshine. Declare one if something is on fire.';
        empty.classList.toggle('hidden', items.length > 0);
      }).catch(function (err) {
        if (token !== routeToken) return;
        list.setAttribute('aria-busy', 'false');
        if (!list.querySelector('.incident-card')) fill(list, h('div', { class: 'empty' }, h('div', { class: 'empty__title', text: 'Could not load incidents' }), h('div', { class: 'empty__text', text: err.message + ' \u2014 retrying automatically.' }), h('button', { class: 'btn btn--secondary btn--sm', type: 'button', onclick: load, text: 'Retry now' })));
        if (!errShown) { errShown = true; fail('Could not load incidents')(err); }
      });
    }
    load();
    startRefresh(load, DASH_REFRESH_MS);
  }

  function statTile(kind, label, value, meta, unit) {
    var hot = kind === 'sev1' && typeof value === 'number' && value > 0;
    return h('div', { class: 'stat stat--' + kind + (hot ? ' is-hot' : '') },
      h('div', { class: 'stat__label' }, hot ? h('span', { class: 'pulse-dot', 'aria-hidden': 'true' }) : null, label),
      h('div', { class: 'stat__value' }, String(value), unit ? h('span', { class: 'stat__unit', text: unit }) : null),
      h('div', { class: 'stat__meta', text: meta }));
  }

  function incidentCard(inc) {
    var sev = String(inc.severity).toLowerCase();
    var active = isActive(inc.status);
    var critical = inc.severity === 'SEV1' && active;
    var n = (inc.responders || []).length;
    var meta = [];
    if (inc.service) meta.push(h('span', null, '\u2699 ' + inc.service));
    if (inc.commander) meta.push(h('span', null, '\u2605 ' + inc.commander));
    if (n) meta.push(h('span', null, '\uD83D\uDC65 ' + n + ' responder' + (n === 1 ? '' : 's')));
    var unacked = active && inc.acknowledgedAt === null;
    return h('a', { class: 'incident-card incident-card--' + sev + (critical ? ' is-critical' : '') + (active ? '' : ' is-muted'), href: '#/incidents/' + encodeURIComponent(inc.id),
      'aria-label': inc.severity + ', ' + inc.status + ': ' + inc.title + ', ' + ageText(inc) + (unacked ? ', not acknowledged' : '') },
      h('span', { class: 'incident-card__rail' }),
      h('div', { class: 'incident-card__main' },
        h('div', { class: 'incident-card__top' }, critical ? h('span', { class: 'pulse-dot', 'aria-hidden': 'true' }) : null, badge(inc.severity), pill(inc.status)),
        h('div', { class: 'incident-card__title', text: inc.title }),
        meta.length ? h('div', { class: 'incident-card__meta' }, meta) : null),
      h('div', { class: 'incident-card__side' },
        h('span', { class: 'incident-card__age', text: ageText(inc) }),
        unacked ? h('span', { class: 'incident-card__ack', text: 'Not acked' }) : null,
        h('span', { class: 'incident-card__time', title: new Date(inc.createdAt).toLocaleString(), text: 'opened ' + rel(inc.createdAt) })));
  }

  // ---------- clipboard ----------
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = h('textarea', { class: 'sr-only', 'aria-hidden': 'true' });
      ta.value = text; document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      if (ok) resolve(); else reject(new Error('Clipboard blocked by the browser'));
    });
  }

  // ---------- detail ----------
  function renderDetail(id, token) {
    var enc = encodeURIComponent(id);
    var state = { inc: null, pmLoadedFor: null, events: [], actions: [], pendingStatus: null };

    var head = h('div', { class: 'detail-head' }, h('div', { class: 'skeleton', 'aria-hidden': 'true' }), h('div', { class: 'skeleton', 'aria-hidden': 'true' }));
    var liveNote = h('span', { class: 'live-note', 'aria-live': 'off', text: 'Auto-refresh every 15s' });
    var tlCount = h('span', { class: 'card__count', text: '0' });
    var timeline = h('ul', { class: 'timeline', 'aria-label': 'Timeline events' });
    var details = h('div', { class: 'card__body' });
    var rCount = h('span', { class: 'card__count', text: '0' });
    var people = h('div');
    var aCount = h('span', { class: 'card__count', text: '0/0' });
    var actions = h('ul', { class: 'action-list' });
    var pmSaved = h('span', { class: 'postmortem__saved hidden', text: '\u2713 Saved' });
    var pmLock = h('div', { class: 'lock-note', text: '\uD83D\uDD12 Postmortem unlocks once the incident is resolved.' });

    // composer
    var cMsg = h('textarea', { class: 'textarea', rows: '2', maxlength: '5000', placeholder: 'Post an update to the timeline\u2026 (Ctrl+Enter to post)', 'aria-label': 'Update message' });
    var cAuthor = h('input', { class: 'input', placeholder: 'Your name', 'aria-label': 'Your name', maxlength: '100' });
    cAuthor.value = author();
    cAuthor.addEventListener('change', function () { var a = cAuthor.value.trim(); if (a) localStorage.setItem('ic.author', a); });
    var composer = h('form', { class: 'composer', onsubmit: function (e) {
      e.preventDefault();
      var msg = cMsg.value.trim();
      if (!msg) { cMsg.classList.add('is-invalid'); cMsg.focus(); toast('error', 'Message required', 'Write an update before posting'); return; }
      cMsg.classList.remove('is-invalid');
      var body = { message: msg };
      var a = cAuthor.value.trim();
      if (a) { body.author = a; localStorage.setItem('ic.author', a); }
      mutate(composer, api('POST', '/incidents/' + enc + '/timeline', body), function () { cMsg.value = ''; toast('success', 'Update posted', ''); });
    } }, cMsg, h('div', { class: 'composer__row' }, cAuthor, h('button', { class: 'btn btn--primary btn--sm', type: 'submit', text: 'Post update' })));
    ctrlEnterSubmit(cMsg, composer);

    // responders
    var rName = h('input', { class: 'input', placeholder: 'Name', 'aria-label': 'Responder name', maxlength: '100' });
    var rRole = h('input', { class: 'input', placeholder: 'Role', 'aria-label': 'Responder role', maxlength: '100' });
    var rForm = h('form', { class: 'inline-form', onsubmit: function (e) {
      e.preventDefault();
      var name = rName.value.trim();
      if (!name) { rName.classList.add('is-invalid'); rName.focus(); toast('error', 'Name required', 'Enter the responder name'); return; }
      rName.classList.remove('is-invalid');
      var body = { name: name };
      if (rRole.value.trim()) body.role = rRole.value.trim();
      mutate(rForm, api('POST', '/incidents/' + enc + '/responders', body), function () { rName.value = ''; rRole.value = ''; toast('success', 'Responder added', name); });
    } }, rName, rRole, h('button', { class: 'btn btn--secondary btn--sm', type: 'submit', text: 'Add' }));

    // actions
    var aTitle = h('input', { class: 'input', placeholder: 'New action item', 'aria-label': 'Action item title', maxlength: '200' });
    var aOwner = h('input', { class: 'input', placeholder: 'Owner', 'aria-label': 'Owner', maxlength: '100' });
    var aDue = h('input', { class: 'input', type: 'date', 'aria-label': 'Due date' });
    var aForm = h('form', { class: 'action-form', onsubmit: function (e) {
      e.preventDefault();
      var title = aTitle.value.trim();
      if (!title) { aTitle.classList.add('is-invalid'); aTitle.focus(); toast('error', 'Title required', 'Describe the action item'); return; }
      aTitle.classList.remove('is-invalid');
      var body = { title: title };
      if (aOwner.value.trim()) body.owner = aOwner.value.trim();
      if (aDue.value) body.dueDate = aDue.value;
      mutate(aForm, api('POST', '/incidents/' + enc + '/actions', body), function () { aTitle.value = ''; aOwner.value = ''; aDue.value = ''; });
    } }, aTitle, aOwner, aDue, h('button', { class: 'btn btn--secondary btn--sm', type: 'submit', text: 'Add' }));
    actions.addEventListener('change', function (e) {
      var cb = e.target;
      if (!cb.matches('.checkbox')) return;
      var aid = cb.getAttribute('data-id');
      cb.disabled = true;
      api('PATCH', '/actions/' + encodeURIComponent(aid), { status: cb.checked ? 'done' : 'open' })
        .then(refreshAll, function (err) { cb.checked = !cb.checked; fail('Could not update action')(err); })
        .catch(fail('Could not refresh'))
        .then(function () { cb.disabled = false; });
    });

    // postmortem
    var PM_FIELDS = [['summary', 'Summary', true], ['impact', 'Impact'], ['rootCause', 'Root cause'], ['resolution', 'Resolution'], ['lessons', 'Lessons learned']];
    var pmInputs = {};
    var pmForm = h('form', { class: 'stack stack--sm', onsubmit: function (e) {
      e.preventDefault();
      if (!state.inc || isActive(state.inc.status)) { toast('error', 'Postmortem locked', 'Resolve the incident first'); return; }
      var body = {};
      PM_FIELDS.forEach(function (f) { body[f[0]] = pmInputs[f[0]].value.trim(); });
      if (!body.summary) { pmInputs.summary.classList.add('is-invalid'); pmInputs.summary.focus(); toast('error', 'Summary required', 'Postmortem needs a summary'); return; }
      pmInputs.summary.classList.remove('is-invalid');
      mutate(pmForm, api('PUT', '/incidents/' + enc + '/postmortem', body), function () {
        pmSaved.classList.remove('hidden');
        toast('success', 'Postmortem saved', 'Filed in the big binder.');
      });
    } },
      PM_FIELDS.map(function (f) {
        var ta = h('textarea', { class: 'textarea', rows: '2', id: 'pm-' + f[0], maxlength: '10000' });
        pmInputs[f[0]] = ta;
        return h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'pm-' + f[0] }, f[1], f[2] ? h('span', { class: 'req', 'aria-hidden': 'true', text: '*' }) : null), ta);
      }),
      h('button', { class: 'btn btn--primary btn--block', type: 'submit', text: 'Save postmortem' }));
    var pmCard = h('div', { class: 'card postmortem is-locked' },
      h('div', { class: 'card__head' }, h('h2', { class: 'card__title', text: 'Postmortem' }), pmSaved),
      h('div', { class: 'card__body' }, pmLock, pmForm));

    fill(app,
      h('a', { class: 'back-link', href: '#/', text: '\u2190 All incidents' }),
      head,
      h('div', { class: 'grid grid--detail' },
        h('div', { class: 'card' },
          h('div', { class: 'card__head' }, h('h2', { class: 'card__title' }, 'Timeline ', tlCount), liveNote),
          composer, timeline),
        h('div', { class: 'stack' },
          h('div', { class: 'card' }, h('div', { class: 'card__head' }, h('h2', { class: 'card__title', text: 'Details' })), details),
          h('div', { class: 'card' }, h('div', { class: 'card__head' }, h('h2', { class: 'card__title' }, 'People ', rCount)), h('div', { class: 'card__body' }, people, rForm)),
          h('div', { class: 'card' }, h('div', { class: 'card__head' }, h('h2', { class: 'card__title' }, 'Action items ', aCount)), h('div', { class: 'card__body card__body--flush' }, actions, aForm)),
          pmCard)));

    function mutate(form, promise, onOk) {
      busy(form, true);
      return promise.then(function (r) { if (onOk) onOk(r); return refreshAll(); })
        .catch(fail())
        .then(function () { busy(form, false); applyLocks(); });
    }

    function applyLocks() {
      var inc = state.inc;
      if (!inc) return;
      var closed = inc.status === 'closed';
      [composer, rForm, aForm].forEach(function (f) { if (f.getAttribute('aria-busy') !== 'true') busy(f, closed); });
      var unlocked = !isActive(inc.status);
      pmCard.classList.toggle('is-locked', !unlocked);
      pmLock.classList.toggle('hidden', unlocked);
      [].forEach.call(pmForm.elements, function (el) { el.disabled = !unlocked; });
    }

    // inline status-change note (replaces window.prompt)
    function statusNotePanel(inc) {
      var to = state.pendingStatus;
      var note = h('textarea', { class: 'textarea', rows: '2', maxlength: '5000', id: 'status-note', placeholder: 'What changed? e.g. "Rolled back deploy 4812, error rate dropping"' });
      var confirm = h('button', { class: 'btn btn--sm ' + STATUS_BTN[to][1], type: 'submit', text: 'Confirm: move to ' + to });
      var form = h('form', { class: 'status-note', 'aria-label': 'Status change note', onsubmit: function (e) {
        e.preventDefault();
        var body = { status: to };
        if (note.value.trim()) body.note = note.value.trim();
        var a = cAuthor.value.trim() || author();
        if (a) body.author = a;
        busy(form, true);
        api('POST', '/incidents/' + enc + '/status', body).then(function () {
          state.pendingStatus = null;
          toast('success', 'Status updated', 'Incident moved to ' + to.toUpperCase());
          return refreshAll();
        }).catch(function (err) {
          busy(form, false);
          fail('Could not change status')(err);
          if (err.status === 409) { state.pendingStatus = null; refreshAll().catch(fail('Could not refresh')); }
        });
      } },
        h('label', { class: 'status-note__title', for: 'status-note' }, 'Move ', pill(inc.status), ' \u2192 ', pill(to), ' \u2014 note for the timeline (optional)'),
        note,
        h('div', { class: 'status-note__row' },
          h('span', { class: 'status-note__hint', text: 'Ctrl+Enter to confirm \u00b7 Esc to cancel' }),
          h('button', { class: 'btn btn--ghost btn--sm', type: 'button', text: 'Cancel', onclick: cancelStatus }),
          confirm));
      ctrlEnterSubmit(note, form);
      note.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); cancelStatus(); } });
      setTimeout(function () { note.focus(); }, 0);
      return form;
    }
    function cancelStatus() { state.pendingStatus = null; if (state.inc) renderHead(state.inc); }

    function acknowledge(btn) {
      var a = cAuthor.value.trim() || author();
      btn.disabled = true; btn.classList.add('is-loading');
      api('POST', '/incidents/' + enc + '/acknowledge', a ? { author: a } : {}).then(function () {
        toast('success', 'Acknowledged', 'Everyone knows someone is on it.');
        return refreshAll();
      }).catch(function (err) {
        btn.disabled = false; btn.classList.remove('is-loading');
        if (err.status === 404 && state.inc) { toast('info', 'Acknowledge not available yet', 'The server does not support acknowledge yet. Post an update instead.'); return; }
        fail('Could not acknowledge')(err);
        if (err.status === 409) refreshAll().catch(fail('Could not refresh'));
      });
    }

    function localSummary(inc) {
      var lines = ['[' + inc.severity + '] ' + inc.title, 'Status: ' + inc.status + ' \u00b7 ' + ageText(inc)];
      if (inc.service) lines.push('Service: ' + inc.service);
      lines.push('Commander: ' + (inc.commander || 'unassigned'));
      var rs = (inc.responders || []).map(function (r) { return r.name + (r.role ? ' (' + r.role + ')' : ''); });
      if (rs.length) lines.push('Responders: ' + rs.join(', '));
      var ups = state.events.filter(function (e) { return e.type === 'update' || e.type === 'status_change'; }).slice(-3);
      if (ups.length) { lines.push('Latest updates:'); ups.forEach(function (e) { lines.push('- ' + fmtTime(e.createdAt) + ' ' + e.message); }); }
      var open = state.actions.filter(function (x) { return x.status !== 'done'; });
      if (open.length) { lines.push('Open actions:'); open.forEach(function (x) { lines.push('- ' + x.title + (x.owner ? ' (@' + x.owner + ')' : '')); }); }
      return lines.join('\n');
    }
    function copySummary(btn) {
      btn.disabled = true; btn.classList.add('is-loading');
      api('GET', '/incidents/' + enc + '/summary').then(function (r) { return r && r.text; }, function (err) {
        if (err.status === 404 && state.inc) return localSummary(state.inc);
        throw err;
      }).then(function (text) { return copyText(text || localSummary(state.inc)); })
        .then(function () { toast('success', 'Stakeholder update copied', 'Paste it into chat or email.'); }, fail('Could not copy update'))
        .then(function () { btn.disabled = false; btn.classList.remove('is-loading'); });
    }

    function renderHead(inc) {
      var idx = ORDER.indexOf(inc.status);
      head.className = 'detail-head detail-head--' + String(inc.severity).toLowerCase();
      var stepper = h('ol', { class: 'stepper', 'aria-label': 'Lifecycle: currently ' + inc.status }, ORDER.map(function (s, i) {
        return h('li', { class: 'stepper__step stepper__step--' + s + (i < idx ? ' is-done' : '') + (i === idx ? ' is-current' : ''), 'aria-current': i === idx ? 'step' : null },
          h('span', { class: 'stepper__dot', 'aria-hidden': 'true', text: i < idx ? '\u2713' : String(i + 1) }), h('span', { class: 'stepper__label', text: s }));
      }));
      var buttons = [];
      if (inc.status !== 'closed') {
        ORDER.forEach(function (s) {
          if (s === inc.status) return;
          if (s === 'closed' && inc.status !== 'resolved') return;
          buttons.push(h('button', { class: 'btn btn--sm ' + STATUS_BTN[s][1], type: 'button', text: STATUS_BTN[s][0], 'aria-pressed': state.pendingStatus === s ? 'true' : 'false',
            onclick: function () { state.pendingStatus = s; renderHead(inc); } }));
        });
      }
      var actionsRow = buttons.length ? h('div', { class: 'status-actions', role: 'group', 'aria-label': 'Change status' }, h('span', { class: 'status-actions__label', text: 'Move to' }), buttons) : null;
      var ackBanner = (isActive(inc.status) && inc.acknowledgedAt === null)
        ? h('div', { class: 'ack-banner', role: 'status' }, h('span', { text: '\uD83D\uDCDF Nobody has acknowledged this yet.' }),
          h('button', { class: 'btn btn--danger btn--sm', type: 'button', text: 'Acknowledge \u2014 I\u2019m on it', onclick: function () { acknowledge(this); } }))
        : null;
      fill(head,
        h('div', { class: 'detail-head__top' }, badge(inc.severity, true), pill(inc.status, true),
          h('span', { class: 'detail-head__age', text: ageText(inc) }),
          h('span', { class: 'detail-head__id', text: '#' + String(inc.id).slice(0, 8) + ' \u00b7 opened ' + fmtDateTime(inc.createdAt) })),
        h('h1', { class: 'detail-head__title', text: inc.title }),
        inc.description ? h('p', { class: 'detail-head__desc', text: inc.description }) : null,
        ackBanner,
        h('div', { class: 'detail-head__tools' },
          h('button', { class: 'btn btn--secondary btn--sm', type: 'button', text: '\uD83D\uDCCB Copy stakeholder update', onclick: function () { copySummary(this); } })),
        h('div', { class: 'detail-head__lifecycle' }, stepper, actionsRow, state.pendingStatus && inc.status !== 'closed' ? statusNotePanel(inc) : null));
    }

    function renderDetails(inc) {
      fill(details, h('dl', { class: 'kv' },
        h('dt', { text: 'Service' }), h('dd', { class: inc.service ? 'mono' : 'faint', text: inc.service || '\u2014' }),
        h('dt', { text: 'Severity' }), h('dd', null, badge(inc.severity)),
        h('dt', { text: 'Status' }), h('dd', null, pill(inc.status)),
        h('dt', { text: 'Created' }), h('dd', { text: fmtDateTime(inc.createdAt) }),
        inc.acknowledgedAt !== undefined ? [h('dt', { text: 'Acknowledged' }), h('dd', { class: inc.acknowledgedAt ? '' : 'faint', text: inc.acknowledgedAt ? fmtDateTime(inc.acknowledgedAt) + ' (' + elapsed(inc.createdAt, inc.acknowledgedAt) + ')' : 'not yet' })] : null,
        h('dt', { text: 'Resolved' }), h('dd', { class: inc.resolvedAt ? '' : 'faint', text: fmtDateTime(inc.resolvedAt) }),
        h('dt', { text: 'Duration' }), h('dd', { class: 'mono', text: elapsed(inc.createdAt, inc.resolvedAt) + (inc.resolvedAt ? '' : ' and counting') })));
    }

    function renderPeople(inc) {
      var rs = inc.responders || [];
      rCount.textContent = String(rs.length);
      fill(people,
        inc.commander
          ? h('div', { class: 'commander' }, h('span', { class: 'avatar avatar--lg', 'aria-hidden': 'true', text: initials(inc.commander) }),
            h('div', null, h('div', { class: 'commander__role', text: 'Incident commander' }), h('div', { class: 'commander__name', text: inc.commander })))
          : h('div', { class: 'muted', text: 'No commander assigned \u2014 someone grab the clipboard.' }),
        rs.length
          ? h('div', { class: 'chip-list mt-3' }, rs.map(function (r) {
            return h('span', { class: 'chip' }, h('span', { class: 'avatar', 'aria-hidden': 'true', text: initials(r.name) }), h('span', { class: 'chip__name', text: r.name }), r.role ? h('span', { class: 'chip__role', text: r.role }) : null);
          }))
          : h('div', { class: 'faint mt-3', text: 'No responders yet' }));
    }

    function renderTimeline(events) {
      tlCount.textContent = String(events.length);
      if (!events.length) { fill(timeline, h('li', { class: 'empty empty--sm' }, h('div', { class: 'empty__text', text: 'No events yet \u2014 the notepad is blank.' }))); return; }
      fill(timeline, events.map(function (ev) {
        var showAuthor = ev.author && ev.author !== 'system';
        return h('li', { class: 'tl-item tl-item--' + ev.type },
          h('div', { class: 'tl-item__icon', 'aria-hidden': 'true', text: ICON[ev.type] || '\u2022' }),
          h('div', { class: 'tl-item__body' },
            h('div', { class: 'tl-item__head' },
              h('span', { class: 'tl-item__type', text: String(ev.type).replace('_', ' ') }),
              showAuthor ? h('span', { class: 'tl-item__author', text: ev.author }) : null,
              h('time', { class: 'tl-item__time', datetime: ev.createdAt, title: new Date(ev.createdAt).toLocaleString(), text: fmtTime(ev.createdAt) })),
            h('div', { class: 'tl-item__msg', text: ev.message })));
      }));
    }

    function renderActions(items) {
      var done = items.filter(function (a) { return a.status === 'done'; }).length;
      aCount.textContent = done + '/' + items.length;
      if (!items.length) { fill(actions, h('li', { class: 'empty empty--sm' }, h('div', { class: 'empty__text', text: 'No action items yet' }))); return; }
      var today = new Date(); today.setHours(0, 0, 0, 0);
      fill(actions, items.map(function (a) {
        var isDone = a.status === 'done';
        var meta = [];
        meta.push(h('span', { text: a.owner ? '@' + a.owner : 'unassigned' }));
        if (a.dueDate) {
          var dp = String(a.dueDate).split('-');
          var due = new Date(parseInt(dp[0], 10), parseInt(dp[1], 10) - 1, parseInt(dp[2], 10));
          var overdue = !isDone && due < today;
          meta.push(h('span', { class: overdue ? 'is-overdue' : null, text: (overdue ? 'OVERDUE ' : 'due ') + fmtDate(due) }));
        }
        if (isDone) meta.push(h('span', { text: 'done' }));
        var cb = h('input', { type: 'checkbox', class: 'checkbox', 'data-id': a.id, 'aria-label': 'Mark done: ' + a.title });
        cb.checked = isDone;
        return h('li', { class: 'action-item' + (isDone ? ' is-done' : '') }, cb,
          h('div', { class: 'action-item__body' }, h('div', { class: 'action-item__title', text: a.title }), h('div', { class: 'action-item__meta' }, meta)));
      }));
    }

    function loadPostmortem() {
      return api('GET', '/incidents/' + enc + '/postmortem').then(function (pm) {
        PM_FIELDS.forEach(function (f) { pmInputs[f[0]].value = (pm && pm[f[0]]) || ''; });
        pmSaved.classList.remove('hidden');
      }, function (err) {
        if (err.status === 404) { PM_FIELDS.forEach(function (f) { pmInputs[f[0]].value = ''; }); pmSaved.classList.add('hidden'); return; }
        fail('Could not load postmortem')(err);
      });
    }

    function refreshAll() {
      return Promise.all([
        api('GET', '/incidents/' + enc),
        api('GET', '/incidents/' + enc + '/timeline'),
        api('GET', '/incidents/' + enc + '/actions')
      ]).then(function (r) {
        if (token !== routeToken) return;
        var inc = r[0];
        var prev = state.inc;
        state.inc = inc; state.events = r[1] || []; state.actions = r[2] || [];
        if (inc.status === 'closed') state.pendingStatus = null;
        document.title = (isActive(inc.status) ? '\u25CF ' : '') + inc.severity + ' ' + inc.title + ' \u00b7 Incident Console';
        setMood(isActive(inc.status) ? (inc.severity === 'SEV1' ? 'panic' : 'worried') : 'calm');
        renderHead(inc); renderDetails(inc); renderPeople(inc);
        renderTimeline(state.events); renderActions(state.actions);
        applyLocks();
        if (state.pmLoadedFor === null || (prev && prev.status !== inc.status && !isActive(inc.status))) { state.pmLoadedFor = inc.id; return loadPostmortem(); }
      });
    }

    // auto-refresh every 15s; paused while the user is typing or a status note is open
    var refreshFailed = false;
    startRefresh(function () {
      var typing = isTyping() && app.contains(document.activeElement);
      if (typing || state.pendingStatus || topDialog()) { liveNote.textContent = 'Auto-refresh paused while you type'; return; }
      liveNote.textContent = 'Auto-refresh every 15s \u00b7 updated ' + fmtTime(new Date().toISOString());
      refreshAll().then(function () { refreshFailed = false; }, function (err) {
        if (!refreshFailed) { refreshFailed = true; fail('Auto-refresh failed')(err); }
      });
    }, DETAIL_REFRESH_MS);

    refreshAll().catch(function (err) {
      if (token !== routeToken) return;
      if (err.status === 404) {
        stopRefresh();
        fill(app, h('a', { class: 'back-link', href: '#/', text: '\u2190 All incidents' }),
          h('div', { class: 'empty' }, h('div', { class: 'empty__icon', 'aria-hidden': 'true', text: '?' }), h('div', { class: 'empty__title', text: 'Incident not found' }), h('div', { class: 'empty__text', text: 'This sticky note fell behind the desk \u2014 the link may be wrong or the incident was removed.' }), h('a', { class: 'btn btn--primary btn--sm', href: '#/', text: 'Back to dashboard' })));
        return;
      }
      fill(head, h('div', { class: 'empty empty--sm' }, h('div', { class: 'empty__title', text: 'Could not load incident' }), h('div', { class: 'empty__text', text: err.message }), h('button', { class: 'btn btn--secondary btn--sm', type: 'button', text: 'Retry', onclick: function () { refreshAll().catch(fail('Still failing')); } })));
      fail('Could not load incident')(err);
    });
  }

  route();
})();
