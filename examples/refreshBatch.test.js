import test from 'node:test';
import assert from 'node:assert/strict';
import { runRefreshBatch } from './refreshBatch.js';
import { SearchRejectedError } from './searchResponseGuard.js';

const now = '2026-01-02T00:00:00Z';
const OPTS = { jumpRatio: 0.5 };
const listing = (id) => ({ id, externalId: `item-${id}`, price: 1000, inStock: true, confidence: 'verified',
                           lastSuccessAt: '2026-01-01T00:00:00Z', reviewRequired: false, reviewReason: null });

function memoryLock(holder = null) {
  const calls = [];
  return {
    calls,
    async acquire(runId) { calls.push(['acquire', runId]); if (holder && holder !== runId) return false; holder = runId; return true; },
    async release(runId) { calls.push(['release', runId]); if (holder === runId) holder = null; },
  };
}
function recorder() { const saved = []; return { saved, save: async (l, h) => void saved.push({ l, h }) }; }

test('lease held by another run: no search calls, nothing saved', async () => {
  let searched = 0;
  const r = recorder();
  const out = await runRefreshBatch({ lock: memoryLock('run-other'), listings: [listing(1)], search: async () => { searched++; return []; },
                                      save: r.save, runId: 'run-a', now, decideOptions: OPTS });
  assert.equal(out.status, 'SKIPPED_LOCKED');
  assert.equal(searched, 0);
  assert.equal(r.saved.length, 0);
});

test('one rejected search is isolated: others update, the failed item keeps its success time', async () => {
  const r = recorder();
  const search = async (l) => { if (l.id === 2) throw new SearchRejectedError('E_QUOTA'); return [{ externalId: l.externalId, price: 1100, inStock: true }]; };
  const out = await runRefreshBatch({ lock: memoryLock(), listings: [1, 2, 3].map(listing), search, save: r.save, runId: 'run-a', now, decideOptions: OPTS });
  assert.equal(out.status, 'COMPLETED');
  assert.deepEqual([out.updated, out.failed], [2, 1]);
  const failed = r.saved.find((s) => s.l.id === 2);
  assert.equal(failed.h.outcome, 'error');
  assert.equal(failed.l.lastSuccessAt, '2026-01-01T00:00:00Z');
  assert.notEqual(failed.l.reviewReason, 'NOT_FOUND');
});

test('failure ratio over the limit aborts the batch and still releases the lease', async () => {
  const lock = memoryLock();
  const r = recorder();
  const search = async () => { throw new SearchRejectedError('HTTP_503'); };
  const out = await runRefreshBatch({ lock, listings: [1, 2, 3, 4, 5, 6].map(listing), search, save: r.save, runId: 'run-a', now, decideOptions: OPTS });
  assert.equal(out.status, 'ABORTED');
  assert.equal(out.attempted, 4);                       // remaining items are not called
  assert.deepEqual(lock.calls.at(-1), ['release', 'run-a']);
});

test('unexpected errors are not swallowed, and the lease is released', async () => {
  const lock = memoryLock();
  const r = recorder();
  await assert.rejects(runRefreshBatch({ lock, listings: [listing(1)], search: async () => { throw new TypeError('bug'); },
                                         save: r.save, runId: 'run-a', now, decideOptions: OPTS }), TypeError);
  assert.deepEqual(lock.calls.at(-1), ['release', 'run-a']);
});
