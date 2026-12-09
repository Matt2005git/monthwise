# Browser test for the installed-app behaviour. Run from the repo root: python3 tests/pwa_test.py
# Needs: pip install playwright, and Chrome at /usr/bin/google-chrome (or set CHROME=path).
import os, subprocess, sys, time, shutil, tempfile, json
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
PORT = 8799
fails = []

def check(name, ok, detail=''):
    print(('PASS ' if ok else 'FAIL ') + name + (' ' + detail if detail else ''))
    if not ok: fails.append(name)

def serve(directory):
    return subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'], cwd=directory,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

site = tempfile.mkdtemp()
for f in os.listdir(ROOT):
    if f in ('tests', 'tools', '.git'): continue
    src = os.path.join(ROOT, f)
    (shutil.copytree if os.path.isdir(src) else shutil.copy)(src, os.path.join(site, f))
srv = serve(site); time.sleep(0.8)
URL = 'http://localhost:%d/index.html' % PORT

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.goto(URL); page.wait_for_selector('.cell', timeout=8000)
    check('month grid renders', page.locator('.cell').count() in (28, 35, 42))

    # add an item through the editor
    page.click('text=+ New'); page.fill('#f-title', 'Test item'); page.click('text=Add item')
    page.wait_for_timeout(300)
    check('item added shows in month cell', page.locator('.chip', has_text='Test item').count() == 1)

    # add a repeating item for yesterday, weekly
    y = page.evaluate("Core.addDays(Core.toISO(new Date()), -1)")
    page.click('text=+ New'); page.fill('#f-title', 'Weekly thing'); page.fill('#f-date', y)
    page.select_option('#f-rep', 'weekly'); page.click('text=Add item'); page.wait_for_timeout(300)
    check('yesterday repeating item is overdue', page.locator('.od-row', has_text='Weekly thing').count() == 1)

    # day note: add for yesterday, shows in the cell, not in overdue, survives reload
    page.click('text=+ Note'); page.fill('#f-title', 'Note kept'); page.fill('#f-date', y)
    page.click('text=Add note'); page.wait_for_timeout(300)
    check('day note shows in month cell', page.locator('.chip.daynote', has_text='Note kept').count() == 1)
    check('day note not in overdue', page.locator('.od-row', has_text='Note kept').count() == 0)
    page.reload(); page.wait_for_selector('.cell', timeout=8000)
    check('day note kept after reload', page.locator('.chip.daynote', has_text='Note kept').count() == 1)
    page.locator('.chip.daynote', has_text='Note kept').click()
    check('note editor hides time and done', page.locator('text=Set a time').is_hidden())
    page.click('text=Cancel')

    # token is stored encrypted
    page.evaluate("Bridge.call('setSecret', {name:'githubToken', value:'github_pat_TESTVALUE123'})")
    stored = page.evaluate("localStorage.getItem('mw.secret.githubToken')")
    back = page.evaluate("Bridge.call('getSecret', {name:'githubToken'})")
    check('token not stored in plain text', stored is not None and 'TESTVALUE' not in stored)
    check('token decrypts', back == 'github_pat_TESTVALUE123')
    extractable = page.evaluate("""new Promise(r => { const q = indexedDB.open('monthwise-keys'); q.onsuccess = () => {
        const g = q.result.transaction('keys').objectStore('keys').get('secrets-v1'); g.onsuccess = () => r(g.result.extractable); }; })""")
    check('encryption key is non-extractable', extractable is False)

    # service worker installs
    ok = page.evaluate("""(async () => { for (let i = 0; i < 50; i++) { const r = await navigator.serviceWorker.getRegistration();
        if (r && r.active) return true; await new Promise(z => setTimeout(z, 100)); } return false; })()""")
    check('service worker active', ok)
    page.wait_for_timeout(500)

    # offline reload keeps app and data
    ctx.set_offline(True)
    page.goto(URL); page.wait_for_selector('.cell', timeout=8000)
    check('opens offline', page.locator('.cell').count() > 0)
    check('data kept after offline reload', page.locator('.chip', has_text='Test item').count() == 1)
    ctx.set_offline(False)

    # site returns 404 for everything: app still opens from cache
    srv.terminate(); srv.wait()
    empty = tempfile.mkdtemp(); srv = serve(empty); time.sleep(0.8)
    page.goto(URL); page.wait_for_selector('.cell', timeout=8000)
    check('opens when site returns 404', page.locator('.chip', has_text='Test item').count() == 1)

    # server gone
    srv.terminate(); srv.wait(); time.sleep(0.3)
    page.goto(URL); page.wait_for_selector('.cell', timeout=8000)
    check('opens when server unreachable', page.locator('.cell').count() > 0)

    # phone sizes (served again)
    srv = serve(site); time.sleep(0.8)
    for name, vp in (('phone landscape', {'width': 850, 'height': 390}), ('phone portrait', {'width': 390, 'height': 850})):
        pg = ctx.new_page(); pg.set_viewport_size(vp)
        pg.goto(URL); pg.wait_for_selector('.cell', timeout=8000)
        overflow = pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
        check(name + ' has no sideways overflow', not overflow)
        pg.close()

    manifest = json.load(open(os.path.join(ROOT, 'manifest.webmanifest')))
    check('manifest has 192 and 512 icons', {'192x192', '512x512'} <= {i['sizes'] for i in manifest['icons']})
    real = [e for e in errors if 'favicon' not in e and 'Failed to load resource' not in e]
    check('no script errors', not real, '; '.join(real[:3]))
    browser.close()
srv.terminate()
print('\n%d failed' % len(fails))
sys.exit(1 if fails else 0)
