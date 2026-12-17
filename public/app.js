/* Incident Console — vanilla SPA. All user text is set via textContent (never innerHTML). */
(function () {
  'use strict';

  var ORDER = ['investigating', 'identified', 'monitoring', 'resolved', 'closed'];
  var SEVS = ['SEV1', 'SEV2', 'SEV3', 'SEV4'];
  var ICON = { created: '\u2605', status_change: '\u21C4', update: '\u270E', responder: '+', action: '\u2610', postmortem: '\uD83D\uDCDD' };
  var STATUS_BTN = {
    investigating: ['Investigating', 'btn--secondary'],
    identified: ['Identified', 'btn--secondary'],
    monitoring: ['Monitoring', 'btn--secondary'],
    resolved: ['\u2713 Resolve', 'btn--primary'],
    closed: ['Close', 'btn--danger']
  };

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
    });
  }

  function toast(kind, title, msg) {
    var el = h('div', { class: 'toast toast--' + kind, role: kind === 'error' ? 'alert' : 'status' },
      h('span', { class: 'toast__icon', text: kind === 'error' ? '!' : (kind === 'info' ? 'i' : '\u2713') }),
      h('div', null, h('div', { class: 'toast__title', text: title }), msg ? h('div', { class: 'toast__msg', text: msg }) : null));
    $('toasts').appendChild(el);
    setTimeout(function () { el.classList.add('is-leaving'); setTimeout(function () { el.remove(); }, 220); }, 3600);
  }
  function fail(title) {
    return function (err) { toast('error', title || 'Request failed', err && err.message ? err.message + (err.status ? ' (' + err.status + ')' : '') : String(err)); };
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
  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/);
    return ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0][1] || ''))).toUpperCase();
  }
  function badge(sev, lg) { return h('span', { class: 'badge badge--' + String(sev).toLowerCase() + (lg ? ' badge--lg' : ''), text: sev }); }
  function pill(status, lg) { return h('span', { class: 'pill pill--' + status + (lg ? ' pill--lg' : ''), text: status }); }
  function val(id) { return $(id).value.trim(); }
  function busy(form, on) { [].forEach.call(form.querySelectorAll('button, input, textarea, select'), function (b) { b.disabled = on; }); }

  function stopRefresh() { if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; } }

  // ---------- modal ----------
  var modal = $('modal');
  function openModal() {
    $('declare-form').reset();
    $('m-sev').value = 'SEV2';
    $('m-title').classList.remove('is-invalid'); $('m-title-err').classList.add('hidden');
    modal.classList.remove('hidden');
    setTimeout(function () { $('m-title').focus(); }, 0);
  }
  function closeModal() { modal.classList.add('hidden'); }
  $('declare-btn').addEventListener('click', openModal);
  modal.addEventListener('click', function (e) { if (e.target === modal || e.target.closest('[data-close]')) closeModal(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal(); });
  $('declare-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.currentTarget;
    var title = val('m-title');
    if (!title) { $('m-title').classList.add('is-invalid'); $('m-title-err').classList.remove('hidden'); $('m-title').focus(); return; }
    $('m-title').classList.remove('is-invalid'); $('m-title-err').classList.add('hidden');
    var body = { title: title, severity: $('m-sev').value, service: val('m-service'), commander: val('m-commander'), description: val('m-desc') };
    busy(form, true);
    api('POST', '/incidents', body).then(function (inc) {
      closeModal();
      toast('success', 'Incident declared', inc.title);
      location.hash = '#/incidents/' + encodeURIComponent(inc.id);
    }).catch(fail('Could not declare incident')).then(function () { busy(form, false); });
  });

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
  var filters = { status: '', severity: '' };

  function renderDashboard(token) {
    document.title = 'Incidents \u00b7 Incident Console';
    var statusSel = h('select', { class: 'select', 'aria-label': 'Filter by status', onchange: function () { filters.status = this.value; load(); } },
      h('option', { value: '', text: 'All statuses' }), ORDER.map(function (s) { return h('option', { value: s, text: s }); }));
    var sevSel = h('select', { class: 'select', 'aria-label': 'Filter by severity', onchange: function () { filters.severity = this.value; load(); } },
      h('option', { value: '', text: 'All severities' }), SEVS.map(function (s) { return h('option', { value: s, text: s }); }));
    statusSel.value = filters.status; sevSel.value = filters.severity;
    var count = h('span', { class: 'filter-bar__count', text: '' });
    var stats = h('div', { class: 'grid grid--stats' }, statTile('active', 'Active', '\u2026', 'not resolved / closed'), statTile('total', 'Total', '\u2026', 'all time'), statTile('sev1', 'SEV1 active', '\u2026', 'page everyone'), statTile('mttr', 'MTTR', '\u2026', 'mean time to resolve'));
    var list = h('div', { class: 'incident-list' });
    var empty = h('div', { class: 'empty hidden' }, h('div', { class: 'empty__icon', text: '\u2713' }), h('div', { class: 'empty__title', text: 'All quiet' }),
      h('div', { class: 'empty__text', text: 'No incidents match these filters. Systems nominal.' }),
      h('button', { class: 'btn btn--primary btn--sm', type: 'button', onclick: openModal, text: 'Declare incident' }));

    fill(app,
      h('div', { class: 'page__head' }, h('div', null, h('h1', { class: 'page__title', text: 'Incidents' }), h('p', { class: 'page__subtitle', text: 'Live operational status across all services' }))),
      stats,
      h('div', { class: 'filter-bar' }, h('span', { class: 'filter-bar__label', text: 'Filter' }), statusSel, sevSel,
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', text: 'Clear', onclick: function () { filters.status = ''; filters.severity = ''; statusSel.value = ''; sevSel.value = ''; load(); } }),
        h('span', { class: 'filter-bar__spacer' }), count),
      list, empty);

    var errShown = false;
    function load() {
      var qs = [];
      if (filters.status) qs.push('status=' + encodeURIComponent(filters.status));
      if (filters.severity) qs.push('severity=' + encodeURIComponent(filters.severity));
      var p1 = api('GET', '/stats');
      var p2 = api('GET', '/incidents' + (qs.length ? '?' + qs.join('&') : ''));
      // SEV1 active needs the unfiltered list unless filters already narrow to SEV1-only (keep simple: separate call when filtered)
      var p3 = qs.length ? api('GET', '/incidents?severity=SEV1') : p2;
      Promise.all([p1, p2, p3]).then(function (r) {
        if (token !== routeToken) return;
        errShown = false;
        var st = r[0], items = r[1] || [], sev1 = (r[2] || []).filter(function (i) { return i.severity === 'SEV1' && isActive(i.status); }).length;
        fill(stats,
          statTile('active', 'Active', st.active, 'not resolved / closed'),
          statTile('total', 'Total', st.total, 'all time'),
          statTile('sev1', 'SEV1 active', sev1, 'page everyone'),
          statTile('mttr', 'MTTR', st.mttrMinutes == null ? '\u2014' : st.mttrMinutes, 'mean time to resolve', st.mttrMinutes == null ? null : 'min'));
        fill(list, items.map(incidentCard));
        count.textContent = items.length + ' incident' + (items.length === 1 ? '' : 's');
        empty.classList.toggle('hidden', items.length > 0);
      }).catch(function (err) {
        if (token !== routeToken) return;
        if (!errShown) { errShown = true; fail('Could not load incidents')(err); }
      });
    }
    load();
    refreshTimer = setInterval(load, 10000);
  }

  function statTile(kind, label, value, meta, unit) {
    var hot = kind === 'sev1' && typeof value === 'number' && value > 0;
    return h('div', { class: 'stat stat--' + kind + (hot ? ' is-hot' : '') },
      h('div', { class: 'stat__label' }, hot ? h('span', { class: 'pulse-dot' }) : null, label),
      h('div', { class: 'stat__value' }, String(value), unit ? h('span', { class: 'stat__unit', text: unit }) : null),
      h('div', { class: 'stat__meta', text: meta }));
  }

  function incidentCard(inc) {
    var sev = String(inc.severity).toLowerCase();
    var critical = inc.severity === 'SEV1' && isActive(inc.status);
    var n = (inc.responders || []).length;
    var meta = [];
    if (inc.service) meta.push(h('span', null, '\u2699 ' + inc.service));
    if (inc.commander) meta.push(h('span', null, '\u2605 ' + inc.commander));
    if (n) meta.push(h('span', null, '\uD83D\uDC65 ' + n + ' responder' + (n === 1 ? '' : 's')));
    return h('a', { class: 'incident-card incident-card--' + sev + (critical ? ' is-critical' : '') + (isActive(inc.status) ? '' : ' is-muted'), href: '#/incidents/' + encodeURIComponent(inc.id) },
      h('span', { class: 'incident-card__rail' }),
      h('div', { class: 'incident-card__main' },
        h('div', { class: 'incident-card__top' }, critical ? h('span', { class: 'pulse-dot' }) : null, badge(inc.severity), pill(inc.status)),
        h('div', { class: 'incident-card__title', text: inc.title }),
        meta.length ? h('div', { class: 'incident-card__meta' }, meta) : null),
      h('div', { class: 'incident-card__side' }, h('span', { class: 'incident-card__time', title: new Date(inc.createdAt).toLocaleString(), text: rel(inc.createdAt) })));
  }

  // ---------- detail ----------
  function renderDetail(id, token) {
    var enc = encodeURIComponent(id);
    var state = { inc: null, pmLoadedFor: null };

    var head = h('div', { class: 'detail-head' });
    var tlCount = h('span', { class: 'card__count', text: '0' });
    var timeline = h('ul', { class: 'timeline' });
    var details = h('div', { class: 'card__body' });
    var rCount = h('span', { class: 'card__count', text: '0' });
    var people = h('div');
    var aCount = h('span', { class: 'card__count', text: '0/0' });
    var actions = h('ul', { class: 'action-list' });
    var pmSaved = h('span', { class: 'postmortem__saved hidden', text: '\u2713 Saved' });
    var pmLock = h('div', { class: 'lock-note', text: '\uD83D\uDD12 Available once the incident is resolved.' });

    // composer
    var cMsg = h('textarea', { class: 'textarea', rows: '2', placeholder: 'Post an update to the timeline\u2026', 'aria-label': 'Update message' });
    var cAuthor = h('input', { class: 'input', placeholder: 'Your name', 'aria-label': 'Your name' });
    cAuthor.value = localStorage.getItem('ic.author') || '';
    var composer = h('form', { class: 'composer', onsubmit: function (e) {
      e.preventDefault();
      var msg = cMsg.value.trim();
      if (!msg) { cMsg.classList.add('is-invalid'); toast('error', 'Message required', 'Write an update before posting'); return; }
      cMsg.classList.remove('is-invalid');
      var body = { message: msg };
      var author = cAuthor.value.trim();
      if (author) { body.author = author; localStorage.setItem('ic.author', author); }
      mutate(composer, api('POST', '/incidents/' + enc + '/timeline', body), function () { cMsg.value = ''; });
    } }, cMsg, h('div', { class: 'composer__row' }, cAuthor, h('button', { class: 'btn btn--primary btn--sm', type: 'submit', text: 'Post update' })));

    // responders
    var rName = h('input', { class: 'input', placeholder: 'Name', 'aria-label': 'Responder name' });
    var rRole = h('input', { class: 'input', placeholder: 'Role', 'aria-label': 'Responder role' });
    var rForm = h('form', { class: 'inline-form', onsubmit: function (e) {
      e.preventDefault();
      var name = rName.value.trim();
      if (!name) { rName.classList.add('is-invalid'); toast('error', 'Name required', 'Enter the responder name'); return; }
      rName.classList.remove('is-invalid');
      var body = { name: name };
      if (rRole.value.trim()) body.role = rRole.value.trim();
      mutate(rForm, api('POST', '/incidents/' + enc + '/responders', body), function () { rName.value = ''; rRole.value = ''; toast('success', 'Responder added', name); });
    } }, rName, rRole, h('button', { class: 'btn btn--secondary btn--sm', type: 'submit', text: 'Add' }));

    // actions
    var aTitle = h('input', { class: 'input', placeholder: 'New action item', 'aria-label': 'Action item title' });
    var aOwner = h('input', { class: 'input', placeholder: 'Owner', 'aria-label': 'Owner' });
    var aDue = h('input', { class: 'input', type: 'date', 'aria-label': 'Due date' });
    var aForm = h('form', { class: 'action-form', onsubmit: function (e) {
      e.preventDefault();
      var title = aTitle.value.trim();
      if (!title) { aTitle.classList.add('is-invalid'); toast('error', 'Title required', 'Describe the action item'); return; }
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
      if (!body.summary) { pmInputs.summary.classList.add('is-invalid'); toast('error', 'Summary required', 'Postmortem needs a summary'); return; }
      pmInputs.summary.classList.remove('is-invalid');
      mutate(pmForm, api('PUT', '/incidents/' + enc + '/postmortem', body), function () {
        pmSaved.classList.remove('hidden');
        toast('success', 'Postmortem saved', '');
      });
    } },
      PM_FIELDS.map(function (f) {
        var ta = h('textarea', { class: 'textarea', rows: '2', id: 'pm-' + f[0] });
        pmInputs[f[0]] = ta;
        return h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'pm-' + f[0] }, f[1], f[2] ? h('span', { class: 'req', text: '*' }) : null), ta);
      }),
      h('button', { class: 'btn btn--primary btn--block', type: 'submit', text: 'Save postmortem' }));
    var pmCard = h('div', { class: 'card postmortem is-locked' },
      h('div', { class: 'card__head' }, h('div', { class: 'card__title', text: 'Postmortem' }), pmSaved),
      h('div', { class: 'card__body' }, pmLock, pmForm));

    fill(app,
      h('a', { class: 'back-link', href: '#/', text: '\u2190 All incidents' }),
      head,
      h('div', { class: 'grid grid--detail' },
        h('div', { class: 'card' },
          h('div', { class: 'card__head' }, h('div', { class: 'card__title' }, 'Timeline ', tlCount)),
          composer, timeline),
        h('div', { class: 'stack' },
          h('div', { class: 'card' }, h('div', { class: 'card__head' }, h('div', { class: 'card__title', text: 'Details' })), details),
          h('div', { class: 'card' }, h('div', { class: 'card__head' }, h('div', { class: 'card__title' }, 'People ', rCount)), h('div', { class: 'card__body' }, people, rForm)),
          h('div', { class: 'card' }, h('div', { class: 'card__head' }, h('div', { class: 'card__title' }, 'Action items ', aCount)), h('div', { class: 'card__body card__body--flush' }, actions, aForm)),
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
      [composer, rForm, aForm].forEach(function (f) { busy(f, closed); });
      var unlocked = !isActive(inc.status);
      pmCard.classList.toggle('is-locked', !unlocked);
      pmLock.classList.toggle('hidden', unlocked);
      [].forEach.call(pmForm.elements, function (el) { el.disabled = !unlocked; });
    }

    function renderHead(inc) {
      var idx = ORDER.indexOf(inc.status);
      head.className = 'detail-head detail-head--' + String(inc.severity).toLowerCase();
      var stepper = h('ol', { class: 'stepper' }, ORDER.map(function (s, i) {
        return h('li', { class: 'stepper__step stepper__step--' + s + (i < idx ? ' is-done' : '') + (i === idx ? ' is-current' : '') },
          h('span', { class: 'stepper__dot', text: i < idx ? '\u2713' : String(i + 1) }), h('span', { class: 'stepper__label', text: s }));
      }));
      var buttons = [];
      if (inc.status !== 'closed') {
        ORDER.forEach(function (s) {
          if (s === inc.status) return;
          if (s === 'closed' && inc.status !== 'resolved') return;
          buttons.push(h('button', { class: 'btn btn--sm ' + STATUS_BTN[s][1], type: 'button', text: STATUS_BTN[s][0], onclick: function () { changeStatus(s, this); } }));
        });
      }
      var actionsRow = buttons.length ? h('div', { class: 'status-actions' }, h('span', { class: 'status-actions__label', text: 'Move to' }), buttons) : null;
      fill(head,
        h('div', { class: 'detail-head__top' }, badge(inc.severity, true), pill(inc.status, true),
          h('span', { class: 'detail-head__id', text: '#' + String(inc.id).slice(0, 8) + ' \u00b7 opened ' + fmtDateTime(inc.createdAt) + ' \u00b7 ' + elapsed(inc.createdAt, inc.resolvedAt) + (inc.resolvedAt ? ' to resolve' : ' elapsed') })),
        h('h1', { class: 'detail-head__title', text: inc.title }),
        inc.description ? h('p', { class: 'detail-head__desc', text: inc.description }) : null,
        h('div', { class: 'detail-head__lifecycle' }, stepper, actionsRow));
    }

    function changeStatus(to, btn) {
      var note = window.prompt('Move to "' + to + '". Optional note for the timeline:', '');
      if (note === null) return;
      var body = { status: to };
      if (note.trim()) body.note = note.trim();
      var author = (cAuthor.value || '').trim();
      if (author) body.author = author;
      btn.disabled = true;
      api('POST', '/incidents/' + enc + '/status', body).then(function () {
        toast('success', 'Status updated', 'Incident moved to ' + to);
        return refreshAll();
      }).catch(function (err) { btn.disabled = false; fail('Could not change status')(err); refreshAll().catch(fail('Could not refresh')); });
    }

    function renderDetails(inc) {
      fill(details, h('dl', { class: 'kv' },
        h('dt', { text: 'Service' }), h('dd', { class: inc.service ? 'mono' : 'faint', text: inc.service || '\u2014' }),
        h('dt', { text: 'Severity' }), h('dd', null, badge(inc.severity)),
        h('dt', { text: 'Status' }), h('dd', null, pill(inc.status)),
        h('dt', { text: 'Created' }), h('dd', { text: fmtDateTime(inc.createdAt) }),
        h('dt', { text: 'Resolved' }), h('dd', { class: inc.resolvedAt ? '' : 'faint', text: fmtDateTime(inc.resolvedAt) })));
    }

    function renderPeople(inc) {
      var rs = inc.responders || [];
      rCount.textContent = String(rs.length);
      fill(people,
        inc.commander
          ? h('div', { class: 'commander' }, h('span', { class: 'avatar avatar--lg', text: initials(inc.commander) }),
            h('div', null, h('div', { class: 'commander__role', text: 'Incident commander' }), h('div', { class: 'commander__name', text: inc.commander })))
          : h('div', { class: 'muted', text: 'No commander assigned' }),
        rs.length
          ? h('div', { class: 'chip-list', style: 'margin-top:12px' }, rs.map(function (r) {
            return h('span', { class: 'chip' }, h('span', { class: 'avatar', text: initials(r.name) }), h('span', { class: 'chip__name', text: r.name }), r.role ? h('span', { class: 'chip__role', text: r.role }) : null);
          }))
          : h('div', { class: 'faint', style: 'margin-top:12px', text: 'No responders yet' }));
    }

    function renderTimeline(events) {
      tlCount.textContent = String(events.length);
      if (!events.length) { fill(timeline, h('li', { class: 'empty empty--sm' }, h('div', { class: 'empty__text', text: 'No events yet' }))); return; }
      fill(timeline, events.map(function (ev) {
        var showAuthor = ev.author && ev.author !== 'system';
        return h('li', { class: 'tl-item tl-item--' + ev.type },
          h('div', { class: 'tl-item__icon', text: ICON[ev.type] || '\u2022' }),
          h('div', { class: 'tl-item__body' },
            h('div', { class: 'tl-item__head' },
              h('span', { class: 'tl-item__type', text: String(ev.type).replace('_', ' ') }),
              showAuthor ? h('span', { class: 'tl-item__author', text: ev.author }) : null,
              h('span', { class: 'tl-item__time', title: new Date(ev.createdAt).toLocaleString(), text: fmtTime(ev.createdAt) })),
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
          meta.push(h('span', { class: overdue ? 'is-overdue' : null, text: 'due ' + fmtDate(due) }));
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
        state.inc = inc;
        document.title = inc.title + ' \u00b7 Incident Console';
        renderHead(inc); renderDetails(inc); renderPeople(inc);
        renderTimeline(r[1] || []); renderActions(r[2] || []);
        applyLocks();
        if (state.pmLoadedFor === null || (prev && prev.status !== inc.status && !isActive(inc.status))) { state.pmLoadedFor = inc.id; return loadPostmortem(); }
      });
    }

    refreshAll().catch(function (err) {
      if (token !== routeToken) return;
      if (err.status === 404) {
        fill(app, h('a', { class: 'back-link', href: '#/', text: '\u2190 All incidents' }),
          h('div', { class: 'empty' }, h('div', { class: 'empty__icon', text: '?' }), h('div', { class: 'empty__title', text: 'Incident not found' }), h('div', { class: 'empty__text', text: 'It may have been removed, or the link is wrong.' })));
      }
      fail('Could not load incident')(err);
    });
  }

  route();
})();
