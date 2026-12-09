#!/usr/bin/env python3
"""Build src/data/britishShowsManifest.json: one British TV channel per show, from the owner's
@infobattalion British TV list (16), other lists and favorites. MP4/M4V only, no private files,
real Archive durations. Shows are an explicit allowlist (SHOWS); first upload = keeper, later
uploads only add SxxExx episodes the keeper lacks. Usage: python tools/build-british-shows.py"""
import json, os, re, time, collections, urllib.request, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src', 'data', 'britishShowsManifest.json')
CACHE = os.path.join(ROOT, '.cache', 'british-shows')
PACK = 'classic-british-tv-pack'
SHOWS = """
'Allo 'Allo!|allo-allo|PACK:'Allo 'Allo!
All Creatures Great and Small|PACK:All Creatures Great and Small
Andromeda Breakthrough|andromeda-breakthrough-bbc-sci-fi-episode-1-720p-hd
Are You Being Served?|PACK:Are You Being Served
Arthur of the Britons|arthur-of-the-britons-complete-series-1972
As Time Goes By|PACK:As Time Goes By
Auf Wiedersehen, Pet|PACK:Auf Wiedersehen, Pet
The Baron|The_Baron_1966_Series
The Benny Hill Show|the-benny-hill-show
The Bill|the-bill-complete-series-1-to-26
Blackadder|PACK:Blackadder
The Black Tower|the-black-tower-1985-4
Blake's 7|blakes-7-complete
Blott on the Landscape|blott-on-the-landscape-1985-episode-1
Born and Bred|PACK:Born And Bred S01-S04 webdl xvid
The Borrowers|the-borrowers-1992-93
The Box of Delights|box-of-delights-complete-series-1984
The Buccaneers|the-buccaneers-s-01-e-01-blackbeard
Captain Scarlet and the Mysterons|CaptainScarlet|captain-scarlet-the-mysterons-vol.-06-2001-uk-vhs_202403
The Champions|the-champions-complete-series-1967
Chasing Shadows|chasingShadows2014
The Chronicles of Narnia|the-chronicles-of-narnia-bbc-tv-series
City Beneath the Sea|city-beneath-the-sea-1962
Code of a Killer|codeOfAKiller2015
Colonel March of Scotland Yard|colonel-march-of-scotland-yard-s-01-e-01-the-sorcerer-1
The Corridor People|the-corridor-people-s-01-e-04-victim-as-black
Counterstrike|counterstrike-1969-tv-series
Dad's Army|dadsarmythecompletecollection
Danger Man / Secret Agent|secret.agent.aka.danger.man.complete.series
The Darling Buds of May|PACK:The Darling Buds of May
David Copperfield|david-copperfield-1986_202404
Dempsey and Makepeace|dempsey-and-makepeace-complete-series-1985
Department S|department-s-complete-series-1970
Dick Turpin|dick-turpin-complete-series-1979
Dirk Gently|dirk-gently-complete-series-2010
Doctor at Large|doctor-at-large-1971
Doctor Who|fun-internet-archive-website
The Duchess of Duke Street|01-the-duchess-of-duke-street-s-01-e-01-a-present-sovereign-1
Ever Decreasing Circles|PACK:Ever Decreasing Circles
Father Brown (1974)|father-brown-complete-series-1974
Father Ted|father-ted-2005
Fawlty Towers|fawlty-towers-complete-series-1975
Get Some In!|get-some-in-1975-78
Going Straight|PACK:Going Straight
The Good Life|PACK:The Good Life
Goodnight Sweetheart|PACK:Goodnight Sweetheart
Grange Hill|Grange-Hill.Series.1-10
The Green Man|the-green-man-1990
Hamish Macbeth|s-01-e-02-a-pillar-of-the-community
Hammer House of Horror|hammer-house-of-horror-the-complete-series-1980
The Hitchhiker's Guide to the Galaxy|hhgttg-tv-series
Inspector George Gently|georgeGently2005
Interpol Calling|01-interpol-calling-tv-series-the-angola-brights|interpol-calling-s-01-e-14-the-mans-a-clown
The Invisible Man (1958)|the-invisible-man-complete-series-1958
It Ain't Half Hot Mum|it-aint-half-hot-mum-s-06-e-04-the-dhobi-wallahs|PACK:It Ain't Half Hot Mum
The IT Crowd|itcrowd
Jack Taylor|jackTaylor2010
Jason King|jason-king-the-complete-series-1971
The Jewel in the Crown|the-jewel-in-the-crown_202211
Kipper|kipper-the-dog
Knights of God|knights-of-god-complete-series-1987
Last of the Summer Wine|PACK:Last of the Summer Wine
Law & Order (1978)|law-and-order-1978
Life on Mars|life-on-mars_202210
London's Burning|londonsBurning1989
Maigret|s-01-e-01-murder-in-monmartre-1
Man About the House|man-about-the-house-1973-76|PACK:Man About The House
Man in Room 17|man-in-room-17-complete-series-1965
Minder|PACK:Minder|minder-1979-se-1-ep-1-gunfight-at-the-ok-laundrette
Monty Python's Flying Circus|monty-pythons-flying-circus-ntsc-dvd-set
Mr. Bean|PACK:Mr.Bean.Complete.Collection.H264.AC3.DD.Will1869
My Family|myfamilybbc
New Blood|newblood2016
The New Statesman|the-new-statesman-1987-94
Not the Nine O'Clock News|notthe9oclocknews_20210408
On the Buses|on-the-buses-1969-73|PACK:On The Buses
One Foot in the Grave|onefootinthegrave_202207
Only Fools and Horses|PACK:Only Fools and Horses
The Organization|the-organization-1972_20221125
Orson Welles Great Mysteries|orson-welles-great-mysteries
The Persuaders!|the-persuaders-complete-series-1971
The Phoenix and the Magic Carpet|the-phoenix-and-the-magic-carpet-complete-series-1976
Porridge|PACK:Porridge
Pride and Prejudice (1995)|pride-and-prejudice-1995-miniseries
Primeval|primeval-series-1
The Prisoner (1967)|the-prisoner-complete-series-1967
The Prisoner (2009)|the-prisoner-complete-series-2009
The Professionals|the-professionals-complete-series-1977
The Protectors|the.protectors.120
Raffles|raffles-complete-series-1975
Red Dwarf|RedDwarf1988|bbc-red-dwarf
Rising Damp|PACK:Rising Damp
Robin's Nest|robins-nest-1977-81
Rumpole of the Bailey|01-rumpole-of-the-bailey-s-01-e-01-rumpole-and-the-younger-generation-1
The Saint (1989)|the-saint-complete-series-1989
Scorpion Tales|scorpion-tales-1-easterman
Scot Squad|Scot.Squad
The Second Coming|theSecondComing2003
The Secret Service|the-secret-service-1969
She-Wolf of London|she-wolf-of-london-complete-series-1990
Sherlock Holmes (Granada)|SherlockHolmesGranada
The Smuggler|the-smuggler-complete-series-1981
Some Mothers Do 'Ave 'Em|PACK:Some Mothers Do Ave Em|some-mothers-1
Space: 1999|Space1999.Series1|Space1999.Series1_201602
Spaced|spaced-s01
Special Branch|special-branch-1969-73
The Spoils of War|01-the-spoils-of-war-s-01-e-01-ends-and-beginnings
Spooks|spooks-series-1
Star Cops|star-cops-complete-series-1987
Still Open All Hours|PACK:still open all hours
Stingray|Stingray.Complete
Strange Report|strange-report-complete-series-1969
Supercar|Supercar.Series1
Surgical Spirit|surgical-spirit-1989-95
Survivors (1975)|survivors-1975
Take a Letter Mr. Jones|take-a-letter-mr-jones-1981
Tales of the Unexpected|tales-of-the-unexpected-1979-88
Thriller (1973)|thriller-s-01-e-010-spell-of-evil
The Thin Blue Line|thethinbluelinecomplete
Till Death...|til-death
Timeslip|timeslip-complete-series-1970
Tinker Tailor Soldier Spy|tinker-tailor-soldier-spy-1979
To the Manor Born|PACK:To the Manor Born
The Tomorrow People|thetomorrowpeopleseason1
UFO|UFO.complete
Ultraviolet|ultraviolet-the-complete-series-1998
Undermind|unermind1965
Waiting for God|PACK:Waiting for God
Whatever Happened to the Likely Lads?|PACK:Whatever Happened To The Likely Lads
Whoops Apocalypse|whoops-apocalypse-tv-show-1982-mp4
The Witches and the Grinnygog|the-witches-and-the-grinnygog
Yes Minister & Yes, Prime Minister|bbcdvd-1047
The Young Ones|the-young-ones-s-01-ep-04-bomb
"""
EXTRA = re.compile(r'(trailer|sample|\bmenu\b|bonus|extras?\b|interview|behind the scenes|photo gallery|featurette)', re.I)

