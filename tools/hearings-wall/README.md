# Hearings wall: how to make the clip list (on your PC)

The Hearings page plays clips from `public/hearings_wall.json`. That file is made here, on your computer, because the
cloud workspace cannot read YouTube. Until you do this the page shows "no playable clips yet" (that is correct, nothing is faked).

## One-time
    pip install yt-dlp

## Every refresh (PowerShell, from this folder)
    python resolve.py --selftest        # offline rules check, should end with 18/18 passed
    python resolve.py --limit 3         # tiny live test, a couple of minutes
    python resolve.py                   # full run

It writes `hearings_wall.json` and `hearings_report.txt` in the folder you ran it from.
Read the report: any outlet marked FAILED or "none found" has a wrong channel link in `sources.json`
(open the channel on YouTube, copy the address, paste it into `sources.json`).

## Put it in the app
Copy `hearings_wall.json` to `public/hearings_wall.json` in the app folder, then export/deploy as usual.
Re-run every few days: the page shows "newest <date>" in its header so you can see how fresh the list is.

## Rules the list follows (edit sources.json to change them)
- title must look like a congressional hearing; reaction/compilation/podcast/24-7 titles are dropped
- 10 seconds to 12 minutes long (Shorts included), newer than 30 days
- the owner must allow embedding; private or restricted videos are dropped
- live streams are left out unless you add `--include-live` (the page then lists them last)
- search results from other channels are kept under that channel's own name
