/**
 * 가격 갱신 상태 판정 패턴 (합성 데이터 기반 독립 예제).
 *
 * 운영에서 겪은 문제에서 가져온 설계 원칙만 담았고, 임계값·우선순위·판정 세부 규칙은 운영 값과 무관하게
 * 호출 측이 설정하도록 했습니다.
 * - 시도 시각(lastCheckedAt)은 항상, 성공 시각(lastSuccessAt)은 성공 시에만 갱신 → "갱신 실패"와 "데이터 노후"를 분리
 * - 이상치는 자동 반영하지 않고 사람 검수로 보냄
 * - 사람이 승인 시 정한 신뢰도는 자동 갱신이 바꾸지 않음
 * - 사람이 확정한 상태는 시스템 판정으로 덮어쓰지 않음(판정 출처 human/system 기록)
 */
export const REASONS = Object.freeze({
  PRICE_JUMP: 'PRICE_JUMP', OUT_OF_STOCK: 'OUT_OF_STOCK', NOT_FOUND: 'NOT_FOUND', STALE: 'STALE',
});

export function decideRefresh(listing, searchResults, now, { jumpRatio } = {}) {
  if (!(jumpRatio > 0)) throw new RangeError('jumpRatio must be configured by the caller');
  const hit = searchResults.find((r) => r.externalId === listing.externalId);
  const base = { ...listing, lastCheckedAt: now };
  const history = { listingId: listing.id, checkedAt: now };

  if (!hit) {
    const keepHuman = listing.reviewReason === REASONS.OUT_OF_STOCK && listing.reviewSetBy === 'human';
    return {
      listing: keepHuman ? base : { ...base, reviewRequired: true, reviewReason: REASONS.NOT_FOUND, reviewSetBy: 'system' },
      history: { ...history, outcome: 'not_found', price: null },
    };
  }

  const updated = { ...base, lastSuccessAt: now, price: hit.price, inStock: hit.inStock, url: hit.url };
  let reason = null;
  if (listing.price != null && listing.price > 0 && Math.abs(hit.price - listing.price) / listing.price > jumpRatio) {
    reason = REASONS.PRICE_JUMP;
  } else if (!hit.inStock) {
    reason = REASONS.OUT_OF_STOCK;
  }
  return {
    listing: { ...updated, reviewRequired: reason !== null, reviewReason: reason, reviewSetBy: reason ? 'system' : null,
               confidence: listing.confidence },
    history: { ...history, outcome: 'found', price: hit.price },
  };
}

export function staleSweep(listings, now, staleAfterHours) {
  return listings.map((l) => {
    const last = l.lastSuccessAt ? Date.parse(l.lastSuccessAt) : -Infinity;
    if (Date.parse(now) - last > staleAfterHours * 3600_000 && !l.reviewRequired) {
      return { ...l, reviewRequired: true, reviewReason: REASONS.STALE, reviewSetBy: 'system' };
    }
    return l;
  });
}

/** @param {string[]} priority 검수 우선순위(호출 측 정책) */
export function reviewQueue(listings, priority) {
  if (!Array.isArray(priority) || priority.length === 0) throw new RangeError('priority must be configured by the caller');
  const rank = (r) => { const i = priority.indexOf(r); return i === -1 ? priority.length : i; };
  return listings
    .filter((l) => l.reviewRequired && l.isActive !== false)
    .sort((a, b) => rank(a.reviewReason) - rank(b.reviewReason));
}