def meta(i):
    os.makedirs(CACHE, exist_ok=True)
    p = os.path.join(CACHE, i + '.json')
    if os.path.exists(p): return json.load(open(p))
    for a in range(4):
        try:
            raw = urllib.request.urlopen('https://archive.org/metadata/' + urllib.parse.quote(i), timeout=60).read()
            open(p, 'wb').write(raw); time.sleep(0.7); return json.loads(raw)
        except Exception as e:
            err = e; time.sleep(3 * (a + 1))
    raise SystemExit(f'metadata failed {i}: {err}')

def stem(n): return re.sub(r'(\.ia)?\.(mp4|m4v)$', '', n, flags=re.I)
def rank(f):
    d = f.get('source') == 'derivative'
    return 0 if d and f['name'].endswith('.ia.mp4') else 1 if d else 2
def natural(t): return [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', t.lower())]
def sxe(path):
    m = re.search(r'(?<![a-z])s(?:eries|eason)?[ ._-]*0*(\d{1,2})[ ._,-]*(?:e|ep|episode)[ ._-]*0*(\d{1,3})(?!\d)', path, re.I) \
        or re.search(r'(?<!\d)(\d{1,2})x(\d{2})(?!\d)', path, re.I)
    return (int(m[1]), int(m[2])) if m else None

def episodes(src):
    ident, folder = (PACK, src[5:] + '/') if src.startswith('PACK:') else (src, '')
    m = meta(ident); md = m.get('metadata', {})
    if m.get('is_dark') or md.get('access-restricted-item') == 'true': return ident, m, []
    groups = collections.defaultdict(list)
    for f in m.get('files', []):
        n = f['name']
        if not n.startswith(folder) or not re.search(r'\.(mp4|m4v)$', n, re.I): continue
        # Mr. Bean originals in the pack carry AC-3 audio (ffprobe 2026-12-08): silent in browsers.
        if n.startswith('Mr.Bean.') and f.get('source') != 'derivative': continue
        if str(f.get('private', '')).lower() == 'true' or EXTRA.search(n[len(folder):]): continue
        groups[stem(n)].append(f)
    out = []
    for s in sorted(groups, key=natural):
        f = sorted(groups[s], key=rank)[0]
        try:
            raw = str(f.get('length')); dur = 0.0
            for part in raw.split(':'): dur = dur * 60 + float(part)
        except ValueError: continue
        if dur >= 240: out.append((s, f, round(dur, 2)))
    return ident, m, out

channels, items, report = [], [], []
for line in SHOWS.strip().splitlines():
    name, *sources = line.split('|')
    cid = 'obt-show-' + re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')
    rows, have = [], set()
    for n, src in enumerate(sources):
        ident, m, eps = episodes(src)
        keys = [sxe(s) for s, _, _ in eps]
        for key, (s, f, dur) in zip(keys, eps):
            if n and rows and (key is None or key in have or not have): continue
            rows.append((key, ident, m, s, f, dur))
        have |= {r[0] for r in rows if r[0]}
    if not rows: report.append((name, 0, 'no public MP4 episode')); continue
    rows.sort(key=lambda r: (r[0] is None, r[0] or (0, 0), natural(r[3])))
    channels.append({'id': cid, 'name': name, 'description': f'{name} - {len(rows)} episode(s)'})
    for key, ident, m, s, f, dur in rows:
        base = s.split('/')[-1].replace('_', ' ')
        tag = f' S{key[0]:02}E{key[1]:02}' if key else ''
        items.append({'id': f'obts:{cid[9:]}:{ident}:{s}', 'channelId': cid, 'identifier': ident, 'file': f['name'],
            'title': base if name.lower() in base.lower() else f'{name}{tag} - {base}', 'series': name, 'year': None,
            'bytes': int(f.get('size') or 0), 'durationSeconds': dur,
            'thumb': '__ia_thumb.jpg' if any(x['name'] == '__ia_thumb.jpg' for x in m['files']) else None})
    report.append((name, len(rows), 'original MP4 (codec unchecked): %d' % sum(r[4].get('source') != 'derivative' for r in rows)))

channels.sort(key=lambda c: re.sub(r'^the ', '', c['name'].lower().lstrip("'")))
json.dump({'schema': 'ajn.oldBritishTvManifest.v1', 'source': '@infobattalion lists and favorites',
    'channels': channels, 'items': items}, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
for r in report: print('%s | %d | %s' % r)
print('channels', len(channels), 'episodes', len(items), 'bytes', os.path.getsize(OUT))
