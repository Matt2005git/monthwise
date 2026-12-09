// Run: node --test test/   (Node 18 or later). Known-answer tests for the calendar logic and sync.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');
const S = require('../sync.js');

const at = (iso, hhmm) => { const d = C.parseISO(iso); const [h, m] = (hhmm || '00:00').split(':'); d.setHours(+h, +m); return d; };
const item = (o) => Object.assign({ id: 'x' + Math.random(), title: 'T', date: '2027-01-10', start: '', end: '', updated: '2027-01-01T00:00:00.000Z' }, o);

test('month grid: January 2027, Sunday start, 27 Dec to 6 Feb in 6 rows (31 Jan is a Sunday)', () => {
  const g = C.monthGrid(2027, 0, 0);
  assert.equal(g[0], '2026-12-27');
  assert.equal(g.length, 42);
  assert.equal(g[41], '2027-02-06');
});
test('month grid: March 2027, Sunday start, 5 rows', () => {
  const g = C.monthGrid(2027, 2, 0);
  assert.equal(g[0], '2027-02-28');
  assert.equal(g.length, 35);
});
test('month grid: May 2027 Sunday start needs 6 rows', () => {
  const g = C.monthGrid(2027, 4, 0); // 1 May 2027 is a Saturday, 31 May a Monday
  assert.equal(g.length, 42);
  assert.equal(g[0], '2027-04-25');
});
test('month grid: February 2026 Sunday start is exactly 4 rows', () => {
  assert.equal(C.monthGrid(2026, 1, 0).length, 28);
});
test('month grid: Monday start', () => {
  assert.equal(C.monthGrid(2027, 0, 1)[0], '2026-12-28');
});
test('week days and leap year', () => {
  assert.deepEqual(C.weekDays('2024-02-29', 0), ['2024-02-25', '2024-02-26', '2024-02-27', '2024-02-28', '2024-02-29', '2024-03-01', '2024-03-02']);
  assert.equal(C.daysInMonth(2024, 1), 29);
  assert.equal(C.daysInMonth(2027, 1), 28);
});
test('diffDays across Sydney daylight saving start (5 Oct 2025)', () => {
  assert.equal(C.diffDays('2025-10-01', '2025-10-10'), 9);
  assert.equal(C.addDays('2025-10-04', 1), '2025-10-05');
  assert.equal(C.addDays('2025-10-05', 1), '2025-10-06');
});
test('ISO validation', () => {
  assert.ok(C.isValidISO('2027-02-28'));
  assert.ok(!C.isValidISO('2027-02-29'));
  assert.ok(!C.isValidISO('2027-2-3'));
});

test('repeat weekly every Monday', () => {
  const it = item({ date: '2027-01-04', repeat: { freq: 'weekly', interval: 1 } }); // Monday
  assert.ok(C.occursOn(it, '2027-01-11'));
  assert.ok(!C.occursOn(it, '2027-01-12'));
  assert.ok(!C.occursOn(it, '2026-12-28')); // before start
});
test('repeat every 2 weeks', () => {
  const it = item({ date: '2027-01-04', repeat: { freq: 'weekly', interval: 2 } });
  assert.ok(!C.occursOn(it, '2027-01-11'));
  assert.ok(C.occursOn(it, '2027-01-18'));
});
test('repeat monthly on the 1st', () => {
  const it = item({ date: '2027-01-01', repeat: { freq: 'monthly', interval: 1 } });
  assert.ok(C.occursOn(it, '2027-02-01'));
  assert.ok(C.occursOn(it, '2027-12-01'));
  assert.ok(!C.occursOn(it, '2027-02-02'));
});
test('repeat monthly on the 31st falls on last day of short months', () => {
  const it = item({ date: '2027-01-31', repeat: { freq: 'monthly', interval: 1 } });
  assert.ok(C.occursOn(it, '2027-02-28'));
  assert.ok(C.occursOn(it, '2027-04-30'));
  assert.ok(!C.occursOn(it, '2027-04-29'));
  assert.ok(C.occursOn(it, '2027-05-31'));
});
test('repeat yearly on 29 Feb', () => {
  const it = item({ date: '2024-02-29', repeat: { freq: 'yearly', interval: 1 } });
  assert.ok(C.occursOn(it, '2025-02-28'));
  assert.ok(C.occursOn(it, '2028-02-29'));
  assert.ok(!C.occursOn(it, '2028-02-28'));
});
test('repeat daily with end date and skipped date', () => {
  const it = item({ date: '2027-01-01', repeat: { freq: 'daily', interval: 1, until: '2027-01-05' }, skipDates: ['2027-01-03'] });
  const days = ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06'].map(d => C.occursOn(it, d));
  assert.deepEqual(days, [true, true, false, true, true, false]);
});

