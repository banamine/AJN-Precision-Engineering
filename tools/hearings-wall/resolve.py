"""Hearings wall list builder. Run on YOUR PC (needs internet + yt-dlp).  Output: hearings_wall.json -> copy to public/

  pip install yt-dlp
  python resolve.py --selftest            # offline check of the filtering rules (no internet needed)
  python resolve.py --limit 3             # tiny live test: 3 videos per outlet/search
  python resolve.py                       # full run (slow the first time; progress is cached in resolved.jsonl)
  python resolve.py --include-live        # also keep live streams (the page lists them last)

What it does: reads each outlet's Videos + Shorts tabs and the search phrases in sources.json, keeps only items whose
title looks like a congressional hearing, newer than 'days', between min_sec and max_sec long (default 10 s .. 12 min),
checks that the owner allows embedding, removes duplicates, and writes hearings_wall.json (+ hearings_report.txt).
Nothing is invented: an outlet or search that fails is named in the report and in the console, not skipped silently."""
import argparse, json, os, re, sys, time, urllib.request, urllib.error
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
HEARING = re.compile(r'\b(hearing|hearings|senate|senator|senators|house committee|committee|congress|congressional|testif\w+|testimony|grill\w*|questioned|confirmation|subpoena\w*|lawmakers?|capitol hill|oversight)\b', re.I)
BAD = re.compile(r'\b(reaction|reacts? to|compilation|podcast|full episode|24/7|livestream replay|asmr|trailer|movie|season \d+)\b', re.I)

def norm(s): return re.sub(r'[^a-z0-9]+', ' ', (s or '').lower()).strip()

def outlet_for(channel, outlets):
    """Canonical outlet name for a channel name; unknown channels keep their own name."""
    c = norm(channel)
    for o in outlets:
        if c == norm(o['name']) or any(a and re.search(r'(^| )' + re.escape(norm(a)) + r'( |$)', c) for a in o.get('aliases', [])):
            return o['name']
    return (channel or 'Unknown').strip() or 'Unknown'

