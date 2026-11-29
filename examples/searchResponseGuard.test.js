import test from 'node:test';
import assert from 'node:assert/strict';
import { clampLimit, parseSearchResponse, SearchRejectedError } from './searchResponseGuard.js';
import { decideRefresh } from './refreshDecision.js';

// 합성 API 계약: 문서상 상한 5, 정상 결과 코드 'OK'
const MAX = 5;

test('limit is clamped to the documented maximum', () => {
  assert.equal(clampLimit(20, MAX), MAX);
  assert.equal(clampLimit(3, MAX), 3);
  assert.throws(() => clampLimit(0, MAX), RangeError);
});

test('HTTP 200 with a non-OK result code is an error, not an empty result', () => {
  const rejected = { status: 200, body: { resultCode: 'E_LIMIT', message: 'limit out of range', items: null } };
  assert.throws(() => parseSearchResponse(rejected), SearchRejectedError);
});

test('a genuine empty result is still an empty list', () => {
  assert.deepEqual(parseSearchResponse({ status: 200, body: { resultCode: 'OK', items: [] } }), []);
});

test('rejected search must not turn a listing into NOT_FOUND', () => {
  const listing = { id: 1, externalId: 'item-1', price: 1000, confidence: 'verified', reviewRequired: false };
  const run = (res) => {
    try { return decideRefresh(listing, parseSearchResponse(res), '2026-01-01T00:00:00Z', { jumpRatio: 0.5 }); }
    catch (e) { if (e instanceof SearchRejectedError) return { error: e.code }; throw e; }
  };
  const out = run({ status: 200, body: { resultCode: 'E_LIMIT', items: null } });
  assert.deepEqual(out, { error: 'E_LIMIT' });               // caller records a failed attempt, keeps the listing as is
});