test('overdue: one-off before today, not done', () => {
  const now = at('2027-01-10', '09:00');
  const items = [item({ id: 'a', date: '2027-01-08' }), item({ id: 'b', date: '2027-01-08', done: true }), item({ id: 'c', date: '2027-01-11' })];
  assert.deepEqual(C.overdueList(items, now).map(o => o.item.id), ['a']);
});
test('overdue: timed item today turns overdue after its end time', () => {
  const it = item({ id: 'a', date: '2027-01-10', start: '08:00', end: '10:00' });
  assert.equal(C.overdueList([it], at('2027-01-10', '09:59')).length, 0);
  assert.equal(C.overdueList([it], at('2027-01-10', '10:00')).length, 1);
});
test('overdue: untimed item today is not overdue until tomorrow', () => {
  const it = item({ id: 'a', date: '2027-01-10' });
  assert.equal(C.overdueList([it], at('2027-01-10', '23:59')).length, 0);
  assert.equal(C.overdueList([it], at('2027-01-11', '00:00')).length, 1);
});
test('overdue: repeating item shows only its latest missed date', () => {
  const it = item({ id: 'gym', date: '2027-01-04', repeat: { freq: 'weekly', interval: 1 } });
  const o = C.overdueList([it], at('2027-01-20', '12:00'));
  assert.equal(o.length, 1);
  assert.equal(o[0].date, '2027-01-18');
});
test('overdue: repeating item with latest date done is not overdue', () => {
  let it = item({ id: 'gym', date: '2027-01-04', repeat: { freq: 'weekly', interval: 1 } });
  it = C.markDone(it, '2027-01-18', true, at('2027-01-20'));
  assert.equal(C.overdueList([it], at('2027-01-20', '12:00')).length, 0);
});
test('overdue: sorted oldest first, deleted items ignored', () => {
  const items = [item({ id: 'b', date: '2027-01-09' }), item({ id: 'a', date: '2027-01-02' }), { id: 'z', deleted: true, updated: '2027-01-05T00:00:00Z' }];
  assert.deepEqual(C.overdueList(items, at('2027-01-10')).map(o => o.item.id), ['a', 'b']);
});

test('reschedule one-off moves the date and clears done', () => {
  const [moved] = C.reschedule(item({ id: 'a', date: '2027-01-02', done: true }), '2027-01-02', '2027-01-15', 'new', at('2027-01-10'));
  assert.equal(moved.date, '2027-01-15');
  assert.equal(moved.done, false);
  assert.equal(moved.id, 'a');
});
test('reschedule repeating occurrence skips that date and creates a one-off copy', () => {
  const it = item({ id: 's', date: '2027-01-04', repeat: { freq: 'weekly', interval: 1 } });
  const [series, copy] = C.reschedule(it, '2027-01-04', '2027-01-06', 'n1', at('2027-01-05'));
  assert.ok(!C.occursOn(series, '2027-01-04'));
  assert.ok(C.occursOn(series, '2027-01-11'));
  assert.equal(copy.id, 'n1');
  assert.equal(copy.repeat, null);
  assert.ok(C.occursOn(copy, '2027-01-06'));
});

