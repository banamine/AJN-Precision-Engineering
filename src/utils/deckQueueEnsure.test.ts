import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureDeckQueue, deckQueueFor } from './deckQueue.ts';

test('a pool song with no published deck order gets one built from its pool', async () => {
  const a = await ensureDeckQueue('capture-25-april-2026-03-06-58-pm-00000::1', 'music-pool-pop-hits');
  assert.ok(a && a.length > 3, 'queue built');
  assert.equal(a![0].id, 'capture-25-april-2026-03-06-58-pm-00000::1');
  assert.ok(deckQueueFor(a![1].id));
  assert.equal(await ensureDeckQueue('x::1', 'radio:foo'), null);
});
