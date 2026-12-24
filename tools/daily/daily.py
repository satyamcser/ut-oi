"""Helper for the daily surprise (src/content/daily.json).

  python -I tools/daily/daily.py start            is it safe to add today's entry? what came before?
  python -I tools/daily/daily.py preview OUT.png  draw today's small object
  python -I tools/daily/daily.py publish          check everything, then push that one file

publish refuses to run if anything other than one new entry for today has changed.
"""
import datetime, glob, json, os, re, shutil, struct, subprocess, sys, tempfile, time, urllib.request, zlib

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FILE = 'src/content/daily.json'
REPO = 'satyamcser/ut-oi'
SITE = 'https://satyamcser.github.io/ut-oi/'
TODAY = datetime.date.today().isoformat()
SPOTS = ['benches', 'fence', 'trees', 'cafe', 'pavement']
VISUAL_DAYS = (1, 4, 6)  # Tuesday, Friday, Sunday
KINDS = ('open', 'guess', 'quiz')  # take turns, like the list in src/content/questions.ts


def stop(msg):
    print('STOP:', msg)
    sys.exit(1)


def git(*args, check=True):
    r = subprocess.run(['git', *args], cwd=ROOT, capture_output=True, text=True, encoding='utf-8')
    if check and r.returncode:
        stop(f'git {args[0]} failed: {r.stderr.strip()}')
    return r.stdout


def load():
    with open(os.path.join(ROOT, FILE), encoding='utf-8') as f:
        return json.load(f)['days']


def on_fresh_main():
    if git('branch', '--show-current').strip() != 'main':
        stop('the project is on another branch, so someone is working on it. Skip today.')
    git('fetch', '-q', 'origin', 'main')


def start():
    on_fresh_main()
    if git('status', '--porcelain').strip():
        stop('the project has unfinished changes. Leave them alone and skip today.')
    git('merge', '--ff-only', '-q', 'origin/main')
    if git('rev-parse', 'HEAD') != git('rev-parse', 'origin/main'):
        stop('there are commits here that were never published. Skip today.')
    days = load()
    if any(d['date'] == TODAY for d in days):
        stop('today already has a surprise. Nothing to do.')
    last = {d['prop']['spot']: d['date'] for d in days if d.get('prop')}
    now = datetime.date.today()
    print('OK. Today is', now.strftime('%A'), TODAY)
    print('Small object today:', 'YES, at spot "%s"' % min(SPOTS, key=lambda s: last.get(s, '')) if now.weekday() in VISUAL_DAYS else 'no')
    print('Tomorrow\'s question ("ask") must be of kind:', KINDS[((now - datetime.date(1970, 1, 1)).days + 1) % 3])
    print('Recent entries (do not repeat their ideas):')
    for d in days[-30:]:
        print(' ', d['date'], d['from'], d.get('item', ''), '|', ' / '.join(d['lines']), '|', d.get('prop', {}).get('name', ''), '|', d.get('ask', {}).get('q', ''))


def preview(out):
    prop = load()[-1].get('prop') or stop('the newest entry has no small object')
    cell, bg = 16, (224, 230, 236)
    rgb = {k: tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) for k, c in prop['colors'].items()}
    rows = ['.' * len(prop['rows'][0])] + prop['rows']
    raw = b''.join((b'\0' + bytes(v for ch in '.' + r + '.' for _ in range(cell) for v in rgb.get(ch, bg))) * cell for r in rows)
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    head = struct.pack('>IIBBBBB', (len(rows[0]) + 2) * cell, len(rows) * cell, 8, 2, 0, 0, 0)
    with open(out, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', head) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b''))
    print('wrote', out)


def node():
    found = shutil.which('node')
    fnm = sorted(glob.glob(os.path.expandvars(r'%APPDATA%\fnm\node-versions\v*\installation\node.exe')))
    return found or (fnm[-1] if fnm else stop('Node.js was not found'))


def checks():
    """Typecheck, tests and build, at the same time."""
    exe, dist = node(), tempfile.mkdtemp(prefix='ut-oi-daily-')
    jobs = {
        'typecheck': ['node_modules/typescript/bin/tsc', '-b'],
        'tests': ['node_modules/vitest/vitest.mjs', 'run'],
        'build': ['node_modules/vite/bin/vite.js', 'build', '--outDir', dist, '--emptyOutDir'],
    }
    run = {n: subprocess.Popen([exe, *a], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace') for n, a in jobs.items()}
    failed = []
    for name, p in run.items():
        out = p.communicate(timeout=300)[0]
        print(name, 'ok' if p.returncode == 0 else 'FAILED\n' + out[-2500:])
        if p.returncode:
            failed.append(name)
    shutil.rmtree(dist, ignore_errors=True)
    if failed:
        stop(', '.join(failed) + ' failed. Nothing was published.')


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'daily-check', 'Cache-Control': 'no-cache'})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode('utf-8')


def publish():
    on_fresh_main()
    if git('rev-parse', 'HEAD') != git('rev-parse', 'origin/main'):
        stop('GitHub and this computer differ. Nothing was published.')
    changed = [l[3:] for l in git('status', '--porcelain').splitlines()]
    if changed != [FILE]:
        stop(f'only {FILE} may change, but found: {changed}')
    before, after = json.loads(git('show', f'HEAD:{FILE}'))['days'], load()
    if after[:-1] != before or after[-1]['date'] != TODAY:
        stop('expected the old entries untouched plus exactly one new entry, dated today.')
    if 'ask' not in after[-1]:
        stop('today\'s entry has no question for tomorrow ("ask").')
    checks()
    git('add', '--', FILE)
    if git('diff', '--cached', '--name-only').split() != [FILE]:
        stop('something else was staged. Nothing was published.')
    git('commit', '-q', '-m', f'Daily surprise for {TODAY}', '-m', 'Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>')
    sha = git('rev-parse', 'HEAD').strip()
    if subprocess.run(['git', 'push', '-q', 'origin', 'main'], cwd=ROOT).returncode:
        git('reset', '-q', '--soft', 'HEAD~1')
        git('restore', '--staged', '--', FILE)
        stop('the push failed, so the commit was undone. Today\'s entry is still in the file: run publish again, or git restore that file.')
    print('pushed', sha[:7])
    for _ in range(24):
        time.sleep(10)
        try:
            page = get(f'{SITE}?v={int(time.time())}')
            script = re.search(r'assets/index-[\w-]+\.js', page).group(0)
            if TODAY in get(SITE + script):
                return print('LIVE: today\'s surprise is on the site.')
        except (OSError, AttributeError):
            pass
    print(f'Pushed, but not live after 4 minutes. See https://github.com/{REPO}/actions. The old version stays up meanwhile.')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    {'start': start, 'publish': publish, 'preview': lambda: preview(sys.argv[2])}.get(cmd, lambda: stop(__doc__))()
