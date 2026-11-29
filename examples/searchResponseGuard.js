/**
 * 외부 검색 API 응답 검증 (합성 응답 기반 독립 예제, 공급처·응답 형식은 일반화).
 *
 * 실제로 겪은 문제: 오탐 NOT_FOUND를 줄이려고 갱신 검색의 결과 수(limit)를 늘렸는데, 그 값이 API 문서상
 * 상한을 넘었다. API는 HTTP 200과 함께 정상이 아닌 결과 코드로 요청을 거부했고, 어댑터가 그 코드를 확인하지
 * 않아 모든 갱신 호출이 "검색 결과 0건"처럼 보였다. 이 상태가 계속되면 정상 상품이 전부 NOT_FOUND 검수 대상으로 쌓인다.
 *
 * 대응: (1) 요청 전에 문서화된 상한으로 고정 (2) HTTP 상태와 별개로 응답 본문의 결과 코드를 검증해
 * 거부된 요청은 "결과 없음"이 아니라 오류로 처리 → 갱신 판정에서 NOT_FOUND로 이어지지 않게 한다.
 * 상한·정상 코드·응답 경로는 API마다 다르므로 설정으로 받는다.
 */
export class SearchRejectedError extends Error {
  constructor(code, message) {
    super(`search rejected: code=${code} ${message ?? ''}`.trim());
    this.code = code;
  }
}

export function clampLimit(requested, documentedMax) {
  if (!Number.isInteger(documentedMax) || documentedMax < 1) throw new RangeError('documentedMax must be a positive integer');
  if (!Number.isInteger(requested) || requested < 1) throw new RangeError('limit must be a positive integer');
  return Math.min(requested, documentedMax);
}

/** @param {{status:number, body:any}} res */
export function parseSearchResponse(res, { okCode = 'OK' } = {}) {
  if (res.status !== 200) throw new SearchRejectedError(`HTTP_${res.status}`);
  const code = res.body?.resultCode;
  if (code !== okCode) throw new SearchRejectedError(code ?? 'MISSING', res.body?.message);
  const items = res.body?.items;
  if (!Array.isArray(items)) throw new SearchRejectedError('MALFORMED', 'items is not an array');
  return items;
}
