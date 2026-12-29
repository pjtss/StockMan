# 국내·미국 일봉 캐시 갱신 지연 진단 및 개선

## 활동 상태 재조정 결과 확인

### 2026-12-29 US activity predicate 운영 재검증

- Deploy OCI #2068(run `52458775266`)이 성공했고 merge SHA는 `46072d49e50408f93b1fe3a5f6cc41e6585a9382`다. 운영 `/api/health`는 HTTP 200/status=ok를 반환했다.
- manual US D run `537030`은 4,992 대상 중 4,937 성공·55 실패로 `PARTIAL` 종료했다. `dailyActivityStatus.status=COMPLETED`; 보호된 status에서 AMS 236/248, NAS 2,934/3,042, NYS 1,661/1,702 active를 확인했다. refresh/worker lock은 모두 해제됐다.
- gzip export를 직접 다운로드하고 압축 해제해 검사했다. HTTP 200, `compact-v4`, 4,831 고유 ticker, 중복 0, 시장별 AMS 236·NAS 2,934·NYS 1,661로 daily-active coverage와 일치했다.
- 별도 성능 이상: `scopeLoadDurationMs=1,853,357ms`(약 30분 53초). stage timer만으로 원인을 특정할 수 없어 DB lock이나 특정 SQL을 원인이라고 단정하지 않는다. 다음 run에서는 host journal과 read-only DB activity를 함께 확인하고 scope load 하위 단계 계측을 보강한다. 로그 진단이 timeout되면 실행 중 작업을 terminate하거나 서비스를 재시작하지 않는다.
- PR #104는 activity update와 parity 진단 모두 종목별 `EXISTS` probe로 바꿨다. 필수 verify run `52478716645`, Deploy OCI #2071/run `52479295750` 성공. 배포 뒤 parity GET은 26,598ms에 HTTP 200으로 완료했고 AMS/NAS/NYS의 mismatchCount 및 양방향 mismatch가 모두 0이었다. 이는 API 전체 응답 시간이며 개별 SQL latency나 실제 planner index 선택을 증명하지 않는다.
- 문서-only Deploy OCI #2072/run `52482941343` 뒤 parity 재호출은 parallel 62,142ms 및 serial 60,645ms에서 HTTP 504였다. 보호 전체 status는 4,499ms/200, refresh·worker lock false, active 4,831이며 gzip 4,831 unique/0 duplicate로 일치했다. 원인은 미확정. 다음 단계는 앱의 실제 parity SQL을 production DB에서 `EXPLAIN` 및 제한된 실행 통계로 측정하는 것이며, 이전 26.6초 응답이나 이번 timeout만으로 planner/index 원인을 확정하지 않는다.
- 55개 KIS 수집 실패는 activity 판정 후처리 완료와 별개다. safe error aggregate에서 `KIS_EMPTY_RESPONSE`가 관측됐으며 원문 공급자 응답이나 자격증명은 기록하지 않는다.

- US cache warm은 `daily_active` 상태와 무관하게 enabled 공식 `COMMON_STOCK` 전체를 대상으로 한다. `daily_active`는 scanner가 최근 거래량을 기준으로 사용하는 상태이며, worker가 새 봉을 저장한 뒤 재계산한다. 보호된 US debug coverage에서 `eligibleCount`는 전체 수집 대상, `dailyActiveCount`와 `dailyInactiveCount`는 scanner 상태별 수다.
- KR·US daily cache worker는 성공적인 일봉 저장 뒤 `dailyActivityStatus`를 결과 요약에 포함한다. 재조정은 latest valid market date 기준 최근 7일 내 양수 거래량 일봉이 있는 활성 보통주만 유지하며, 양수 거래량이 다시 관측되면 재활성화한다.
- 배포 SHA와 `/api/health`는 서비스 상태를 보여주지만 `daily_active` 변경 여부를 증명하지 않는다. 인증된 `GET /api/debug/daily-cache-status?market=KR|US`의 `recentRuns[].summary.dailyActivityStatus`를 확인한다. `COMPLETED.updatedRows`에는 바뀐 고정 universe table과 행 수가, `FAILED.errorCode`에는 실패 분류가 나온다. 실패한 후처리는 candle refresh 성공을 실패로 뒤집지 않는다.
- 진단은 기존 CRON secret 인증을 사용하고 원문 오류·ticker·secret을 반환하지 않는다. 결과가 없거나 필드가 빠진 구버전 run이면 다음 정상 해당 시장 일봉 실행 뒤 다시 조회한다. 0 updated rows는 이미 목표 상태일 수 있으므로 단독으로 failure를 뜻하지 않는다.
- 실제 DB 상태 parity는 같은 API에 `&activityParityOnly=true`를 붙여 집계 전용 read-only 검사를 수행한다. US는 `us_instrument_universe_candles`의 D history로, KR은 기존 latest summary로 최근 양수 거래량 여부를 계산한다. parity의 eligible predicate는 공개 종목 대상과 일치한다. `markets[]`는 거래소별 latest market date, 공식 활성 보통주 수, 현재 활성 수, 전체 불일치 수, 양수 거래량이 없는데 활성인 수, 양수 거래량이 있는데 비활성인 수만 반환한다. 종목 코드·이름은 반환하지 않으며 CRON 인증이 필수다. 기대 결과는 covered market마다 `mismatchCount=0`이고 두 방향 불일치 수가 0인 것이다. latest valid date가 없는 시장은 응답 배열에서 빠질 수 있으므로 실행 결과와 함께 확인한다.
- US activity parity 쿼리의 플래너 선택을 실행 없이 읽으려면 인증된 `GET /api/debug/daily-cache-status?market=US&activityParityPlanOnly=true`를 사용한다. 이 경로는 US parity와 같은 eligibility, latest-summary 및 7일 positive-volume D-history SQL을 `EXPLAIN (FORMAT JSON)`으로 계획하며 `ANALYZE`를 실행하지 않는다. node/join/relation/index 이름과 estimated rows/cost만 반환하고 raw SQL, predicate, ticker, output/index condition은 반환하지 않는다. `market=KR`은 HTTP 400이며 cron 인증이 선행된다. plan은 runtime/buffer 측정이 아니므로 plan만으로 운영 504 원인을 확정하거나 인덱스를 추가하지 않는다.
- 과거 read-only DB 검증 결과는 해당 시점 스냅샷일 뿐 현재 상태를 증명하지 않으므로, 매 배포 후에는 위 API aggregate를 다시 조회한다.

