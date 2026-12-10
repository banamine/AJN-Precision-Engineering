import assert from 'node:assert';
import { parseProfile, parseArchive, createSubstackStore } from './substackNews';
const NOW = Date.parse('2026-12-10T12:00:00Z');
const profile = { subscriptions: [
  { publication: { id: 1, name: 'Alpha', subdomain: 'alpha' } },
  { publication: { id: 2, name: 'Beta', subdomain: 'beta', custom_domain: 'beta.example.com' } },
  { publication: { id: 3, name: 'Evil', custom_domain: '127.0.0.1' } },
  { publication: { id: 4, name: 'Evil2', custom_domain: 'localhost' } },
  { publication: { id: 1, name: 'Dup', subdomain: 'alpha' } },
] };
const pubs = parseProfile(profile);
assert.deepEqual(pubs.map((p) => p.host), ['alpha.substack.com', 'beta.example.com']);
const post = (id: number, title: string, date: string, extra: Record<string, unknown> = {}) => ({ id, title, canonical_url: `https://alpha.substack.com/p/${id}`, post_date: date, cover_image: `https://cdn.test/${id}.jpg`, ...extra });
const arch = { posts: [post(1, 'New', '2026-12-10T09:00:00Z'), post(2, 'Video', '2026-12-09T09:00:00Z', { videoUpload: { id: 'x' } }), post(3, 'Old', '2026-11-20T09:00:00Z'), post(4, 'Future', '2026-12-11T09:00:00Z'), post(5, 'Http', '2026-12-10T08:00:00Z', { canonical_url: 'http://a.test/5' }), post(6, 'NoPic', '2026-12-10T07:00:00Z', { cover_image: null }), { id: 7, title: '', canonical_url: 'https://a.test/7', post_date: '2026-12-10T07:00:00Z' }] };
const got = parseArchive(arch, pubs[0], NOW);
assert.deepEqual(got.map((i) => i.title), ['New', 'NoPic', 'Video']);
assert.equal(got[2].video, true);
assert.ok(!('image' in got[1]));
assert.equal(parseArchive([post(1, 'Bare', '2026-12-10T09:00:00Z')], pubs[0], NOW).length, 1);
assert.equal(parseArchive({ nope: 1 }, pubs[0], NOW).length, 0);
let mode: 'ok' | 'down' | 'profileDown' = 'ok'; let t = NOW; const hosts: string[] = [];
const fetchImpl = (async (u: URL | string) => {
  const url = new URL(String(u)); hosts.push(url.hostname);
  if (url.hostname === 'substack.com') return mode === 'profileDown' ? new Response('x', { status: 500 }) : new Response(JSON.stringify(profile), { status: 200 });
  if (mode === 'down') return new Response('x', { status: 500 });
  return new Response(JSON.stringify(arch), { status: 200 });
}) as unknown as typeof fetch;
(async () => {
  const store = createSubstackStore({ fetchImpl, now: () => t, ttlMs: 1000, failureRetryMs: 1000 });
  let s = await store.get(); assert.equal(s.status, 'ok'); assert.equal(s.pubs.total, 2); assert.equal(s.items.length, 6);
  assert.ok(hosts.every((h) => ['substack.com', 'alpha.substack.com', 'beta.example.com'].includes(h)), 'only profile-named hosts contacted');
  mode = 'down'; t += 5000; s = await store.get(); assert.equal(s.items.length > 0, true, 'last good kept'); assert.equal(s.pubs.failed, 2); assert.equal(s.status, 'error');
  mode = 'profileDown'; t += 5000; s = await store.get(); assert.match(s.errors[0], /profile/); assert.equal(s.pubs.total, 2, 'subscription list kept');
  console.log('substackNews tests ok');
})().catch((e) => { console.error(e); process.exit(1); });
