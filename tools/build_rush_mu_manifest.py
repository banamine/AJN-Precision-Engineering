#!/usr/bin/env python3
"""Build the Rush Morning Update eligibility manifest (Python stdlib only; --probe also needs ffprobe on PATH).

Run once, on your own computer (the build sandbox cannot reach archive.org):
  python tools/build_rush_mu_manifest.py --probe
Resumable: progress is kept in rush_mu_cache.json next to where you run it; run the same command again after an interruption.
Archive etiquette (project rule): one request at a time, at least 1.5 s between request starts, 3 attempts per request, Retry-After honoured.
About 2,675 metadata requests (~70 min) plus ~820 ffprobe checks of originals when --probe is used.

Writes
  rush_mu_manifest_full.json    every item with everything found (for you)
  rushMuManifest.json           repo shape -> copy to src/data/rushMuManifest.json
and prints the per-year table (items / h.264 IA / original-only / eligible).

Eligible = valid date AND (a public 'h.264 IA' .ia.mp4 derivative OR a public original MPEG4 that ffprobe reports as video=h264 + audio=aac).
Without --probe the originals stay NOT eligible: nothing is guessed.
"""
import argparse, datetime, json, os, re, shutil, subprocess, sys, time, urllib.error, urllib.parse, urllib.request
from collections import defaultdict

Q = 'subject:"Rush Limbaugh Radio Show" AND subject:"Morning Update"'
ADV = ("https://archive.org/advancedsearch.php?q=" + urllib.parse.quote(Q) +
       "&fl[]=identifier&fl[]=date&fl[]=downloads&sort[]=date+asc&rows=5000&output=json")
CACHE = "rush_mu_cache.json"
_last = [0.0]

def pace(interval):
    wait = _last[0] + interval - time.time()
    if wait > 0:
        time.sleep(wait)
    _last[0] = time.time()

def get(url, interval):
    """GET json, paced, 3 attempts on 5xx/429/network; Retry-After can only lengthen the wait."""
    err = None
    for attempt in range(3):
        pace(interval)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "AJN-manifest-builder/1.0"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            err = e
            if e.code != 429 and e.code < 500:
                raise
            ra = e.headers.get("Retry-After")
            time.sleep(max(2.0 * (attempt + 1), float(ra) if ra and ra.isdigit() else 0))
        except Exception as e:  # network
            err = e
            time.sleep(2.0 * (attempt + 1))
    raise RuntimeError(f"failed after 3 attempts: {err}")

def valid_date(iso):
    try:
        datetime.date.fromisoformat(iso)
        return True
    except (TypeError, ValueError):
        return False

def is_private(f):
    return str(f.get("private", "")).lower() == "true"

def pick_files(files):
    """(ia, orig) from an item's file list: public, .mp4, known length. Derivative = format 'h.264 IA' named *.ia.mp4; original = format 'MPEG4', source 'original'."""
    ia = orig = None
    for f in sorted(files, key=lambda x: x.get("name", "")):
        name = f.get("name", "")
        if not name.lower().endswith(".mp4") or is_private(f):
            continue
        try:
            length = float(f.get("length") or 0)
        except ValueError:
            length = 0
        if length <= 0:
            continue
        rec = {"file": name, "durationSeconds": round(length, 2), "size": int(f.get("size") or 0), "format": f.get("format")}
        if f.get("format") == "h.264 IA" and name.lower().endswith(".ia.mp4") and ia is None:
            ia = rec
        elif f.get("format") == "MPEG4" and f.get("source") == "original" and not name.lower().endswith(".ia.mp4") and orig is None:
            orig = rec
    return ia, orig

def inspect(doc, interval):
    ident = doc["identifier"]
    m = re.search(r"(\d{4}-\d{2}-\d{2})$", ident)
    iso = m.group(1) if m else None
    rec = {"id": ident, "date": iso, "dateValid": valid_date(iso), "dateField": (doc.get("date") or "")[:10],
           "downloads": int(doc.get("downloads") or 0), "ia": None, "orig": None}
    try:
        files = get(f"https://archive.org/metadata/{urllib.parse.quote(ident)}/files", interval).get("result", [])
    except Exception as e:
        rec["error"] = str(e)
        return rec
    rec["ia"], rec["orig"] = pick_files(files)
    return rec

def codecs_of(ffprobe_json):
    v = a = None
    for s in ffprobe_json.get("streams", []):
        if s.get("codec_type") == "video" and v is None:
            v = s.get("codec_name")
        if s.get("codec_type") == "audio" and a is None:
            a = s.get("codec_name")
    return v, a