test('validation', () => {
  assert.equal(C.validateItem(item({ title: ' ' })), 'Add a title');
  assert.equal(C.validateItem(item({ start: '10:00', end: '09:00' })), 'End time must be after the start time');
  assert.equal(C.validateItem(item({ end: '09:00' })), 'Set a start time before an end time');
  assert.equal(C.validateItem(item({ start: '25:00' })), 'Start time must be HH:MM');
  assert.equal(C.validateItem(item({ repeat: { freq: 'weekly', until: '2026-01-01' } })), 'Repeat end date is before the start date');
  assert.equal(C.validateItem(item({ start: '09:00', end: '10:30' })), null);
});

test('merge: newer updated wins per item, tombstone beats older edit', () => {
  const local = [item({ id: 'a', title: 'local new', updated: '2027-01-02T00:00:00Z' }), item({ id: 'b', title: 'local old', updated: '2027-01-01T00:00:00Z' }), { id: 'c', deleted: true, updated: '2027-01-03T00:00:00Z' }];
  const remote = [item({ id: 'a', title: 'remote old', updated: '2027-01-01T00:00:00Z' }), item({ id: 'b', title: 'remote new', updated: '2027-01-02T00:00:00Z' }), item({ id: 'c', title: 'remote c', updated: '2027-01-02T00:00:00Z' }), item({ id: 'd', title: 'remote only' })];
  const m = C.mergeItems(local, remote);
  const by = Object.fromEntries(m.map(x => [x.id, x]));
  assert.equal(by.a.title, 'local new');
  assert.equal(by.b.title, 'remote new');
  assert.equal(by.c.deleted, true);
  assert.equal(by.d.title, 'remote only');
  assert.equal(m.length, 4);
});
test('purge removes tombstones older than 90 days only', () => {
  const now = new Date('2027-06-01T00:00:00Z');
  const items = [{ id: 'old', deleted: true, updated: '2027-02-01T00:00:00Z' }, { id: 'new', deleted: true, updated: '2027-05-01T00:00:00Z' }, item({ id: 'live', updated: '2020-01-01T00:00:00Z' })];
  assert.deepEqual(C.purgeTombstones(items, now, 90).map(x => x.id), ['new', 'live']);
});

test('layout: overlapping events get separate lanes', () => {
  const occ = (id, s, e) => ({ item: item({ id, start: s, end: e }), date: '2027-01-10' });
  const L = C.layoutTimed([occ('a', '09:00', '10:00'), occ('b', '09:30', '10:30'), occ('c', '11:00', '12:00')]);
  const by = Object.fromEntries(L.map(x => [x.occ.item.id, x]));
  assert.equal(by.a.lane, 0); assert.equal(by.b.lane, 1); assert.equal(by.a.lanes, 2);
  assert.equal(by.c.lane, 0); assert.equal(by.c.lanes, 1);
  assert.equal(by.a.top, 540); assert.equal(by.a.height, 60);
});

// ---------- sync against a fake GitHub ----------
function fakeGitHub(initial) {
  const state = { text: initial == null ? null : JSON.stringify({ schema: 1, items: initial }), sha: initial == null ? null : 'sha0', n: 0, puts: 0, raceOnce: null };
  const resp = (status, body) => ({ status, json: async () => body, text: async () => JSON.stringify(body) });
  const fn = async (url, opts) => {
    if (/\/repos\/[^/]+\/[^/]+$/.test(url)) return resp(200, {});
    if (opts.method === 'GET') {
      if (state.text == null) return resp(404, { message: 'Not Found' });
      return resp(200, { sha: state.sha, content: S.utf8ToB64(state.text) });
    }
    const body = JSON.parse(opts.body);
    if (state.raceOnce) { // another device writes between our read and write
      state.text = JSON.stringify({ schema: 1, items: state.raceOnce }); state.sha = 'race'; state.raceOnce = null;
    }
    if ((body.sha || null) !== state.sha) return resp(409, { message: 'sha mismatch' });
    state.text = S.b64ToUtf8(body.content); state.sha = 'sha' + (++state.n); state.puts++;
    return resp(200, { content: { sha: state.sha } });
  };
  return { state, fn };
}
const cfg = { owner: 'me', repo: 'cal' };

