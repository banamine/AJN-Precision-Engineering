# PODCASTERS wall (Tucker Carlson + Kyle Seraphin), 2026-12-10

Base: Builder export of Dec 10, 12:40 AM. Drop-in: unzip over the project root (no wrapper folder, no package.json).

What changes
- The wall key "TUCKER" is now **PODCASTERS** (same station id `tucker-tv`; `#tucker`, key 7, remote button and saved last station still work; saved places still resume).
- Drawer: people on top (Tucker Carlson, Kyle Seraphin), each opens to its shows. Tucker keeps its two lists separate (Fox "Tonight" archive, Tucker Carlson Network).
- Kyle Seraphin (YouTube, free and embeddable only, 968 videos): Videos (42), Past live shows (901), Shorts (25). Shorts and clips under 2 minutes are listed, not hidden.
- Tidy: the repeated "Tucker:" / "Tucker Carlson:" prefix is cut from the list text (full title is the hover text and what the player shows); long titles use two lines; any show over 50 episodes gets a search box and pages of 50 (newest first); search in the main drawer box also finds episodes across all shows.
- Classic, British, Canadian unchanged (same drawer with GENRE/SOURCE keys).

Files: src/walls/stations.ts, src/components/Navigation.tsx (text only), src/classic-tv/{ClassicTvPage,ShowsDrawer,data,types}.ts(x), NEW src/classic-tv/{EpisodeBrowser.tsx,episodeTitles.ts,podcasters.test.ts}, NEW public/kyle_seraphin_tv.json, tools/classic-tv/resolve.py (shorts tab + per-source minimum length), NEW tools/classic-tv/sources_podcasters.json. public/tucker_tv.json is NOT touched.

Tests: `npx tsx src/classic-tv/podcasters.test.ts` (8 groups), `npx tsx src/classic-tv/classicTv.test.ts`, `npx tsc --noEmit`.

Refresh Kyle later (on a PC with yt-dlp): `python tools/classic-tv/resolve.py --sources tools/classic-tv/sources_podcasters.json --out kyle_seraphin_tv.json`, then copy to public/.
Add another person: a sources file + public/<name>_tv.json, add the file to `extraFiles` and the source name to `people` in TUCKER_VARIANT (ClassicTvPage.tsx).