## 2026-12-16 OCI activation drain 재점검

- 03:39:30 UTC US run `492808`은 `PARTIAL`로 종료(4,820 적격 중 4,817 성공, 3 실패)했고 2,933.09초 걸렸다. planning 236.9초 중 underfilled lookup은 225.6초였다. D/W/M 중 D만 due였고 NAS 최신일 coverage는 2,923/2,926, AMS와 NYS는 각각 223/223, 1,671/1,671이었다. Discord 요약은 sent=true, 두 시장의 refresh/worker lock은 모두 false다.
- 보호된 최근 24시간 오류 집계는 NAS/D `OTHER` 3건을 반환했으나 ticker 및 공급자 응답 원문은 공개하지 않는다. `stockman.service` journal-only 조회는 15분/20줄과 60분/100줄 모두 제한 시간 내 응답하지 않아 실패 원인은 미확정이다. 다음 조치는 진단 경로 복구 후 세 실패 종목의 safe failure code와 공급자 응답 분류를 비교하는 것이다. 현재 `OTHER`만으로 KIS/네트워크/종목 상태 중 하나를 단정하지 않는다.
- 03:27 UTC 인증 진단 재조회에서 KR run `492783`은 SUCCESS이며 refresh/worker lock 모두 해제됐다. US run `492808`은 RUNNING이고 두 lock을 보유했다. DB holder 세션은 `idle/ClientRead`이나 NAS 최신일 종목은 1,311에서 1,835, NYS는 37에서 1,077, AMS는 33에서 34로 증가했고 세 거래소 모두 최신일 `20261216`을 포함한다. 관측 구간의 `latestFetchedAt`도 진행해 run이 처리 중임을 뒷받침한다. 세션 idle 상태만으로 정지라고 결론 내리지 않는다.
- US `stockman.service` journal-only 조회(`logMinutes=15`, `logLimit=20`)는 25초 내 응답하지 않았다. 상세 journal 접근성은 여전히 제한되지만, 단순 인증 기본 status 및 health는 응답한다. lock을 강제 해제하거나 서비스 재시작하지 않는다.
- 최신 `/api/health` 응답은 200/status=ok(1.6초). 이번 UI 변경 포함 `npm run deploy:verify`는 재시도에서 통과(테스트 2,123 passed/26 skipped, build, browser/runtime smoke 및 audits 포함). 운영 activation은 US lock 해제 뒤 재검토한다.

- Deploy OCI run `49676978145`는 activation 중 KR/US cache drain timeout으로 실패했다. 실제 운영 `/api/health`는 HTTP 200/status=ok였고 `/price-detection`도 HTTP 200이었다.
- US cache run `492627`은 `PARTIAL`로 terminal 종료했고 refresh/worker lock은 해제됐다. 요약은 적격 4,820종목, 일봉 성공 4,820, 실패 2, D/W/M 모두 due, wall duration 약 3시간 39분이다. 누적 fetch duration 약 9시간 5분 및 DB write duration 약 4시간 38분은 병렬 작업 합계라 wall time으로 해석하지 않는다.
- KR run `492783`은 02:32:05 UTC 시작 후 02:47 UTC까지 `RUNNING`, refresh/worker lock held였다. DB 세션은 `idle/ClientRead`, transaction age 없음이었다. KOSDAQ 1,570/1,570 및 KOSPI 743/743의 `20261216` latest coverage는 확인됐다. KOSDAQ latest fetchedAt은 02:43:49 UTC로 갱신돼 진행 가능성이 있으나 debug progress는 비어 있어 worker 단계를 확정할 수 없다.
- 02:52 UTC KR run `492783`은 `SUCCESS` 종료, processed 2,313, 실패 0, 약 18분 20초 소요 및 양 시장 lock 해제를 확인했다. 직후 02:50:36 UTC 시작된 US `POST_CLOSE_CATCHUP` run `492808`은 02:53 UTC에도 RUNNING/두 lock held였다. Upstream Deploy OCI #1979도 Activate release 단계라 추가 배포를 중첩하지 않는다.
- 02:41 UTC `includeDbActivity=true`와 허용된 15분 `stockman.service` journal을 함께 요청한 진단은 40초 timeout이었다. 직후 기본 status는 200으로 돌아왔으나 execution health projection은 null이었다. 이 응답 지연은 overload 가능성을 높이지만 worker 정지의 직접 증거는 아니다.
- 다음 배포 전 인증된 KR/US debug status를 재조회해 모든 refresh/worker lock 해제를 확인한다. lock held, 인증 오류, 진단 timeout이면 activation을 수행하지 않는다. 세션을 terminate하거나 서비스를 재시작해 lock을 강제 해제하지 않는다.
- `lib/us-daily-price-cache-warm.ts`는 due timeframe lane을 D→W→M 순차 실행하고, `lib/kr-daily-cache-job.ts`는 종목의 요청 timeframe을 D/W/M 순서로 직렬 처리한다. 이는 장시간 catch-up의 성능 가설이며, 운영 측정 없이 특정 run 전체 duration의 원인으로 단정하지 않는다.

## 진단 범위와 근거

