#!/usr/bin/env python3
"""Build public/data/cbsrmt-episodes.json: the On-Air description lookup for CBS Radio Mystery Theater.

Input: the full research catalog (cbsrmt_complete_by_genre.json, 1,399 episodes grouped by genre).
Output: a slim file keyed by the exact Archive.org MP3 file name the On-Air filler already plays
(item cbsrmt-74-02-08-33-conspiracy-to-defraud). Matching by file name, not by the "(NNN)" in it,
keeps #566 (file says 556) and #1363 (file says 1364) correct.

Usage: python3 -I tools/metadata/build_cbsrmt_episodes.py <catalog.json> [out.json]
"""
import json
import re
import sys

ITEM = 'cbsrmt-74-02-08-33-conspiracy-to-defraud'
FIELDS = ['n', 'aired', 'title', 'genre', 'type', 'adapted', 'desc']


def fix_text(s: str) -> str:
    """Undo UTF-8 read as cp1252 (e.g. 'â€™' -> '’'); leave clean text alone."""
    def undo(m: 're.Match[str]') -> str:
        try:
            return m.group(0).encode('cp1252').decode('utf-8')
        except (UnicodeEncodeError, UnicodeDecodeError):
            return m.group(0)
    # Fix each garbled run on its own (a text can mix garbled runs with real curly quotes), and repeat:
    # some catalog text was garbled twice ('manÃ¢â‚¬â„¢s' -> 'manâ€™s' -> 'man’s').
    s = (s or '').strip()
    for _ in range(3):
        fixed = re.sub(r'[Â-ô][\u0080-¿Œ-™]{1,5}', undo, s)
        if fixed == s:
            break
        s = fixed
    return re.sub(r'\s+', ' ', s)


def adapted_from(src: str) -> str:
    """'Black Cat (The) Adapted from the Edgar Allan Poe classic' -> 'Adapted from the Edgar Allan Poe classic'."""
    src = fix_text(src)
    m = re.search(r'\b(Adapted from|Based on)\b.*$', src)
    return m.group(0) if m else src


def iso_date(mdy: str) -> str:
    m, d, y = mdy.split('/')
    return f'{y}-{int(m):02d}-{int(d):02d}'


def main() -> None:
    src = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else 'public/data/cbsrmt-episodes.json'
    cat = json.load(open(src, encoding='utf-8'))
    episodes = {}
    for group in cat['episodes_by_genre'].values():
        for e in group:
            if f'/{ITEM}/' not in e['archive_download_url']:
                raise SystemExit(f"#{e['episode_number']}: not in {ITEM}")
            fn = e['mp3_filename']
            if fn in episodes:
                raise SystemExit(f'duplicate file name {fn}')
            episodes[fn] = [
                int(e['episode_number']),
                iso_date(e['air_date']),
                fix_text(e['headline']),
                e['primary_genre'],
                e['show_type'],
                adapted_from(e['adaptation_source']) if e['adaptation_source'] else '',
                fix_text(e['description']),
            ]
    nums = sorted(v[0] for v in episodes.values())
    if nums != list(range(1, len(nums) + 1)):
        raise SystemExit('episode numbers are not 1..N without gaps')
    doc = {
        'schemaVersion': 1,
        'series': 'CBS Radio Mystery Theater',
        'archiveIdentifier': ITEM,
        'fields': FIELDS,
        'episodes': dict(sorted(episodes.items(), key=lambda kv: kv[1][0])),
    }
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print(f'{len(episodes)} episodes -> {out}')


if __name__ == '__main__':
    main()