test('sync: first sync creates the file', async () => {
  const gh = fakeGitHub(null);
  const r = await S.syncNow([item({ id: 'a', title: 'Café ☕' })], cfg, 'tok', 'laptop', gh.fn);
  assert.equal(r.uploaded, true);
  assert.equal(JSON.parse(gh.state.text).items[0].title, 'Café ☕');
});
test('sync: nothing changed means no upload', async () => {
  const a = item({ id: 'a' });
  const gh = fakeGitHub([a]);
  const r = await S.syncNow([a], cfg, 'tok', 'laptop', gh.fn);
  assert.equal(r.uploaded, false);
  assert.equal(gh.state.puts, 0);
});
test('sync: conflict on write re-reads, merges both devices, and keeps both edits', async () => {
  const gh = fakeGitHub([item({ id: 'base' })]);
  gh.state.raceOnce = [item({ id: 'base' }), item({ id: 'phone', title: 'from phone', updated: '2027-01-05T00:00:00Z' })];
  const r = await S.syncNow([item({ id: 'base' }), item({ id: 'laptop', title: 'from laptop', updated: '2027-01-05T00:00:00Z' })], cfg, 'tok', 'laptop', gh.fn);
  const ids = JSON.parse(gh.state.text).items.map(x => x.id).sort();
  assert.deepEqual(ids, ['base', 'laptop', 'phone']);
  assert.deepEqual(r.items.map(x => x.id).sort(), ['base', 'laptop', 'phone']);
});
test('sync: 401 gives a token message', async () => {
  const fn = async () => ({ status: 401, json: async () => ({}), text: async () => 'Bad credentials' });
  await assert.rejects(S.syncNow([], cfg, 'tok', 'x', fn), (e) => e.kind === 'auth');
});
test('sync: network failure is reported as offline', async () => {
  const fn = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(S.syncNow([], cfg, 'tok', 'x', fn), (e) => e.kind === 'offline');
});
test('sync: missing settings', async () => {
  await assert.rejects(S.syncNow([], {}, 'tok', 'x', async () => null), (e) => e.kind === 'setup');
});

// ---------- day notes ----------
test('day note shows on its date, first in the day, never done', () => {
  const n = item({ id: 'n', kind: 'note', title: 'zz note', date: '2027-01-10' });
  const t = item({ id: 't', title: 'aa task', date: '2027-01-10', start: '08:00' });
  const occ = C.occurrencesOn([t, n], '2027-01-10');
  assert.deepEqual(occ.map(o => o.item.id), ['n', 't']);
  assert.equal(occ[0].done, false);
  assert.ok(!C.occursOn(n, '2027-01-11'));
});
test('day note is never overdue, even years later', () => {
  const n = item({ id: 'n', kind: 'note', date: '2020-01-01' });
  assert.equal(C.overdueList([n], at('2027-06-01', '12:00')).length, 0);
});
test('day note stays through tombstone purge until deleted', () => {
  const now = new Date('2027-06-01T00:00:00Z');
  const n = item({ id: 'n', kind: 'note', date: '2020-01-01', updated: '2020-01-01T00:00:00Z' });
  assert.equal(C.purgeTombstones([n], now, 90).length, 1);
  const gone = C.tombstone(n, now);
  assert.equal(gone.deleted, true);
  assert.equal(C.mergeItems([gone], [n])[0].deleted, true);
});
test('day note validation', () => {
  assert.equal(C.validateItem(item({ kind: 'note' })), null);
  assert.equal(C.validateItem(item({ kind: 'note', start: '09:00' })), 'Day notes have no time');
  assert.equal(C.validateItem(item({ kind: 'note', repeat: { freq: 'weekly' } })), 'Day notes do not repeat');
});
