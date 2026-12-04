# 종목 재무·시가총액 스냅샷 갱신 운영 기준

## 목적과 범위

`/api/cron/instrument-fundamentals`는 국내·해외 공식 종목 마스터에서 활성 `COMMON_STOCK`로 확인된 종목의 KIS 가격 상세 응답을 읽고, `instrument_fundamental_history`와 `instrument_fundamental_snapshots`에 반영한다. 본 기준은 대상 필터링, 응답 유효성, 부분 저장, 재시도 및 다음 실행 시각을 규정한다.

## 처리 파이프라인

```text
기능 활성화·예약시각 확인
  → 직전 실행 상태/시각 확인 (조회 실패·잘못된 시각이면 중단)
  → refresh advisory lock 획득 (점유 중이면 already_running, free + 이전 RUNNING이면 orphan 마감)
  → 활성 COMMON_STOCK 및 비정상 상품 제외 (불명확하면 제외)
  → 200종목 단위로 KIS 조회, 최대 8개 worker
  → HTTP + KIS 업무 코드 + 신선도 + 가격 + 시총 검증
  → 유효 행만 history + latest snapshot 트랜잭션 저장
  → 같은 트랜잭션에서 종목별 SUCCESS/FAILED 진행 상태 저장
  → 배치별 재시도 및 계측 결과 기록
  → SUCCESS / PARTIAL / FAILED / SKIPPED로 실행상태 반영
```

실행은 공유 `stockman-cron.service`가 아니라 전용 `stockman-fundamentals.timer`/`.service`가 담당한다. timer는 5분마다 모듈의 관리자 설정을 확인하고, 실제 전체 갱신은 전용 oneshot service가 응답을 기다린다. 이로써 긴 시총 갱신이 RSS·캔들 등 다른 cron 요청을 순차 지연시키거나 앞선 300초 curl timeout 뒤 다른 KIS 작업과 겹치는 일을 방지한다. HTTP 대기 제한은 4시간 15분, Nginx의 이 전용 경로는 4시간 25분, systemd 서비스 제한은 4시간 30분이다. 재실행 판정은 automation run 행의 나이만으로 하지 않는다. 모든 cron 시작은 `instrument-fundamentals-refresh` PostgreSQL advisory lock을 먼저 획득하며, lock이 점유됐으면 활성 worker로 보고 건너뛴다. 이전 run이 `RUNNING`이어도 lock을 획득했다면 worker가 종료된 상태이므로 해당 행을 `AUTOMATION_RUN_ORPHANED`로 마감한 뒤 durable item ledger를 재개한다. 따라서 배포/서비스 중단 이후에도 임의의 5시간 대기 없이 다음 timer tick에서 복구하면서 활성 작업과 중복되지 않는다.

