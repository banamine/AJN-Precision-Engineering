"""Retro TV list builder. Reads the playlist CSV (columns: decade, year, category, youtube_id) and writes retro_tv.json -> copy to public/

  python from_csv.py my_playlist.csv                       # default: up to 2500 clips per decade and category, spread over the years
  python from_csv.py my_playlist.csv --max-per-channel 0   # keep every clip (about 4 MB; slower first load)
  python from_csv.py --selftest

Why a cap: the full list has 268,533 clips. Every viewer downloads this file once, and the app is rebuilt with it, so by default each
decade/category keeps an even spread across its years (the same pick every run). Nothing is invented: ids that are not 11 characters,
unknown decades and repeated ids are dropped and counted in the printed report."""
import argparse, csv, json, re, sys, zlib
from datetime import datetime, timezone

DEC = {'50s': '1950s', '60s': '1960s', '70s': '1970s', '80s': '1980s', '90s': '1990s', '00s': '2000s', '10s': '2010s'}
KINDS = ['drama', 'comedy', 'gameshows', 'talkshows', 'soaps', 'kids', 'cartoons', 'music', 'commercials', 'news', 'sports', 'trailers', 'movies', 'specials', 'other']
VID = re.compile(r'[A-Za-z0-9_-]{11}')

def kind_of(cat): k = re.sub(r'[^a-z]', '', (cat or '').lower()); return k if k in KINDS else None

def spread(by_year, cap):
    """keep at most `cap` ids, taking evenly from every year (stable: ids ordered by a hash, so a re-run gives the same list)"""
    for y in by_year: by_year[y].sort(key=lambda v: zlib.crc32(v.encode()))
    if not cap or sum(len(v) for v in by_year.values()) <= cap: return by_year
    out = {y: [] for y in by_year}; left = cap; years = sorted(by_year)
    while left > 0 and years:
        years = [y for y in years if len(out[y]) < len(by_year[y])]
        share = max(1, left // max(1, len(years)))
        for y in years:
            take = min(share, len(by_year[y]) - len(out[y]), left)
            out[y] += by_year[y][len(out[y]):len(out[y]) + take]; left -= take
            if left <= 0: break
    return {y: v for y, v in out.items() if v}

def build(rows, cap):
    seen, skipped, data = set(), {'bad id': 0, 'duplicate': 0, 'unknown decade': 0, 'unknown category': 0}, {}
    for r in rows:
        d = DEC.get((r.get('decade') or '').strip()); k = kind_of(r.get('category')); v = (r.get('youtube_id') or '').strip()
        if not d: skipped['unknown decade'] += 1; continue
        if not k: skipped['unknown category'] += 1; continue
        if not VID.fullmatch(v): skipped['bad id'] += 1; continue
        if v in seen: skipped['duplicate'] += 1; continue
        seen.add(v)
        y = (r.get('year') or '').strip(); y = y if re.fullmatch(r'\d{4}', y) else '0'
        data.setdefault(d, {}).setdefault(k, {}).setdefault(y, []).append(v)
    decades = []
    for d in DEC.values():
        chans = []
        for k in KINDS:
            years = spread(data.get(d, {}).get(k, {}), cap)
            if years: chans.append({'kind': k, 'years': {('' if y == '0' else y): ids for y, ids in sorted(years.items())}})
        if chans: decades.append({'id': d, 'channels': chans})
    return {'built': datetime.now(timezone.utc).isoformat(timespec='seconds'), 'decades': decades}, skipped

def selftest():
    rows = [{'decade': '80s', 'year': '1984', 'category': 'Music', 'youtube_id': f'aaaaaaaaa{i:02d}'} for i in range(10)]
    rows += [{'decade': '80s', 'year': '1985', 'category': 'Music', 'youtube_id': f'bbbbbbbbb{i:02d}'} for i in range(10)]
    rows += [{'decade': '80s', 'year': '1984', 'category': 'Music', 'youtube_id': 'aaaaaaaaa00'},   # duplicate
             {'decade': '80s', 'year': '1984', 'category': 'Music', 'youtube_id': 'short'},          # bad id
             {'decade': '40s', 'year': '1944', 'category': 'Music', 'youtube_id': 'ccccccccc00'},   # unknown decade
             {'decade': '90s', 'year': '1994', 'category': 'Game Shows', 'youtube_id': 'ddddddddd00'}]
    out, sk = build(rows, 0); bad = 0
    def check(n, got, want):
        nonlocal bad
        print('ok  ' if got == want else 'FAIL', n) if got == want else (print('FAIL', n, got, want), None); bad += got != want
    check('all kept', sum(len(i) for c in out['decades'][0]['channels'] for i in c['years'].values()), 20)
    check('skips counted', (sk['duplicate'], sk['bad id'], sk['unknown decade']), (1, 1, 1))
    check('game shows category', out['decades'][1]['channels'][0]['kind'], 'gameshows')
    cut, _ = build(rows, 8); ys = cut['decades'][0]['channels'][0]['years']
    check('cap is 8, spread over both years', (sum(len(v) for v in ys.values()), sorted(ys)), (8, ['1984', '1985']))
    check('same pick every run', build(rows, 8)[0]['decades'][0], cut['decades'][0])
    print('selftest', 'passed' if not bad else 'FAILED'); return not bad

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('csv', nargs='?'); ap.add_argument('--out', default='retro_tv.json')
    ap.add_argument('--max-per-channel', type=int, default=2500); ap.add_argument('--selftest', action='store_true'); a = ap.parse_args()
    if a.selftest: sys.exit(0 if selftest() else 1)
    if not a.csv: sys.exit('give the csv path:  python from_csv.py my_playlist.csv')
    with open(a.csv, encoding='utf-8-sig', newline='') as f: out, sk = build(csv.DictReader(f), a.max_per_channel)
    json.dump(out, open(a.out, 'w', encoding='utf-8'), separators=(',', ':'))
    n = sum(len(i) for d in out['decades'] for c in d['channels'] for i in c['years'].values())
    for d in out['decades']: print(d['id'], ', '.join(f"{c['kind']} {sum(len(i) for i in c['years'].values())}" for c in d['channels']))
    print('dropped:', sk); print(f'wrote {a.out}: {n} clips')