- 확인 대상: `deploy/oci/stockman-cron.timer`, `scripts/oci-cron.sh`, 국내·미국 cron route 및 운영 read-only 점검.
- OCI timer는 매시 실행되며 `Persistent=true`다. 국내·미국 cron route는 DB의 enabled/schedule 설정을 검사하고, 설정 시간 밖에는 정상 skip을 기록한다.
- `scripts/oci-cron.sh`에는 미국 endpoint만 있었고 국내 `/api/cron/kr-daily-cache` 호출은 없었다. 국내 캐시가 OCI cron만으로 갱신될 수 없는 호출 누락이다.
- 미국 호출은 SEC·RSS 등 장시간 작업 뒤였다. 조회된 US 설정은 enabled, KST 06:00–08:00, 월~토, 1시간 간격이었다. 기존 운영 run 점검에서는 최근 10건이 모두 `SKIPPED/outside_schedule`이었고 설정 시간창 내 실행이 확인되지 않았다.
- 2026-11-22 공개 read-only GET으로 확인한 최신 거래일은 KR KOSPI/KOSDAQ 표본에서 `20261118`, US NAS/NYS에서 `20261117`이었다. AMS 표본은 10종 중 9종이 `20261117`, 한 종은 `20261007`이었다. 이는 전수 coverage 증거가 아닌 분산 표본이다.
- 이전 운영 진단에는 KR activeDays에서 화요일이 제외된 기록이 있다. 화요일 누락은 설명하지만 며칠간 전체 지연을 설명하진 않는다. 현재 KR 설정과 OCI host journal은 조회되지 않아 timer/service 자체의 미실행 여부와 지연일별 실패 사유는 미확정이다.

## 개선 내용

- 국내와 미국 일봉 endpoint를 OCI cron 초반, health probe 직후로 이동/추가했다. 장시간 선행 작업 때문에 KST 실행 창을 놓치는 가능성을 줄인다.
- 두 route의 인증, schedule 및 DB 기반 interval gate는 유지한다.
- `scripts/check-oci-cron.mjs`에 두 호출의 존재와 장시간 작업 전 실행 순서를 검사하는 자동 조건을 추가했다.

## 무인증 공개 갱신 API

- 일봉 갱신을 외부에서 직접 요청할 수 있도록 `POST /api/public/daily-cache/kr/refresh`와 `POST /api/public/daily-cache/us/refresh`를 제공한다. HTTP 작업 실행이므로 조회 전용 GET API와 분리했다.
- 두 endpoint는 호출자 인증을 검사하지 않는다. 단, 운영자가 각 기능을 비활성화하면 409, 최근 실행 후 최소 1시간(설정 interval이 더 크면 해당 간격) 내에는 429와 `Retry-After`, 이미 실행 중에는 `accepted:false`인 202를 돌려준다. 새 실행은 Next.js `after()` 백그라운드 작업으로 접수 즉시 202를 반환한다.
- 시장별 DB advisory lock lease와 `automation_runs` 실행 간격 확인을 적용해 동시 요청과 반복 요청으로 인한 전체 시장 작업 중복을 억제한다. cron 경로도 동일한 시장 lock을 사용한다. scheduler 시간창은 무인증 직접 호출에는 적용하지 않는다.
- 공개 action은 읽기 전용 OpenAPI에 포함하지 않고, `public/api-reference.md`의 별도 작업 API 섹션과 전체 route inventory에서만 문서화한다. API surface 감사는 허용된 두 POST만 `public-action`으로 인정하고 인증 검사 회귀 및 cron/action lock 분리를 실패 처리한다.
- 접수 응답은 갱신 결과가 아니다. 응답의 `accepted:true`는 작업이 시작되었음을 뜻하며, 완료 데이터는 공개 `GET /api/public/daily-candles`에서 확인한다. 작업 결과·대상·성공·실패 종목 수는 `automation_runs` 및 서버 로그에서 확인한다. 자동화 연동은 429의 `Retry-After`를 준수한다.
- 2026-11-23 운영 검증에서 동기 응답이 nginx 504로 끝나도 두 번째 무인증 POST가 `already_running` 202를 반환해 백엔드 lock이 유지된 것을 확인했다. 이에 요청자가 끝까지 연결을 유지하지 않아도 되도록 Next.js `after()` 기반 즉시 접수 방식으로 개선했다.

## 재발 감지 및 운영 확인

- `npm run cron:check`에서 국내·미국 endpoint 호출 누락 또는 순서 역전을 감지한다.
- `npm run audit:api-surface`에서 무인증 공개 갱신 API 두 개의 존재, POST 전용 메서드, 호출자 인증 검사 부재 및 공개 action 분류를 확인한다.
- 배포 후 `journalctl -u stockman-cron.service`에서 `[Cron] kr-daily-cache`와 `[Cron] us-daily-cache`의 success/skip/failure 및 duration을 확인한다. HTTP 성공만으로 실제 갱신을 판정하지 말고 응답의 `skipped`와 처리 건수를 확인한다.
- `automation_runs`의 최신 실행과 운영 캐시별 최신 거래일/갱신시각을 대조한다. `outside_schedule`이 반복되면 OCI timer 실행 시각과 DB의 enabled, activeDays, KST 시간창, interval을 대조한다.

## 남은 위험

- 매시 timer가 실제 설정 시간창 안에 실행되지 않으면 endpoint는 계속 skip할 수 있다. 배포 후 timer 시각과 양 시장 run 상태를 확인해야 한다.
- 전체 유니버스 작업이 1시간을 넘으면 systemd service가 다음 timer invocation과 겹치거나 생략될 수 있다. 운영 duration과 missed-run 로그를 확인하고 작업 분할이나 timer 주기는 evidence가 확보된 후 조정한다.
- 이 코드는 cron 경로를 복구하지만 캐시에 저장된 과거 누락 봉을 강제로 backfill하진 않는다. 배포 후 다음 정상 예약 실행의 결과 및 universe coverage를 확인한다.

## 2026-11-25 재진단 및 디버깅 개선

