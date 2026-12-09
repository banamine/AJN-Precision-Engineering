# Retro TV list

`public/retro_tv.json` is built from a playlist CSV with the columns `decade,year,category,youtube_id`.

1. `python tools/retro-tv/from_csv.py --selftest` (must say passed)
2. `python tools/retro-tv/from_csv.py my_playlist.csv --out public/retro_tv.json`
3. Rebuild the app.

By default each decade and category keeps up to 2500 clips, spread evenly over its years (same pick every run). `--max-per-channel 0` keeps everything (bigger file, slower first load).
The CSV has ids, years and categories only, so clips are named like "1984 · Music". Bad ids and repeated ids are dropped and counted in the printed report.