각 fundamentals 저장 트랜잭션은 transaction-local `lock_timeout=10s`와 `statement_timeout=60s`를 적용한다. lock 대기나 쿼리가 한도를 넘으면 해당 batch 트랜잭션을 rollback하고 3회 bounded retry 후 해당 종목을 `DATABASE_WRITE_TIMEOUT`으로 표시해 이후 재시도 가능하게 한다. 전용 cron journal에는 종목코드 없이 100종목마다 processed/fetched/saved/failure 수, elapsed와 DB 대기·쓰기 계측을 기록한다. PostgreSQL 공식 문서의 [`lock_timeout`/`statement_timeout`](https://www.postgresql.org/docs/current/runtime-config-client.html)과 transaction-local `set_config(..., true)` 동작을 따른다.

## 데이터 무결성 규칙

- 빈 문자열·누락·숫자 변환 실패는 `0`이 아니라 `null`이다. 실제 숫자 0은 0으로 보존한다.
- 해외 응답은 HTTP 성공, `rt_cd=0`, stale 아님을 모두 확인한다. 국내 응답도 HTTP 및 KIS 업무 성공 코드와 유효한 양의 가격을 요구한다.
- 숫자 alias는 `??`로 먼저 고르지 않는다. KIS 우선 필드가 빈 문자열·비수치·0·음수이면 가격/시총은 다음 양수 alias를 찾고, 변동률은 첫 유한 숫자, 거래량·거래대금은 첫 0 이상 숫자를 사용한다. 응답에 `output`·`output1`·`output2`가 함께 있으면 가격/시총 필드가 실제로 채워진 객체를 선택한다.
- 해외 가격상세 응답의 캐시는 HTTP 2xx만으로 갱신하지 않는다. KIS 업무 코드가 `rt_cd=0`이고 선택된 output에 양수 가격 또는 시총 값이 있을 때에만 메모리/DB 캐시를 덮어쓴다. 빈 200 응답이나 KIS 업무 오류는 호출 결과로 실패 판정하되 직전 캐시를 파괴하지 않는다.
- 시가총액은 양수일 때만 해당 실행의 갱신값으로 인정한다. 누락·0·음수이면 해당 종목을 실패 처리하고 history/snapshot을 기록하지 않아 기존 snapshot을 손상시키지 않는다.
- nullable 필드는 snapshot upsert 시 기존 값을 `COALESCE`로 보존한다. 따라서 부분 응답의 null이 직전 정상값을 지우지 않는다.
- 대상은 DB 질의 조건과 애플리케이션 eligibility 검사 양쪽에서 검증한다. 활성 상태·`COMMON_STOCK`·시장 분류 또는 제외 플래그를 신뢰할 수 없으면 provider 호출 전 제외한다.
- 배치 내 history와 snapshot 저장은 하나의 DB 트랜잭션이다. 각 배치는 최대 3회 재시도하며 DB 오류가 지속되면 이후 배치 처리를 중단한다.
- `instrument_fundamental_refresh_jobs/items`는 활성 보통주 대상 집합의 SHA-256 지문과 종목별 진행 상태를 저장한다. 재개 시 `PENDING` 및 재시도 시각이 도래한 `FAILED`를 조회한다. `SUCCESS`는 최근 시도가 24시간 이내면 건너뛰지만, 그보다 오래됐거나 `last_attempt_at`이 없는 항목은 재조회해 장기 `PARTIAL` job의 실패 종목이 전체 성공 종목을 stale 상태로 묶지 않게 한다. provider 실패 재시도 간격은 연속 실패 횟수에 따라 1·2·4·8·24시간으로 증가하며 24시간에서 상한을 둔다. 성공하면 연속 실패 카운터를 초기화하고 재시도 시각과 오류 코드를 지운다. `last_attempt_at`은 provider 요청 결과를 진행 원장에 반영한 시각이며, 재개 중 종목명 동기화는 값이 달라진 종목에만 적용해 실패 시각을 건드리지 않는다. 대상 집합이 바뀌면 기존 미완료 작업을 `ABANDONED` 처리하고 새 전체 작업을 만든다.
- 24시간 성공 재조회는 PostgreSQL 공식 [`NOW()`/날짜-시간 함수](https://www.postgresql.org/docs/current/functions-datetime.html)의 트랜잭션 기준시각과 `INTERVAL` 비교를 사용한다. 성공 시 실패 카운터를 초기화하는 조건부 갱신은 PostgreSQL 공식 [`CASE` 조건식](https://www.postgresql.org/docs/current/functions-conditional.html)을 따른다.
- 종목이 `SUCCESS`로 표시되는 것은 해당 종목의 history/snapshot 쓰기가 같은 DB 트랜잭션에서 커밋된 경우뿐이다. DB 쓰기가 모두 실패하면 배치의 진행 표식도 롤백되므로 다음 실행이 안전하게 다시 조회한다. KIS 실패는 종목별 `FAILED`, DB 미시도는 `PENDING`으로 구분한다.
- 상태 요약은 `progress.jobId`, `progress.resumed`, `progress.skippedCompletedCount`, 누적 성공/실패/미완료 건수를 제공한다. 자동화 실행 자체의 `attemptedCount`와 `successCount`는 이번 실행분이며, `progress.cumulativeSuccessCount`는 작업 전체 누적값이다.

## 실행 상태 및 재시도

- `SUCCESS`: 대상 전체 저장 완료. 설정된 실행 간격 전에는 다시 실행하지 않는다.
- `PARTIAL` / `FAILED`: 결과와 실제 저장 성공 건수를 구분해 기록하고 다음 5분 timer tick에서 durable ledger를 재개한다. 전체 실행의 1시간 cooldown은 두지 않는다. 성공 종목은 최근 24시간 안에 성공한 경우 건너뛰고, provider 실패 종목은 각 `next_attempt_at`이 도래했을 때만 KIS를 재호출한다. 재시도할 미완료 항목이 없고 실패 항목만 대기 중이면 실행을 `SKIPPED`로 기록하고 `nextRetryAt` 및 대기 종목 수를 요약에 남긴다. DB 미시도(PENDING)는 provider backoff를 적용하지 않아 다음 timer에서 회수한다.
- `instrument_retry_backoff`가 기록된 뒤에는 해당 원장의 다음 KIS 재시도 시각 또는 마지막 backoff 관측 후 1시간 중 먼저 도래한 때까지 전체 보통주 universe 재조회/작업 재개를 제한한다. 전용 timer는 계속 5분마다 동작하지만 이 구간에는 소형 automation 이력 조회만 수행하고, 새 universe/보통주 변경 확인의 최대 지연은 1시간이다. 재시도 예정 시각 이후 첫 timer tick에서 재개하며, backoff 이력 조회가 실패하면 재시도를 지연하지 않고 기존 경로로 진행한다.
- `SKIPPED`: 이미 실행 중인 작업의 advisory lock 획득 실패, 또는 모든 FAILED 종목의 재시도 시각이 아직 오지 않은 경우다. 성공으로 기록하지 않는다.
- 최근 실행 상태 조회 실패 또는 timestamp가 잘못된 경우 안전한 중복방지 기준을 세울 수 없으므로 cron은 503으로 중단한다. advisory lock 확인도 실패하면 lock 점유 여부가 불명확하므로 503으로 fail-closed한다.
- 기존 automation run이 `RUNNING`이면 cron은 실제 refresh advisory lock을 확인한다. lock이 점유되면 `already_running`으로 skip하고, lock 획득에 성공하면 이전 행만 orphaned failure로 마감하고 refresh를 재개한다. lock 조회가 실패하면 503으로 fail-closed한다. 다른 모듈의 stale-run 판정 시간은 기존 정책을 유지한다.
- 전용 HTTP 호출 제한은 4시간 15분, Nginx 전용 경로 제한은 4시간 25분, systemd `TimeoutStartSec`은 4시간 30분이다. 이 제한 내에 종료된 run은 다음 5분 timer tick의 advisory lock 검증으로 회수한다. 운영에서 확인된 최장 성공(약 2시간 19분)보다 여유를 둔다. timer가 예약 설정을 5분 단위로 확인하므로 관리자 시간/활성 설정은 계속 적용된다.

## 성능·관측 항목

실행 결과에 `durationMs`, `providerDurationMs`(병렬 worker 요청시간의 합), `databaseDurationMs`(실패 재시도 시간 포함), `batchCount`, `attemptedCount`, `successCount`, `failureCount`, `unattemptedCount`, `databaseFailure`, 시장별 대상/성공/실패 건수를 포함한다. `failureCodeCounts`와 `failureCodeCountsByMarket`는 항목별 전체 실패를 오류 코드별/시장별로 누적한다. DB 저장 실패로 커밋되지 않은 성공 응답 및 중단되어 미시도된 항목은 해당 DB 오류 코드로 귀속해 집계 총합이 `failureCount`와 일치하게 한다. 개인정보·응답 전문 노출을 막기 위해 종목 상세 실패 샘플은 최대 100건만 남긴다. 따라서 샘플 제한이 전체 오류 분포를 가리지 않는다. KIS 응답 원문이나 자격증명은 오류 메시지에 포함하지 않는다. 외부 오류는 기계 판독 가능한 안전 오류 코드로 축약한다.

## 자동 검증 및 운영 점검

Vitest의 `lib/instrument-fundamentals.test.ts`, `lib/instrument-fundamental-progress.test.ts`, `lib/kis-kr-price-detail.test.ts`, `lib/kis-us-price-detail.test.ts`, `lib/automation-run.test.ts`, `app/api/cron/instrument-fundamentals/route.test.ts`가 누락 수치, fail-closed 상품 필터, stale/업무오류 응답, 숫자 alias fallback, 잘못된 성공 응답의 캐시 덮어쓰기 방지, 시총 누락, 트랜잭션 배치, DB 재시도, 종목별 재시도 backoff 및 cron cooldown을 검증한다. 변경 시 전체 배포 게이트도 실행한다.

전체 유니버스의 최신 snapshot 범위와 필드 누락은 [기초정보 신선도·커버리지 API](/manuals/operations/instrument-fundamentals-debug-api.md)로 확인한다. 이 endpoint는 운영 공식 보통주 수, snapshot 누락, fresh/stale 건수, 시총·상장주수 무효 건수를 반환하지만 종목별 상세나 자동화 실행 이력은 반환하지 않는다.

과거 관리자 화면의 실행 요약과 종목별 durable ledger API는 2026-11-17 관리자 기능 정리 커밋 `ab23efff`에서 제거됐다. 그 뒤 `/api/debug/instrument-fundamentals`, `/api/debug/automation-runs`, `/api/admin/instrument-fundamentals-debug`를 현재 운영 경로로 사용하면 안 된다. 예약 POST를 실행하지 않고 skip·재시도 시각을 알아야 할 때는 위 runbook의 제한된 60분/10행 `stockman-fundamentals.service` journal GET을 cron secret과 함께 조회한다. `instrument_retry_backoff_cooldown` 및 `nextRetryAt`은 예약 요청의 상태일 뿐 전체 stale의 근본 원인 증거가 아니다.

실패·부분 실행의 `failureCodeCountsByMarket`, `unattemptedCount`, `databaseFailure`, 종목별 실패 상세는 해당 실행을 기록하는 내부 DB 이력에 접근할 수 있을 때만 검토한다. `SUCCESS` 상태만으로 각 종목의 시총·상장주수가 유효하다고 판단하지 않고, coverage API의 필드별 건수로 확인한다.

2026-10-20 운영에서 실패 원장 조회 시 146건 모두 retry가 연기된 상태였고, `updated_at`은 최근 재개 시각으로 바뀌어 있었다. 이는 재개 처리의 종목명 동기화가 내용이 동일해도 `updated_at`을 덮어쓰던 코드와 일치한다. V156부터 실제 시도 시각을 `last_attempt_at`에 별도 저장한다. 기존 실패 행은 원래 시도 시각을 복구할 증거가 없어 `last_attempt_at=NULL`로 남기며, API가 그 캐시를 실패 응답과 근접한 것으로 오판하지 않게 한다. 정확한 원인 확인은 다음 실제 예약 재시도 이후 수행하며, 진단을 위해 전체 갱신을 수동 실행하지 않는다.

2026-10-20 16:10 KST 운영 `instrument-fundamentals` 실행 이력에서 `instrument_retry_backoff` SKIPPED가 5분마다 반복되어 있음을 확인했다. 각 no-op은 KIS 시도 0건이지만 6,704개 universe 재조회/원장 재개 경로에 1~14초를 사용했다. route가 실제 실행 이력의 cooldown만 확인하고 가장 최근 retry-backoff SKIPPED의 `nextRetryAt`은 사용하지 않는 것이 원인이었다. 개선 후 마지막 backoff skip부터 최대 1시간 또는 `nextRetryAt` 중 먼저 도래할 때까지 전체 refresh scope 재조회는 억제하고, 예정된 재시도와 시간 단위 universe 변경 감지는 유지한다.

2026-10-20 운영 배포 후 `instrument_retry_backoff_cooldown` SKIPPED가 예약 실행 이력에 기록되고 `durationMs=0`으로 전체 universe 조회를 생략했다. 다음 종목 재시도는 10:10 UTC에 시작해 35건(AMS 4, NAS 20, NYS 11)을 호출했으며 모두 실패했다(`KIS_PRICE_INVALID` 34, `KIS_MARKET_CAP_MISSING_OR_INVALID` 1). 실제 시도한 35건은 `last_attempt_at`이 확인됐고 오래된 레거시 111건은 시도시각을 꾸며내지 않고 대기 원장에 남았다. 다음 재시도 예정은 11:05:27 UTC였다. 즉 예약·기록 파이프라인은 작동했지만 KIS의 HTTP 200 / `rt_cd=0` 응답에 유효 가격·시총이 없는 데이터 문제는 해결되지 않았다. 해당 KIS 응답을 유효 시세로 취급하거나 이전 캐시를 실패 근거로 갱신하지 않는다.

2026-10-20 11:15 UTC 예약 재시도는 `automation_runs`에서 run `322895` PARTIAL로 확인했다. legacy 실패 중 111건(AMS 6, NAS 83, NYS 22)을 호출했고 1건 저장, 110건 실패했다. 실패 집계는 `KIS_PRICE_INVALID` 101건(AMS 6, NAS 77, NYS 18) 및 `KIS_MARKET_CAP_MISSING_OR_INVALID` 9건(NAS 5, NYS 4)이다. KIS 호출·실패 기록에 따라 전체 성공은 6,558→6,559, 실패는 146→145가 되었으며, 남은 35건은 다음날 retry로 연기됐다. 총 실행시간은 약 30초, provider fetch 시간 합은 약 208초(최대 8 worker 병렬)였다. 이 실행으로 예약·backoff 해제·재개·partial persistence가 동작함을 확인했지만, 빈 가격/시총 필드는 여전히 KIS 데이터 품질 문제이며 본 변경의 해결 범위가 아니다.

## 남은 한계

- 전체 활성 보통주 수가 많으면 KIS의 글로벌 TPS 제한과 API 지연으로 한 번의 전체 갱신이 오래 걸릴 수 있다. 현재 구현은 200종목씩 수집·저장하므로 전체 결과를 메모리에 쌓아두지 않는다. 배치 중 서버가 종료되면 커밋된 종목은 건너뛰고, 당시 진행 중이던 최대 200종목 배치부터 다시 조회한다.
- 단일 batch의 DB write가 3회 모두 실패하면 이후 provider 호출을 중단한다. 이미 커밋된 이전 배치는 유지되며, 해당 배치와 이후 종목은 `failureCount`/`unattemptedCount`로 실패 실행에 표시된다.
- KIS 제공 시총의 기준 시각·공식 원천 갱신 주기는 이 작업에서 보장하지 않는다. 값은 수집 시각과 함께 snapshot/history에 보관한다.

## 장시간 실행 운영 관측

2026-10-18 운영 디버깅 API에서 최근 전체 49회 성공의 중앙 실행시간은 856,411ms(14.3분), p95는 5,794,045ms(96.6분), 최장은 8,328,211ms(138.8분)이었다. 같은 module 이력에 `AUTOMATION_RUN_STALE` 11건이 확인됐다. 기존 공유 cron은 해당 POST를 300초 제한으로 순차 호출해 정상적인 장시간 실행과 HTTP 호출 생명주기가 맞지 않았다.

- 성공 후 `systemctl status stockman-fundamentals.timer`로 timer 활성 상태를 확인한다.
- 진행/실패 로그는 `journalctl -u stockman-fundamentals.service`에서 확인한다. API 상세 성공·실패 건수는 관리자 자동화 실행 이력에서 확인한다.
- 공식 systemd 기준: [systemd.service `TimeoutStartSec`](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html#TimeoutStartSec=)는 oneshot 활성화 timeout을 제어하고, [systemd.timer `OnCalendar`와 `Persistent`](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html#Persistent=)는 반복/정지 후 catch-up을 제어한다.
- 공식 Nginx 기준: [ngx_http_proxy_module `proxy_read_timeout`](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_read_timeout)의 기본값은 60초이고 연속 upstream read 사이의 제한이다. API의 정확한 location에만 4시간 25분을 지정해 전용 요청만 curl/systemd timeout 사이에서 기다리게 한다.
- 남은 위험: 응답이 전용 4시간 15분 한도도 넘으면 runner가 실패 종료하고 다음 timer 때 관리자 재시도 정책에 따른다. 종료(성공·부분·실패·중단)된 진행 이력은 새 작업 시작 시 14일 이후 정리한다. 같은 대상 지문의 미완료 작업은 그보다 오래됐더라도 재개한다. 대상 유니버스가 변경되면 정합성 우선으로 전체 재시작하며, 이미 저장된 최신 스냅샷은 유지된다.