- 무인증 snapshot GET과 운영 공개 일봉 GET은 국내 KOSPI/KOSDAQ 및 미국 NAS/NYS/AMS 모두 최신 일자가 `20261123`임을 보였다. 국내 표본의 `fetchedAt`은 11월 23일 00:44–00:52 UTC, 미국 표본은 11월 24일 03:31–03:49 UTC였다.
- 인증된 운영 `/api/debug/us-daily-cache-status` 조회에서는 US 설정이 enabled, KST 06:00–08:00, 월~토, 1시간 간격이었다. 최근 실제 실행 3건이 모두 `FAILED/AUTOMATION_RUN_STALE`로 2시간 만에 정리됐고, 중간·후속 호출은 `outside_schedule`로 skip됐다. 운영 cache coverage는 NAS 2,926/2,926, NYS 1,671/1,671, AMS 223/223 종목이 모두 같은 11월 23일 봉만 보유했다.
- 코드상 두 worker는 D/W/M 신선도를 별도로 평가하며 일봉 우선 처리를 한다. 운영 `automation_runs` 요약을 통해 stale run에서 실제 선택된 timeframe 및 실패 단계가 공개되지 않아 W/M 요청이 11월 24일 일봉 부재의 원인이라고 확정할 수 없다. 이번 변경은 예약 실행의 W/M 정책을 보존하고 무인증 수동 POST만 명시적으로 D timeframe을 실행하도록 했다.
- 최신 운영 debug 응답에는 2026-11-24 05:04 UTC 이후 약 24시간 동안 새 US 실행 기록이 없었다. 이 시각은 확인된 KST 06:00–08:00 schedule window 밖이다. 운영 `/api/cron/us-daily-cache` endpoint가 해당 window 동안 호출되지 않았거나 호출자 인증이 실패했을 가능성이 있으며, 둘은 host `stockman-cron.service` journal 없이는 구분할 수 없다. cron timer 자체 원인은 미확정이다.
- 무인증 POST 수동 갱신은 이미 존재하는 `/api/public/daily-cache/kr/refresh`, `/api/public/daily-cache/us/refresh`를 유지한다. 두 경로는 D만 처리하고, 시장별 1시간 최소 간격·운영 enabled 설정·cron 공용 advisory lock을 보존한다.
- 새 인증 진단 `GET /api/debug/daily-cache-status?market=KR|US`는 `CRON_SECRET`을 `x-cron-secret` 요청 헤더로 전달해야 한다. 누락·불일치하면 HTTP 401을 반환한다. 이 경로는 enabled/schedule, 거래소별 유니버스 대비 캐시·최신 거래일 coverage, 최근 14일 거래일별 저장 건수, retry queue, 최근 24시간 오류 분류, 최근 automation 실행과 제한된 요약을 함께 반환한다. `locks.refresh`와 `locks.worker`는 각각 cron/manual 공용 refresh advisory lock 및 worker advisory lock의 보유 여부, holder 세션 상태·대기 이벤트·backend/transaction 경과 초를 read-only로 확인한다. `held=true`인데 run이 장시간 RUNNING이면 lock holder 상태를 추가로 조사한다. 기본 요청은 KIS를 호출하지 않는다. 선택형 `probeSource=true`는 거래소별 최대 3개 종목의 KIS 일봉 GET을 수행해 source/cache 최신일을 대조하며 DB 변경은 하지 않는다. 두 모드 모두 오류 원문·자격증명·webhook URL은 반환하지 않는다.
- `recentRuns[].summary`의 schema 오류 진단은 `automation_runs.error_message`를 서버 내부에서 읽어 기존 오류 진단의 부족한 부분을 보완한다. 응답에는 검증된 PostgreSQL SQLSTATE와 `missingRelation` 식별자만 포함하고 오류 메시지·SQL·접속 문자열은 반환하지 않는다. 진단은 `SCHEMA_TABLE_MISSING` 또는 SQLSTATE `42P01`일 때만 relation을 추출한다.
- PostgreSQL `42P01`은 실제 relation 누락 외에 `missing FROM-clause entry for table` 참조 오류에도 사용된다. 진단 응답은 이 경우 `schemaErrorKind=MISSING_FROM_CLAUSE_ENTRY`와 검증된 `missingTableReference`를 별도로 반환하며 `missingRelation`로 오인하지 않는다. 그 외 분류 불가 메시지는 `UNCLASSIFIED_42P01`로 남기고 추정하지 않는다.
- 2026-12-07 US run `475138`에서 확인한 원인은 DB relation 부재가 아니라 query alias 오류였다. `loadStoredUsInstrumentScopes()`는 `us_common_stock_universe`를 alias 없이 Drizzle query로 읽는데 eligibility predicate가 `u.*`를 참조해 `missing FROM-clause entry for table "u"`가 발생했다. predicate는 이 unaliased query에서 무자격 컬럼을 사용하도록 수정하고 회귀 테스트를 둔다. 운영 D-only refresh 및 coverage는 코드 배포 후 다시 확인한다.
- alias fix 배포 뒤 US D-only run `475203`은 SUCCESS로 종료됐다(4,820종목 성공, 실패 0, 481,370봉 저장, 2,383.9초). 2026-12-04 기준 AMS 223/223, NAS 2,926/2,926, NYS 1,671/1,671 전수 최신일 coverage와 lock 해제를 확인했다. database migration은 필요하지 않았다.
- 자동화 완료 Discord는 기존 module debug webhook (`featureSettings.discordFormat.debugWebhookUrl`) 또는 `STOCKMAN_DEBUG_DISCORD_WEBHOOK_URL` fallback을 사용한다. 완료·부분 실패·실패 메시지에 거래소별 최신일·coverage·fetchedAt을 포함하고, 후속 실행에서 `AUTOMATION_RUN_STALE`이 정리될 때 일봉 stale 실패를 같은 디버깅 webhook으로 알린다. webhook 주소와 원문 오류는 메시지에 넣지 않는다.
- 운영 실행 이력 근거는 US만 얻었다. KR 상태 진단은 새 endpoint 배포 후 조회해야 한다. OCI systemd journal과 cron 요청 HTTP status를 확인하기 전까지 timer 미실행과 인증 실패를 구분할 수 없다. 실제 운영 POST 실행과 배포는 하지 않았다.
- 운영 공개 US API를 2026-11-25T06:02Z 재조회한 결과 최신 거래일은 세 거래소 모두 2026-11-23, eligible 대비 최신일 coverage는 100%였고, 최신 실행 기록은 2026-11-24T05:04Z `outside_schedule`이었다. 그 앞의 세 run은 `AUTOMATION_RUN_STALE`로 정리됐다. OCI timer/service journal이 없으므로 호출 누락과 인증 실패는 구분하지 않았다. 새 `locks` 진단은 이번 코드 변경 후 배포되어야 사용할 수 있다.

