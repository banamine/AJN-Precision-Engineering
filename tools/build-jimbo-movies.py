#!/usr/bin/env python3
"""Build src/data/jimboMovies.json from the 2026-12-08 inventory CSV and live Archive metadata.
Usage (repo root): python tools/build-jimbo-movies.py --csv "Claude outputs/jimbo_filmcans_inventory_2026-12-08.csv" --genre War
Writes nothing if any selected title cannot be resolved. Never stores uploader account details."""
import argparse, csv, glob, html, json, re, sys, time, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor

UA = {'User-Agent': 'AJN-tool/1.0'}

def fetch(identifier):
    req = urllib.request.Request('https://archive.org/metadata/' + identifier, headers=UA)
    for attempt in range(3):
        try:
            return json.load(urllib.request.urlopen(req, timeout=40))
        except Exception:
            if attempt == 2:
                raise
            time.sleep(3)

def seconds(v):
    total = 0.0
    for part in str(v or 0).split(':'):
        total = total * 60 + float(part)
    return total

def clean(description, title):
    if isinstance(description, list):
        description = ' '.join(description)
    t = html.unescape(re.sub(r'<[^>]+>', ' ', str(description or '')))
    t = re.split(r'(?i)\b(i do not own|i don\'t own|no copyright|copyright disclaimer|all rights|disclaimer)\b', t)[0]
    t = re.sub(r'\S+@\S+|https?://\S+', ' ', t)
    t = re.sub(r'\s+', ' ', t).strip()
    bare = re.sub(r'\s*\(.*?\)\s*', ' ', title).strip()
    if bare and t.lower().startswith(bare.lower()):
        t = t[len(bare):].lstrip(' :.-')
    if len(t) < 40:
        return ''
    if len(t) > 500:
        t = t[:500].rsplit(' ', 1)[0] + '…'
    return t

def badge(country):
    if country.startswith('British'): return 'British'
    if country.startswith(('American', 'United States')): return 'American'
    if country.startswith('Australia'): return 'Aussie Film'
    return ''

def key(t):
    return re.sub(r'\W', '', re.sub(r'\(?\b(19|20)\d\d\b[^)]*\)?', '', t).lower())

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--csv', required=True)
    ap.add_argument('--genre', action='append', required=True)
    ap.add_argument('--out', default='src/data/jimboMovies.json')
    a = ap.parse_args()
    existing = {}
    for fn in glob.glob('src/data/classicMoviesCatalog.json') + glob.glob('src/data/genre/*movies*Catalog.json') + glob.glob('src/data/classicWesternsCatalog.json'):
        for x in json.load(open(fn, encoding='utf-8'))['assets']:
            existing.setdefault(key(x['title']), []).append(x)
    items = []
    rows = [r for r in csv.DictReader(open(a.csv, encoding='utf-8-sig'))
            if r['genre'] in a.genre and r['type'] == 'movie' and r['status'] == 'ok']
    with ThreadPoolExecutor(10) as pool:
        metadata = list(pool.map(lambda r: fetch(r['identifier']), rows))
    for row, d in zip(rows, metadata):
        if row['genre'].startswith('Unsorted'):
            row['genre'] = 'Drama and Romance'
        md = d.get('metadata', {})
        year = int(row['year']) if row['year'] else None
        base = dict(identifier=row['identifier'], title=row['title'].strip(), year=year, genre=row['genre'],
                    badge=badge(row['country']), description=clean(md.get('description'), row['title']))
        if row['in_app'] == 'same title+year':
            match = [x for x in existing.get(key(row['title']), []) if str(year) in x['title'] + x['archivePath']]
            if not match:
                print('duplicate match not confirmed, keeping own copy:', row['identifier'])
                row['in_app'] = ''
            else:
                items.append(dict(base, inGuide=True, archivePath=match[0]['archivePath'],
                                  durationSeconds=match[0]['durationSeconds']))
                continue
        files = [f for f in d.get('files', []) if f['name'].lower().endswith(('.mp4', '.m4v')) and f.get('private') != 'true']
        if d.get('is_dark') or not files:
            sys.exit('no public MP4: ' + row['identifier'])
        f = max(files, key=lambda x: (seconds(x.get('length')) > 0, x.get('source') == 'derivative', seconds(x.get('length'))))
        items.append(dict(base, inGuide=False, file=f['name'],
                          archivePath='/download/%s/%s' % (row['identifier'], urllib.parse.quote(f['name'])),
                          durationSeconds=round(seconds(f.get('length')))))
    if not items or any(i['durationSeconds'] <= 0 for i in items):
        sys.exit('empty selection or missing running time; nothing written')
    items.sort(key=lambda i: i['title'].lower())
    json.dump({'schema': 'ajn.jimboMovies.v1', 'source': '@jimbo_s_filmcans', 'items': items},
              open(a.out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(len(items), 'titles written,', sum(i['inGuide'] for i in items), 'already in guide')

if __name__ == '__main__':
    main()
