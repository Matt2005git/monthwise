/* Monthwise core logic: dates, repeats, overdue, merge. No DOM access, so it runs in Node tests too. */
(function (root) {
  'use strict';

  var DAY_MS = 86400000;
  var OVERDUE_LOOKBACK_DAYS = 60; // repeating items: only misses in the last 60 days count as overdue

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // ISO date string (YYYY-MM-DD) <-> local Date at midnight
  function toISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseISO(s) {
    var p = String(s).split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function isValidISO(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
    return toISO(parseISO(s)) === s;
  }
  function addDays(iso, n) {
    var d = parseISO(iso);
    d.setDate(d.getDate() + n);
    return toISO(d);
  }
  // Whole days from a to b (b - a), safe across daylight saving changes
  function diffDays(aIso, bIso) {
    var a = parseISO(aIso), b = parseISO(bIso);
    return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
                       Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY_MS);
  }
  function daysInMonth(year, month0) { return new Date(year, month0 + 1, 0).getDate(); }
  function weekday(iso) { return parseISO(iso).getDay(); }

  function startOfWeek(iso, weekStart) {
    var back = (weekday(iso) - (weekStart || 0) + 7) % 7;
    return addDays(iso, -back);
  }
  function weekDays(iso, weekStart) {
    var s = startOfWeek(iso, weekStart), out = [];
    for (var i = 0; i < 7; i++) out.push(addDays(s, i));
    return out;
  }
  // Month grid: whole weeks covering the month, 5 or 6 rows (4 only for a Feb starting on weekStart)
  function monthGrid(year, month0, weekStart) {
    var first = toISO(new Date(year, month0, 1));
    var last = toISO(new Date(year, month0, daysInMonth(year, month0)));
    var start = startOfWeek(first, weekStart);
    var total = diffDays(start, last) + 1;
    var rows = Math.ceil(total / 7);
    var out = [];
    for (var i = 0; i < rows * 7; i++) out.push(addDays(start, i));
    return out;
  }

  function minutes(hhmm) {
    if (!hhmm) return null;
    var p = String(hhmm).split(':');
    return (+p[0]) * 60 + (+p[1]);
  }
  function nowParts(now) {
    return { date: toISO(now), mins: now.getHours() * 60 + now.getMinutes() };
  }

  // ---------- Repeats ----------
  // item.repeat = null or { freq: 'daily'|'weekly'|'monthly'|'yearly', interval: 1.., until: 'YYYY-MM-DD'|null }
  // Monthly on the 29th to 31st falls on the last day of shorter months. Yearly 29 Feb falls on 28 Feb in other years.
  function occursOn(item, iso) {
    if (item.deleted) return false;
    var r = item.repeat;
    if (!r || !r.freq) return item.date === iso;
    if (iso < item.date) return false;
    if (r.until && iso > r.until) return false;
    if (item.skipDates && item.skipDates.indexOf(iso) >= 0) return false;
    var every = Math.max(1, r.interval | 0 || 1);
    var s = parseISO(item.date), d = parseISO(iso);
    switch (r.freq) {
      case 'daily':
        return diffDays(item.date, iso) % every === 0;
      case 'weekly': {
        var dd = diffDays(item.date, iso);
        return dd % (7 * every) === 0;
      }
      case 'monthly': {
        var months = (d.getFullYear() - s.getFullYear()) * 12 + (d.getMonth() - s.getMonth());
        if (months % every !== 0) return false;
        var target = Math.min(s.getDate(), daysInMonth(d.getFullYear(), d.getMonth()));
        return d.getDate() === target;
      }
      case 'yearly': {
        var years = d.getFullYear() - s.getFullYear();
        if (years % every !== 0) return false;
        if (d.getMonth() !== s.getMonth()) return false;
        var t = Math.min(s.getDate(), daysInMonth(d.getFullYear(), d.getMonth()));
        return d.getDate() === t;
      }
      default:
        return item.date === iso;
    }
  }

  // Day notes: kind 'note'. Shown on their date, never done, never overdue, kept until deleted.
  function isNote(item) { return !!item && item.kind === 'note'; }

  function isDoneOn(item, iso) {
    if (isNote(item)) return false;
    if (item.repeat && item.repeat.freq) return !!(item.doneDates && item.doneDates.indexOf(iso) >= 0);
    return !!item.done;
  }

  // An occurrence is a view of one item on one date: { item, date, done }
  function occurrencesOn(items, iso) {
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (occursOn(it, iso)) out.push({ item: it, date: iso, done: isDoneOn(it, iso) });
    }
    out.sort(compareOcc);
    return out;
  }
  // Day notes first, then timed items by start time, then untimed by title
  function compareOcc(a, b) {
    var na = isNote(a.item), nb = isNote(b.item);
    if (na !== nb) return na ? -1 : 1;
    var ma = minutes(a.item.start), mb = minutes(b.item.start);
    if (ma !== null && mb !== null && ma !== mb) return ma - mb;
    if (ma !== null && mb === null) return -1;
    if (ma === null && mb !== null) return 1;
    return String(a.item.title).localeCompare(String(b.item.title));
  }
  function occurrencesInRange(items, fromIso, toIso) {
    var map = {}, d = fromIso;
    while (d <= toIso) { map[d] = occurrencesOn(items, d); d = addDays(d, 1); }
    return map;
  }

  // ---------- Overdue ----------
  function occIsLate(item, iso, now) {
    var n = nowParts(now);
    if (iso < n.date) return true;
    if (iso > n.date) return false;
    var cut = minutes(item.end) !== null ? minutes(item.end) : minutes(item.start);
    return cut !== null && n.mins >= cut;
  }

  // One entry per one-off item, and at most one (the latest missed date) per repeating item.
  function overdueList(items, now) {
    var today = toISO(now), out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.deleted || isNote(it)) continue;
      if (!it.repeat || !it.repeat.freq) {
        if (!it.done && occIsLate(it, it.date, now)) out.push({ item: it, date: it.date, done: false });
        continue;
      }
      var from = addDays(today, -OVERDUE_LOOKBACK_DAYS);
      if (from < it.date) from = it.date;
      for (var d = today; d >= from; d = addDays(d, -1)) {
        if (occursOn(it, d) && occIsLate(it, d, now)) {
          if (!isDoneOn(it, d)) out.push({ item: it, date: d, done: false });
          break; // only the latest past occurrence matters
        }
      }
    }
    out.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return compareOcc(a, b);
    });
    return out;
  }

  // ---------- Item edits (return new objects, stamp updated) ----------
  function stamp(it, now) { it.updated = (now || new Date()).toISOString(); return it; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function markDone(item, iso, done, now) {
    var it = clone(item);
    if (it.repeat && it.repeat.freq) {
      var list = (it.doneDates || []).filter(function (x) { return x !== iso; });
      if (done) list.push(iso);
      list.sort();
      it.doneDates = list;
    } else {
      it.done = !!done;
    }
    return stamp(it, now);
  }
  // Skip one date of a repeating item
  function skipDate(item, iso, now) {
    var it = clone(item);
    var list = (it.skipDates || []).filter(function (x) { return x !== iso; });
    list.push(iso); list.sort();
    it.skipDates = list;
    return stamp(it, now);
  }
  // Move one occurrence to a new date. One-off: change the date. Repeating: skip that date and
  // return a one-off copy on the new date. Returns { changed: [items...] }
  function reschedule(item, fromIso, toIso, newId, now) {
    if (!item.repeat || !item.repeat.freq) {
      var it = clone(item); it.date = toIso; it.done = false;
      return [stamp(it, now)];
    }
    var series = skipDate(item, fromIso, now);
    var copy = clone(item);
    copy.id = newId; copy.date = toIso; copy.repeat = null; copy.done = false;
    delete copy.doneDates; delete copy.skipDates;
    copy.created = (now || new Date()).toISOString();
    return [series, stamp(copy, now)];
  }
  function tombstone(item, now) {
    return stamp({ id: item.id, deleted: true, created: item.created }, now);
  }

  function newId() {
    var c = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? crypto : null;
    var bytes = new Uint8Array(12);
    if (c) c.getRandomValues(bytes); else for (var i = 0; i < 12; i++) bytes[i] = Math.floor(Math.random() * 256);
    var s = '';
    for (var j = 0; j < bytes.length; j++) s += pad16(bytes[j]);
    return s;
  }
  function pad16(b) { var h = b.toString(16); return h.length < 2 ? '0' + h : h; }

  // Validate an item from the editor or from an imported/remote file. Returns an error string or null.
  function validateItem(it) {
    if (!it || typeof it.id !== 'string' || !it.id) return 'Missing id';
    if (it.deleted) return null;
    if (!it.title || !String(it.title).trim()) return 'Add a title';
    if (!isValidISO(it.date)) return 'Pick a valid date';
    if (isNote(it)) {
      if (it.start || it.end) return 'Day notes have no time';
      if (it.repeat) return 'Day notes do not repeat';
      return null;
    }
    var t = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (it.start && !t.test(it.start)) return 'Start time must be HH:MM';
    if (it.end && !t.test(it.end)) return 'End time must be HH:MM';
    if (it.end && !it.start) return 'Set a start time before an end time';
    if (it.start && it.end && minutes(it.end) <= minutes(it.start)) return 'End time must be after the start time';
    if (it.repeat) {
      if (['daily', 'weekly', 'monthly', 'yearly'].indexOf(it.repeat.freq) < 0) return 'Unknown repeat';
      if (it.repeat.until && !isValidISO(it.repeat.until)) return 'Pick a valid repeat end date';
      if (it.repeat.until && it.repeat.until < it.date) return 'Repeat end date is before the start date';
    }
    return null;
  }

  // ---------- Merge for sync ----------
  // Per item, the newer "updated" wins. Equal stamps keep the local copy.
  function mergeItems(local, remote) {
    var byId = {}, i, it;
    for (i = 0; i < remote.length; i++) { it = remote[i]; if (it && it.id) byId[it.id] = it; }
    for (i = 0; i < local.length; i++) {
      it = local[i];
      if (!it || !it.id) continue;
      var r = byId[it.id];
      if (!r || String(it.updated || '') >= String(r.updated || '')) byId[it.id] = it;
    }
    var out = [];
    for (var k in byId) if (Object.prototype.hasOwnProperty.call(byId, k)) out.push(byId[k]);
    out.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    return out;
  }
  function purgeTombstones(items, now, days) {
    var cutoff = new Date((now || new Date()).getTime() - (days || 90) * DAY_MS).toISOString();
    return items.filter(function (it) { return !(it.deleted && String(it.updated || '') < cutoff); });
  }
  function canonical(items) {
    var sorted = items.slice().sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    return JSON.stringify(sorted);
  }

  // ---------- Week/day layout: lanes for overlapping timed items ----------
  // Input: occurrences with item.start. Output: [{ occ, top, height, lane, lanes }] in minutes.
  function layoutTimed(occs, minLen) {
    minLen = minLen || 30;
    var ev = occs.filter(function (o) { return minutes(o.item.start) !== null; }).map(function (o) {
      var s = minutes(o.item.start);
      var e = minutes(o.item.end);
      if (e === null || e <= s) e = s + minLen;
      return { occ: o, start: s, end: Math.max(e, s + minLen), lane: 0, lanes: 1 };
    });
    ev.sort(function (a, b) { return a.start - b.start || b.end - a.end; });
    var groups = [], cur = [], curEnd = -1;
    ev.forEach(function (e) {
      if (cur.length && e.start >= curEnd) { groups.push(cur); cur = []; curEnd = -1; }
      cur.push(e); curEnd = Math.max(curEnd, e.end);
    });
    if (cur.length) groups.push(cur);
    groups.forEach(function (g) {
      var laneEnds = [];
      g.forEach(function (e) {
        var l = 0;
        while (l < laneEnds.length && laneEnds[l] > e.start) l++;
        e.lane = l; laneEnds[l] = e.end;
      });
      g.forEach(function (e) { e.lanes = laneEnds.length; });
    });
    return ev.map(function (e) {
      return { occ: e.occ, top: e.start, height: Math.min(e.end, 1440) - e.start, lane: e.lane, lanes: e.lanes };
    });
  }

  var Core = {
    pad: pad, toISO: toISO, parseISO: parseISO, isValidISO: isValidISO, addDays: addDays, diffDays: diffDays,
    daysInMonth: daysInMonth, weekday: weekday, startOfWeek: startOfWeek, weekDays: weekDays, monthGrid: monthGrid,
    minutes: minutes, isNote: isNote, occursOn: occursOn, isDoneOn: isDoneOn, occurrencesOn: occurrencesOn,
    occurrencesInRange: occurrencesInRange, overdueList: overdueList, markDone: markDone, skipDate: skipDate,
    reschedule: reschedule, tombstone: tombstone, newId: newId, validateItem: validateItem,
    mergeItems: mergeItems, purgeTombstones: purgeTombstones, canonical: canonical, layoutTimed: layoutTimed,
    OVERDUE_LOOKBACK_DAYS: OVERDUE_LOOKBACK_DAYS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  else root.Core = Core;
})(this);
