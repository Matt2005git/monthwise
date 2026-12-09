# Monthwise

Month-view calendar that installs as an app on Windows and Android from the browser. Each day of the month grid lists its items in small text, week and day time grids sit one click away, and an overdue panel keeps missed items in view until you mark them done, move them or delete them.

- Day notes: notes on a date that never go overdue and stay until you delete them.
- Works offline after the first visit. All data stays on the device.
- Optional sync between devices through a private GitHub repository of your own, using a fine-grained token you paste into Settings. The token is encrypted on the device and never leaves it except in calls to api.github.com.
- No server, no account other than GitHub for sync, no analytics.

## Install

- Windows (Edge or Chrome): open the site, click the install icon at the right of the address bar (or menu > Apps > Install this site as an app), Install.
- Android (Chrome): open the site, three-dot menu > "Add to home screen" or "Install app", Install.

## Sync setup

1. Create a private repository, for example `monthwise-data`, with a README.
2. GitHub > Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token. Repository access: only `monthwise-data`. Permissions: Contents, Read and write. Expiry: up to 366 days.
3. In Monthwise: gear button > Sync with GitHub > owner, repository, token > Save and sync. Repeat on each device.

Per item, the newest edit wins. Each sync that changes something is a commit, so the data repository's history is a backup.

## Files

| File | Purpose |
|---|---|
| index.html, styles.css, app.js | Interface |
| core.js | Dates, repeats, overdue rules, merge (no DOM, unit tested) |
| sync.js | GitHub contents API sync |
| bridge.js | Device storage, token encryption (non-extractable WebCrypto key in IndexedDB), file export and import, landscape lock, offline worker registration |
| sw.js | Offline worker: network first, caches only good responses, serves the last good copy on network failure or error status |
| manifest.webmanifest, icon-*.png | Install metadata |
| fonts/ | Figtree and Fraunces, SIL Open Font License |
| tests/core.test.js | 36 unit tests: `node --test tests/core.test.js` |
| tests/pwa_test.py | Browser test: install, offline reload, 404 site, dead server, token encryption, phone widths: `python3 tests/pwa_test.py` |
| tools/make_icons.py | Regenerates the icons |

## Release

1. Edit, run both tests.
2. Bump `VERSION` in app.js and `CACHE` in sw.js, add a CHANGELOG entry.
3. Commit and push to `main`. GitHub Pages serves it within a few minutes. Installed apps pick it up on the next launch with a connection.