def probe(rec, interval):
    pace(interval)
    url = f"https://archive.org/download/{urllib.parse.quote(rec['id'])}/" + urllib.parse.quote(rec["orig"]["file"])
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,codec_name", "-of", "json", url],
                             capture_output=True, text=True, timeout=120).stdout
        rec["videoCodec"], rec["audioCodec"] = codecs_of(json.loads(out))
    except Exception as e:
        rec["videoCodec"] = rec["audioCodec"] = None
        rec["probeError"] = str(e)

def decide(rec):
    """Sets rec['eligible'], rec['kind'], rec['reason']."""
    rec["eligible"], rec["kind"], rec["reason"] = False, None, None
    if not rec["dateValid"]:
        rec["reason"] = "impossible date in the identifier"
    elif rec.get("error"):
        rec["reason"] = "metadata unavailable: " + rec["error"]
    elif rec["ia"]:
        rec["eligible"], rec["kind"] = True, "ia"
    elif rec["orig"] and rec.get("videoCodec") == "h264" and rec.get("audioCodec") == "aac":
        rec["eligible"], rec["kind"] = True, "original-verified"
    elif rec["orig"]:
        rec["reason"] = ("original MP4 only, codecs not h264+aac (ffprobe: %s/%s)" % (rec.get("videoCodec"), rec.get("audioCodec"))
                         if "videoCodec" in rec else "original MP4 only, codecs not verified (run with --probe)")
    else:
        rec["reason"] = "no media files in the item"

def repo_manifest(recs):
    items, rejected = {}, {}
    for r in recs:
        if r["eligible"]:
            f = r["ia"] if r["kind"] == "ia" else r["orig"]
            e = {"file": f["file"], "kind": r["kind"], "durationSeconds": f["durationSeconds"], "size": f["size"], "format": f["format"]}
            if r["kind"] == "original-verified":
                e["videoCodec"], e["audioCodec"] = r["videoCodec"], r["audioCodec"]
            items[r["id"]] = e
        else:
            rejected[r["id"]] = r["reason"]
    return {"schemaVersion": 1, "builtAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "items": items, "rejected": rejected}

def year_table(recs):
    yr = defaultdict(lambda: [0, 0, 0, 0])
    for r in recs:
        y = (r["date"] or "????")[:4]
        yr[y][0] += 1
        yr[y][1] += bool(r["ia"])
        yr[y][2] += bool(not r["ia"] and r["orig"])
        yr[y][3] += bool(r["eligible"])
    lines = ["year  items  ia  orig-only  eligible"]
    lines += [f"{y}  {v[0]:5d} {v[1]:4d} {v[2]:9d} {v[3]:9d}" for y, v in sorted(yr.items())]
    return "\n".join(lines)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--probe", action="store_true", help="ffprobe the original-only files (needs ffprobe on PATH)")
    ap.add_argument("--interval", type=float, default=1.5, help="seconds between Archive requests (never below 1.5)")
    args = ap.parse_args()
    interval = max(1.5, args.interval)
    if args.probe and not shutil.which("ffprobe"):
        sys.exit("ffprobe not found on PATH. Install ffmpeg (https://ffmpeg.org/download.html) or run without --probe.")
    cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {}
    docs = get(ADV, interval)["response"]["docs"]
    print(f"{len(docs)} items; {len(cache)} already cached")
    for i, doc in enumerate(docs, 1):
        if doc["identifier"] in cache and not cache[doc["identifier"]].get("error"):
            continue
        cache[doc["identifier"]] = inspect(doc, interval)
        if i % 25 == 0:
            json.dump(cache, open(CACHE, "w"))
            print(f"  metadata {i}/{len(docs)}", flush=True)
    json.dump(cache, open(CACHE, "w"))
    recs = [cache[d["identifier"]] for d in docs]
    if args.probe:
        todo = [r for r in recs if not r["ia"] and r["orig"] and "videoCodec" not in r]
        print(f"probing {len(todo)} originals...")
        for n, r in enumerate(todo, 1):
            probe(r, interval)
            if n % 25 == 0:
                json.dump(cache, open(CACHE, "w"))
                print(f"  probed {n}/{len(todo)}", flush=True)
        json.dump(cache, open(CACHE, "w"))
    for r in recs:
        decide(r)
    json.dump(recs, open("rush_mu_manifest_full.json", "w"), indent=1)
    json.dump(repo_manifest(recs), open("rushMuManifest.json", "w"), separators=(",", ":"))
    print(year_table(recs))
    print(f"eligible {sum(r['eligible'] for r in recs)} of {len(recs)}")

if __name__ == "__main__":
    main()
