/**
 * 갱신 배치 실행 골격 (합성 데이터 기반 독립 예제).
 *
 * 운영에서 가져온 원칙
 *  - 잠금(lease)을 얻지 못하면 아무것도 하지 않고 종료 → 스케줄 Job 중복 실행 방지 (sql/refresh_lease.sql)
 *  - 항목별 실패 격리: 한 항목의 외부 API 오류가 배치 전체를 멈추지 않고, 그 항목은 "시도 실패"만 기록
 *  - 거부된 검색은 상품 상태를 바꾸지 않음(성공 시각 유지) → 거부가 NOT_FOUND로 번지지 않음
 *  - 잠금은 항상 해제(finally), 다른 run의 잠금은 건드리지 않음
 *
 * 이 공개본에서 추가한 것 (운영 구현과 별개)
 *  - 실패 비율이 설정값을 넘으면 남은 항목을 처리하지 않고 중단 → 외부 API 전면 장애 시 호출 낭비와
 *    "전부 실패"로 인한 대량 검수 생성을 막고, 사람이 볼 수 있게 ABORTED로 보고
 */
import { decideRefresh } from './refreshDecision.js';
import { SearchRejectedError } from './searchResponseGuard.js';

export async function runRefreshBatch({
  lock, listings, search, save, runId, now, decideOptions,
  abortFailureRatio = 0.5, minAttemptsBeforeAbort = 4,
}) {
  if (!(await lock.acquire(runId, now))) return { status: 'SKIPPED_LOCKED', attempted: 0, updated: 0, failed: 0 };
  const summary = { status: 'COMPLETED', attempted: 0, updated: 0, failed: 0, failures: [] };
  try {
    for (const listing of listings) {
      summary.attempted++;
      try {
        const results = await search(listing);
        const { listing: next, history } = decideRefresh(listing, results, now, decideOptions);
        await save(next, history);
        summary.updated++;
      } catch (err) {
        if (!(err instanceof SearchRejectedError)) throw err; // 코드 결함은 숨기지 않고 배치를 멈춘다
        summary.failed++;
        summary.failures.push({ id: listing.id, code: err.code });
        await save({ ...listing, lastCheckedAt: now }, { listingId: listing.id, checkedAt: now, outcome: 'error', error: err.code });
      }
      if (summary.attempted >= minAttemptsBeforeAbort && summary.failed / summary.attempted > abortFailureRatio) {
        summary.status = 'ABORTED';
        break;
      }
    }
    return summary;
  } finally {
    await lock.release(runId, now);
  }
}
