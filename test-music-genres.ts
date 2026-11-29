import assert from 'node:assert/strict';
process.env.NODE_ENV = 'test';
const { loadMusicPools } = await import('./src/utils/musicGenrePools.ts');
const { buildMusicPools } = await import('./src/utils/scheduleCatalog.ts');
const pools = await loadMusicPools();
assert.equal(pools[0].id, 'music-all'); assert.equal(pools[0].label, 'All music');
const genres = pools.slice(1);
assert.ok(genres.length >= 15, 'genre pools: ' + genres.length);
assert.equal(new Set(pools.map((p) => p.id)).size, pools.length, 'unique pool ids');
const channels = buildMusicPools().length;
const { djLucasGenreItems } = await import('./src/utils/djLucasPools.ts');
const dj = djLucasGenreItems(JSON.parse((await import('node:fs')).readFileSync('src/data/djLucasAlbumsManifest.json', 'utf8')), Date.now(), JSON.parse((await import('node:fs')).readFileSync('src/data/musicDedupe.json', 'utf8')).skip);
const djAll = dj.filter((x) => !x.seasonal).length;
const { onAirSongGenreItems } = await import('./src/utils/onAirSongPools.ts');
const onAir = onAirSongGenreItems(JSON.parse((await import('node:fs')).readFileSync('src/data/onAirSongs.json', 'utf8'))).length;
const sacredItems = (genres.find((p) => p.label === 'Russian Orthodox & Sacred')?.items ?? []).length;
// +1: the Tallis-named item that is really dance music is split (its 10 choral files leave, the rest stays); the sacred items themselves are kept out of All music
assert.equal(pools[0].items.length, channels + 301 + djAll + onAir + 1 - 2, 'all channels + 301 albums + DJ Lucas songs (seasonal ones excluded) + the On Air song chunks, without the sacred-music items');
assert.equal(sacredItems, 2, 'Russian Orthodox & Sacred: the Doja-named item (all choral) + the choral files found inside the Tallis-named item');
assert.equal(genres.reduce((n, p) => n + p.items.length, 0), pools[0].items.length + dj.filter((x) => x.seasonal).length + sacredItems, 'every item is in exactly one genre');
let tracks = 0, real = 0;
for (const it of pools[0].items) for (const t of it.tracks) {
  tracks++; if (t.durationSeconds) real++;
  assert.ok(t.src.startsWith('/download/') && t.programId === `${t.archiveId}::${t.partNo}` && t.bank === 'music', t.programId);
}
assert.ok(real === tracks, 'every track now has a real length (no estimates left)');
const hs = genres.find((p) => p.label === 'Hardstyle & Hardcore')!;
assert.ok(hs.items.some((i) => i.id.startsWith('va-defqon')), 'Defqon album is in Hardstyle');
console.log('test-music-genres OK', genres.length, 'genres:', genres.map((p) => `${p.label} ${p.items.length}`).join(', '), '| tracks', tracks, 'real-length', real);
