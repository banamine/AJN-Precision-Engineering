"""Step 2: resolve tracks -> YouTube video IDs (run on YOUR PC).
  pip install yt-dlp
  python resolve.py --genre "80s" --limit 5     # tiny test
  python resolve.py --genre "80s"               # whole genre
  python resolve.py --build                     # write music_wall.json
Resumable: progress is appended to resolved.jsonl after every track."""
import argparse, json, os, re, sys, time, threading, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
import yt_dlp

BAD = re.compile(r'\b(karaoke|cover|reaction|tutorial|sped up|slowed|8d|nightcore|instrumental|lyrics? video|loop|1 hour|10 hours|mashup)\b', re.I)
def toks(s): return {w for w in re.findall(r'[a-z0-9]+', s.lower()) if len(w) > 1}

def embeddable(vid):
    url = f'https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v={vid}'
    try:
        urllib.request.urlopen(url, timeout=10); return True
    except urllib.error.HTTPError as e:
        return False if e.code in (401, 403, 404) else None   # None = unknown
    except Exception:
        return None

def score(tr, r):
    hay = toks(r.get('title', '') + ' ' + (r.get('channel') or r.get('uploader') or ''))
    a = toks(tr['artist'].split(',')[0]); t = toks(re.sub(r'\(.*?\)|-.*$', '', tr['title']))
    tag = toks(' '.join(re.findall(r'\((.*?)\)|- (.*)$', tr['title'])[0]) if re.findall(r'\((.*?)\)|- (.*)$', tr['title']) else '')
    s = 3 * len(t & hay) / max(len(t), 1) + 2 * len(a & hay) / max(len(a), 1) + len(tag & hay) / max(len(tag), 1)
    if BAD.search(r.get('title', '')) and not BAD.search(tr['title']): s -= 2
    d = r.get('duration') or 0
    if d and (d < 100 or d > 720): s -= 2
    return round(s, 2)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--genre', default=''); ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--build', action='store_true'); ap.add_argument('--workers', type=int, default=3); ap.add_argument('--retry-review', action='store_true'); a = ap.parse_args()
    tracks = json.load(open('tracks.json', encoding='utf-8'))
    done = {}
    try:
        for l in open('resolved.jsonl', encoding='utf-8'):
            r = json.loads(l); done[r['id']] = r
    except FileNotFoundError: pass
    if a.build:
        tmap = {t['id']: t for t in tracks}   # always use the CURRENT genre/artist/title from tracks.json
        for r in done.values():
            if r['id'] in tmap: r.update(genre=tmap[r['id']]['genre'], artist=tmap[r['id']]['artist'], title=tmap[r['id']]['title'])
        ok = [r for r in done.values() if r['status'] == 'ok' and r['id'] in tmap]
        json.dump(ok, open('music_wall.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        json.dump([r for r in done.values() if r['status'] != 'ok'], open('review.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print(len(ok), 'ok;', len(done) - len(ok), 'need review'); return
    todo = [t for t in tracks if a.genre.lower() in t['genre'].lower() and t['id'] not in done]
    if a.retry_review:
        todo = [t for t in tracks if a.genre.lower() in t['genre'].lower() and done.get(t['id'], {}).get('status') == 'review']
    if a.limit: todo = todo[:a.limit]
    print(len(todo), 'to resolve with', a.workers, 'workers. Safe to stop (Ctrl+C) and re-run: finished songs are skipped.')
    lock = threading.Lock(); local = threading.local(); counter = [0]
    out = open('resolved.jsonl', 'a', encoding='utf-8')
    def work(tr):
        if not hasattr(local, 'ydl'):
            local.ydl = yt_dlp.YoutubeDL({'quiet': True, 'no_warnings': True, 'extract_flat': True, 'skip_download': True})
        q = f"{tr['artist'].split(',')[0]} {tr['title']}"
        try: res = local.ydl.extract_info(f'ytsearch6:{q}', download=False)['entries']
        except Exception as e: res = []
        ranked = sorted(((score(tr, r), r) for r in res if r.get('id')), key=lambda x: -x[0])
        picks = []
        for sc, r in ranked:
            if sc < 2.5: break
            e = embeddable(r['id'])
            if e is not False:
                picks.append({'vid': r['id'], 'title': r.get('title'), 'dur': r.get('duration'), 'score': sc, 'embed_verified': e is True})
            if len(picks) == 3: break
        row = dict(tr, status='ok' if picks else 'review', picks=picks)
        with lock:
            counter[0] += 1
            out.write(json.dumps(row, ensure_ascii=False) + '\n'); out.flush()
            print(f"[{counter[0]}/{len(todo)}] {row['status']:6} {tr['artist'][:25]} - {tr['title'][:35]} -> {picks[0]['title'][:45] if picks else '-'}")
        time.sleep(0.3)
    try:
        with ThreadPoolExecutor(max_workers=a.workers) as ex: list(ex.map(work, todo))
    except KeyboardInterrupt:
        print('Stopped. Re-run the same command to continue.')
    out.close()
main()