def to_iso(info):
    ts = info.get('timestamp') or info.get('release_timestamp')
    if ts: return datetime.fromtimestamp(ts, tz=timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    d = info.get('upload_date')
    if d and re.fullmatch(r'\d{8}', d): return f'{d[:4]}-{d[4:6]}-{d[6:]}'
    return None

def title_ok(title):
    t = title or ''
    return bool(HEARING.search(t)) and not BAD.search(t)

def keep_basic(info, cfg, include_live, now):
    """Cheap checks on a flat listing entry. Returns (ok, reason). Duration may be unknown (None) at this stage."""
    if not title_ok(info.get('title')): return False, 'title is not a hearing'
    live = info.get('live_status') in ('is_live', 'is_upcoming') or info.get('is_live') is True
    if live and not include_live: return False, 'live stream'
    d = info.get('duration')
    if not live and d is not None and not (cfg['min_sec'] <= d <= cfg['max_sec']): return False, f'length {int(d)}s outside {cfg["min_sec"]}-{cfg["max_sec"]}s'
    return True, ''

def keep_full(info, cfg, include_live, now):
    """Checks on the full record (has date, duration, embeddability)."""
    ok, why = keep_basic(info, cfg, include_live, now)
    if not ok: return ok, why
    live = info.get('live_status') in ('is_live', 'is_upcoming') or info.get('is_live') is True
    if not live:
        d = info.get('duration')
        if d is None: return False, 'no duration'
        iso = to_iso(info)
        if iso:
            when = datetime.fromisoformat(iso.replace('Z', '+00:00'))
            if when.tzinfo is None: when = when.replace(tzinfo=timezone.utc)
            if now - when > timedelta(days=cfg['days']): return False, f'older than {cfg["days"]} days'
    if info.get('playable_in_embed') is False: return False, 'embedding disabled'
    if info.get('availability') not in (None, 'public', 'unlisted'): return False, f'availability {info.get("availability")}'
    return True, ''

def to_row(info, outlets):
    live = info.get('live_status') in ('is_live', 'is_upcoming') or info.get('is_live') is True
    vid = info.get('id')
    url = info.get('webpage_url') or ''
    return {
        'vid': vid,
        'title': (info.get('title') or '').strip(),
        'outlet': outlet_for(info.get('channel') or info.get('uploader'), outlets),
        'channel': info.get('channel') or info.get('uploader') or '',
        'published': to_iso(info),
        'dur': 0 if live else int(info.get('duration') or 0),
        'short': '/shorts/' in url or (not live and 0 < (info.get('duration') or 0) <= 60 and (info.get('height') or 0) > (info.get('width') or 0)),
        'live': bool(live),
        'embed_verified': info.get('playable_in_embed') if info.get('playable_in_embed') is not None else None,
    }

def oembed_ok(vid):
    url = f'https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v={vid}'
    try:
        urllib.request.urlopen(url, timeout=10); return True
    except urllib.error.HTTPError as e:
        return False if e.code in (401, 403, 404) else None   # None = unknown, kept
    except Exception:
        return None

def selftest():
    cfg = {'min_sec': 10, 'max_sec': 720, 'days': 30}
    now = datetime(2026, 12, 5, tzinfo=timezone.utc)
    outlets = [{'name': 'CBS News', 'aliases': ['cbs news']}, {'name': 'MS NOW', 'aliases': ['ms now', 'msnbc']}, {'name': 'TIME', 'aliases': ['time']}]
    good = {'id': 'abcdefghijk', 'title': 'Senate hearing: Bondi grilled by senators', 'duration': 95, 'upload_date': '20261203', 'channel': 'CBS News', 'webpage_url': 'https://www.youtube.com/watch?v=abcdefghijk', 'playable_in_embed': True}
    checks = [
        ('good clip kept', keep_full(good, cfg, False, now)[0] is True),
        ('not a hearing title', keep_full({**good, 'title': 'Best pasta recipes'}, cfg, False, now)[0] is False),
        ('reaction video dropped', keep_full({**good, 'title': 'Reaction to the Senate hearing'}, cfg, False, now)[0] is False),
        ('over 12 minutes dropped', keep_full({**good, 'duration': 721}, cfg, False, now)[0] is False),
        ('exactly 12:00 kept', keep_full({**good, 'duration': 720}, cfg, False, now)[0] is True),
        ('too short dropped', keep_full({**good, 'duration': 5}, cfg, False, now)[0] is False),
        ('older than 30 days dropped', keep_full({**good, 'upload_date': '20261001'}, cfg, False, now)[0] is False),
        ('embed disabled dropped', keep_full({**good, 'playable_in_embed': False}, cfg, False, now)[0] is False),
        ('private dropped', keep_full({**good, 'availability': 'needs_auth'}, cfg, False, now)[0] is False),
        ('live dropped by default', keep_full({**good, 'live_status': 'is_live', 'duration': None}, cfg, False, now)[0] is False),
        ('live kept with --include-live', keep_full({**good, 'live_status': 'is_live', 'duration': None}, cfg, True, now)[0] is True),
        ('unknown duration dropped in full record', keep_full({**good, 'duration': None}, cfg, False, now)[0] is False),
        ('outlet alias: MSNBC -> MS NOW', outlet_for('MSNBC', outlets) == 'MS NOW'),
        ('outlet exact', outlet_for('CBS News', outlets) == 'CBS News'),
        ('alias does not match inside a word', outlet_for('Sometimes News', outlets) == 'Sometimes News'),
        ('unknown channel keeps its name', outlet_for('Some Other Channel', outlets) == 'Some Other Channel'),
        ('row fields', to_row(good, outlets)['outlet'] == 'CBS News' and to_row(good, outlets)['dur'] == 95 and to_row(good, outlets)['published'] == '2026-12-03'),
        ('short detected from url', to_row({**good, 'webpage_url': 'https://www.youtube.com/shorts/abcdefghijk'}, outlets)['short'] is True),
    ]
    bad = [n for n, ok in checks if not ok]
    for n, ok in checks: print('ok  ' if ok else 'FAIL', n)
    print(f'{len(checks) - len(bad)}/{len(checks)} passed')
    return 1 if bad else 0

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--selftest', action='store_true')
    ap.add_argument('--limit', type=int, default=0, help='max entries per outlet tab / search (testing)')
    ap.add_argument('--include-live', action='store_true')
    ap.add_argument('--sources', default=os.path.join(HERE, 'sources.json'))
    ap.add_argument('--out', default='hearings_wall.json')
    a = ap.parse_args()
    if a.selftest: sys.exit(selftest())
    import yt_dlp
    cfg = json.load(open(a.sources, encoding='utf-8')); outlets = cfg['outlets']
    now = datetime.now(timezone.utc)
    cache = {}
    if os.path.exists('resolved.jsonl'):
        for l in open('resolved.jsonl', encoding='utf-8'):
            try: r = json.loads(l); cache[r['id']] = r
            except Exception: pass
    report, rows, cand, shorts_ids = [], {}, {}, set()

    def listing(url, n, label):
        opts = {'quiet': True, 'no_warnings': True, 'skip_download': True, 'extract_flat': 'in_playlist', 'playlistend': n, 'ignoreerrors': True}
        try:
            with yt_dlp.YoutubeDL(opts) as y: info = y.extract_info(url, download=False)
        except Exception as e:
            report.append(f'FAILED  {label}: {e}'); print('FAILED', label, e); return []
        ents = [e for e in (info or {}).get('entries', []) if e and e.get('id')]
        if not ents: report.append(f'FAILED  {label}: no entries returned (wrong url, or YouTube refused)'); print('FAILED', label, '(no entries)')
        return ents

    for o in outlets:
        n = a.limit or cfg['per_outlet']
        for tab in ('videos', 'shorts'):
            ents = listing(f'{o["url"].rstrip("/")}/{tab}', n, f'{o["name"]} /{tab}')
            for e in ents:
                e.setdefault('channel', o['name'])
                ok, _ = keep_basic(e, cfg, a.include_live, now)
                if ok:
                    cand.setdefault(e['id'], e)
                    if tab == 'shorts': shorts_ids.add(e['id'])
    for q in cfg['searches']:
        n = a.limit or cfg['per_search']
        for e in listing(f'ytsearchdate{n}:{q}', n, f'search "{q}"'):
            ok, _ = keep_basic(e, cfg, a.include_live, now)
            if ok: cand.setdefault(e['id'], e)
    print(f'{len(cand)} candidate clips; fetching details (cached ones are skipped)...')

    dropped = {}
    for i, (vid, e) in enumerate(cand.items(), 1):
        info = cache.get(vid)
        if info is None:
            try:
                with yt_dlp.YoutubeDL({'quiet': True, 'no_warnings': True, 'skip_download': True, 'noplaylist': True}) as y:
                    info = y.extract_info(f'https://www.youtube.com/watch?v={vid}', download=False)
            except Exception as ex:
                dropped[vid] = f'details failed: {str(ex)[:80]}'; continue
            keep = {k: info.get(k) for k in ('id', 'title', 'duration', 'upload_date', 'timestamp', 'release_timestamp', 'channel', 'uploader', 'webpage_url', 'playable_in_embed', 'availability', 'live_status', 'is_live', 'width', 'height')}
            with open('resolved.jsonl', 'a', encoding='utf-8') as f: f.write(json.dumps(keep, ensure_ascii=False) + '\n')
            info = keep
            time.sleep(0.3)
        ok, why = keep_full(info, cfg, a.include_live, now)
        if not ok: dropped[vid] = why; continue
        row = to_row(info, outlets)
        if vid in shorts_ids: row['short'] = True      # it came from the outlet's Shorts tab
        if row['embed_verified'] is None: row['embed_verified'] = oembed_ok(vid)
        if row['embed_verified'] is False: dropped[vid] = 'embedding refused (oembed)'; continue
        rows[vid] = row
        if i % 20 == 0: print(f'  {i}/{len(cand)}')

    seen_titles, out = set(), []
    for r in sorted(rows.values(), key=lambda r: r['published'] or '', reverse=True):
        key = (r['outlet'], norm(r['title']))
        if key in seen_titles: continue          # same outlet re-uploaded the same title
        seen_titles.add(key); out.append(r)
    json.dump(out, open(a.out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    per = {}
    for r in out: per[r['outlet']] = per.get(r['outlet'], 0) + 1
    report.append(f'WROTE   {len(out)} clips -> {a.out}  (shorts: {sum(1 for r in out if r["short"])}, live: {sum(1 for r in out if r["live"])})')
    for o in outlets: report.append(f'{per.get(o["name"], 0):4d}  {o["name"]}' + ('   <-- none found: check its url in sources.json' if not per.get(o['name']) else ''))
    others = {k: v for k, v in per.items() if k not in {o['name'] for o in outlets}}
    if others: report.append('OTHER CHANNELS (from searches): ' + ', '.join(f'{k} {v}' for k, v in sorted(others.items(), key=lambda kv: -kv[1])[:15]))
    reasons = {}
    for w in dropped.values(): reasons[w.split(':')[0]] = reasons.get(w.split(':')[0], 0) + 1
    report.append('DROPPED ' + ', '.join(f'{k}: {v}' for k, v in sorted(reasons.items(), key=lambda kv: -kv[1])))
    open('hearings_report.txt', 'w', encoding='utf-8').write('\n'.join(report) + '\n')
    print('\n'.join(report))

if __name__ == '__main__':
    main()
