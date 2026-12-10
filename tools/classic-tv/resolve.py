"""Classic TV (TC Classics) list builder. Run on YOUR PC (needs internet + yt-dlp).  Output: tc_classics.json -> copy to public/

  pip install -U yt-dlp
  python resolve.py --selftest            # offline check of the title parsing + filtering rules (no internet needed)
  python resolve.py --limit 3             # tiny live test: 3 playlists per channel, 5 episodes each
  python resolve.py --only UFOTV          # add or refresh ONE source; keeps the rest of tc_classics.json
  python resolve.py                       # full run (the embed checks are cached in resolved.jsonl, so re-runs are fast)

What it does: reads every link in sources.json: a channel (@name) = its Playlists tab, one show per playlist; a playlist link = one show; a channel /videos link = one big show. A playlist is one show (and usually one season), so it splits
the playlist title into show + season ("The Lucy Show | TV Series | Season 3" -> The Lucy Show, season 3), lists every
episode in the playlist's own order, drops private / deleted / members-only / too-short videos, asks YouTube whether the
owner allows embedding, removes duplicate videos, and writes tc_classics.json (+ tc_classics_report.txt).
Nothing is invented: a channel or playlist that fails is named in the report and on the console, never skipped silently.
Free videos only: members-only, premium and paid items are always dropped."""
import argparse, json, os, re, sys, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
VID = re.compile(r'[A-Za-z0-9_-]{11}')
SEASON = re.compile(r'\b(?:season|series)\s*0*(\d{1,2})\b|\bS0*(\d{1,2})(?:E\d+)?\b', re.I)
NOISE = re.compile(r'\b(tv series|tv panel show|tv show|full episodes?|complete series|complete|classic tv|playlist)\b', re.I)
PRIVATE_TITLES = {'[private video]', '[deleted video]'}
NOT_FREE = {'subscriber_only', 'premium_only', 'needs_auth', 'private'}   # members-only / paid / sign-in: never used

def parse_playlist(title):
    """'The Lucy Show | TV Series | Season 3' -> ('The Lucy Show', 3). No season number -> season None."""
    t = (title or '').strip()
    m = SEASON.search(t)
    season = int(m.group(1) or m.group(2)) if m else None
    show = re.split(r'\s[|•]\s|\s[-–—]\s', t)[0]
    show = SEASON.sub(' ', show); show = NOISE.sub(' ', show)
    show = re.sub(r'[(\[]\s*[)\]]', ' ', show)                 # brackets left empty after removing a season / noise word
    show = re.sub(r'\s+', ' ', show).strip(' -|:,')
    return (show or t), season

def tidy_show(show):
    """Optional ('tidy_titles': true in the sources file): playlist names like 'Bognor starring David Horovoitch (1981-82)' -> 'Bognor'."""
    t = re.split(r'\s+starring\b', show, flags=re.I)[0]
    t = re.sub(r'\s*\((?:19|20)\d{2}(?:\s*[-\u2013/]\s*\d{1,4})?\)', '', t)
    t = re.sub(r'\s+(?:19|20)\d{2}$', '', t)
    return re.sub(r'\s+', ' ', t).strip(' -|:,') or show

def episode_ok(e, min_sec):
    """(keep, reason). Cheap checks on a flat playlist entry."""
    vid = e.get('id') or ''
    if not VID.fullmatch(vid): return False, 'bad id'
    if (e.get('title') or '').strip().lower() in PRIVATE_TITLES: return False, 'private or deleted'
    if (e.get('availability') or '') in NOT_FREE: return False, 'members-only / paid / sign-in'
    d = e.get('duration')
    if isinstance(d, (int, float)) and d < min_sec: return False, 'too short'
    if (e.get('live_status') or '') in ('is_live', 'is_upcoming'): return False, 'live or upcoming'
    return True, ''

def oembed_ok(vid):
    url = f'https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v={vid}'
    try:
        urllib.request.urlopen(url, timeout=10); return True
    except urllib.error.HTTPError as e:
        return False if e.code in (401, 403, 404) else None   # None = unknown, kept (the page skips it with a logged reason if it will not play)
    except Exception:
        return None

def classify(url):
    """What kind of link is it?  playlist = one playlist (one show) | videos = a channel's Videos tab (one big show) | channel = its Playlists tab (one show per playlist)"""
    u = url.split('?')[0].rstrip('/')
    if '/playlist' in url and 'list=' in url: return 'playlist'
    if re.search(r'/(videos|streams|shorts)$', u): return 'videos'
    return 'channel'