## US 전수 갱신 성능 기준 및 1차 개선

## 2026-12-14 단계 정체 탐지 및 planning 지표 보존

- 운영 read-only 진단에서 US 일봉 캐시는 4,820개 대상 모두 최신 거래일 `20261210`까지 보유했고, 최근 24시간 실패는 0건이었다. 직전 성공 run은 4,820/4,820, 1,673초였지만 planning 293초 중 underfilled 이력 조회가 287초였다.
- 새 manual run `487933`은 2026-12-14T03:46:51Z 시작 후 553.335초를 `planning/underfilled_scan`에 사용했고 2,609.8초(43분 29초)에 `PARTIAL`로 끝났다. 4,820 대상 중 4,819 성공, 1 실패; 481,561봉 저장 처리, 18,625행 변경이었다. planning 총 559.556초 중 99%가 underfilled 조회다.
- 원인 범위는 underfilled query의 두 상관 이력 검사(최소 35개 유효 일봉 및 빈 원문 payload 탐지)다. 운영 table은 약 215만 행이며 기존 index footprint가 크므로, 인덱스 추가/쿼리 변경은 lock 해제 후 비실행 `EXPLAIN` 근거를 확인한 다음 판단한다.
- US worker progress는 현재 stage/planning phase 진입 후 경과 시간 `phaseElapsedMs`를 heartbeat마다 함께 기록한다. UUID 기반 public status serializer에 이 숫자만 allowlist하며 종목 코드/SQL은 반환하지 않는다. 보호된 진단의 recent run summary도 `planningDurationMs`, 세부 planning duration을 안전한 숫자로 보존한다.
- 재발 감지: `GET /api/public/daily-cache/refresh/status?requestId=...`에서 `stage`, `planningPhase`, `phaseElapsedMs`, `heartbeatAt`을 함께 확인하고, 보호된 US daily cache status의 recent run summary로 terminal planning 단계 시간을 비교한다.
- 종료/배포 결과: run `487933` terminal summary는 NAS 최신일 2,925/2,926(gap 1), NYS 1,671/1,671, AMS 223/223이었다. 최근 실패 aggregate는 NAS/D/OTHER 1건이며 pending retry에 남았다. journal 원문 조회는 504, 축소한 30분/20행 조회도 오류 로그를 찾지 못해 실패 근본 원인은 미확정이다. 재시도 후 NAS gap이 해소됐는지는 추적이 필요하다.
- 비교 한계: 12월 11일 run `480185`는 4,820대상, 481,573봉 처리, 7,282행 변경, 1,673.3초였다. 이번 run은 종목 수/timeframe은 같지만 변경 행이 2.56배 많고 failure가 있어 실행시간 개선율은 직접 비교하지 않는다. 30분 목표를 이번 실행으로 달성했다고 판정할 수 없다.
- 배포: OCI Deploy `49211787464`에서 commit `864f92482db4500f324896567c497829c379d9d9` 활성화 성공. `/api/health` 200/status=ok, `/health-check`가 같은 SHA를 표시했고 양 US lock 해제를 확인했다. API 단계 계측은 다음 run에서 `phaseElapsedMs`를 반환한다.
- 다음 개선: 보호된 진단의 오류 유형 요약을 강화해 `OTHER` 원인을 안전하게 좁히고, worker 미실행 시 underfilled SQL의 비실행 EXPLAIN을 확인한다. 부분 인덱스 추가는 계획 근거와 비용 확인 전 보류한다.

## 2026-12-14 재측정: run 488049

- 운영 인증 read-only 진단에서 run `488049`는 `SUCCESS`, 4,623/4,623 due 갱신 성공, 실패 0, 4,820 eligible, 462,300봉 처리 및 4,625행 변경으로 확인됐다. worker 1,971.9초, planning 651.163초, 그중 underfilled lookup 645.204초(99.1%)다.
- AMS 223/223, NAS 2,926/2,926, NYS 1,671/1,671 모두 `20261214` 최신일이며 `behindLatestCount=0`; refresh/worker lock은 모두 해제됐다. 487933의 NAS gap/failure는 해소됐지만 느린 underfilled planning은 재현됐다.
- 동일 SQL의 운영 EXPLAIN은 현재 인증 진단 경로에 제공되지 않아 실제 IO/scan 원인은 여전히 미확정이다. 이번 조사는 `EXPLAIN ANALYZE`, 운영 DB 직접 접속, 인덱스 작성, worker refresh를 실행하지 않았다. 기존 공용 SQL builder를 이용하는 protected read-only `EXPLAIN (FORMAT JSON)` 계측을 별도 구현하고 ticker·SQL·오류 원문 비노출을 테스트한 후 계획 근거로 최적화한다.
- 동일 timeframe·universe라도 changed row 규모가 다르므로 전체 wall time은 직접 개선율 비교에 사용하지 않는다. 수용 기준은 같은 범위와 유사한 변경량에서 30분 이내, failure 0, 전 거래소 최신일 coverage 100%, underfilled planning 시간 감소다.
- run 이후 보호 진단의 양 lock 해제 및 `/api/health` HTTP 200을 확인했다. 기록 commit `09f2653a`의 OCI Deploy run `49214736181`와 적용 SHA 일치는 기존 배포 점검 결과를 따른다.

