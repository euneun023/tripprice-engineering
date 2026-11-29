import test from 'node:test';
import assert from 'node:assert/strict';
import { decideRefresh, staleSweep, reviewQueue } from './refreshDecision.js';

// 합성 데이터와 예제용 설정값(운영 값 아님)
const OPTS = { jumpRatio: 0.5 };
const base = { id: 1, externalId: 'item-1', price: 40000, inStock: true, confidence: 'verified',
               lastSuccessAt: '2026-01-01T00:00:00Z', reviewRequired: false, reviewReason: null };
const now = '2026-01-02T00:00:00Z';

test('found within threshold: normal update, success time advances', () => {
  const r = decideRefresh(base, [{ externalId: 'item-1', price: 42000, inStock: true }], now, OPTS);
  assert.equal(r.listing.reviewRequired, false);
  assert.equal(r.listing.lastSuccessAt, now);
  assert.equal(r.history.outcome, 'found');
});

test('price jump over the configured ratio goes to human review, confidence unchanged', () => {
  const r = decideRefresh(base, [{ externalId: 'item-1', price: 70000, inStock: true }], now, OPTS);
  assert.equal(r.listing.reviewReason, 'PRICE_JUMP');
  assert.equal(r.listing.confidence, 'verified');
});

test('not found: only checked time advances, success time kept', () => {
  const r = decideRefresh(base, [{ externalId: 'other', price: 1, inStock: true }], now, OPTS);
  assert.equal(r.listing.reviewReason, 'NOT_FOUND');
  assert.equal(r.listing.lastCheckedAt, now);
  assert.equal(r.listing.lastSuccessAt, base.lastSuccessAt);
  assert.equal(r.history.price, null);
});

test('human OUT_OF_STOCK is preserved on not-found refresh', () => {
  const human = { ...base, reviewRequired: true, reviewReason: 'OUT_OF_STOCK', reviewSetBy: 'human' };
  const r = decideRefresh(human, [], now, OPTS);
  assert.equal(r.listing.reviewReason, 'OUT_OF_STOCK');
  assert.equal(r.listing.reviewSetBy, 'human');
});

test('thresholds are never implicit', () => {
  assert.throws(() => decideRefresh(base, [], now), RangeError);
  assert.throws(() => reviewQueue([], []), RangeError);
});

test('stale sweep flags listings without recent success', () => {
  const [l] = staleSweep([base], '2026-01-05T00:00:00Z', 48);
  assert.equal(l.reviewReason, 'STALE');
});

test('review queue follows the caller policy and hides inactive items', () => {
  const q = reviewQueue([
    { id: 'a', reviewRequired: true, reviewReason: 'STALE' },
    { id: 'b', reviewRequired: true, reviewReason: 'NOT_FOUND' },
    { id: 'c', reviewRequired: true, reviewReason: 'PRICE_JUMP', isActive: false },
    { id: 'd', reviewRequired: true, reviewReason: 'PRICE_JUMP' },
  ], ['PRICE_JUMP', 'NOT_FOUND', 'STALE']);
  assert.deepEqual(q.map((x) => x.id), ['d', 'b', 'a']);
});
