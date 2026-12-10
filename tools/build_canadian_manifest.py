#!/usr/bin/env python3
"""Builds src/data/canadianTvManifest.json from REAL Archive.org metadata (no invented files).
Run where archive.org is reachable:  python3 build_canadian_manifest.py [outdir]
Reads catalog99.json next to this script. Writes canadianTvManifest.json and canadian_report.txt to outdir."""
import json, re, sys, os, time, unicodedata, urllib.request, urllib.parse, difflib, html

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else HERE
UA = {'User-Agent': 'ajn-canadian-manifest/1.0'}

def get(url, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.loads(r.read().decode('utf-8'))
        except Exception as e:
            err = e; time.sleep(1.5)
    raise err

def norm(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    s = s.lower().replace('&', 'and')
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()

CHANNELS = [
    ('can-drama', 'Canadian Drama & Romance', 'Canadian dramas, romances and coming-of-age films'),
    ('can-comedy', 'Canadian Comedy & Satire', 'Comedies, satires and crime caper comedies'),
    ('can-crime', 'Canadian Crime, Thriller & Noir', 'Thrillers, mysteries and classic noir'),
    ('can-history', 'Canadian History & Prestige', 'Historical dramas, biographies and prestige features'),
    ('can-indigenous', 'Indigenous Cinema', 'Films by and about Indigenous peoples'),
    ('can-genre', 'Canadian Sci-Fi, Horror & Cult', 'Sci-fi, horror, fantasy and cult late-night films'),
    ('can-family', 'Canadian Family & Adventure', 'Family films and adventure'),
    ('can-mounties', 'Mounties & Northern Matinees', 'Mountie serials, bush pilots and northern B-movies'),
    ('can-docs', 'Canadian Docs & Shorts', 'Documentaries, classic shorts and interstitials'),
]

def channel_for(genre, notes):
    g, t = genre.lower(), (genre + ' ' + notes).lower()
    if 'indigenous' in t or 'residential school' in t: return 'can-indigenous'
    if re.search(r'family|adventure', g): return 'can-family'
    if re.search(r'sci-fi|horror|vampire|supernatural|cyberpunk|fantasy|ballet', g): return 'can-genre'
    if re.search(r'crime|thriller|heist|mystery|noir', g): return 'can-crime'
    if re.search(r'histor|biograph|wwi|courtroom|western', g): return 'can-history'
    if re.search(r'comedy|satire', g): return 'can-comedy'
    return 'can-drama'

# (identifier-or-search, channel)  Search entries are title searches for ids that were truncated in the source list.
STANDALONE = [
    *[(i, 'can-history') for i in ['the-grey-fox-1982', '49thParallel', 'alien-thunder-donald-sutherland', 'the-trap-1966', 'sailor-of-the-king', 'a-difficult-year-2023-canadian-sub']],
    *[(i, 'can-crime') for i in ['WhisperingCity', 'johnny-stool-pigeon-1949', 'special-inspector-1938', 'What_Price_Vengeance_1937', 'UndercoverMen', 'cold-front-1989_202406', 'stateline-motel-lultima-chance', 'never-take-candy-from-a-stranger']],
    *[(i, 'can-genre') for i in ['Rituals1977', 'dark-realm-the-housesitter']],
    ('my.-bloody.-valentine.-1981.-dc.-remastered.-1080p.-blu-ray.x-265-rarbg', 'can-genre'), ('SEARCH:rolling vengeance 1987', 'can-genre'),
    *[(i, 'can-mounties') for i in ['renfrew_of_the_royal_mounted', 'OnTheGreatWhiteTrail', 'Sky_Bandits_1940', 'TheTrailBeyond1934', 'Bush_Pilot_1947', 'MasonoftheMounted', 'the_drifter', 'red_blood_of_courage', 'ValleyOfWantedMen', 'caryl_of_the_mountains', 'phantom_patrol', 'northwest_trail_ipod', 'neath-canadian-skies-1946', 'pMuSW733y7EMfJyy', 'mark_of_the_avenger_1938']],
    *[(i, 'can-docs') for i in ['nanookOfTheNorth1922', 'the-viking_1931', 'The_Corporation_', 'crossbar-1979', 'insidefightingchina', 'the-thrifty-pig-1941', 'donalds-decision-1942', 'freshhare1942_202003', 'ozzie-of-the-mounted-1928', 'canadian-capers-1931', 'AtomicWeatherman']],
]

def dur(v):
    if v is None: return 0
    s = str(v)
    if ':' in s:
        parts = [float(x) for x in s.split(':')]
        t = 0
        for p in parts: t = t * 60 + p
        return int(t)
    try: return int(float(s))
    except ValueError: return 0

PREF = ['h.264 IA', 'h.264', 'MPEG4', '512Kb MPEG4']  # Archive's own browser-safe h.264 first; never HiRes .mpeg4
def pick_video(files):
    cands = [f for f in files if f.get('name', '').lower().endswith(('.mp4', '.m4v')) and f.get('format') in PREF and int(f.get('size') or 0) > 0]
    if not cands: return None
    cands.sort(key=lambda f: (PREF.index(f['format']), -dur(f.get('length'))))
    return cands[0]

def pick_thumb(files, video=None):
    if video:
        t = sorted(f['name'] for f in files if f.get('name', '').startswith(video['name'] + '.thumbs/'))
        if t: return t[len(t) // 2]
    for f in files:
        if f.get('format') == 'Item Image' or f.get('name', '').endswith('__ia_thumb.jpg'): return f['name']
    t = [f['name'] for f in files if f.get('format') == 'Thumbnail']
    return t[len(t) // 2] if t else None

def clean(s, n=260):
    s = re.sub(r'<[^>]+>', ' ', html.unescape(s or ''))
    s = re.sub(r'\s+', ' ', s).strip()
    return s[:n]

def slug(s): return re.sub(r'[^a-z0-9]+', '-', norm(s)).strip('-')[:60]

report, items, problems = [], [], []

# ---- 99 features from the can-film-archive item ----------------------------------------------------------
cat = json.load(open(os.path.join(HERE, 'canadianCatalog99.json'), encoding='utf-8'))
meta = get('https://archive.org/metadata/can-film-archive')
files = meta['files']
byname = {}
for f in files:
    n = f.get('name', '')
    if '/' in n or not n.lower().endswith('.mp4'): continue
    base = re.sub(r'\.ia\.mp4$|\.mp4$', '', n, flags=re.I)
    base = re.sub(r'\s*\(\d{4}\)\s*$', '', base)
    byname.setdefault(norm(base), []).append(f)
used = set()
for row in cat:
    primary = re.sub(r'\s*\(.*?\)\s*', ' ', row['title']).strip()
    keys = [norm(row['title']), norm(primary)]
    alt = re.findall(r'\((.*?)\)', row['title'])
    keys += [norm(a) for a in alt]
    keys += [norm(re.sub(r'\baka\b.*', '', row['title']))]
    keys += [norm(primary + ' aka ' + a) for a in alt]
    hit = next((k for k in keys if k in byname), None)
    if not hit:
        m = difflib.get_close_matches(norm(primary), list(byname), n=1, cutoff=0.82)
        hit = m[0] if m else None
    if not hit:
        problems.append(f"NO FILE for #{row['n']} {row['title']}"); continue
    v = pick_video(byname[hit])
    if not v:
        problems.append(f"NO PLAYABLE MP4 for #{row['n']} {row['title']}"); continue
    used.add(hit)
    ch = channel_for(row['genre'], row['notes'])
    thumb = pick_thumb(files, v)
    yr = re.match(r'\d{4}', row['year'])
    items.append(dict(id='can-film-' + slug(row['title']), channelId=ch, identifier='can-film-archive', file=v['name'], title=row['title'],
                      series=row['genre'], year=yr.group(0) if yr else None, bytes=int(v['size']), durationSeconds=dur(v.get('length')),
                      thumb=thumb, badge='CANADA', description=row['notes'], _n=row['n']))
    report.append(f"OK  #{row['n']:>2} {row['title']} -> {v['name']} [{v['format']}] {dur(v.get('length'))//60}min {int(v['size'])//1048576}MB -> {ch}")
for k in byname:
    if k not in used: report.append(f"UNUSED FILE in item: {k}")

# ---- standalone identifiers --------------------------------------------------------------------------------
for ident, ch in STANDALONE:
    try:
        if ident.startswith('SEARCH:'):
            q = ident[7:]
            res = get('https://archive.org/advancedsearch.php?' + urllib.parse.urlencode({'q': f'title:({q}) AND mediatype:movies', 'fl[]': 'identifier', 'rows': 5, 'output': 'json'}))
            docs = res['response']['docs']
            report.append(f"SEARCH '{q}' -> {[d['identifier'] for d in docs]}")
            if not docs: problems.append(f'SEARCH found nothing: {q}'); continue
            ident = docs[0]['identifier']
        m = get(f'https://archive.org/metadata/{urllib.parse.quote(ident)}')
        md = m.get('metadata') or {}
        if not md: problems.append(f'MISSING item {ident}'); continue
        if md.get('access-restricted-item') in ('true', True): problems.append(f'RESTRICTED {ident}'); continue
        v = pick_video(m.get('files', []))
        if not v: problems.append(f'NO PLAYABLE MP4 {ident}'); continue
        title = clean(md.get('title') if isinstance(md.get('title'), str) else ' '.join(md.get('title') or []), 120) or ident
        y = re.search(r'(19|20)\d\d', str(md.get('year') or md.get('date') or title))
        items.append(dict(id='can-' + slug(ident), channelId=ch, identifier=ident, file=v['name'], title=title, series=title,
                          year=y.group(0) if y else None, bytes=int(v['size']), durationSeconds=dur(v.get('length')),
                          thumb=pick_thumb(m.get('files', [])), badge='CANADA', description=clean(md.get('description'))))
        report.append(f"OK  {ident} -> {v['name']} [{v['format']}] {dur(v.get('length'))//60}min -> {ch}")
    except Exception as e:
        problems.append(f'ERROR {ident}: {e}')
    time.sleep(0.3)

items = [i for i in items if i['durationSeconds'] > 0]
# Pairs stay back to back: Nuremberg I/II, Beachcombers pair
order = {'can-film-a-beachcombers-christmas': 'can-film-the-new-beachcombers'}
items.sort(key=lambda i: (i['channelId'], i['id']))
manifest = dict(schema='ajn.oldBritishTvManifest.v1', source='can-film-archive + Canadian standalone Archive items',
                generatedAt=time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), itemCount=len(items),
                channels=[dict(id=i, name=n, description=d) for i, n, d in CHANNELS if any(x['channelId'] == i for x in items)],
                items=[{k: v for k, v in i.items() if k != '_n'} for i in items])
json.dump(manifest, open(os.path.join(OUT, 'canadianTvManifest.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
from collections import Counter
cnt = Counter(i['channelId'] for i in items)
with open(os.path.join(OUT, 'canadian_report.txt'), 'w', encoding='utf-8') as f:
    f.write(f"items={len(items)} channels={dict(cnt)}\nPROBLEMS ({len(problems)}):\n" + '\n'.join(problems) + '\n\n' + '\n'.join(report) + '\n')
print('items', len(items), dict(cnt)); print('problems', len(problems)); print('\n'.join(problems))
