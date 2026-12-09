/* Monthwise interface. Depends on Core, Sync, Bridge. */
(function () {
  'use strict';
  var C = window.Core;

  var COLOURS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)'];
  var COLOUR_NAMES = ['Blue', 'Teal', 'Violet', 'Amber', 'Rose', 'White'];
  var REPEAT_LABEL = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };
  var SYNC_EVERY_MS = 5 * 60 * 1000;
  var VERSION = '1.2.4';

  var state = {
    items: [],
    settings: { weekStart: 0, hour24: false, owner: '', repo: '', lastSync: '' },
    view: 'month',
    sel: C.toISO(new Date()),
    hasToken: false,
    device: 'Monthwise',
    sync: { status: 'off', text: 'Sync off', busy: false, timer: null, again: false },
    drawer: false,
    modalClose: null
  };

  // ---------- helpers ----------
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(el, x); }); return; }
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  var ICONS = {
    prev: 'M15 18l-6-6 6-6', next: 'M9 18l6-6-6-6', plus: 'M12 5v14M5 12h14',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0'
  };
  function icon(name) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS(ns, 'path'); p.setAttribute('d', ICONS[name]); svg.appendChild(p);
    return svg;
  }
  function today() { return C.toISO(new Date()); }
  function monthName(m0, style) { return new Date(2000, m0, 1).toLocaleString(undefined, { month: style || 'long' }); }
  function dayName(iso, style) { return C.parseISO(iso).toLocaleString(undefined, { weekday: style || 'short' }); }
  function longDate(iso) { return C.parseISO(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); }
  function shortDate(iso) { return C.parseISO(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); }
  function fmtTime(hhmm) {
    if (!hhmm) return '';
    var p = hhmm.split(':'), hr = +p[0], mi = p[1];
    if (state.settings.hour24) return C.pad(hr) + ':' + mi;
    var suf = hr < 12 ? 'am' : 'pm', h12 = hr % 12 || 12;
    return h12 + (mi === '00' ? '' : ':' + mi) + suf;
  }
  function fmtHour(hr) {
    if (state.settings.hour24) return C.pad(hr) + ':00';
    return (hr % 12 || 12) + (hr < 12 ? ' am' : ' pm');
  }
  function colourOf(it) { return COLOURS[((it.colour || 1) - 1) % COLOURS.length]; }
  function liveItems() { return state.items.filter(function (x) { return !x.deleted; }); }
  function findItem(id) { for (var i = 0; i < state.items.length; i++) if (state.items[i].id === id) return state.items[i]; return null; }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(function () { t.hidden = true; }, 3200);
  }

  // ---------- persistence ----------
  function persist() {
    var text = JSON.stringify({ schema: 1, settings: state.settings, items: state.items });
    return Bridge.call('save', { text: text }).catch(function (e) { toast('Could not save on this device: ' + e.message); });
  }
  function upsert(list) {
    list.forEach(function (it) {
      var i = state.items.findIndex(function (x) { return x.id === it.id; });
      if (i >= 0) state.items[i] = it; else state.items.push(it);
    });
    persist(); render(); scheduleSync(2000);
  }

  // ---------- sync ----------
  function setSync(status, text) { state.sync.status = status; state.sync.text = text; renderSyncChip(); }
  function scheduleSync(delay) {
    clearTimeout(state.sync.timer);
    state.sync.timer = setTimeout(runSync, delay || 0);
  }
  function runSync() {
    var s = state.settings;
    if (!s.owner || !s.repo || !state.hasToken) { setSync('off', 'Sync off'); return Promise.resolve(); }
    if (state.sync.busy) { state.sync.again = true; return Promise.resolve(); }
    state.sync.busy = true; setSync('busy', 'Syncing');
    var snapshot = Core.canonical(state.items);
    return Bridge.call('getSecret', { name: 'githubToken' }).then(function (token) {
      return Sync.syncNow(state.items, { owner: s.owner, repo: s.repo }, token, state.device);
    }).then(function (r) {
      // keep edits made while the sync ran: local copy wins when its stamp is newer or equal
      var changedMeanwhile = Core.canonical(state.items) !== snapshot;
      state.items = changedMeanwhile ? C.mergeItems(state.items, r.items) : r.items;
      s.lastSync = new Date().toISOString();
      persist(); render();
      setSync('ok', 'Synced ' + fmtTime(C.pad(new Date().getHours()) + ':' + C.pad(new Date().getMinutes())));
      if (changedMeanwhile) state.sync.again = true;
    }).catch(function (e) {
      setSync(e.kind === 'offline' ? 'off' : 'err', e.kind === 'offline' ? 'Offline' : (e.message || 'Sync failed'));
    }).then(function () {
      state.sync.busy = false;
      if (state.sync.again) { state.sync.again = false; scheduleSync(1500); }
    });
  }

  // ---------- navigation ----------
  function setView(v) {
    state.view = v;
    Bridge.call('setOrientation', { mode: v === 'day' ? 'auto' : 'landscape' }).catch(function () {});
    render(true);
  }
  function setSel(iso) { state.sel = iso; render(); }
  function step(dir) {
    var d = C.parseISO(state.sel);
    if (state.view === 'month') {
      var y = d.getFullYear(), m = d.getMonth() + dir;
      var ny = y + Math.floor(m / 12), nm = ((m % 12) + 12) % 12;
      d = new Date(ny, nm, Math.min(d.getDate(), C.daysInMonth(ny, nm)));
      state.sel = C.toISO(d);
    } else state.sel = C.addDays(state.sel, (state.view === 'week' ? 7 : 1) * dir);
    render(true);
  }

  // ---------- top panel ----------
  function renderTop() {
    var top = document.getElementById('topbar');
    top.className = 'topbar glass';
    top.textContent = '';
    var d = C.parseISO(state.sel), y = d.getFullYear(), m = d.getMonth();
    var od = C.overdueList(liveItems(), new Date()).length;

    var years = h('select', { 'aria-label': 'Year', onchange: function (e) { pick(+e.target.value, m, d.getDate()); } });
    for (var yy = Math.min(y, new Date().getFullYear()) - 5; yy <= Math.max(y, new Date().getFullYear()) + 10; yy++) years.appendChild(h('option', { value: yy, selected: yy === y }, String(yy)));
    var months = h('select', { 'aria-label': 'Month', onchange: function (e) { pick(y, +e.target.value, d.getDate()); } });
    for (var mm = 0; mm < 12; mm++) months.appendChild(h('option', { value: mm, selected: mm === m }, monthName(mm, 'short')));
    var days = h('select', { 'aria-label': 'Day', onchange: function (e) { pick(y, m, +e.target.value); } });
    for (var dd = 1; dd <= C.daysInMonth(y, m); dd++) days.appendChild(h('option', { value: dd, selected: dd === d.getDate() }, String(dd)));
    function pick(Y, M, D) { state.sel = C.toISO(new Date(Y, M, Math.min(D, C.daysInMonth(Y, M)))); render(true); }

    function segBtn(v, label) {
      return h('button', { 'aria-pressed': state.view === v ? 'true' : 'false', onclick: function () { setView(v); } }, label);
    }
    var tg = h('button', { class: 'icon-btn od-toggle', 'aria-label': 'Overdue items', title: 'Overdue', onclick: function () { toggleDrawer(); } },
      icon('bell'), od ? h('span', { class: 'badge' }, String(od)) : null);

    add(top, [
      tg,
      h('div', { class: 'brand' }, 'Month', h('b', null, 'wise')),
      h('button', { class: 'icon-btn', 'aria-label': 'Previous', title: 'Previous', onclick: function () { step(-1); } }, icon('prev')),
      h('button', { class: 'btn', onclick: function () { state.sel = today(); render(true); } }, 'Today'),
      h('button', { class: 'icon-btn', 'aria-label': 'Next', title: 'Next', onclick: function () { step(1); } }, icon('next')),
      h('div', { class: 'picker' }, h('label', null, 'Year'), years),
      h('div', { class: 'picker' }, h('label', null, 'Month'), months),
      h('div', { class: 'picker' }, h('label', null, 'Day'), days),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'View' }, segBtn('month', 'Month'), segBtn('week', 'Week'), segBtn('day', 'Day')),
      h('div', { class: 'spacer' }),
      h('div', { id: 'sync-chip', class: 'sync-chip' }),
      h('button', { class: 'btn', title: 'Add a day note', onclick: function () { openEditor(null, state.sel, { kind: 'note' }); } }, '+ Note'),
      h('button', { class: 'btn primary', onclick: function () { openEditor(null, state.sel); } }, '+ New'),
      h('button', { class: 'icon-btn', 'aria-label': 'Settings', title: 'Settings', onclick: openSettings }, icon('gear'))
    ]);
    renderSyncChip();
  }
  function renderSyncChip() {
    var el = document.getElementById('sync-chip');
    if (!el) return;
    el.className = 'sync-chip ' + state.sync.status;
    el.textContent = '';
    el.title = state.sync.text;
    add(el, [h('i'), h('span', null, state.sync.text)]);
    el.onclick = state.sync.status === 'err' ? openSettings : null;
  }

  // ---------- overdue panel ----------
  function toggleDrawer(open) {
    state.drawer = open == null ? !state.drawer : open;
    document.getElementById('overdue').classList.toggle('open', state.drawer);
    document.getElementById('scrim').hidden = !state.drawer || window.innerWidth > 1020;
  }
  function renderOverdue() {
    var box = document.getElementById('overdue');
    box.className = 'overdue glass' + (state.drawer ? ' open' : '');
    box.textContent = '';
    var list = C.overdueList(liveItems(), new Date());
    add(box, h('div', { class: 'od-head' }, h('h2', null, 'Overdue'), h('span', { class: 'od-count' + (list.length ? '' : ' zero') }, String(list.length))));
    var body = h('div', { class: 'od-list' });
    if (!list.length) body.appendChild(h('div', { class: 'od-empty' }, 'Nothing overdue. Items you miss stay here until you mark them done, move them or delete them.'));
    var t = today();
    list.forEach(function (o) { body.appendChild(overdueRow(o, t)); });
    box.appendChild(body);
  }
  function overdueRow(o, t) {
    var it = o.item, late = C.diffDays(o.date, t);
    var lateText = late <= 0 ? 'Due earlier today' : late === 1 ? '1 day late' : late + ' days late';
    var row = h('div', { class: 'od-row', style: '--bar:' + colourOf(it) });
    var actions = h('div', { class: 'od-actions' });
    var repeating = !!(it.repeat && it.repeat.freq);
    var delBtn = h('button', { class: 'btn small danger' }, repeating ? 'Skip date' : 'Delete');
    delBtn.onclick = function () {
      if (delBtn.dataset.armed) {
        upsert([repeating ? C.skipDate(it, o.date) : C.tombstone(it)]);
        toast(repeating ? 'Skipped ' + shortDate(o.date) : 'Deleted');
      } else { delBtn.dataset.armed = '1'; delBtn.textContent = 'Confirm'; }
    };
    add(actions, [
      h('button', { class: 'btn small', onclick: function () { upsert([C.markDone(it, o.date, true)]); toast('Marked done'); } }, 'Done'),
      h('button', { class: 'btn small', onclick: function () { showMove(); } }, 'Move'),
      delBtn
    ]);
    function showMove() {
      var inp = h('input', { type: 'date', value: C.addDays(t, 1), min: t, 'aria-label': 'New date' });
      var box = h('div', { class: 'od-move' }, inp,
        h('button', { class: 'btn small primary', onclick: function () {
          if (!C.isValidISO(inp.value)) { toast('Pick a date'); return; }
          upsert(C.reschedule(it, o.date, inp.value, C.newId()));
          toast('Moved to ' + shortDate(inp.value));
        } }, 'Move'));
      actions.replaceWith(box); inp.focus();
    }
    add(row, [
      h('div', { class: 'od-title', onclick: function () { openEditor(it, o.date); } }, it.title),
      h('div', { class: 'od-meta' }, lateText + ' ', h('span', null, shortDate(o.date) + (it.start ? ', ' + fmtTime(it.start) : '') + (repeating ? ', repeats' : ''))),
      actions
    ]);
    return row;
  }

  // ---------- views ----------
  function renderView(animate) {
    var v = document.getElementById('view');
    v.className = 'view glass' + (animate ? ' fade' : '');
    v.textContent = '';
    if (state.view === 'month') renderMonth(v);
    else renderTimeGrid(v, state.view === 'week' ? C.weekDays(state.sel, state.settings.weekStart) : [state.sel]);
  }

  function chip(o, lateSet) {
    var it = o.item;
    var cls = 'chip' + (C.isNote(it) ? ' daynote' : '') + (o.done ? ' done' : '') + (lateSet[it.id + '|' + o.date] ? ' late' : '');
    return h('li', { class: cls, style: '--bar:' + colourOf(it), title: (it.start ? fmtTime(it.start) + ' ' : '') + it.title,
      onclick: function (e) { e.stopPropagation(); openEditor(it, o.date); } },
      it.start ? h('span', { class: 'tm' }, fmtTime(it.start)) : null, h('span', { class: 'tt' }, it.title));
  }
  function lateIndex() {
    var set = {};
    C.overdueList(liveItems(), new Date()).forEach(function (o) { set[o.item.id + '|' + o.date] = 1; });
    return set;
  }

  function renderMonth(v) {
    var d = C.parseISO(state.sel), y = d.getFullYear(), m = d.getMonth(), ws = state.settings.weekStart;
    var cells = C.monthGrid(y, m, ws), t = today(), items = liveItems(), late = lateIndex();
    var occ = C.occurrencesInRange(items, cells[0], cells[cells.length - 1]);
    add(v, h('div', { class: 'vhead' }, h('h1', { class: 'vtitle' }, monthName(m), h('small', null, String(y)))));
    var wrap = h('div', { class: 'month' });
    var dow = h('div', { class: 'dow' });
    for (var i = 0; i < 7; i++) {
      var wd = (ws + i) % 7;
      dow.appendChild(h('div', { class: wd === 0 || wd === 6 ? 'we' : '' }, dayName(cells[i], window.innerWidth < 900 ? 'short' : 'long')));
    }
    var grid = h('div', { class: 'grid', role: 'grid' });
    cells.forEach(function (iso) {
      var dt = C.parseISO(iso), wd = dt.getDay();
      var cls = 'cell' + (dt.getMonth() !== m ? ' out' : '') + (wd === 0 || wd === 6 ? ' we' : '') + (iso === t ? ' today' : '') + (iso === state.sel ? ' sel' : '');
      // Tasks at the top of the cell, day notes pinned to the bottom beside the day number.
      var list = h('ul', { class: 'items' });
      var notes = h('ul', { class: 'items notes' });
      occ[iso].forEach(function (o) { (C.isNote(o.item) ? notes : list).appendChild(chip(o, late)); });
      var cell = h('div', { class: cls, role: 'gridcell', 'data-date': iso, tabindex: iso === state.sel ? '0' : '-1', 'aria-label': longDate(iso) + ', ' + occ[iso].length + ' items',
        onclick: function () { if (state.sel !== iso) setSel(iso); },
        ondblclick: function () { openEditor(null, iso); },
        onkeydown: function (e) { if (e.key === 'Enter') openEditor(null, iso); } },
        list,
        h('button', { class: 'add', 'aria-label': 'New item on ' + longDate(iso), onclick: function (e) { e.stopPropagation(); openEditor(null, iso); } }, icon('plus')),
        h('div', { class: 'foot' }, notes, h('span', { class: 'num' }, String(dt.getDate()))));
      grid.appendChild(cell);
    });
    add(wrap, [dow, grid]);
    v.appendChild(wrap);
    requestAnimationFrame(fitMonthCells);
  }
  // Hide chips that do not fit and add "+N more", which opens the day view.
  function fitMonthCells() {
    var lists = document.querySelectorAll('.cell .items');
    for (var i = 0; i < lists.length; i++) {
      var ul = lists[i], kids = ul.querySelectorAll('.chip');
      var old = ul.querySelector('.more'); if (old) old.remove();
      for (var k = 0; k < kids.length; k++) kids[k].hidden = false;
      if (ul.scrollHeight <= ul.clientHeight + 1) continue;
      var lineH = kids.length ? kids[0].offsetHeight : 14;
      var fit = Math.max(0, Math.floor((ul.clientHeight + 2) / lineH) - 1);
      for (k = fit; k < kids.length; k++) kids[k].hidden = true;
      var iso = ul.closest('.cell').getAttribute('data-date');
      ul.appendChild(h('li', { class: 'more', onclick: (function (d) { return function (e) { e.stopPropagation(); state.sel = d; setView('day'); }; })(iso) }, '+' + (kids.length - fit) + ' more'));
    }
  }

  function renderTimeGrid(v, days) {
    var t = today(), items = liveItems(), late = lateIndex();
    var occ = C.occurrencesInRange(items, days[0], days[days.length - 1]);
    var d0 = C.parseISO(days[0]), d1 = C.parseISO(days[days.length - 1]);
    var title = days.length === 1
      ? h('h1', { class: 'vtitle' }, C.parseISO(days[0]).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }), h('small', null, String(d0.getFullYear())))
      : h('h1', { class: 'vtitle' }, monthName(d0.getMonth()) + (d0.getMonth() !== d1.getMonth() ? ' to ' + monthName(d1.getMonth()) : ''), h('small', null, String(d1.getFullYear())));
    add(v, h('div', { class: 'vhead' }, title));

    var tg = h('div', { class: 'tg' + (days.length === 1 ? ' day' : ''), style: '--days:' + days.length });
    var head = h('div', { class: 'tg-head' }, h('div'));
    var all = h('div', { class: 'tg-all' }, h('div', { class: 'lbl' }, 'All day'));
    var inner = h('div', { class: 'tg-inner' });
    var hours = h('div', { class: 'hours' });
    for (var hr = 1; hr < 24; hr++) hours.appendChild(h('span', { style: 'top:calc(var(--hour-px) * ' + hr + ')' }, fmtHour(hr)));
    inner.appendChild(hours);

    days.forEach(function (iso) {
      var dt = C.parseISO(iso), wd = dt.getDay();
      var extra = (iso === t ? ' today' : '') + (iso === state.sel ? ' sel' : '');
      head.appendChild(h('div', { class: extra.trim(), onclick: function () { if (days.length > 1) { state.sel = iso; setView('day'); } } },
        h('div', { class: 'dname' }, dayName(iso, days.length === 1 ? 'long' : 'short')), h('div', { class: 'dnum' }, String(dt.getDate()))));
      var untimed = occ[iso].filter(function (o) { return !o.item.start; });
      var ul = h('ul', { class: 'items' });
      untimed.forEach(function (o) { ul.appendChild(chip(o, late)); });
      all.appendChild(h('div', null, ul));

      var col = h('div', { class: 'col' + (wd === 0 || wd === 6 ? ' we' : '') + (iso === t ? ' today' : ''), 'data-date': iso });
      col.addEventListener('click', function (e) {
        if (e.target !== col) return;
        var hourPx = col.offsetHeight / 24;
        var mins = Math.floor((e.offsetY / hourPx) * 2) * 30;
        var start = C.pad(Math.floor(mins / 60)) + ':' + C.pad(mins % 60);
        var endM = Math.min(mins + 60, 23 * 60 + 59);
        openEditor(null, iso, { start: start, end: C.pad(Math.floor(endM / 60)) + ':' + C.pad(endM % 60) });
      });
      C.layoutTimed(occ[iso]).forEach(function (L) {
        var it = L.occ.item, w = 100 / L.lanes;
        var cls = 'ev' + (L.occ.done ? ' done' : '');
        col.appendChild(h('div', { class: cls,
          style: '--bar:' + colourOf(it) + ';top:calc(var(--hour-px) * ' + (L.top / 60) + ');height:calc(var(--hour-px) * ' + (L.height / 60) + ' - 2px);left:calc(' + (L.lane * w) + '% + 2px);width:calc(' + w + '% - 4px)',
          title: fmtTime(it.start) + (it.end ? ' to ' + fmtTime(it.end) : '') + ' ' + it.title,
          onclick: function (e) { e.stopPropagation(); openEditor(it, L.occ.date); } },
          L.height < 50
            ? h('div', { class: 'tt one' + (late[it.id + '|' + L.occ.date] ? ' late' : '') }, h('span', { class: 'tm' }, fmtTime(it.start) + ' '), it.title)
            : [h('div', { class: 'tm' }, fmtTime(it.start) + (it.end ? ' to ' + fmtTime(it.end) : '')),
               h('div', { class: 'tt' + (late[it.id + '|' + L.occ.date] ? ' late' : '') }, it.title)]));
      });
      if (iso === t) {
        var n = new Date();
        col.appendChild(h('div', { class: 'now', style: 'top:calc(var(--hour-px) * ' + ((n.getHours() * 60 + n.getMinutes()) / 60) + ')' }));
      }
      inner.appendChild(col);
    });
    var body = h('div', { class: 'tg-body' }, inner);
    add(tg, [days.length === 1 ? null : head, all, body]);
    v.appendChild(tg);
    requestAnimationFrame(function () {
      var hourPx = inner.offsetHeight / 24;
      body.scrollTop = Math.max(0, 6 * hourPx - 4); // open at 6 am, scroll up for earlier items
    });
  }

  // ---------- dialogs ----------
  function openModal(content, onClose) {
    closeModal();
    var root = document.getElementById('modal-root');
    var wrap = h('div', { class: 'modal-wrap fade', onmousedown: function (e) { if (e.target === wrap) closeModal(); } }, content);
    root.appendChild(wrap);
    state.modalClose = onClose || function () {};
    var f = content.querySelector('[autofocus]') || content.querySelector('input,select,textarea,button');
    if (f) setTimeout(function () { f.focus(); }, 30);
  }
  function closeModal() {
    var root = document.getElementById('modal-root');
    if (!root.firstChild) return false;
    root.textContent = '';
    var cb = state.modalClose; state.modalClose = null; if (cb) cb();
    return true;
  }

  function field(label, control, id) {
    return h('div', { class: 'row' }, h('label', { for: id }, label), control);
  }

  // occDate: the date the item was opened on (matters for repeating items)
  function openEditor(item, occDate, preset) {
    var isNew = !item, it = item ? JSON.parse(JSON.stringify(item)) : {
      id: C.newId(), title: '', date: occDate || state.sel, start: (preset && preset.start) || '', end: (preset && preset.end) || '',
      colour: 1, note: '', done: false, repeat: null, created: new Date().toISOString()
    };
    if (isNew && preset && preset.kind === 'note') it.kind = 'note';
    var asNote = C.isNote(it);
    var repeating = !!(it.repeat && it.repeat.freq);
    var title = h('input', { type: 'text', id: 'f-title', value: it.title, maxlength: 120, autofocus: true, placeholder: 'What needs doing' });
    var kindTask = h('button', { type: 'button' }, 'Task');
    var kindNote = h('button', { type: 'button' }, 'Day note');
    var kindSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Type' }, kindTask, kindNote);
    var kindHint = h('p', { class: 'hint' });
    var taskRows = [];
    function syncKind() {
      kindTask.setAttribute('aria-pressed', asNote ? 'false' : 'true');
      kindNote.setAttribute('aria-pressed', asNote ? 'true' : 'false');
      taskRows.forEach(function (r) { r.hidden = asNote; });
      title.placeholder = asNote ? 'Note for this day' : 'What needs doing';
      kindHint.textContent = asNote ? 'Day notes never go overdue and stay until you delete them.' : '';
      heading.textContent = (isNew ? 'New ' : 'Edit ') + (asNote ? 'day note' : 'item');
      submitBtn.textContent = isNew ? (asNote ? 'Add note' : 'Add item') : 'Save';
    }
    kindTask.onclick = function () { asNote = false; syncKind(); };
    kindNote.onclick = function () { asNote = true; syncKind(); };
    var date = h('input', { type: 'date', id: 'f-date', value: it.date });
    var timed = h('input', { type: 'checkbox', checked: !!it.start });
    var start = h('input', { type: 'time', value: it.start || '09:00', 'aria-label': 'Start time' });
    var end = h('input', { type: 'time', value: it.end || '', 'aria-label': 'End time' });
    var times = h('span', { class: 'inline' }, start, h('span', { class: 'hint' }, 'to'), end);
    function syncTimes() { times.hidden = !timed.checked; }
    timed.onchange = syncTimes; syncTimes();

    var sw = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Colour' });
    for (var c = 1; c <= COLOURS.length; c++) {
      var rid = 'sw' + c;
      sw.appendChild(h('input', { type: 'radio', name: 'colour', id: rid, value: c, checked: (it.colour || 1) === c }));
      sw.appendChild(h('label', { for: rid, style: '--sw:' + COLOURS[c - 1], title: COLOUR_NAMES[c - 1], 'aria-label': COLOUR_NAMES[c - 1] }));
    }

    var freq = h('select', { id: 'f-rep' },
      h('option', { value: '' }, 'Does not repeat'),
      h('option', { value: 'daily' }, 'Every day'), h('option', { value: 'weekly' }, 'Every week'),
      h('option', { value: 'monthly' }, 'Every month'), h('option', { value: 'yearly' }, 'Every year'));
    freq.value = repeating ? it.repeat.freq : '';
    var every = h('input', { type: 'number', min: 1, max: 99, value: repeating ? (it.repeat.interval || 1) : 1, style: 'width:64px', 'aria-label': 'Repeat every' });
    var everyLbl = h('span', { class: 'hint' });
    var until = h('input', { type: 'date', value: repeating && it.repeat.until ? it.repeat.until : '', 'aria-label': 'Repeat until' });
    var repOpts = h('div', { class: 'inline' }, h('span', { class: 'hint' }, 'every'), every, everyLbl, h('span', { class: 'hint' }, 'until'), until);
    var repHint = h('p', { class: 'hint' });
    function syncRep() {
      repOpts.hidden = !freq.value;
      everyLbl.textContent = freq.value ? REPEAT_LABEL[freq.value] + (+every.value > 1 ? 's' : '') : '';
      var dd = C.isValidISO(date.value) ? C.parseISO(date.value).getDate() : 0;
      repHint.textContent = freq.value === 'monthly' && dd > 28 ? 'Months without day ' + dd + ' use their last day.' : (freq.value ? 'Leave "until" empty to repeat with no end.' : '');
    }
    freq.onchange = syncRep; every.oninput = syncRep; date.onchange = syncRep; syncRep();

    var note = h('textarea', { id: 'f-note', rows: 3, maxlength: 2000, placeholder: 'Optional' }, it.note || '');
    var doneBox = h('input', { type: 'checkbox', checked: C.isDoneOn(it, occDate || it.date) });
    var doneLabel = repeating ? 'Done on ' + shortDate(occDate || it.date) : 'Done';
    var err = h('p', { class: 'err', role: 'alert' });

    function collect() {
      var out = JSON.parse(JSON.stringify(it));
      out.title = title.value.trim();
      out.date = date.value;
      out.start = timed.checked ? start.value : '';
      out.end = timed.checked ? end.value : '';
      var chosen = sw.querySelector('input:checked');
      out.colour = chosen ? +chosen.value : 1;
      out.note = note.value;
      if (asNote) {
        out.kind = 'note'; out.start = ''; out.end = ''; out.repeat = null;
        delete out.done; delete out.doneDates; delete out.skipDates;
        return out;
      }
      delete out.kind;
      if (freq.value) {
        out.repeat = { freq: freq.value, interval: Math.max(1, Math.min(99, +every.value || 1)), until: until.value || null };
        out.doneDates = out.doneDates || []; out.skipDates = out.skipDates || [];
        delete out.done;
      } else {
        out.repeat = null; delete out.doneDates; delete out.skipDates;
        out.done = repeating ? doneBox.checked : doneBox.checked;
      }
      return out;
    }
    function save() {
      var out = collect();
      var e = C.validateItem(out);
      if (e) { err.textContent = e; return; }
      if (out.repeat && !asNote) {
        var od = occDate && C.occursOn(out, occDate) ? occDate : out.date;
        out = C.markDone(out, od, doneBox.checked);
      } else {
        out.updated = new Date().toISOString();
      }
      closeModal();
      upsert([out]);
      toast(isNew ? (asNote ? 'Note added' : 'Added') : 'Saved');
    }

    var left = h('div', { class: 'left' });
    if (!isNew) {
      if (repeating && occDate) {
        left.appendChild(armed('Delete this date', function () { closeModal(); upsert([C.skipDate(item, occDate)]); toast('Removed ' + shortDate(occDate)); }));
        left.appendChild(armed('Delete all', function () { closeModal(); upsert([C.tombstone(item)]); toast('Deleted the repeating item'); }));
      } else {
        left.appendChild(armed('Delete', function () { closeModal(); upsert([C.tombstone(item)]); toast('Deleted'); }));
      }
    }
    function armed(label, fn) {
      var b = h('button', { class: 'btn danger', type: 'button' }, label);
      b.onclick = function () { if (b.dataset.armed) fn(); else { b.dataset.armed = '1'; b.textContent = 'Confirm ' + label.toLowerCase(); } };
      return b;
    }

    var heading = h('h2');
    var submitBtn = h('button', { class: 'btn primary', type: 'submit' });
    var timeRow = h('div', { class: 'row' }, h('label', null, 'Time'), h('div', { class: 'inline' }, h('label', { class: 'check' }, timed, 'Set a time'), times));
    var repRow = h('div', { class: 'row' }, h('label', { for: 'f-rep' }, 'Repeat'), h('div', null, freq));
    var repOptRow = h('div', { class: 'row' }, h('span'), h('div', null, repOpts, repHint));
    var doneRow = h('div', { class: 'row' }, h('span'), h('label', { class: 'check' }, doneBox, doneLabel));
    taskRows = [timeRow, repRow, repOptRow, doneRow];
    // A repeating task keeps its type, so changing it cannot drop its done dates by accident.
    var typeRow = repeating ? null : h('div', { class: 'row' }, h('label', null, 'Type'), h('div', null, kindSeg, kindHint));
    var form = h('form', { class: 'modal', onsubmit: function (e) { e.preventDefault(); save(); } },
      heading,
      typeRow,
      field('Title', title, 'f-title'),
      field('Date', date, 'f-date'),
      timeRow,
      h('div', { class: 'row' }, h('label', null, 'Colour'), sw),
      repRow,
      repOptRow,
      field('Note', note, 'f-note'),
      doneRow,
      err,
      h('div', { class: 'actions' }, left,
        h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Cancel'),
        submitBtn)
    );
    syncKind();
    openModal(form);
  }

  function openSettings() {
    var s = state.settings;
    var ws = h('select', { id: 's-ws' }, h('option', { value: 0 }, 'Sunday'), h('option', { value: 1 }, 'Monday'));
    ws.value = String(s.weekStart);
    var tf = h('select', { id: 's-tf' }, h('option', { value: '12' }, '12 hour (2pm)'), h('option', { value: '24' }, '24 hour (14:00)'));
    tf.value = s.hour24 ? '24' : '12';
    ws.onchange = function () { s.weekStart = +ws.value; persist(); render(); };
    tf.onchange = function () { s.hour24 = tf.value === '24'; persist(); render(); };

    var owner = h('input', { type: 'text', id: 's-owner', value: s.owner, placeholder: 'your GitHub user name', autocomplete: 'off', spellcheck: 'false' });
    var repo = h('input', { type: 'text', id: 's-repo', value: s.repo, placeholder: 'e.g. monthwise-data', autocomplete: 'off', spellcheck: 'false' });
    var token = h('input', { type: 'password', id: 's-token', value: '', placeholder: state.hasToken ? 'Saved on this device' : 'github_pat_...', autocomplete: 'off' });
    var status = h('p', { class: 'hint' }, statusLine());
    function statusLine() {
      if (s.lastSync) return 'Last sync ' + new Date(s.lastSync).toLocaleString() + '. ' + (state.sync.status === 'err' ? state.sync.text : '');
      return state.sync.status === 'err' ? state.sync.text : 'Not synced yet.';
    }

    function saveSync() {
      s.owner = owner.value.trim(); s.repo = repo.value.trim();
      var p = Promise.resolve();
      if (token.value.trim()) {
        p = Bridge.call('setSecret', { name: 'githubToken', value: token.value.trim() }).then(function () { state.hasToken = true; token.value = ''; token.placeholder = 'Saved on this device'; });
      }
      return p.then(persist).then(function () {
        status.textContent = 'Syncing...';
        return runSync();
      }).then(function () { status.textContent = statusLine(); });
    }
    function forget() {
      Bridge.call('setSecret', { name: 'githubToken', value: '' }).then(function () {
        state.hasToken = false; token.placeholder = 'github_pat_...'; setSync('off', 'Sync off'); status.textContent = 'Token removed from this device.';
      });
    }
    function doExport() {
      var name = 'monthwise-backup-' + today() + '.json';
      Bridge.call('exportFile', { name: name, text: JSON.stringify({ schema: 1, items: state.items }, null, 1) })
        .then(function (r) { if (r) toast('Backup saved'); })
        .catch(function (e) { toast('Export failed: ' + e.message); });
    }
    function doImport() {
      Bridge.call('importFile', {}).then(function (text) {
        if (!text) return;
        var parsed = JSON.parse(text);
        var list = Array.isArray(parsed) ? parsed : parsed.items;
        if (!Array.isArray(list)) throw new Error('No items in this file');
        var good = list.filter(function (x) { return !C.validateItem(x); });
        state.items = C.mergeItems(state.items, good);
        persist(); render(); scheduleSync(500);
        toast('Imported ' + good.length + ' items' + (good.length < list.length ? ', skipped ' + (list.length - good.length) + ' invalid' : ''));
      }).catch(function (e) { toast('Import failed: ' + e.message); });
    }

    var box = h('div', { class: 'modal' },
      h('h2', null, 'Settings'),
      field('Week starts', ws, 's-ws'),
      field('Time format', tf, 's-tf'),
      h('h3', null, 'Sync with GitHub'),
      field('Owner', owner, 's-owner'),
      field('Repository', repo, 's-repo'),
      field('Token', token, 's-token'),
      h('div', { class: 'row' }, h('span'), status),
      h('div', { class: 'actions' },
        state.hasToken ? h('div', { class: 'left' }, h('button', { class: 'btn danger', type: 'button', onclick: forget }, 'Remove token')) : null,
        h('button', { class: 'btn primary', type: 'button', onclick: saveSync }, 'Save and sync')),
      h('h3', null, 'Backup'),
      h('div', { class: 'actions', style: 'justify-content:flex-start;margin-top:0' },
        h('button', { class: 'btn', type: 'button', onclick: doExport }, 'Export to file'),
        h('button', { class: 'btn', type: 'button', onclick: doImport }, 'Import from file')),
      h('p', { class: 'hint' }, 'Import merges by item. Where both copies have an item, the newer edit wins.'),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close')),
      h('p', { class: 'hint', id: 's-store' }, ''),
      h('p', { class: 'hint', style: 'text-align:right' }, 'Monthwise ' + VERSION + ' on ' + state.device)
    );
    openModal(box);
    Bridge.call('persisted').then(function (p) {
      var el = document.getElementById('s-store');
      if (!el) return;
      el.textContent = p === 'yes' ? 'Device storage: kept by the browser (persistent).'
        : 'Device storage: the browser may clear it when space runs low. Keep GitHub sync on as your backup.';
    }).catch(function () {});
  }

  // ---------- render ----------
  function render(animate) {
    renderTop();
    renderOverdue();
    renderView(animate);
  }

  // Android back button and Escape key
  window.__mwBack = function () {
    if (closeModal()) return true;
    if (state.drawer) { toggleDrawer(false); return true; }
    if (state.view === 'day') { setView('month'); return true; }
    return false;
  };
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { if (!closeModal() && state.drawer) toggleDrawer(false); }
  });
  document.getElementById('scrim').addEventListener('click', function () { toggleDrawer(false); });

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { if (state.drawer && window.innerWidth > 1020) toggleDrawer(false); render(); }, 120);
  });
  window.addEventListener('online', function () { scheduleSync(500); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { render(); scheduleSync(300); } });

  // Refresh "today", the now line and overdue each minute; sync every 5 minutes.
  var lastDay = today();
  setInterval(function () {
    if (document.getElementById('modal-root').firstChild) return;
    if (today() !== lastDay) lastDay = today();
    renderOverdue(); renderTop();
    if (state.view !== 'month') renderView(false);
  }, 60000);
  setInterval(function () { scheduleSync(0); }, SYNC_EVERY_MS);

  // ---------- start ----------
  function start() {
    Promise.all([
      Bridge.call('load').catch(function () { return null; }),
      Bridge.call('getSecret', { name: 'githubToken' }).catch(function () { return null; }),
      Bridge.call('device').catch(function () { return null; })
    ]).then(function (r) {
      if (r[0]) {
        try {
          var saved = JSON.parse(r[0]);
          if (Array.isArray(saved.items)) state.items = saved.items.filter(function (x) { return x && x.id; });
          if (saved.settings) for (var k in saved.settings) state.settings[k] = saved.settings[k];
        } catch (e) { toast('Saved data could not be read. A copy was kept and the app started empty.'); Bridge.call('quarantine').catch(function () {}); }
      }
      state.hasToken = !!r[1];
      if (r[2]) state.device = r[2];
      setView('month');
      // The overdue list shows on launch. On narrow screens it is a drawer, so open it when items are waiting.
      if (window.innerWidth <= 1020 && C.overdueList(liveItems(), new Date()).length) toggleDrawer(true);
      scheduleSync(800);
    });
  }
  start();
})();
