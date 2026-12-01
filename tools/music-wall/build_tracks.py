"""Merge the Gemini genre list (tracks_951.json) with the Spotify wishlist (source_wishlist.json) -> tracks.json.
Existing ids are kept, so anything already resolved stays resolved. Songs with no known genre go to UNSORTED."""
import json, re, hashlib, collections
UNSORTED = 'Unsorted favorites (Spotify)'
norm = lambda s: re.sub(r'[^a-z0-9]+', ' ', s.lower()).strip()
key = lambda a, t: (norm(a.split(',')[0]), norm(t))
old = json.load(open('tracks_951.json', encoding='utf-8'))
wish = json.load(open('source_wishlist.json', encoding='utf-8'))['items']
out, seen = [], {}
for r in old:
    k = key(r['artist'], r['title'])
    if k in seen: continue
    r = dict(r, src='gemini'); seen[k] = r; out.append(r)
artist_genre = collections.defaultdict(collections.Counter)
for r in old: artist_genre[norm(r['artist'].split(',')[0])][r['genre']] += 1
inherit = new = both = 0
for w in wish:
    k = key(w['artist'], w['title'])
    if k in seen:
        seen[k]['src'] = 'both'; seen[k]['pos'] = w['spotifyPosition']; both += 1; continue
    g = UNSORTED
    ag = artist_genre.get(k[0])
    if ag and len(ag) == 1 and sum(ag.values()) >= 2: g = next(iter(ag)); inherit += 1   # only artists with 2+ songs, all in one genre
    rid = hashlib.md5('|'.join((w['artist'].lower(), w['title'].lower())).encode()).hexdigest()[:10]
    r = {'id': rid, 'genre': g, 'artist': w['artist'], 'title': w['title'], 'src': 'spotify', 'pos': w['spotifyPosition']}
    seen[k] = r; out.append(r); new += 1
ids = collections.Counter(r['id'] for r in out); assert max(ids.values()) == 1, 'duplicate ids'
json.dump(out, open('tracks.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(out), 'songs total |', both, 'in both lists |', new, 'new from Spotify |', inherit, 'of those got a genre from a matching artist')
for g, n in collections.Counter(r['genre'] for r in out).most_common(): print(f'  {n:5} {g}')
