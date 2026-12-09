/* Monthwise sync: one items.json file in a private GitHub repository, via the REST contents API. */
(function (root) {
  'use strict';
  var Core = root.Core || (typeof require !== 'undefined' ? require('./core.js') : null);

  var API = 'https://api.github.com';
  var FILE = 'items.json';

  function utf8ToB64(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64ToUtf8(b64) {
    var bin = atob(String(b64).replace(/\s/g, '')), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function SyncError(kind, message, status) {
    var e = new Error(message); e.kind = kind; e.status = status; return e;
  }

  function headers(token) {
    return {
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/vnd.github+json'
    };
  }

  function explain(status, body) {
    if (status === 401) return SyncError('auth', 'GitHub rejected the token. It may have expired. Paste a new token in Settings.', status);
    if (status === 403 || status === 429) {
      if (/rate limit/i.test(body || '')) return SyncError('rate', 'GitHub rate limit reached. Sync retries in a few minutes.', status);
      return SyncError('auth', 'The token lacks access to this repository. Give it Contents read and write.', status);
    }
    if (status === 404) return SyncError('repo', 'Repository not found. Check the owner and name in Settings, and that the token covers it.', status);
    return SyncError('http', 'GitHub returned error ' + status + '.', status);
  }

  // Read items.json. Returns { items, sha } with sha null when the file does not exist yet.
  async function readRemote(cfg, token, fetchFn) {
    var url = API + '/repos/' + encodeURIComponent(cfg.owner) + '/' + encodeURIComponent(cfg.repo) +
      '/contents/' + FILE + '?t=' + Date.now();
    var res;
    try { res = await fetchFn(url, { method: 'GET', headers: headers(token), cache: 'no-store' }); }
    catch (e) { throw SyncError('offline', 'No connection to GitHub. Your changes are saved on this device.'); }
    if (res.status === 404) {
      // 404 means either "no file yet" or "no repo". Check the repo itself to tell them apart.
      var repoRes = await fetchFn(API + '/repos/' + encodeURIComponent(cfg.owner) + '/' + encodeURIComponent(cfg.repo),
        { method: 'GET', headers: headers(token), cache: 'no-store' });
      if (repoRes.status === 200) return { items: [], sha: null };
      throw explain(repoRes.status, await repoRes.text());
    }
    if (res.status !== 200) throw explain(res.status, await res.text());
    var meta = await res.json();
    var text = meta.content ? b64ToUtf8(meta.content) : '';
    var items = [];
    if (text.trim()) {
      var parsed = JSON.parse(text);
      items = Array.isArray(parsed) ? parsed : (parsed.items || []);
    }
    return { items: items, sha: meta.sha };
  }

  async function writeRemote(cfg, token, items, sha, device, fetchFn) {
    var url = API + '/repos/' + encodeURIComponent(cfg.owner) + '/' + encodeURIComponent(cfg.repo) + '/contents/' + FILE;
    var body = {
      message: 'Sync from ' + (device || 'Monthwise'),
      content: utf8ToB64(JSON.stringify({ schema: 1, items: items }, null, 1))
    };
    if (sha) body.sha = sha;
    var res;
    try {
      res = await fetchFn(url, {
        method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, headers(token)),
        body: JSON.stringify(body)
      });
    } catch (e) { throw SyncError('offline', 'No connection to GitHub. Your changes are saved on this device.'); }
    if (res.status === 409 || res.status === 422) return { conflict: true };
    if (res.status !== 200 && res.status !== 201) throw explain(res.status, await res.text());
    var j = await res.json();
    return { conflict: false, sha: j.content && j.content.sha };
  }

  // Full sync. Returns { items, uploaded } where items is the merged list to store locally.
  async function syncNow(localItems, cfg, token, device, fetchFn, now) {
    if (!cfg || !cfg.owner || !cfg.repo) throw SyncError('setup', 'Sync is off. Add your GitHub repository in Settings.');
    if (!token) throw SyncError('setup', 'Sync is off. Paste your GitHub token in Settings.');
    fetchFn = fetchFn || root.fetch.bind(root);
    for (var attempt = 0; attempt < 4; attempt++) {
      var remote = await readRemote(cfg, token, fetchFn);
      var merged = Core.purgeTombstones(Core.mergeItems(localItems, remote.items), now || new Date(), 90);
      if (remote.sha && Core.canonical(merged) === Core.canonical(remote.items)) {
        return { items: merged, uploaded: false };
      }
      var w = await writeRemote(cfg, token, merged, remote.sha, device, fetchFn);
      if (!w.conflict) return { items: merged, uploaded: true };
      localItems = merged; // the other device saved first: read again and merge on top
    }
    throw SyncError('conflict', 'Another device kept saving at the same time. Sync retries shortly.');
  }

  var Sync = { syncNow: syncNow, utf8ToB64: utf8ToB64, b64ToUtf8: b64ToUtf8, FILE: FILE };
  if (typeof module !== 'undefined' && module.exports) module.exports = Sync;
  else root.Sync = Sync;
})(typeof window !== 'undefined' ? window : globalThis);
