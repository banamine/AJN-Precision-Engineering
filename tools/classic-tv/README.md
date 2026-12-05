# Classic TV list builder (tools/classic-tv)

Makes `public/tc_classics.json`, the list behind the CLASSIC TV page. Run it on your own PC (the cloud workspace cannot reach YouTube).

1. `pip install -U yt-dlp`
2. `python resolve.py --selftest` (offline; checks the title reading and filters)
3. `python resolve.py --limit 3` (small live test: 3 playlists, 5 episodes each; read the report it prints)
4. `python resolve.py` (the full run; slow the first time, fast after because embed checks are cached in `resolved.jsonl`)
5. Copy `tc_classics.json` into the app's `public/` folder (a drop-in zip with that one file is enough).

**Adding shows (any YouTube link):** open `sources.json`, add a line under `sources` with a `name` and the link, then run `python resolve.py --only "that name"`. Only that source is rebuilt; everything already in `tc_classics.json` from the other sources is kept. Three kinds of link:
- a channel, `https://www.youtube.com/@name` : one show per playlist on its Playlists tab
- a playlist, `https://www.youtube.com/playlist?list=...` : one show
- a channel's Videos tab, `https://www.youtube.com/@name/videos` : one big show of its uploads (newest first, up to `max_videos`)

The page's SOURCE picker lists each `name`, and its SHOW picker lists the shows inside it.

**How it reads a playlist:** a playlist is one show, usually one season. `The Lucy Show | TV Series | Season 3` becomes show "The Lucy Show", season 3. The report lists how every playlist title was read; a playlist with no season number goes in the show's "Episodes" group.

**Free only:** members-only, premium, private, deleted, live and embedding-disabled videos are dropped. Anything that still will not play in the page is skipped and shown in the page's playback log.