## Underfilled SQL plan-only 진단 경로

- worker와 보호 진단은 `lib/us-daily-price-cache-warm.ts`의 공용 `buildUsUnderfilledDailyWarmQuery()` SQL builder를 사용한다. 실제 worker의 조건을 바꾸지 않고 동일 query definition으로 계획을 생성한다.
- 인증된 `GET /api/debug/daily-cache-status?market=US&underfilledPlanOnly=true`는 correlated worker SQL을 `EXPLAIN (FORMAT JSON)`으로 계획한다. `underfilledPlanCandidate=grouped`는 집계 1회 scan candidate를 계획하며, worker는 변경하지 않는다. `market=KR` 요청은 HTTP 400이고 인증 검사가 이 경로보다 먼저 실행된다.
- 응답은 `NodeType`, relation/index 이름, join strategy 및 planner estimated startup/total cost, rows, width만 포함한다. raw SQL, predicates, projection/output expressions, ticker data, DB error text는 반환하지 않는다. 수행 여부는 `executed=false`, `explainAnalyze=false`로 표시한다.
- PostgreSQL의 일반 `EXPLAIN`은 계획만 표시하며 query 실행시간이나 실제 buffers를 얻지 않는다. 이를 위해 `ANALYZE`를 추가하면 대상 SELECT가 실제 수행되므로 본 plan-only 진단에는 사용하지 않는다. 공식 문서: [PostgreSQL EXPLAIN](https://www.postgresql.org/docs/current/sql-explain.html).
- 운영 plan을 읽기 전후 worker/refresh lock이 해제됐는지 확인한다. `Seq Scan`/`Index Scan`, 추정 행 및 cost를 기존 index 크기와 함께 검토하고, 추정만으로 인덱스 변경을 결정하지 않는다. 이후 same-universe/similar changed rows의 D-only run, failure, coverage 및 underfilled duration으로 확인한다.
- Deploy #1832 뒤 correlated plan root estimated cost `1,831,223.74`/rows `71`; universe active-common index와 candle derivation index-only scan, candle lookup index scan 선택. grouped candidate plan root estimated cost `321,159.14`/rows `63`으로 추정 cost는 82.5% 낮았지만 candle Seq Scan→hash aggregate/sort/parallel gather→merge join을 선택했다. storage read-only 진단의 live row estimate는 2,566,233인데 candidate의 유효 D scan 추정은 29,420으로 약 87배 차이가 난다. table 3.24GB, indexes 2.15GB, all-visible 99.71%, `pg_stat_statements` unavailable. 이는 planner 추정과 누적 storage/statistics일 뿐 해당 query의 runtime/buffer 증거는 아니고, correlated probes가 실제 병목인 원인이라고 확정하지 않는다. grouped candidate는 full relation scan과 blocking aggregation 비용이 있으므로 worker SQL 교체는 비운영 runtime 근거 전까지 보류한다.
- plan은 모두 `ANALYZE` 없이 실행됐고 배포 health/SHA 성공 및 조회 전 lock 해제를 확인했다. 운영 `EXPLAIN ANALYZE`는 큰 relation의 실행 부하가 있어 시도하지 않았다. 다음 진단은 planner 통계 source/age/target을 확인하고 운영 무거운 query 실행을 피한다.
- `exportStorageOnly=true`에는 planner 추정 차이를 검증하기 위한 테이블 통계 시점(`last_analyze`, `last_autoanalyze`), 이후 변경 추정 행 수(`n_mod_since_analyze`), analyze 횟수, `n_live_tup`과 `pg_class.reltuples`를 비교하는 필드, `market/code/timeframe/candle_date`의 `pg_stats` summary(`attstattarget`, null fraction, distinct estimate, avg width, correlation, MCV/histogram 개수)를 제공한다. MCV 실제 값과 histogram 경계 값은 SELECT하지 않고 출력도 하지 않는다. 무인증 경로가 아닌 기존 CRON 인증을 유지하며 DB에 ANALYZE를 실행하지 않는다. 공식 설명: [`pg_stat_all_tables`](https://www.postgresql.org/docs/current/monitoring-stats.html), [`pg_stats`](https://www.postgresql.org/docs/current/view-pg-stats.html).
- 운영 read-only 결과: candle relation 2,566,233 live rows estimate 및 catalog estimate가 일치했다. last autoanalyze `2026-12-06T17:14:22.808Z`, manual analyze 없음, analyze 뒤 139,559 변경(5.44%). `timeframe` ndistinct 3, `candle_date` ndistinct 387, `code` ndistinct 6,041; `pg_stat_statements` unavailable. 현재 데이터만으로 stale stats가 planner 추정 편향의 직접 원인인지 판단할 수 없다. autoanalyze 기본/테이블 override와 timeframe별 빈도를 조사해 trigger 조건 및 D행 선택도를 확인한다.

## 2026-12-14 payload backfill 분기 실측과 개선

- 같은 deterministic 25종목 read-only profile에서 `short_history`는 0/25를 100.2ms에, `empty_payload`는 24/25를 1,719.9ms에 반환했다. 빈 payload branch는 candle lookup 25 loops, 필터 제거 167행, shared read 2,957 blocks를 기록했다. 이는 bounded sample 결과이므로 전체 worker duration으로 선형 환산하지 않는다.
- V90에서 과거 US candle 행의 `raw_payload`는 빈 문자열 기본값으로 남았고, KIS response parser는 새로 반환한 각 candle의 원본 객체를 저장한다. 최근 응답 범위 밖의 과거 빈 행은 반복적으로 바뀌지 않으므로 기존 OR 조건은 같은 종목의 깊은 이력을 매 실행마다 재검사했다.
- V190 `us_daily_payload_backfill_state`는 KIS fetch와 cache save가 성공한 종목만 D lane 완료 시 한 번의 batch upsert로 당시 공식 종목 eligibility fingerprint와 함께 기록한다. 종목별 추가 DB 왕복은 없다. 다음 planning에서 같은 fingerprint의 빈 payload는 반복 scan에서 제외하되 35봉 부족 검사는 유지한다. 종목명/상품분류·플래그가 바뀌면 fingerprint가 달라져 재검사하며, 실패한 fetch/save는 상태를 기록하지 않아 retry 대상이 유지된다. ticker당 상태행 최대 1개이며 신규 candle index는 추가하지 않는다.
- 배포 후 V190 migration 및 health 상태, lock 해제를 확인한다. 다음 동일 universe D-only 실행의 underfilled planning, total duration, failure, changed rows, NAS/NYS/AMS latest-date coverage를 비교한다. 30분 이하·실패 0·세 거래소 100%를 만족하기 전까지 전체 성능 개선 달성을 주장하지 않는다.
- 운영 확인: commit `b918c92196b11c8ea6a4bb03e7f0b2e1c00d9366`, OCI Deploy #1846 (`49286764888`) 성공. `/api/health` 200/status=ok, `/health-check` SHA 일치. 보호된 exact worker `underfilledPlanOnly=true`가 HTTP 200/`executed=false`/`explainAnalyze=false`를 반환해 V190 relation을 포함한 SQL 계획이 성공했다. 운영 US refresh/worker lock은 false. 동일 규모 D-only run 및 반복 scan 후 성능은 아직 미측정이다.
- post-deploy diagnostic 오류와 수정: 새 `empty_payload` branch profile은 42703을 반환했지만 worker plan-only는 통과했다. bounded sample CTE에서 `name`, `english_name`, product/eligibility columns를 project하지 않은 것이 원인이었다. sample builder 수정 및 regression test 뒤 targeted 39/39와 전체 `npm run deploy:verify` 통과, OCI Deploy #1848 및 live SHA/health 확인. 운영 profile 재측정: empty_payload 24/25, cold 11,622ms·warm 반복 150.7ms; short_history 0/25·2,298ms. cold/warm 차이는 DB cache에 민감한 표본이므로 전체 run 성능에 일반화하지 않는다. V190 상태 테이블은 현재 0 rows이며 다음 정상 D lane 실행으로 채워진 뒤 동일 규모 성능과 coverage를 다시 비교한다.
- V190 최초 post-deploy D-only 측정(run `489098`, #1849): 4,820/4,820 success, failure 0, 481,661 candles processed, 9,473 changed rows, concurrency 4, duration 3,486.82s; planning 957.949s 중 underfilled lookup 943.467s. AMS/NAS/NYS full coverage `20261214`, gap 0; locks false. Run `488049`의 4,623 success·4,625 changed·1,971.38s와 변경량이 달라 wall time을 직접 비교하지 않는다. state upsert 뒤 bounded sample empty-payload result 1/25 (이전 24/25), combined 80.3ms, short-history 311.2ms였으나 전체 query latency는 15분 이상으로 남아 있다.
- post-run plan-only에서 correlated cost 1,881,936.93 vs grouped 321,159.14였다. grouped query는 candle table Seq Scan/aggregate로 실제 2.5M행 scanning 가능성이 있으며 planner estimated 29,420 rows가 실제 선택도를 낮게 추정할 수 있으므로 plan cost만으로 worker를 변경하지 않는다. grouped candidate query에 same V190 eligibility fingerprint semantics를 추가하고, deterministic 25-ticker sample만 `BEGIN READ ONLY`, statement timeout 15s, ticker-hidden EXPLAIN ANALYZE로 비교한다. bounded result는 candidate screening이며 full 4,820 run 검증을 대체하지 않는다.

- **기준선**: 2026-12-07 기록된 운영 전수 실행은 4,820종목, 481,423개 응답 봉 저장 처리, 실제 신규/변경 9,945행, 실패 0건으로 42분 38초가 걸렸다. 당시 실행 요약은 종목별 fetch/save latency를 남기지 않아 어느 구간이 지배적인지는 사후 특정할 수 없다.
- **목표**: 동일한 약 4,820종목 전체 일봉 범위에서 실패 0, NAS/NYS/AMS 각 시장 최신일 coverage 100%를 유지하면서 완료 시간을 30분 이내로 낮춘다(기준선 대비 최소 29.6% 단축). 다른 유니버스 크기나 거래일은 종목 수와 갱신 행 수를 함께 표기하고 단순 비교하지 않는다.
- **1차 변경 및 운영 결과**: 기본 worker concurrency를 4에서 6으로 올렸으나, 첫 운영 수동 run `477260`은 00:44:34Z 시작 후 2시간 동안 완료되지 않아 02:45:01Z `FAILED/AUTOMATION_RUN_STALE`로 종료됐다. AMS 223/223, NAS 2,926/2,926, NYS 1,671/1,671의 2026-12-07 최신일 coverage는 확인했지만 completion summary의 종목 수·실패 수·stage p50/p95는 기록되지 않았다. 마지막 시장별 `latestFetchedAt`은 01:07:30–01:08:31Z였고, 원인 확인 전 기본 concurrency는 4로 되돌린다. retry lookup Map과 다음 실행용 fetch/save p50/p95 진단은 유지한다.
- **실행 단계 관측 누락 및 수정**: 해당 수동 run은 `/api/public/daily-cache/us/refresh`에서 시작됐다. 이 route는 `withAutomationRun` 호출 시 worker의 `onProgress`를 전달하지 않아, DB에 `progress.stage=starting`만 남겼다. US worker는 이제 planning, fetch_save, followups, coverage 단계와 종목 처리 progress를 알리고 두 public 수동 refresh 경로에서 이를 automation history에 저장한다. 단계 전환은 30초 heartbeat 제한을 무시해 즉시 기록한다. 이 수정은 실행 정체의 원인을 밝혀주는 계측이며, 실제 병목 원인은 아직 미확정이다.
- **판정**: 배포 후 동일한 종목 수와 완료 상태를 갖춘 다음 전수 실행을 측정한다. 30분 이내, 실패 0, 거래소별 eligible 최신일 coverage 100%를 모두 만족해야 목표를 달성한 것으로 본다. 요청량이 다른 실행은 목표 달성 근거로 계산하지 않는다.
- **후속 SQL 최적화 및 계측 보강**: PostgreSQL 문서는 `ON CONFLICT DO UPDATE ... WHERE` 조건을 통과하지 않은 충돌 행도 잠기며, 실제 insert/update가 아닌 행은 `RETURNING`에서 생략된다고 규정한다. US candle upsert는 이에 따라 별도 unchanged-date SELECT로 행 존재 여부를 재조회하던 왕복을 제거한다. 보통주 공식 적격성 검사, unique conflict key, transaction, D/W/M 저장 semantics는 유지한다. 공개 refresh status는 UUID를 가진 요청자에게 실행 단계, fetch/save p50/p95, 저장·실패 카운터, NAS/NYS/AMS 집계 coverage를 제한적으로 반환하며 ticker code·오류 원문·비밀정보는 노출하지 않는다. [PostgreSQL 공식 INSERT 문서](https://www.postgresql.org/docs/15/sql-insert.html).
- **다음 운영 측정**: 공개 status URL의 `requestId`를 보관하고 terminal status까지 조회한다. 4,820 안팎의 동일 D universe·동일 갱신 행 규모에서 wall duration·fetch/save p50/p95·실제 신규/변경 rows·rate limit·거래소별 coverage를 baseline과 대조한다. 현재 `477455`의 UUID가 없어 그 실행의 terminal summary를 복구하지 못했다. 2026-12-08 read-only 공개 universe 조회는 NAS 3,049, NYS 1,714, AMS 248 (총 5,011)로 과거 4,820 기준과 달라 동등 성능 비교에 사용하지 않으며, 거래소별 첫 종목 sample만 20261208을 가졌다. 이 표본은 coverage 증명이 아니다.
- **Legacy 접수 경로**: `/api/public/daily-cache/us/refresh`와 `/api/public/daily-cache/refresh`는 동일 advisory lock을 공유하지만 status 조회 기능은 후자에만 연결돼 있었다. 두 번째 경로가 2026-12-08T05:05:50Z `already_running`을 반환해 duplicate prevention은 확인했다. Legacy path는 현재 실행 의미(`force=false`)를 유지하면서 UUID/job type/statusUrl을 반환하도록 코드와 테스트를 보강 중이며, 현재 실행의 lock이 풀리기 전에는 deploy하지 않는다.
- **강제 실행 planning 및 장기 무진행 상태 관측 보완**: 2026-12-08T06:06:10Z 시작한 추적 가능한 forced run `477602`은 4,820종목 중 3,880종목 처리 뒤 heartbeat가 06:37:37Z에서 멈췄고 07:13Z까지 status는 `RUNNING`, health는 `ok`였다. 보호된 read-only 진단에서 public refresh/worker advisory lock은 모두 held=false, 시장별 latest-date coverage는 100%였으나 run summary는 미완료였다. 70분 `stockman.service` journal GET은 `JOURNAL_READ_TIMEOUT`이었다. cause는 확인되지 않았으며 worker를 중단하지 않았다. 코드 검토상 forced D 실행은 전체 universe를 포함하면서 stale/underfilled 조회를 inclusion 판단에 쓰지 않고 priority 순서에만 사용한다. 로컬 후속 수정은 강제 모드에서 두 조회를 생략해 포함 집합은 유지하고 순서만 일반 순서로 바꾸며 planning 구간별 ms, in-flight 수, 30초 heartbeat를 status에 추가한다.
- **후속 조정**: production run이 `AUTOMATION_RUN_STALE`로 종료됐고 logs-only 단일-unit journal 조회도 timeout되어 원인 로그를 확보하지 못했다. 새 동일 범위 refresh는 단계 계측 수정이 배포된 다음에 실행해 stage heartbeat를 관찰하고, fetch/save p50·p95와 rate-limit 재시도, DB pool 대기를 대조한다. worker concurrency는 측정 근거 없이는 다시 올리지 않으며 timer 주기와 DB 무결성 검증은 낮추지 않는다.

## 2026-12-14 bounded pipeline 운영 확인

- PR #8 merge `7737743b5e9535e34980478777cd9f12dd074d63` 및 Deploy OCI #1854 성공 후 run `489660`을 확인했다. 4,820/4,820 due 성공, failure 0, 481,661 candles, 10,948 changed rows, concurrency 4, 1,649.686초(27:29.7)였다. Planning 12.184초(underfilled/stale lookup 0), fetch p50/p95 975/2,208ms, DB write p50/p95 575/3,611ms, followups 9.702초였다. AMS/NAS/NYS 최신일 `20261214`, coverage 각 100%, gap 0, lock 해제 및 health `ok` 확인.
- 이 실행은 30분·failure 0·coverage 100% 수용 기준을 한 차례 충족했다. 직전 전체 run `489098`과 종목·처리 봉 수가 같지만 변경 행과 planning 경로가 달라 bounded pipeline의 인과 효과를 분리할 수 없다. 같은 규모의 반복 all-due 실행에서 재현성을 확인한다.
- 자동 감지/남은 위험: 다음 전체 실행에서 total wall time, fetch/save p50/p95, retry/rate-limit, DB connection errors, changed rows, 거래소별 coverage 및 lock 해제를 비교한다. DB write p95 3.611초와 단일 관측의 재현성은 남은 위험이다.
