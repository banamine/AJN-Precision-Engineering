"""Step 1: parse source_list.txt -> tracks.json (one row per song)."""
import re, json, hashlib
GENRES = {}
rows, seen, g = [], set(), None
for line in open('source_list.txt', encoding='utf-8'):
    line = line.rstrip('\n')
    m = re.match(r'^(\d)\. (.+)$', line)
    if m:
        g = m.group(2).strip(); continue
    if not (line.startswith('* ') and g and ' — ' in line):
        continue
    artist, rest = line[2:].split(' — ', 1)
    artist = artist.strip().lstrip('[')
    for t in rest.split(' | '):
        t = t.strip()
        if t.startswith('['):                      # malformed markdown link
            t = t[1:].split(']](')[0].rstrip(']').strip()
            if t.count('(') > t.count(')'): t += ')'
        if not t: continue
        key = (artist.lower(), t.lower())
        if key in seen: continue
        seen.add(key)
        rows.append({'id': hashlib.md5('|'.join(key).encode()).hexdigest()[:10],
                     'genre': g, 'artist': artist, 'title': t})
json.dump(rows, open('tracks.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(rows), 'tracks')
for k in sorted({r['genre'] for r in rows}):
    print(' ', sum(r['genre'] == k for r in rows), k)
