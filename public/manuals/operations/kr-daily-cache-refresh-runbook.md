# 국내 보통주 일봉 캐시 운영 참고

> 2026-11-17 갱신: 관리자 화면과 관리자 API가 폐기되어 이 문서는 더 이상 수동 실행 절차로 사용할 수 없습니다. 과거 운영 기록과 진단 필드 설명은 이력 참고용입니다.

## 현재 실행 경로

국내 일봉 캐시는 OCI cron의 `/api/cron/kr-daily-cache` 예약 경로로 갱신됩니다. 일봉 cron은 KST 시각·요일 창으로 제한하지 않습니다. 예약 호출은 `intervalSeconds` 간격(기본 1시간)으로 실행되며, `/api/cron/kr-daily-cache` POST는 언제든 실행을 요청할 수 있습니다. 최근 완료 run에는 기존 1시간 간격 제한이 적용됩니다. 최신 run이 `RUNNING`이면 worker advisory lock 상태를 확인합니다. run이 2분 이상됐고 lock을 획득할 수 있으면 이전 run을 `AUTOMATION_RUN_ORPHANED`로 마감하고 새 작업을 시작합니다. 실행 이력 ID는 PostgreSQL bigserial이므로 raw node-postgres query에서 문자열로 읽힙니다. 복구 로직은 이 문자열 키를 안전하게 검증해 사용합니다. lock을 획득할 수 없으면 기존 worker가 실행 중인 것으로 보고 중복 수집하지 않습니다. 운영자가 기능을 비활성화한 경우에는 실행하지 않습니다. 무인증 공개 갱신 `POST /api/public/daily-cache/kr/refresh`는 본문·인증 헤더 없이 호출하며 작업 접수 즉시 HTTP 202를 반환합니다. 완료 데이터는 `GET /api/public/daily-candles`에서 확인합니다. 이 공개 경로는 최신 실행이 RUNNING이면 재요청을 거절하므로 lockless RUNNING 복구에는 cron 경로를 사용합니다. 수동 POST는 D 봉만 요청하며 예약 cron은 기존 D/W/M freshness 및 국내 주봉 파생 정책을 유지합니다. 인증된 실행 진단은 `GET /api/debug/daily-cache-status?market=KR` 또는 `market=US`로 확인합니다. `&includeServerLogs=true`는 허용된 앱·cron·Nginx journal을 현재 boot의 최근 행에서 읽고 API에서 `logMinutes=1..1440` 시간창을 필터링합니다. DB 진단 쿼리가 느리면 `&logsOnly=true`도 붙여 journal만 조회합니다. 기본은 source당 50행 반환이며 `logLimit=1..100`, 반복 `logUnit`으로 제한할 수 있습니다. cron 인증이 필요하고 로그는 민감정보 패턴을 마스킹합니다. `stockman.service`의 `systemd-journal` 보조 그룹은 호스트 전체 journal을 읽을 수 있으므로 이 권한 범위를 고려해 배포합니다. 기본 응답은 유니버스 coverage, 최신 거래일, retry/failure 집계 및 실행 이력을 읽으며 KIS 호출·DB 변경을 하지 않습니다. `&probeSource=true`를 붙이면 거래소별 최대 3개 종목의 KIS 일봉 GET을 실행해 source/cache 최신일을 대조합니다(요청 한 번당 최대 6회). 자동 실행 여부와 호스트 호출 누락은 운영 서버의 stockman-cron.service journal 및 automation_runs 기록도 함께 확인합니다.

기능 정책·캐시 freshness·retry 설계는 [CANDLE_REFRESH_DESIGN.md](/manuals/CANDLE_REFRESH_DESIGN.md), cron 호출 순서와 운영 구성은 [runbook.md](/manuals/operations/runbook.md)를 참고합니다.

반복 기간봉 갱신 효율을 비교할 때는 인증 진단 API의 `recentRuns[].summary`에서 `historyLookupDurationMs`, `fetchDurationMs`, `dbWriteDurationMs`, `followupDurationMs`, `writtenCandleCount`를 확인합니다. `writtenCandleCount`는 실제 변경된 행이며 `savedCandleCount`는 저장 또는 기존 행 확인이 끝난 유효 봉 수입니다.

2026-11-22 OCI cron 누락 원인 및 수정 기록은 [daily-candle-cache-refresh-diagnosis.md](/manuals/operations/daily-candle-cache-refresh-diagnosis.md)를 참고합니다.

## 과거 진단 자료

이 문서의 2026-10-25 기록과 이전 관리자 API 응답 예시들은 당시 실행의 역사 기록입니다. 현재 endpoint로 호출하지 마십시오. 현재 코드의 저장 검증은 kr_common_stock_universe 활성 COMMON_STOCK와 kr_latest_daily_candles를 종목 코드·시장 기준으로 대조하는 read-only 운영 DB 절차를 사용합니다.

실행 또는 검증 후 목적, 대상·성공·실패 건수, 최신 거래일·수집시각, 커버리지, 남은 retry 및 commit/push/deploy 여부를 DEVELOPMENT_LOG.md에 기록합니다. 자격증명 원문은 남기지 않습니다.
