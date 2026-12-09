/* Device services for the installed web app: saved data, encrypted token, file export and import,
   persistent storage, landscape lock, offline worker registration. Every call returns a Promise. */
(function (root) {
  'use strict';
  var STATE_KEY = 'mw.state';
  var DB_NAME = 'monthwise-keys', DB_STORE = 'keys', KEY_ID = 'secrets-v1';

  // ---------- token encryption ----------
  // The AES key is created non-extractable and kept in IndexedDB. Only this site can use it, and its raw
  // bytes cannot be read out. The ciphertext sits in localStorage.
  function openDb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(DB_STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idb(mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(DB_STORE, mode), out;
        var r = fn(tx.objectStore(DB_STORE));
        if (r) r.onsuccess = function () { out = r.result; };
        tx.oncomplete = function () { db.close(); resolve(out); };
        tx.onerror = function () { db.close(); reject(tx.error); };
      });
    });
  }
  function getKey(create) {
    return idb('readonly', function (s) { return s.get(KEY_ID); }).then(function (key) {
      if (key || !create) return key || null;
      return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']).then(function (k) {
        return idb('readwrite', function (s) { return s.put(k, KEY_ID); }).then(function () { return k; });
      });
    });
  }
  function b64(buf) { var s = '', bytes = new Uint8Array(buf); for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
  function unb64(str) { var s = atob(str), out = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }

  function setSecret(name, value) {
    var slot = 'mw.secret.' + name;
    if (!value) { localStorage.removeItem(slot); return Promise.resolve('ok'); }
    return getKey(true).then(function (key) {
      var iv = crypto.getRandomValues(new Uint8Array(12));
      return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(value)).then(function (ct) {
        localStorage.setItem(slot, b64(iv) + ':' + b64(ct));
        return 'ok';
      });
    });
  }
  function getSecret(name) {
    var slot = 'mw.secret.' + name, stored = localStorage.getItem(slot);
    if (!stored) return Promise.resolve(null);
    return getKey(false).then(function (key) {
      if (!key) throw new Error('missing key');
      var p = stored.split(':');
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(p[0]) }, key, unb64(p[1]));
    }).then(function (plain) { return new TextDecoder().decode(plain); })
      .catch(function () { localStorage.removeItem(slot); return null; }); // unreadable: paste the token again
  }

  // ---------- device name, for sync commit messages ----------
  function deviceName() {
    var ua = navigator.userAgent;
    if (/Android/i.test(ua)) return 'Android phone';
    if (/Windows/i.test(ua)) return 'Windows PC';
    if (/iPhone|iPad/i.test(ua)) return 'iPhone';
    if (/Mac/i.test(ua)) return 'Mac';
    return 'Browser';
  }

  // Landscape lock for month and week on phones. Fails quietly where the browser refuses, and the view still works.
  function setOrientation(mode) {
    var so = root.screen && root.screen.orientation;
    if (!so) return Promise.resolve('unsupported');
    var phone = root.matchMedia && root.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
    if (mode === 'landscape' && phone && so.lock) {
      return so.lock('landscape').then(function () { return 'locked'; }, function () { return 'unsupported'; });
    }
    try { if (so.unlock) so.unlock(); } catch (e) { }
    return Promise.resolve('unlocked');
  }

  function call(method, args) {
    args = args || {};
    try {
      switch (method) {
        case 'load': return Promise.resolve(localStorage.getItem(STATE_KEY));
        case 'save':
          try { localStorage.setItem(STATE_KEY, args.text); }
          catch (e) { return Promise.reject(new Error('device storage is full')); }
          return Promise.resolve('ok');
        case 'quarantine': {
          var bad = localStorage.getItem(STATE_KEY);
          if (bad != null) { localStorage.setItem(STATE_KEY + '.bad-' + Date.now(), bad); localStorage.removeItem(STATE_KEY); }
          return Promise.resolve('ok');
        }
        case 'getSecret': return getSecret(args.name);
        case 'setSecret': return setSecret(args.name, args.value);
        case 'device': return Promise.resolve(deviceName());
        case 'setOrientation': return setOrientation(args.mode);
        case 'persisted':
          if (!navigator.storage || !navigator.storage.persisted) return Promise.resolve('unknown');
          return navigator.storage.persisted().then(function (p) { return p ? 'yes' : 'no'; });
        case 'exportFile': {
          var a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([args.text], { type: 'application/json' }));
          a.download = args.name;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
          return Promise.resolve('ok');
        }
        case 'importFile': return new Promise(function (resolve, reject) {
          var inp = document.createElement('input');
          inp.type = 'file'; inp.accept = '.json,application/json';
          inp.onchange = function () {
            var f = inp.files[0];
            if (!f) return resolve(null);
            if (f.size > 20 * 1024 * 1024) return reject(new Error('file is larger than 20 MB'));
            f.text().then(resolve, reject);
          };
          inp.click();
        });
        default: return Promise.reject(new Error('Unknown call ' + method));
      }
    } catch (e) { return Promise.reject(e); }
  }

  // Ask the browser to keep this site's data when space runs low. Installed apps are usually granted it.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () { });

  // Offline worker (needs https, or localhost for testing)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    root.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () { }); });
  }

  root.Bridge = { call: call, kind: 'browser' };
})(window);
