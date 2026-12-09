#!/usr/bin/env python3
"""Build src/data/jimboTvManifest.json: British and Australian TV from @jimbo_s_filmcans for the British TV guide.
Usage (repo root): python tools/build-jimbo-tv.py --csv "Claude outputs/jimbo_filmcans_inventory_2026-12-08.csv"
Own channel for a show with 12+ hours; the rest are pooled. Never stores uploader account details."""
import argparse, csv, html, json, re, sys, time, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor

CHANNELS = [  # (id, name, description, badge, identifier pattern); first match wins
    ('jtv-as-time-goes-by', 'As Time Goes By', 'British sitcom', '', r'^as-time-goes'),
    ('jtv-keeping-up-appearances', 'Keeping Up Appearances', 'British sitcom', '', r'^keeping-up'),
    ('obt-adverts', '', '', '', r'^(ad-mad|uber-eats)'),
    ('jtv-don-lane', 'The Don Lane Show', 'Australian variety', 'Aussie TV', r'don-lane'),
    ('jtv-graham-kennedy', 'Graham Kennedy', 'Australian television', 'Aussie TV', r'graham-kennedy'),
    ('jtv-fast-forward', 'Fast Forward', 'Australian sketch comedy', 'Aussie TV', r'^(fast-forward|dracula_20231016)'),
    ('jtv-brit-drama', 'British Drama & Mystery Extras', 'Short British drama series', '', r'^(the-inspector-lynley|gideons-way|rosemary-and|elidor)'),
    ('jtv-brit-light', 'British Comedy, Family & Lifestyle Extras', 'Short British series and specials', '',
     r'^(supernanny|floyd-on|billy-connolly|this-is-your-life-keith|the-curse-of-mr|the-return-of-mr|hair-by-mr|wheres-wally|thunderbirds)'),
    ('jtv-aussie-variety', 'Aussie Variety & Entertainment', 'Australian entertainment shows and specials', 'Aussie TV',
     r'(logie|bandstand|midday|bert-newton|mike-walsh|gonged|comedy-company|paul-hogan|gunston|imt|years-of-|spectacular|okeefe|o-keefe|in-melbourne-tonight|naughtiest-home|peter-combe|victor-borge|tonight-live|channel-nine)'),
    ('jtv-aussie-factual', 'Aussie Drama, Sport & Factual', 'Australian programmes', 'Aussie TV',
     r'(home-and-away|play-school|footy-show|forensic-invest|where-were-you)'),
]
UA = {'User-Agent': 'AJN-tool/1.0'}

def fetch(i):
    for a in range(3):
        try:
            return json.load(urllib.request.urlopen(urllib.request.Request('https://archive.org/metadata/' + i, headers=UA), timeout=40))
        except Exception:
            if a == 2: raise
            time.sleep(3)

def seconds(v):
    total = 0.0
    for part in str(v or 0).split(':'): total = total * 60 + float(part)
    return total

def clean(d):
    if isinstance(d, list): d = ' '.join(d)
    t = html.unescape(re.sub(r'<[^>]+>', ' ', str(d or '')))
    t = re.split(r"(?i)\b(i do not own|i don't own|no copyright|copyright disclaimer|all rights|disclaimer)\b", t)[0]
    t = re.sub(r'\S+@\S+|https?://\S+', ' ', t)
    t = re.sub(r'\s+', ' ', t).strip()
    if len(t) < 40: return ''
    return t if len(t) <= 300 else t[:300].rsplit(' ', 1)[0] + '…'

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--csv', required=True)
    ap.add_argument('--out', default='src/data/jimboTvManifest.json'); a = ap.parse_args()
    rows, unplaced = [], []
    for r in csv.DictReader(open(a.csv, encoding='utf-8-sig')):
        if r['type'] != 'tv' or r['status'] != 'ok': continue
        ch = next((c for c in CHANNELS if re.search(c[4], r['identifier'])), None)
        rows.append((r, ch or ('', '', '', '')))
        if not ch: unplaced.append(r['identifier'])
    with ThreadPoolExecutor(8) as ex: metas = list(ex.map(lambda x: fetch(x[0]['identifier']), rows))
    items = []
    for (r, ch), d in zip(rows, metas):
        i = r['identifier']
        if d.get('is_dark'): sys.exit('item is gone: ' + i)
        best = {}
        for f in d.get('files', []):
            if not f['name'].lower().endswith(('.mp4', '.m4v')) or f.get('private') == 'true': continue
            stem = re.sub(r'(\.ia)?\.(mp4|m4v)$', '', f['name'], flags=re.I)
            if stem not in best or f.get('source') == 'derivative': best[stem] = f
        for stem, f in sorted(best.items(), key=lambda kv: [int(x) if x.isdigit() else x.lower() for x in re.split(r'(\d+)', kv[0])]):
            if seconds(f.get('length')) <= 0: continue
            path = '/download/%s/%s' % (i, '/'.join(urllib.parse.quote(p, safe="!'()*-._~") for p in f['name'].split('/')))
            items.append({'archivePath': path, 'id': 'jtv:%s:%s' % (i, stem), 'channelId': ch[0], 'identifier': i, 'file': f['name'],
                          'title': stem.split('/')[-1].replace('_', ' ') if len(best) > 1 else r['title'].strip(),
                          'series': r['title'].strip(), 'year': r['year'] or None, 'bytes': int(f.get('size') or 0),
                          'durationSeconds': round(seconds(f.get('length')), 2), 'thumb': None,
                          'badge': ch[3], 'description': clean(d.get('metadata', {}).get('description'))})
    if len({x['id'] for x in items}) != len(items): sys.exit('duplicate ids')
    used = {x['channelId'] for x in items}
    channels = [{'id': c[0], 'name': c[1], 'description': c[2]} for c in CHANNELS if c[1] and c[0] in used and c[0].startswith('jtv-')]
    json.dump({'schema': 'ajn.oldBritishTvManifest.v1', 'source': '@jimbo_s_filmcans', 'channels': channels, 'items': items},
              open(a.out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(len(items), 'programmes from', len(rows), 'uploads')
    for c in CHANNELS: print('  %s %d %.1fh' % (c[0], sum(x['channelId'] == c[0] for x in items), sum(x['durationSeconds'] for x in items if x['channelId'] == c[0]) / 3600))
    print('search only:', len(unplaced), 'uploads,', sum(not x['channelId'] for x in items), 'files')

if __name__ == '__main__': main()