def selftest():
    ok = 0; bad = 0
    def check(name, got, want):
        nonlocal ok, bad
        if got == want: ok += 1; print('ok  ', name)
        else: bad += 1; print('FAIL', name, 'got', got, 'want', want)
    check('pipe + season', parse_playlist('The Lucy Show | TV Series | Season 3'), ('The Lucy Show', 3))
    check('dash + season + noise', parse_playlist('Bonanza - Season 2 (Full Episodes)'), ('Bonanza', 2))
    check('S01 style', parse_playlist('Roy Rogers Show S01'), ('Roy Rogers Show', 1))
    check('no season', parse_playlist('Four Star Playhouse'), ('Four Star Playhouse', None))
    check('complete series', parse_playlist('One Step Beyond | Complete Series'), ('One Step Beyond', None))
    check('season in the middle', parse_playlist('The Beverly Hillbillies | Season 1 | Full Episodes'), ('The Beverly Hillbillies', 1))
    check('seasons range is not a season', parse_playlist('The Adventures of Ozzie and Harriet | Seasons 1-3'), ('The Adventures of Ozzie and Harriet', None))
    check('two digit season', parse_playlist('Gunsmoke Season 12'), ('Gunsmoke', 12))
    check('keeps (aka ...) in the title', parse_playlist('Follow That Man (aka Man Against Crime)'), ('Follow That Man (aka Man Against Crime)', None))
    check('drops TV panel show', parse_playlist("What's My Line TV panel show"), ("What's My Line", None))
    check('empty brackets removed', parse_playlist('Bonanza (Season 2)'), ('Bonanza', 2))
    check('keeps TV in a title', parse_playlist('Matinee TV Theater | Season 4')[0], 'Matinee TV Theater')
    check('tidy starring', tidy_show('Bognor starring David Horovoitch (1981-82)'), 'Bognor')
    check('tidy year', tidy_show('Gazette (1968)'), 'Gazette')
    check('tidy keeps plain', tidy_show('Hadleigh'), 'Hadleigh')
    check('good episode', episode_ok({'id': 'aaaaaaaaaaa', 'title': 'Ep 1', 'duration': 1500}, 120), (True, ''))
    check('unknown duration kept', episode_ok({'id': 'aaaaaaaaaaa', 'title': 'Ep 1'}, 120), (True, ''))
    check('too short dropped', episode_ok({'id': 'aaaaaaaaaaa', 'title': 'Trailer', 'duration': 60}, 120), (False, 'too short'))
    check('private dropped', episode_ok({'id': 'aaaaaaaaaaa', 'title': '[Private video]'}, 120), (False, 'private or deleted'))
    check('members-only dropped', episode_ok({'id': 'aaaaaaaaaaa', 'title': 'x', 'availability': 'subscriber_only'}, 120), (False, 'members-only / paid / sign-in'))
    check('premium dropped', episode_ok({'id': 'aaaaaaaaaaa', 'title': 'x', 'availability': 'premium_only'}, 120), (False, 'members-only / paid / sign-in'))
    check('bad id dropped', episode_ok({'id': 'UCchannel', 'title': 'x'}, 120), (False, 'bad id'))
    check('live dropped', episode_ok({'id': 'aaaaaaaaaaa', 'title': 'x', 'live_status': 'is_live'}, 120), (False, 'live or upcoming'))
    check('channel link', classify('https://www.youtube.com/@UFOTV'), 'channel')
    check('playlist link', classify('https://www.youtube.com/playlist?list=PLcMQY4cjTMtMEkofK1_hh-R9RVSsoT5VB'), 'playlist')
    check('videos tab link', classify('https://www.youtube.com/@BestDoc/videos'), 'videos')
    check('shorts tab link', classify('https://www.youtube.com/@KyleSeraphin/shorts'), 'videos')
    check('videos tab with slash', classify('https://www.youtube.com/@BestDoc/videos/'), 'videos')
    print(f'{ok}/{ok + bad} passed'); return bad == 0

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--selftest', action='store_true')
    ap.add_argument('--limit', type=int, default=0, help='testing: playlists per channel (episodes per playlist capped at 5)')
    ap.add_argument('--sources', default=os.path.join(HERE, 'sources.json'))
    ap.add_argument('--out', default='tc_classics.json')
    ap.add_argument('--no-embed-check', action='store_true', help='skip the per-video embed check (faster; unplayable ones are then skipped by the page)')
    ap.add_argument('--threads', type=int, default=8)
    ap.add_argument('--only', default='', help='only (re)build these source names from sources.json (comma separated); shows from the other sources already in the output file are kept')
    a = ap.parse_args()
    if a.selftest: sys.exit(0 if selftest() else 1)
    import yt_dlp
    cfg = json.load(open(a.sources, encoding='utf-8'))
    min_sec = cfg.get('min_sec', 120)
    skip_pl = re.compile(cfg.get('skip_playlist_regex') or r'(?!x)x', re.I)
    cache_path = os.path.join(os.getcwd(), 'resolved.jsonl'); cache = {}
    if os.path.exists(cache_path):
        for line in open(cache_path, encoding='utf-8'):
            try: r = json.loads(line); cache[r['vid']] = r['embed']
            except Exception: pass
    report, dropped = [], {}

    def listing(url, n, label):
        opts = {'quiet': True, 'no_warnings': True, 'skip_download': True, 'extract_flat': 'in_playlist', 'ignoreerrors': True}
        if n: opts['playlistend'] = n
        try:
            with yt_dlp.YoutubeDL(opts) as y: info = y.extract_info(url, download=False)
        except Exception as e:
            report.append(f'FAILED  {label}: {e}'); print('FAILED', label, e); return None, ''
        ents = [e for e in (info or {}).get('entries', []) if e and e.get('id')]
        if not ents: report.append(f'FAILED  {label}: no entries returned (wrong url, empty, or YouTube refused)'); print('FAILED', label, '(no entries)')
        return ents, ((info or {}).get('title') or '')

    only = {x.strip().lower() for x in a.only.split(',') if x.strip()}
    sources = cfg.get('sources') or [{'name': c['name'], 'url': c['url']} for c in cfg.get('channels', [])]   # old 'channels' key still works
    if only:
        sources = [c for c in sources if c['name'].lower() in only]
        if not sources: sys.exit('--only matched no source name in sources.json. Names there: ' + ', '.join(c['name'] for c in (cfg.get('sources') or cfg.get('channels') or [])))
    shows, seen = {}, set()   # shows[(source, show)] = [season dicts]
    plist_lines = []

    def take(src, show, season, ptitle, pid, eps, floor=None):   # floor = this source's own minimum length (seconds); None = the file's min_sec
        kept = []
        for e in eps:
            ok, why = episode_ok(e, min_sec if floor is None else floor)
            if not ok: dropped[why] = dropped.get(why, 0) + 1; continue
            if e['id'] in seen: dropped['duplicate video'] = dropped.get('duplicate video', 0) + 1; continue
            seen.add(e['id'])
            d = e.get('duration')
            kept.append({'vid': e['id'], 'title': (e.get('title') or '').strip(), 'dur': int(d) if isinstance(d, (int, float)) else 0})
        if kept: shows.setdefault((src, show), []).append({'season': season, 'title': ptitle, 'playlistId': pid, 'episodes': kept})

    for ch in sources:
        name, url, kind = ch['name'], ch['url'], classify(ch['url'])
        if kind == 'channel':
            pls, _ = listing(url.rstrip('/') + '/playlists', a.limit, f'{name} /playlists')
            if not pls: report.append(f'SOURCE ADDRESS FAILED: {name}  fix its url in sources.json'); continue
            print(f'{name}: {len(pls)} playlists')
            for pl in pls:
                ptitle = (pl.get('title') or '').strip()
                pid = pl.get('id') or ''
                if not ptitle or skip_pl.search(ptitle): continue
                purl = pl.get('url') or f'https://www.youtube.com/playlist?list={pid}'
                eps, _ = listing(purl, 5 if a.limit else 0, f'playlist "{ptitle}"')
                if not eps: continue
                show, season = parse_playlist(ptitle)
                if cfg.get('tidy_titles'): show = tidy_show(show)
                plist_lines.append((name, ptitle, show, season, len(eps)))
                take(name, show, season, ptitle, pid, eps)
        elif kind == 'playlist':
            eps, ptitle = listing(url, 5 if a.limit else 0, f'{name} playlist')
            if not eps: report.append(f'SOURCE ADDRESS FAILED: {name}  fix its url in sources.json'); continue
            show, season = parse_playlist(ptitle) if ch.get('show') is None else (ch['show'], None)
            if not show: show = name
            print(f'{name}: playlist "{ptitle}", {len(eps)} videos')
            plist_lines.append((name, ptitle, show, season, len(eps)))
            m = re.search(r'list=([A-Za-z0-9_-]+)', url)
            take(name, show, season, ptitle, m.group(1) if m else '', eps, ch.get('min_sec'))
        else:   # videos tab: every upload becomes an episode of ONE show named after the source (cap: max_videos, newest first)
            cap = a.limit or ch.get('max_videos', cfg.get('max_videos', 300))
            eps, _ = listing(url, cap, f'{name} videos')
            if not eps: report.append(f'SOURCE ADDRESS FAILED: {name}  fix its url in sources.json'); continue
            show = ch.get('show') or name
            print(f'{name}: {len(eps)} videos (cap {cap})')
            plist_lines.append((name, 'videos tab', show, None, len(eps)))
            take(name, show, None, 'videos', '', eps, ch.get('min_sec'))

    allv = [e['vid'] for s in shows.values() for se in s for e in se['episodes']]
    if not a.no_embed_check:
        todo = [v for v in allv if v not in cache]
        print(f'checking embedding for {len(todo)} videos ({len(allv) - len(todo)} cached)...')
        with ThreadPoolExecutor(a.threads) as ex:
            for i, (v, r) in enumerate(zip(todo, ex.map(oembed_ok, todo)), 1):
                cache[v] = r
                if i % 100 == 0: print(f'  {i}/{len(todo)}')
        with open(cache_path, 'w', encoding='utf-8') as f:
            for v, r in cache.items(): f.write(json.dumps({'vid': v, 'embed': r}) + '\n')
    out_shows, total = [], 0
    for (src, name), seasons in sorted(shows.items()):
        outs = []
        for se in seasons:
            eps = []
            for e in se['episodes']:
                if cache.get(e['vid']) is False: dropped['embedding disabled / private / removed'] = dropped.get('embedding disabled / private / removed', 0) + 1; continue
                row = dict(e)
                if cache.get(e['vid']) is True: row['embed_verified'] = True
                eps.append(row)
            if eps: outs.append({**{k: se[k] for k in ('season', 'title', 'playlistId')}, 'episodes': eps}); total += len(eps)
        if outs: out_shows.append({'show': name, 'source': src, 'seasons': outs})
    all_names = [c['name'] for c in (cfg.get('sources') or cfg.get('channels') or [])]
    if only and os.path.exists(a.out):   # keep the shows already in the file from the OTHER sources, replace only these
        try:
            old = json.load(open(a.out, encoding='utf-8'))
            default_src = all_names[0] if all_names else 'Other'
            replaced = {c['name'] for c in sources}
            kept_old = [{**x, 'source': x.get('source') or default_src} for x in old.get('shows', [])]
            kept_old = [x for x in kept_old if x['source'] not in replaced]
            print(f'kept {len(kept_old)} shows already in {a.out} from other sources')
            out_shows = kept_old + out_shows
            total = sum(len(se['episodes']) for x in out_shows for se in x['seasons'])
        except Exception as e:
            sys.exit(f'could not read the existing {a.out} to merge into ({e}). Nothing was written.')
    json.dump({'built': datetime.now(timezone.utc).isoformat(timespec='seconds'), 'channels': [c['url'] for c in (cfg.get('sources') or cfg.get('channels') or [])], 'shows': out_shows},
              open(a.out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    lines = [f'WROTE   {total} episodes, {len(out_shows)} shows -> {a.out}', 'how each playlist title was read  (episodes listed | show | season):']
    for src, ptitle, show, season, n in plist_lines:
        lines.append(f'  {n:4d}  [{src}]  {show}  |  {"season " + str(season) if season else "NO SEASON FOUND"}      <- "{ptitle}"')
    if dropped: lines.append('DROPPED ' + ', '.join(f'{k}: {v}' for k, v in sorted(dropped.items())))
    lines += report
    text = '\n'.join(lines); print(text)
    open('tc_classics_report.txt', 'w', encoding='utf-8').write(text + '\n')

if __name__ == '__main__':
    main()
