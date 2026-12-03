# 종목 기본정보 신선도·커버리지 점검

종목 기본정보의 단일 출처와 필드 계약은 [상장주수 출처 정책](/manuals/architecture/listed-shares-source-policy.md) 및 [기초정보 갱신](/manuals/operations/instrument-fundamentals-refresh.md)을 따른다.

## 공개 집계 API

운영 종목 마스터에서 활성 `COMMON_STOCK`으로 판정되는 전체 종목을 대상으로 snapshot 누락·신선도·필수 필드 커버리지를 한 번에 확인한다. 읽기 전용 GET이며 종목별 코드·이름, 실행 기록, 오류 메시지, 자격증명은 응답하지 않는다.

```text
GET /api/public/instrument-fundamentals-coverage?market=KR&freshnessHours=72
GET /api/public/instrument-fundamentals-coverage?market=US&freshnessHours=72
```

- 공개 시장 데이터 GET이므로 인증 없이 호출할 수 있다.
- `market`: 필수. `KR` 또는 `US`.
- `freshnessHours`: 선택. 1~720의 정수, 기본 72. 응답 `checkedAt` 기준으로 이 시간 안에 수집된 snapshot을 fresh로 센다.
- 응답은 `total` 전체 합계와 거래소별 `byMarket`을 제공한다. 각 집계는 적격 종목 수, snapshot 수, snapshot 누락, fresh/stale, snapshot 내 유효하지 않은 시총·상장주수 수, 가장 오래된/최신 `fetchedAt`을 포함한다. 누락 snapshot은 별도 `missingCount`에 집계한다.
- 캐시를 사용하지 않는다(`Cache-Control: no-store`). 종목 수가 0이거나 DB/필수 분류 스키마 조회가 실패하면 성공으로 오인하지 말고 `FUNDAMENTALS_COVERAGE_UNAVAILABLE` 또는 응답 집계를 확인한다.

예시:

```json
{
  "ok": true,
  "source": "OPERATING_OFFICIAL_COMMON_STOCK_UNIVERSE",
  "market": "KR",
  "freshnessHours": 72,
  "checkedAt": "2026-12-03T19:25:25.479Z",
  "total": {
    "eligibleCount": 300,
    "snapshotCount": 298,
    "missingCount": 2,
    "freshCount": 60,
    "staleCount": 238,
    "invalidMarketCapCount": 3,
    "invalidListedSharesCount": 5
  },
  "byMarket": [
    { "market": "KOSPI", "eligibleCount": 100, "snapshotCount": 98, "missingCount": 2, "freshCount": 20, "staleCount": 78, "invalidMarketCapCount": 3, "invalidListedSharesCount": 4, "oldestFetchedAt": "2026-11-30T01:00:00.000Z", "latestFetchedAt": "2026-12-02T01:00:00.000Z" },
    { "market": "KOSDAQ", "eligibleCount": 200, "snapshotCount": 200, "missingCount": 0, "freshCount": 40, "staleCount": 160, "invalidMarketCapCount": 0, "invalidListedSharesCount": 1, "oldestFetchedAt": "2026-11-29T01:00:00.000Z", "latestFetchedAt": "2026-12-03T01:00:00.000Z" }
  ]
}
```

위 숫자는 응답 형태를 설명하는 테스트 fixture이며 운영 측정값이 아니다. 실제 운영 측정치는 [연속 개선 과제](/manuals/operations/continuous-improvement.md)의 timestamp와 근거를 확인하고, 각 실행 시점에 endpoint를 다시 조회한다.

## 실행 skip·재시도 시각 조사

기본정보 job의 실제 POST를 호출하지 않고 예약 service journal에서 최근 요청 결과를 확인한다. 이 endpoint는 cron secret이 필요하며, journal 응답은 공통 비밀정보 패턴을 redaction한 뒤 반환한다. secret을 URL·명령 출력·보고서에 넣지 않는다.

```text
GET /api/debug/daily-cache-status?market=KR&logsOnly=true&includeServerLogs=true&logUnit=stockman-fundamentals.service&logMinutes=60&logLimit=10
Header: x-cron-secret: <CRON_SECRET>
```

작은 시간 범위와 행 제한으로 시작한다. `JOURNAL_READ_TIMEOUT`이면 시간 범위와 행 수를 줄여 재시도한다. 결과 원문을 공유하지 말고 `available`, `errorCode`, 요청 시각, `reason`, `nextRetryAt`, `retryAfterSeconds`, `durationMs`만 추출한다. DB 실행 이력·종목별 ledger를 반환하는 이전 `/api/debug/instrument-fundamentals`, `/api/admin/instrument-fundamentals-debug`, `/api/debug/automation-runs` 경로는 관리자 기능 정리로 제거됐고 현재 API로 취급하지 않는다.

## 판정과 안전 경계

- `staleCount`는 snapshot은 있으나 설정한 freshness 창보다 오래된 종목 수이고, `missingCount`와 별도다. 신선도 상태는 해당 스냅샷의 `fetchedAt`에 대한 관측치이지 원인 진단이 아니다.
- journal의 `instrument_retry_backoff_cooldown`과 미래 `nextRetryAt`은 예약 job이 refresh를 건너뛴 사실을 보여준다. 그것만으로 전체 stale의 근본 원인이라고 단정하지 않는다.
- backoff를 완화하거나 수동 전체 refresh를 실행하기 전에 최신 실제 run과 item ledger를 검토한다. 공개 coverage endpoint에는 해당 내부 실행 세부 정보가 포함되지 않는다.
- 재시도 이후 같은 coverage GET을 다시 호출해 시장별 `freshCount`, `staleCount`, `missingCount`, `latestFetchedAt` 변화를 비교한다. 24시간 기본 자동화 주기와 주말·휴장을 고려해 기준 시간을 명시한다.

## 공식 근거와 회귀 검증

Route Handler는 Next.js 공식 [`route.js` 문서](https://nextjs.org/docs/app/api-reference/file-conventions/route)의 App Router `GET(request: Request)` 형식을 따른다. 집계별 조건부 건수는 PostgreSQL 공식 [aggregate `FILTER` 문법](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-AGGREGATES)을 사용한다.

라우트 테스트는 시장별 공식 보통주 eligibility 조건, freshness 범위, 합계, 종목별 응답 비노출, no-store 헤더, 잘못된 입력의 DB 조회 전 거부, DB 오류 비노출을 검사한다. API contract와 route inventory는 `scripts/api-surface.mjs` 및 `npm run docs:check`에서 갱신한다.
