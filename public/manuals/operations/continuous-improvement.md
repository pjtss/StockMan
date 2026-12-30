# 지속 개선 운영 기준

### CI-2026-12-30-001 — US 활성 종목만 사용자 노출

- 발견일: 2026-12-30
- 영역: US 종목 조회·차트·기초정보·watchlist·뉴스·공시·이벤트·Discord·가격 감지·scanner·KIS market-flow·압축 export
- 문제와 사용자 영향: 비활성 US ticker가 API, 오래된 가격 규칙, SEC/RSS 구조화 ticker, 캐시/scanner 응답, Discord 직접 quote, 저장된 event list/detail/history, KIS 차트·호가·상세·거래추세에서 노출될 수 있었다.
- 근본 원인: `daily_active`가 각 user-facing read path와 외부 provider 경계에 공통 강제되지 않았고, materialization 시 검증된 persisted event가 이후 active 상태 변경에 다시 대조되지 않았다.
- 수정 범위: 공개/사용자 응답 경로와 Discord US quote를 `us_common_stock_universe.daily_active=true`의 공식 보통주 집합에 맞춘다. persisted event list/count/detail/history도 현재 활성 상태를 확인하며 US history snapshot의 이전 ticker 필드는 내보내지 않는다. KIS market-flow와 개발용 local trade-trend는 active master 결과의 거래소만 조회한다. 전체 공식 보통주를 갱신하는 background cache collection은 재활성화를 위해 전체 eligible 범위를 유지한다.
- 재발 자동 감지 방법: eligibility helper, Discord ticker, persisted event list/detail/history, market-flow 전 모드 및 productType 거래소 선택, 사용자 뉴스, 일봉 JSON·모든 gzip 포맷, chart, watchlist, market impact event, KIS search 및 scan/rule 회귀 테스트와 전체 `npm run deploy:verify`를 수행한다. 운영 배포 뒤 주요 JSON 경로와 US gzip을 직접 다운로드·해제하고 ticker set을 보호된 active universe와 비교한다.
- 보안 검토: 응답은 DB의 ticker·market·daily_active 값으로 제한한다. 비밀정보·사용자 인증정보를 응답에 추가하지 않으며, 기존 보호 진단 경로는 범위에 넣지 않는다. Provider raw payload도 active rows만 남기거나 제거한다.
- 운영 검증: PR #111 Verify run 31, PR #112 run 32, PR #113 run 33 성공. Deploy OCI #2075 (`52651163765`) 최초 read-only preflight는 527초 `stockman-us-obv-snapshot` holder로 중단됐고, #2075 재시도는 US cache-lock 1,800초 timeout 및 복구 health probe 실패로 종료됐다. 서비스 health 회복 뒤 Deploy OCI #2076 (`52654416498`)과 #2077 (`52658134870`)가 activation 성공했다. 최종 applied SHA `3119504e7a28747c308d1d94ec879dc915e4d320`, `/api/health` 200/status=ok. Protected activity parity는 AMS 236/248, NAS 2,933/3,042, NYS 1,660/1,702 active, mismatch 0. 운영 gzip 직접 다운로드·해제 결과 4,829 unique/duplicate 0이고 시장별 수가 active count와 일치한다.
- 남은 위험: RSS/SEC 기사 원문 본문 자체에 과거 ticker 문자열이 포함될 수 있다. ticker 필드/종목 연결은 제한하지만 원문 인용을 임의 변경하면 근거가 훼손될 수 있으므로 원문 text는 보존한다.
- 후속 재감사: 기존 PR #111–#114에서 놓친 Discord `/ticker`, persisted event list/detail/history, KIS market-flow 모드 및 local trade-trend 경로를 확인해 수정과 regression tests를 추가했다. 새 코드의 전체 gate·PR CI·OCI 적용·운영 확인을 기다린다.
- 상태: IN PROGRESS (base active-only surfaces and gzip are deployed and verified; Discord and persisted event follow-up is not yet deployed).


### CI-2026-12-29-001 — 미국 일봉 조회의 비활성 종목 제외

- 발견일: 2026-12-29
- 영역/API: `GET /api/public/daily-candles`, `GET /api/public/daily-export/us`
- 문제와 사용자 영향: 자동 비활성화 상태가 갱신돼도 미국 일봉 JSON 조회와 gzip 전수 export가 `daily_active`를 무시해 오랫동안 일봉이 없는 종목을 계속 포함했다.
- 최초 원인: 공개 일봉 route와 압축 export의 미국 보통주 predicate가 `daily_active`를 적용하지 않았다. 후속 확인에서 자동 판정의 원본 데이터 범위에도 오류를 찾았다.
- 우선순위와 이유: 높음. downstream 전수 조회가 장기 미거래 종목을 반복 처리하며 압축 데이터도 같은 문제를 가진다.
- 측정 근거: route의 US predicate는 `requireDailyActive: false`였고, gzip export eligibility SQL에도 `daily_active` 조건이 없었다.
- 목표 및 수용 기준: US D 조회 및 압축 export가 active common stocks만 반환한다. W/M 및 KR 동작은 유지한다.
- 수정 범위: 일봉 route, public daily export eligibility, 관련 회귀 테스트 및 `DEVELOPMENT_LOG.md`.
- 재발 자동 감지 방법: route tests가 US D와 gzip universe에서 active predicate를 확인하고 W/M 쿼리의 비적용을 확인한다. export eligibility test가 US/KR 조건을 확인한다. 보호 parity test는 US D 원본 history 및 동일 eligible predicate를 사용하고, market latest는 summary에서 읽으며 recent history는 7일 범위로 제한하는지 검사한다. KR은 기존 summary 경로를 검사한다.
- 배포 후 비교할 지표: NAS/NYS/AMS D universe 수, JSON/gzip 결과 수, 최신 양수 거래 봉이 없는 active 잔존 수.
- 공개 조회 필터 상태: DEPLOYED
- 배포/운영 확인: PR #97 `verify` run #17 성공 후 merge SHA `ca05a86a8ff61d96112f67361db6711461227357` 병합. Deploy OCI #2065 (`52412323233`) 성공, `/health-check` SHA 일치, `/api/health` 200/status=ok. 운영 미국 일봉 JSON universe 1개 페이지 및 gzip 응답, 미국 public export gzip 응답 모두 HTTP 200; 첫 JSON 페이지에 `total=4773` 표시.
- 후속 진단 및 근본 원인: 2026-12-29 운영 상태에서 eligible 4,992, 현재 active 1,188, 최신일 봉 보유 4,937을 확인했다. active parity는 저장 상태가 동일한 계산 결과와 일치하는지만 확인했으므로 판정 로직 정확성의 증거가 아니었다. `syncDailyActivityStatus`는 시장 최신일은 `us_latest_daily_candles`에서 계산하고, 양수 거래 봉도 같은 종목별 최신 1행 요약에서만 찾았다. 최신 봉 거래량이 0이어도 최근 7일 내 다른 양수 거래 봉이 있으면 활성이어야 하지만 그 과거 봉을 보지 못했다. 비활성 샘플 ACCS는 최신일 `20261229` 거래량 0이었고 12/22–12/28 사이 양수 거래량 봉이 4개였다. 따라서 3,823개 inactive 전체를 정당화했던 이전 해석은 철회하며, 정확한 오분류 수는 수정 SQL 적용 후 parity 재계산으로 산출한다.
- 후속 조치: 미국 판정의 recent-activity 조회를 전체 US 일봉 원본 테이블의 `timeframe='D'` 행으로 바꿔 시장 최신일 이전 7일 범위 내 양수 거래량 봉을 검사한다. 시장 최신일 집계는 기존 요약 테이블을 유지한다. KR 판정은 변경하지 않는다.
- 재발 자동 감지: `daily-activity-status.test.ts`에서 최신 1행 summary와 원본 US D history의 조회 분리를 확인하고, 종목별 `EXISTS`, 최근 창 조건·D timeframe·양수 거래량 기준을 검증한다. 보호 parity 테스트도 같은 조건을 유지하는지 확인한다. 배포 뒤에는 run 완료 후 daily-active 집계와 D universe 및 압축 export 종목 수를 대조하고, 최근 7일 이력 기준 상태 불일치를 검사한다.
- 배포/검증: PR #101 필수 `verify` run `52458023085` 성공, merge SHA `46072d49e50408f93b1fe3a5f6cc41e6585a9382`. Deploy OCI #2068 (`52458775266`) 성공. 운영 `/api/health` HTTP 200/status=ok, 작업 종료 후 US refresh/worker lock 모두 해제.
- 운영 재계산: run `537030`은 4,992 대상 중 성공 4,937, 실패 55로 `PARTIAL`; activity 후처리는 `COMPLETED`. daily-active는 AMS 236/248, NAS 2,934/3,042, NYS 1,661/1,702로 총 4,831.
- 실제 export 확인: gzip HTTP 200, `compact-v4`, 압축 2,295,556 bytes / 해제 JSON 8,234,356 bytes, 6 chunks, ticker 4,831개, 중복 0. 시장별 export 개수가 보호된 daily-active 집계와 모두 일치했다.
- 남은 위험: 55건 `KIS_EMPTY_RESPONSE`는 상태 판정 수정과 별도다. run의 scope load는 1,853,357ms(약 30분 53초) 걸렸으며 원인은 미확정이다. 다음 run의 stage timer와 read-only host/DB 상태를 대조해 병목 단계를 확인한다. 원인 확인 전 session 종료나 concurrency 증가는 하지 않는다.
- 판정 원인 수정 상태: DEPLOYED_AND_DATA_VERIFIED; scope-load 성능 원인 조사 pending
- parity 진단 후속: #102·#103의 60초 timeout 뒤 status update와 protected diagnostic을 종목별 `EXISTS` probe로 전환했다. #104 필수 verify run `52478716645`, Deploy OCI #2071/run `52479295750` 성공 뒤 parity HTTP 200/26,598ms·AMS/NAS/NYS mismatch 0을 확인했다. 하지만 #2072 뒤 재호출은 62,142ms parallel 및 60,645ms serial에서 HTTP 504였다. 보호 status API는 4,499ms/200, locks false, active 4,831; direct gzip은 4,831 unique/0 duplicate로 재확인했다. predicate 수정·export correctness는 배포 검증됐으나 parity latency 안정성은 미해결이다. 실제 planner와 bounded execution 통계 없이 원인을 단정하거나 새 인덱스를 추가하지 않는다.

## CI-2026-12-28-001 — Discord 재시도 DB 오류 SQLSTATE 진단

- 발견일: 2026-12-28
- 영역/API: `/api/cron/price-detection`, `lib/discord-delivery-retry.ts`, 보호 진단 `/api/debug/price-detection-status`
- 문제/영향: 운영 보호 진단에서 가격 감지 Discord 큐 `PROCESSING` 89건과 여러 분 연속 `delivery.persistence.database_error`를 확인했다. 전송 결과 저장 실패가 재시도마다 반복돼 알림 전달이 지연될 수 있다.
- 근본 원인: 가격감지 outcome persistence 실행에서 Drizzle timestamp mapper가 TypeError를 냈다. SHA `52c0c032` 적용 뒤 운영 진단이 `outcome_error_type_typeerror_fn_i.maptodrivervalue`를 확인했다. 진단 분류기의 최상위 `code` 한정은 오류 종류를 가린 별도 관측 결함이었다.
- 수정: persistence 오류의 제한된 cause chain에서 단계(snapshot/supersede/outcome), claim 손실 marker, PostgreSQL 5자리 SQLSTATE, 허용된 Node 연결 오류 코드, sanitized exception name 및 제한된 내부 모듈 범주만 분류한다. outcome 갱신은 node-postgres parameterized SQL transaction으로 전환해 Drizzle timestamp mapper를 우회한다. 예외 메시지와 내부 cause/stack 원문은 결과·로그에 노출하지 않는다.
- 재발 자동 감지: `discord-delivery-retry.test.ts`에서 ORM wrapper 내부 SQLSTATE·예외 이름·모듈 범주 분류와 원문 비노출을, `route.test.ts`에서 허용된 진단 클래스 allowlist를 검사한다. `npm run deploy:verify` 후 보호 운영 진단의 단계/SQLSTATE/Node 오류/exception type 집계를 확인한다.
- 보안 검토: 인증된 read-only 진단의 기존 allowlist는 변경하지 않는다. payload, 종목 코드, webhook URL, SQL 및 예외 원문은 응답에 추가하지 않는다.
- 검증 근거: 보호 운영 진단 GET은 200으로 응답했고 2026-12-28 09:55~10:15 UTC 사이 89건 PROCESSING이 유지됐으며 10:15 UTC 직전 4회 run은 각각 delivery 10건 전부 persistence DB 실패를 기록했다. focused Vitest 13/13, 전체 `npm run deploy:verify` 통과(2,207 passed/27 skipped, Node test 1, build, typecheck, standalone/Chrome smoke 및 감사).
- 당시 남은 위험/다음 개선: 운영 SQLSTATE 확인 전에는 DB 저장 실패의 근본 원인을 확정할 수 없었다. 후속 원인 관측에서 Drizzle mapper TypeError를 확인하고 outcome persistence를 고쳤으며, 최종 queue 회복 현황은 아래 후속 기록에 있다.
- 당시 상태: IN_PROGRESS.
- 당시 다음 조치: 후속 진단 변경을 배포한 뒤 인증 진단으로 첫 stack function name을 확인하고 TypeError를 던지는 코드의 원인과 queue 회복을 검증한다.
- 커밋·푸시·배포: 첫 진단 SHA `67063c8e` Deploy OCI #2053, 예외 이름 분류 SHA `e62eae2b` Deploy OCI #2054, 단계/모듈 분류 SHA `2b2d73aa` Deploy OCI #2055가 모두 성공하고 applied SHA/health가 일치했다. #2055 직후 11:14 UTC 운영 요약은 `outcome_error_type_typeerror` 10건과 PENDING 20/PROCESSING 69였다. 첫 stack function name 분류 변경은 focused test 17개 및 전체 deploy verify(2,208 passed/27 skipped) 통과, commit/push/deploy 대기.
- 후속 원인 관측 및 수정: SHA `52c0c032` 배포 뒤 11:39 UTC 신규 summary는 `outcome_error_type_typeerror_fn_i.maptodrivervalue` 10건, PENDING 10/PROCESSING 79였다. PRICE_DETECTION은 RSS article 테이블을 갱신하지 않고 queue outcome만 저장한다. outcome 갱신을 node-postgres parameterized SQL transaction으로 바꾸어 Drizzle timestamp mapper 경로를 제거하고, lease 조건·retry timestamp·선택적 RSS article 원자 갱신을 유지한다. focused queue/retry tests 18/18 통과. 전체 gate와 수정 배포 후 `persistenceFailed=0`, queue 진전을 확인할 때까지 IN_PROGRESS.
- 배포 후 확인: SHA `544905ca` 적용과 health/API/page 정상 응답을 검증했다. 12:10·12:11 UTC scan 2회 연속 `persistenceFailed=0`으로 outcome DB 오류 수정이 반영됐다. Discord send는 각각 10건 실패 후 재시도됐고 12:12 UTC PENDING 29/PROCESSING 60, errorClass `other`여서 알림 전달은 미완료다. 최근 `discord_message_logs`의 payload/URL/raw error를 반환하지 않고 status/http code/sanitized class만 보는 보호 진단 변경을 추가한다.
- 전체 변경 게이트: `npm run deploy:verify` 통과. Vitest 377 files(2,210 passed/27 skipped), Node test 1 passed, build/typecheck/runtime smoke, Chrome desktop/mobile smoke, dependency audit(0), docs/API/KIS/auth/cron/scope 검증 성공.
- 후속 운영 근거: PR #92 merge commit `27d9ca27`의 Deploy OCI #2060 성공 및 `/health-check` SHA, `/api/health`, `/price-detection` 확인을 완료했다. 보호 진단에서 13:16·13:20 UTC 반복 전송 실패 10건/run, `persistenceFailed=0`, queue PENDING 89, message log 0건을 확인했다. DB 설정 endpoint는 공식 Discord webhook 구성이 유효하다고 응답했다. 오류 원문을 볼 수 없는 상태에서 send 경로의 Drizzle timestamp mapper 실패를 유력 가설로 분류했다.
- 후속 수정: `markDiscordDeliverySending()`의 timestamp update를 lease 조건 포함 parameterized node-postgres SQL로 바꾸고, protected diagnostics에서 mapper 오류만 안전 분류한다. send-start와 outcome persistence 회귀 테스트 6/6 통과. 원문 오류는 반환하지 않는다.
- 재발 자동 감지 보강: queue test는 `PROCESSING`→`SENDING` millisecond lease 조건 및 claim-loss를, protected route test는 `drizzle_timestamp_mapper`만 노출하고 비밀/원문은 숨기는 것을 검사한다. 전체 검증·PR merge·운영 적용 후 delivery.sent 증가, failure 감소와 queue 회복까지 확인한다.
- 당시 상태는 IN_PROGRESS였다. 운영 실패가 `markDiscordDeliverySending()`의 실제 mapper error였는지는 이 수정 배포 뒤 첫 새 scan의 분류/결과로 확인하기로 했다. localhost DATABASE_URL 연결 실패로 운영 DB 직접 질의는 하지 않았다.
- 운영 적용 후 결과: PR #94, Deploy OCI #2062가 성공했고 production SHA `98caea8c76c4c11bba3ed17bc72146c872656613`와 health가 일치했다. 13:49~14:06 UTC에 queue PENDING 89→0, SENT 0→89로 회복했고 latest retries는 Discord HTTP 200/SENT 및 `persistenceFailed=0`이었다. 첫 post-deploy batch의 timeout 1건도 다음 run에서 SENT됐으며 최종 진단에 FAILED/UNCERTAIN 행은 없다.
- 운영 후속 확인: PR #95의 Deploy OCI #2063이 성공했고 `/health-check` applied SHA는 `008a58255d2b2e223a294dc6bc079626b74a0c68`, `/api/health` `ok`, `/price-detection` 200이다. 14:30·14:31 UTC 두 market-session scans는 `SUCCESS`, rules 3 / eligible 3 / checked quote groups 2 / quoteFailures 0 / matched 0이었다. queue는 SENT 89, PENDING/FAILED/UNCERTAIN 0이며 Discord recent logs는 HTTP 200/SENT다.
- 원인 판정/한계: raw production error는 안전 진단에 없었고 localhost DB 연결도 거부돼 `mapToDriverValue` 직접 일치 증명은 없다. 하지만 send-start SQL 배포 뒤 89건 backlog가 모두 SENT됐고 시장시간 quote scans가 연속 성공해 send와 quote 경로 회복을 확인했다. 최근 두 scan은 조건 일치가 없어 새 alert was not generated; evaluator tests cover crossing.
- 상태: IMPROVED (Discord delivery, stale queue recovery, and market-session quote checks verified; production threshold crossing alert had no matching event to observe).

## CI-2026-12-25-003 — Discord 긴 종목명 Unicode 안전 분할

- 발견일: 2026-12-25
- 영역: `lib/discord-daily-cache.ts` Discord message chunking
- 문제/영향: 행 단위 분할은 formatted row 하나가 1,900자보다 길면 두 번째 chunk에서도 초과 메시지를 만들 수 있었다. JavaScript UTF-16 surrogate pair를 임의 코드 단위에서 잘라서는 안 된다.
- 근본 원인: chunker가 행 경계만 검사하고 단일 행의 길이를 제한하지 않았다.
- 변경: 1,900 UTF-16 code-unit 안전 한도를 유지하며 단일 행을 Unicode code point 경계에서 분할한다. 각 continuation chunk의 헤더/정책 metadata를 유지한다.
- 재발 자동 감지: 1,200개 supplementary emoji 이름 fixture에서 모든 chunk가 1,900 code unit 이하이고, unpaired surrogate 없이 emoji 1,200개가 보존되는지 테스트한다.
- 정량 검증: formatter 12 tests, statements 48/48, branches 50/50, functions 6/6, lines 46/46 모두 100%; 1900/1901 ordinary-character 경계와 1,200 supplementary emoji 이름을 확인했다. 전체 `npm run deploy:verify`도 Vitest 377 files(2,206 passed/27 skipped), Node test 1 및 모든 build/runtime/audit gate가 통과했다.
- 공식 계약: [Discord Webhook Resource](https://docs.discord.com/developers/resources/webhook)는 message `content`를 최대 2,000 characters로 제한한다. formatter는 code-unit 기준 1,900으로 보수적 여유를 둔다.
- 남은 위험/다음 개선: Discord 공개 명세는 character counting의 Unicode normalization/grapheme 정책을 명시하지 않는다. chunker는 코드 포인트 경계를 보장하고 JavaScript UTF-16 길이 1,900 아래로 제한한다.
- 배포/운영 확인: Deploy OCI #2051 (`51628987145`) 성공. 운영 `/api/health` HTTP 200/status=ok 및 `/health-check` HTTP 200, applied SHA `78d9066c041e92405e3e358d3da9fc7aa46765b7` 일치를 확인했다. health-check에는 기존 US daily-cache 갱신 지연 표시가 있어 이번 formatter 개선의 범위와 분리해 추적한다.
- 상태: IMPROVED (Unicode chunk limit, surrogate 보존, 전체 검증과 운영 배포 확인 완료; grapheme 표시 경계는 다음 개선).

## CI-2026-12-25-002 — US 전체 유니버스 운영 확인 결과 기록

- 발견일: 2026-12-25
- 영역: 미국 일봉 full-universe 배포·운영 검증 기록
- 문제/영향: CI-2026-12-24-007의 코드 배포와 운영 대조가 끝난 뒤에도 DEVELOPMENT_LOG 및 연계 문서에 deploy/count 확인이 pending으로 남았다. 작업 상태와 운영 사실이 일치하지 않았다.
- 근본 원인: PR merge/deploy 및 운영 API 확인이 이전 문서 반영 뒤 완료됐다.
- 변경: 적용 SHA, Deploy OCI run과 재시도 경과, `/health-check`, `/api/health`, 거래소별 eligible count parity를 DEVELOPMENT_LOG 및 오류 문서에 기록한다.
- 재발 자동 감지: `npm run docs:check`가 최신 날짜 항목의 개선 ID·성과 판정·검증·delivery 필수 계약을 검사한다. release 완료 시 API health와 적용 SHA, protected eligible count를 확인한다.
- 남은 위험/다음 개선: full run `521525`는 latest-date candle 4,937/4,992개로 PARTIAL이며 55 gaps의 원문 분류는 제공되지 않는다. CI-2026-12-24-006에서 다음 retry 결과를 확인한다.
- 상태: IMPROVED (운영 검증과 문서 상태를 일치시킴; 이번 기록 변경은 별도 delivery 진행 중).


## CI-2026-12-24-007 — US 일봉 이름 제외 SQL word boundary 정합성

- 발견일: 2026-12-24
- 영역: US warm worker coverage, post-close freshness, 인증된 US 일봉 debug API
- 문제/영향: worker JS scope는 4,992였으나 generic SQL debug는 5,011, US-specific SQL debug는 4,993을 계산했다. 누락/최신일 coverage denominator가 worker scope와 정확히 일치하지 않았다.
- 근본 원인: JavaScript `\\b`를 PostgreSQL ARE에서 동일한 word boundary로 가정했다. PostgreSQL ARE 공식 표기는 `\\y`다.
- 변경: shared `excludedUsOfficialNameSql`에서 JavaScript source의 `\\b`를 PostgreSQL `\\y`로 변환하고 worker coverage 및 관련 debug/freshness SQL에서 공통 사용한다.
- 재발 자동 감지: unit tests가 generated SQL의 `\\y` 포함 및 `\\b` 부재를 확인한다. post-deploy debug `eligibleCount`를 run `instrumentCount`와 대조한다.
- 남은 위험/다음 개선: 최초 full-scope run은 4,992개 중 4,937 성공·55 실패로 PARTIAL이다. failure detail은 보안상 `OTHER` aggregate로만 확인됐다. 다음 run에서 pending retry와 market별 latest-date gap을 확인한다.
- 상태: IN PROGRESS (local verification, deploy and operational count parity pending).

## CI-2026-12-24-005 — Discord 일봉 캐시 formatter 분기 커버리지

- 발견일: 2026-12-24
- 영역: `lib/discord-daily-cache.ts` command lookup, cache loading 및 Discord 응답 formatter
- 문제/영향: 기존 직접 테스트 3개는 명령 key, 1,900자 chunking, Bollinger의 OBV/ADL 비필수 정책만 확인했다. cache 없음, 선택 cache key 로드, 보통주가 아닌 결과 제외 및 golden-cross policy 텍스트 분기는 검증되지 않았다.
- 근본 원인: route 비동기 응답 테스트에 초점을 두면서 데이터 조회·표시 helper의 경계 사례가 직접 테스트 대상에서 빠져 있었다.
- 변경: cache reader를 경계 mock 처리하고 테스트를 총 8개 추가했다. cache 없음/선택 key 로드, ETF·파생·워런트·DR 제거 및 count parity, boolean flags, metadata/identity fallback, invalid qualified payload, unknown command, golden-cross 정책/빈 결과/continuation, 한글 종목명 1900/1901자 분할을 확인한다. production 코드와 실제 DB·Discord 호출은 바꾸지 않았다.
- 정량 검증: focused v8 coverage에서 3 tests→11 tests, statements 26/31(83.87%)→31/31(100%), branches 24/44(54.54%)→44/44(100%), functions 4/5(80%)→5/5(100%), lines 26/29(89.65%)→29/29(100%). 정확히 1900자는 한 chunk, 1901자는 2 chunk이고 둘 다 1900자 이하다.
- 보안/재발 자동 감지: fake cache payload만 사용하고 `readKisCache`는 mock 처리한다. live DB·network·credential·webhook을 사용하지 않는다. 전체 Vitest와 focused formatter coverage로 출력 count·비보통주 제외·cache 없음 계약을 재검사한다.
- 남은 위험/다음 개선: formatter branch는 44/44 실행했고 기본 한글 문자를 사용한 길이 경계도 확인했다. UTF-16 surrogate pair와 transport-level length semantics는 다음 개선에서 공식 계약을 대조한다.
- 배포/운영 확인: feature/test commit `b02093d7f654cb3083be3b9814fede1e800805e8` Deploy OCI #2036 (`51592031294`) 성공 및 같은 SHA/health 확인. upstream US full-universe commit `8e46e0f4` Deploy OCI #2037 (`51593185621`)도 성공했다. 통합/documentation merge `6c868e2966a025c844ed2d4c69b5c8df8f302775` Deploy OCI #2039 (`51595168859`)은 activation `quiesce-services`에서 실패했다. 인증 read-only 진단에서 US run `521525`의 refresh/worker lock이 모두 held였고, 30분 보호 대기 중 diagnostic GET이 15초 timeout을 반환해 release 전환을 중단했다. 서비스 복구 후 `/api/health` HTTP 200/status=ok와 기존 SHA `8e46e0f4`를 확인했다. 인증 재조회 시 run은 계속 RUNNING이고 두 lock 세션은 idle `ClientRead`, transaction age 없음이었다. lock 소유 run을 종료하지 않는다.
- 후속 검증/배포: #2040에 앞선 14:18 UTC 진단에서 KR·US refresh/worker lock 모두 해제 및 US RUNNING run 없음 확인. #2040은 배포 중 KR run `521604`가 시작됐지만 activation quiesce 성공, Deploy OCI #2040 (`51604009707`) 성공. 운영 `/api/health` 200/status=ok, `/health-check` 200/정상, schema issue marker 0건 및 SHA 일치를 확인했다. formatter 확장 후 전체 검증 2,202 passed/27 skipped, upstream merge `0462adfa` 포함 최종 검증 2,203 passed/27 skipped (377 files). #2042는 active snapshot으로 거부됐고, #2043 (`51612558095`)은 read-only Flyway `invalidIndexCount=0`, KR/US cache lock clear를 확인하고 성공했다. 운영 `/api/health` 200/status=ok 및 `/health-check` 정상/SHA `0419f7da2e23a658329b8f689d04b9c6b6c9bfd1` 일치, schema issue marker 0건을 확인했다. 새 1900/1901 boundary fixture는 focused coverage에서 11 tests 및 100% 통과했으며 이번 SHA에 아직 배포되지 않았다.
- 상태: PARTIAL (focused coverage 100%; project-level 51% 승률 미입증; 새 boundary test 전체 배포 확인 대기).
- 다음 조치: 현재 boundary test 변경에 전체 배포 검증을 수행한 뒤 Deploy OCI와 운영 health/SHA를 확인한다. CRON 인증정보는 Desktop project `.env.local`에서 process memory로만 사용했으며 값을 출력하거나 기록하지 않았다.

## CI-2026-12-24-006 — 미국 일봉 수집에서 daily_active 필터 제거

- 발견일: 2026-12-24
- 영역: `lib/us-top-rising-universe.ts`, `lib/us-daily-price-cache-warm.ts`, 인증된 US 일봉 진단 API
- 문제/영향: 운영 일봉 run 대상이 5,122개(2026-11-24 기록)에서 536개(2026-12-24)로 줄었다. 현재 536은 전체 미국 보통주 수가 아니라 `daily_active=true` 대상 수였다.
- 근본 원인: `daily_active`는 최근 7일 양수 거래량 기준인데, 저장 유니버스도 이 필드를 필수로 요구했다. 비활성 종목은 새 봉을 수집하지 못해 재활성화될 수 없는 순환이 생긴다.
- 목표 및 수용 기준: NAS/NYS/AMS의 enabled 공식 `COMMON_STOCK` 전체를 daily worker가 수집하고, 진단 응답은 전체 대상 수와 daily-active/inactive 수를 구분한다. post-deploy D run에서 전체 대상 처리, 실패 0, lock 해제를 확인한다.
- 수정 범위: 저장 유니버스 predicate, worker coverage, 인증 진단 두 경로, 회귀 테스트, 운영 runbook 및 `ㄷㅊㅇ3` 전체 동기화 호출.
- 재발 자동 감지: 저장 predicate에 `daily_active`가 없는 테스트를 유지한다. 운영 `eligibleCount`, `dailyActiveCount`, `dailyInactiveCount`와 run `instrumentCount`를 대조한다.
- 배포 후 지표: 거래소별 전체 eligible/active/inactive 수, run 대상·성공·실패, latest-date coverage, duration, refresh/worker lock.
- 남은 위험: 거래가 없거나 KIS가 최신 시장일 봉을 제공하지 않는 종목은 latest-date coverage 100%가 아닐 수 있다. 대상 완결성과 거래일 봉 존재율은 별도로 해석한다.
- 상태: OBSERVING (전체 master 규모와 첫 full-scope run을 배포 후 확인한다).

## CI-2026-12-24-002 — 일봉 실패 진단 전체 timeframe 집계

- 발견일: 2026-12-24
- 영역: 인증된 `GET /api/debug/daily-cache-status?market=KR|US` 최근 24시간 failure aggregate
- 문제/영향: failure aggregate의 `timeframe = D` 조건으로 W/M 실패가 진단 응답에 빠져 partial run 원인 분석이 불완전해질 수 있었다.
- 근본 원인: 진단 SQL이 일봉 갱신 실행을 대상으로 작성됐으나, 같은 요약은 D/W/M run의 최근 오류를 함께 나타내야 한다는 운영 계약과 filter가 일치하지 않았다.
- 변경: timeframe filter를 제거하고 D/W/M failure를 모두 집계한다. 기존 시장 범위와 오류 분류, CRON 인증 및 no-store를 유지한다.
- 재발 자동 감지: route 회귀 테스트에서 W failure 포함과 D 전용 SQL filter 부재를 확인한다.
- 보안/재발 위험: 오류 원문, ticker, credential 및 webhook 값은 반환하지 않는다. schema 변경은 없다.
- 전체 통합 검증: `npm run deploy:verify` 통과. Vitest 377 files, 2,192 passed/27 skipped; Node test 1; typecheck/build/standalone·Chrome smoke, OCI activation recovery, docs/API/auth/KIS/cron/scope audits; production dependency 취약점 0건.
- 배포/운영 확인: PR #84 merge SHA `0f27efd2b28ac91a820b6d2fb39db505c40b8251` Deploy OCI #2031 (`51583638003`) 성공. 최신 upstream PR #86 포함 SHA `0ae50f275e2a7bd3c7085635323d6209d8bb828f` Deploy OCI #2033 (`51585158289`) 성공. 운영 `/health-check` SHA 일치·200, `/api/health` 200/status=ok, `/charts` 200, Flyway V210 up-to-date 확인.
- 남은 위험/다음 개선: 이번 작업공간에 `.env.local` 및 `CRON_SECRET`이 없어 protected daily-cache debug GET은 401이며, 운영 D/W/M failures와 latest run의 authenticated response 비교는 미완료다. 인증정보 연결된 환경에서 read-only로 확인한다.
- 상태: PARTIAL (코드·36개 timeframe route tests 배포 및 health 확인 완료; 보호된 운영 응답 상세 대조 전).

## CI-2026-12-24-004 — Discord interaction route 입력 경계 회귀 커버리지

- 발견일: 2026-12-24
- 영역: `app/api/discord/interactions/route.ts` 입력 검증 및 protocol acknowledgement
- 문제/영향: 전체 coverage에서 route lines 103개가 모두 미실행이었다. 검증 helper의 crypto 테스트만으로 route payload 상한, invalid signature 응답, JSON parsing과 PING/PONG 계약을 확인할 수 없었다.
- 근본 원인: helper 테스트는 있었지만 `POST` route의 입력 경계와 Discord protocol 응답을 고정하는 직접 테스트가 없었다.
- 변경: route 테스트 5개로 >512 KiB 거부, invalid signature의 401, malformed/non-object JSON의 400, PING의 type 1, 비활성·미지원 command 응답을 확인한다. 서명 helper만 mock해 route wiring을 검증한다.
- 정량 검증: focused coverage에서 lines 0/103→13/103(12.62%), branches 0/123→18/123(14.63%), functions 0/57→1/57(1.75%); 1 file/5 tests 통과. 입력 경계 경로 커버리지로 제한되며 전체 route 달성률이 아니다. 프로토콜 근거: [Discord Interactions Overview](https://docs.discord.com/developers/interactions/overview).
- 보안/재발 감지: production code, crypto helper, DB, network와 credentials는 변경하지 않는다. fixture 서명은 가짜 값이며 실제 검증은 helper의 별도 crypto 테스트에서 수행한다. 전체 Vitest에 route tests를 포함한다.
- 남은 위험/다음 개선: 명령별 비동기 실행 및 follow-up response 분기는 미검증이다. cache refresh, scan, news, export 명령을 각기 나눠 다음 단계에서 보완한다.
- 전체 검증: 최신 `npm run docs:check`와 `npm run deploy:verify` 통과. Vitest 377 files, 2,192 passed/27 skipped; Node test 1; typecheck/build/standalone·Chrome desktop/mobile smoke; production dependency 취약점 0건; docs/API/auth/KIS/cron/scope audits 통과.
- 배포 확인: Deploy OCI #2031 및 #2033 성공. 운영 `/api/health` 200/status=ok, `/health-check` SHA 일치, `/charts` 200 확인. Discord unsigned POST 401은 서명 검증 경계 유지 확인이다.
- 상태: PARTIAL (route 입력·protocol 경계만 테스트하고 배포·health 확인 완료; 명령별 비동기 분기는 다음 단계).

## CI-2026-12-24-003 — RSS source ingestion 경로 회귀 커버리지

- 발견일: 2026-12-24
- 영역: `lib/market-rss-pipeline.ts`의 source feed ingest 결과와 오류 격리
- 문제/영향: 전체 suite coverage에서 실행문 191개와 분기 164개가 모두 미실행이었다. cron route 테스트는 pipeline module 전체를 mock해 feed dedupe/archive/upsert와 한 source의 persistence 실패 후 sibling source 진행을 확인하지 못했다.
- 근본 원인: transport route 검증은 있었지만 production ingest orchestration을 직접 호출하는 단위 테스트가 없었다.
- 변경: pipeline module을 import해 DB, feed fetch, archive 경계를 mock하는 3개 케이스를 추가했다. 성공·중복·저장 건수 계약, fetch 실패/skip 결과, archive 누락 뒤 다음 source 지속을 검증한다.
- 정량 검증: focused coverage에서 대상 파일 lines 0/191→42/191(21.98%), branches 0/164→56/164(34.14%), functions 0/43→6/43(13.95%). 1 file/3 tests 통과.
- 보안/재발 감지: production code, DB, network, credentials를 변경하지 않는다. fixture는 fake RSS item, example.com URL과 fake snapshot ID만 사용한다. 전체 Vitest에 pipeline test를 포함해 ingest source 결과 parity를 계속 검사한다.
- 남은 위험/다음 개선: translation provider/fallback과 Discord notification claim/send/queue 경로는 여전히 uncovered다. 영역별 coverage 수치는 동일한 include/exclude 설정으로 다시 측정하고 실제 거래 운영 효과와 혼동하지 않는다.
- 전체 검증: 최신 통합본 `npm run deploy:verify` 통과(Vitest 377 files, 2,192 passed/27 skipped; Node test 1; typecheck/build/standalone·Chrome desktop/mobile smoke; docs/API/auth/KIS/cron/scope audits; production dependency audit 취약점 0건).
- 배포 확인: Deploy OCI #2031 및 최신 후속 #2033 성공. `/api/health` 200/status=ok, `/health-check` SHA 일치, Flyway V210 확인.
- 상태: PARTIAL (ingest orchestration coverage는 일부만 직접 실행; translation/notification 경로는 다음 개선).

## CI-2026-12-24-001 — 일봉 활동 재조정 결과 진단 노출

- 발견일: 2026-12-24
- 영역/API: 인증된 `GET /api/debug/daily-cache-status?market=KR|US`, `automation_runs.summary.dailyActivityStatus`
- 문제/영향: 캐시 worker는 재조정 결과를 반환하고 자동화 실행 기록이 저장하지만 진단 API summary projection이 해당 필드를 제거해 운영 변경 건수와 오류를 확인할 수 없었다.
- 근본 원인: 진단 응답의 보안 allowlist에 `dailyActivityStatus` projection이 없었다.
- 수정: 성공 시 고정된 KR/US universe 테이블별 업데이트 행 수, 실패 시 형식 검증한 오류 코드, skip 상태만 출력한다. 원본 summary와 ticker·오류 원문·임의 키·비밀값은 출력하지 않는다.
- 재발 자동 감지: debug route 회귀 테스트에서 허용 필드 출력 및 민감 값 제외를 확인하고 전체 배포 검증을 수행한다.
- 배포 후 비교 지표: 양 시장 최근 run의 재조정 상태 및 변경 행 수, DB 재분류 parity와 health/apply SHA.
- 상태: IMPLEMENTED; 운영 적용 및 다음 KR/US run의 결과 대조 전.
- 남은 위험/다음: 현 작업 환경에 운영 CRON 인증이 없어 live 진단은 배포 후 수행해야 한다. 다음 자연 일봉 실행 뒤 read-only 진단에서 상태와 건수를 대조한다.

### CI-2026-12-21-003 — KIS 원순위 배열과 통합 등락률순 분리

- 발견일: 2026-12-21
- 영역/API: `GET /api/stock/us/top-rising-chart`
- 문제와 사용자 영향: 기존 API의 `items` 배열 순서는 worker priority이고 항목 `rank`만 KIS 원순위라 외부 소비자가 KIS 거래소별 순위를 그대로 표시하기 어려웠다.
- 근본 원인: public route가 priority 정렬된 worker universe를 재사용하면서 source rank order를 별도 계약으로 제공하지 않았다.
- 우선순위와 이유: 보통. 종목 데이터는 있지만 순위의 의미를 모르면 정렬·표시를 잘못 구현할 수 있다.
- 측정 근거: `loadUsTopRisingScopes`가 filtered scopes를 priority 내림차순으로 반환하며 공개 route가 이를 `items`로 그대로 반환한다.
- 목표 및 수용 기준: 거래소별 KIS 원순위순 `kisRankedTop100ByExchange`와 후보 합집합 등락률순 `combinedTop100`을 구분한다. 기존 필터와 비보통주 제외를 유지한다.
- 수정 범위: 공개 response·route test·공개 API 매뉴얼.
- 재발 자동 감지 방법: route test에서 거래소별 KIS 원순위 정렬, combined changeRate 정렬·중복 제거를 확인하고 API audit/build를 수행한다.
- 배포 후 비교할 지표: 거래소별 배열 rank 순서, combined 순위 연속성 및 API 응답 무인증 200.
- 상태: IMPLEMENTED
- 남은 위험: KIS 원순위 arrays는 공식 활성 COMMON_STOCK 및 설정 필터 후의 후보만 보여준다. Deploy OCI #2026 후 NAS 9·AMS 3·NYS 4 eligible rows와 오름차순 `kisRank`, 무인증 HTTP 200을 확인했다.

### CI-2026-12-21-001 — 미국 상승률 공개 API 계약 발견성

- 발견일: 2026-12-21
- 영역/API: `GET /api/stock/us/top-rising-chart`, 공개 API 매뉴얼
- 문제와 사용자 영향: 기존 무인증 route가 있었지만 계약이 공개 매뉴얼에 명시되지 않아 외부 소비자가 발견하기 어려웠고, 거래소별 최대 100개를 미국 통합 100개로 오해할 수 있었다.
- 근본 원인: 공개 API 매뉴얼에 해당 endpoint의 상세 계약 항목이 누락돼 있었다.
- 우선순위와 이유: 보통. API는 동작하지만 외부 연동에서 잘못된 결과량 가정이 생길 수 있다.
- 측정 근거: route/OpenAPI/inventory에는 endpoint가 있었고, `public/api-reference.md`에는 상세 endpoint 설명이 없었다.
- 목표 및 수용 기준: 외부 소비자가 무인증으로 호출해 거래소별 원자료 후보(`items`)와 ticker 중복 제거·상승률 정렬 통합 상위 100개(`combinedTop100`)를 함께 얻고, 원자료 범위 한계를 확인할 수 있다.
- 수정 범위: 공개 GET response, 회귀 테스트, `public/api-reference.md`, docs API index 및 `DEVELOPMENT_LOG.md`.
- 재발 자동 감지 방법: `npm run docs:check`의 필수 문서 검증과 `npm run audit:api-surface` 공개 GET 감사.
- 배포 후 비교할 지표: 운영 `/api-reference.md`의 계약 최신성, 공개 GET 감사 결과, endpoint 응답의 NAS·AMS·NYS 범위.
- 상태: IMPLEMENTED
- 남은 위험: `combinedTop100`은 세 거래소별 KIS 상위 100개 후보 합집합만 비교한다. 전체 거래소 유니버스 전수 랭킹은 아니다. 배포 후 운영 API/매뉴얼 HTTP 200 및 SHA를 확인했다.

## CI-2026-12-17-148 — 가격 감지 등록 응답 항목 누락 시 입력 보존

- 발견일: 2026-12-17
- 영역: `components/price-detection-workbench.tsx`, batch price rule POST response
- 문제/영향: UI가 HTTP `ok`와 `results` 배열 여부만 확인했다. API가 성공 플래그와 빈/부분 결과 배열을 반환하면 누락된 종목도 등록 성공으로 오인해 입력 코드를 지울 수 있었다.
- 근본 원인 및 변경: 응답 행 수·순서·코드·`ok` 필드가 요청과 일치하는지 확인하지 않았다. 각 결과를 입력 코드와 대조하고 계약이 맞지 않으면 저장 결과를 미확정으로 처리해 기존 규칙 목록을 조회하며, 확인되지 않은 코드를 입력란에 유지한다.
- 보안/회귀 감지: 공개 API/auth/DB 경계는 변경하지 않는다. API 응답을 렌더링하기 전 구조만 검사한다. 화면 테스트는 빈 결과 응답에서 거짓 성공 메시지가 없고 모든 입력 코드가 보존되는지 검증한다.
- 남은 위험: 저장 뒤 POST 결과와 후속 rules GET이 모두 실패하면 저장 여부를 확정할 수 없다. UI는 코드를 입력란에 보존하고 사용자에게 목록 확인을 요청한다.
- 상태: IMPROVED (전체 검증 및 OCI 운영 배포 완료; 실제 사용자 등록 결과/latency 관측 전)
- 검증: focused UI 7 tests 통과; 전체 2,159 passed/27 skipped, Node test 1 passed, typecheck/build/runtime smoke, dependency audit 0건 및 docs/API/auth/KIS/cron 감사 통과. upstream `a370172e`는 문서 기록만 변경했다. Deploy OCI #2020 (`49987568915`) 성공; 운영 SHA `b622107a4094af64fa02fbed5a1d5fd93c1be80d` 일치, `/api/health` HTTP 200/status=ok, `/price-detection` HTTP 200.
- 다음: 실제 등록 요청에서 잘못된/누락 응답이 발생하는지와 배치 등록 지연을 자연 운영 관측으로 확인한다. 종목과 exchange eligibility에 의한 기존 실패 원인은 입력/응답 근거가 없어 미확정이다.

## CI-2026-12-17-147 — Vite 개발 의존성 critical advisory 수정

- 발견일: 2026-12-17
- 영역: `package-lock.json`, 개발 의존성 Vite/Rolldown
- 문제/영향: 깨끗한 설치에서 npm audit가 Vite 8.3.0–8.3.6 개발 서버 원격 코드 실행 advisory를 critical로 검출했다. lockfile은 Vite 8.3.4였다. production dependency audit는 0건이었다.
- 근본 원인: 이전 lockfile에 advisory 영향 범위의 개발 의존성이 고정돼 있었다.
- 수정: manifest 범위에서 `npm audit fix`를 적용해 lockfile Vite 8.4.4 및 일치하는 Rolldown dependency를 설치했다. `package.json`과 앱 코드는 변경하지 않았다.
- 보안/재발 감지: 전체 `npm audit` 및 `npm audit --omit=dev --audit-level=moderate` 모두 0 vulnerabilities. `npm ci` 이후 전체 audit를 계속 실행한다.
- 남은 위험/후속: 새 lockfile 적용 후 실제 개발 서버를 통한 exploit 여부는 별도 실증하지 않았다. advisory 범위 감사는 `npm audit`로 재감지한다.
- 상태: IMPLEMENTED; Deploy OCI #2018 성공, 운영 SHA `dde15de9dcbc521b218cb0987e384a97f08b57ae` 적용 및 health 확인 완료.

## CI-2026-12-17-146 — 모바일 모달 smoke 애니메이션 완료 대기

- 발견일: 2026-12-17
- 영역: `scripts/charts-browser-smoke.mjs`
- 문제/영향: `role=dialog`가 visible 된 직후 CSS `slideUp` scale animation이 끝나기 전에 크기를 측정해 viewport보다 0.62px 크게 읽히고 전체 배포 검증이 실패할 수 있었다.
- 근본 원인: smoke가 고정 300ms 대기만 사용해 브라우저 렌더링 지연 뒤에도 animation completion을 보장하지 못했다.
- 수정: 모바일 레이아웃 측정 전에 모달 요소의 Web Animations `finished` Promise들을 기다린다. 제품 CSS/UI는 변경하지 않았다.
- 재발 자동 감지: 전체 배포 검증의 desktop/mobile Chrome modal interaction 및 viewport geometry assertions.
- 남은 위험/다음 조치: 원격 CI, 운영 SHA 및 health를 확인한다.
- 상태: IMPLEMENTED; `4f086033` 기반 전체 배포 검증 통과.

## CI-2026-12-17-145 — 활동 종목 판정에서 거래량 0 봉 제외

- 발견일: 2026-12-17
- 영역: `lib/daily-activity-status.ts`, `kr_common_stock_universe.daily_active`, `us_common_stock_universe.daily_active`
- 문제/영향: 최근 7일 내 유효 OHLCV 행이 존재하면 거래량이 0이어도 종목을 `daily_active`로 유지할 수 있었다. 거래 활동이 없는 보통주가 downstream active universe에 포함될 수 있다.
- 근본 원인: 유효 봉·시장 최신일·보통주 조건은 적용했지만 거래량 양수 조건은 빠져 있었다.
- 수정: 최신 시장 거래일 기준 7일 범위의 유효 일봉 중 `volume > 0`인 봉만 활동 근거로 인정한다. 자격 종목·유효 봉 SQL과 대상 시장 상수는 유지한다.
- 보안 영향: 사용자 입력·인증·공개 API·비밀정보·DDL 변경 없음. 테이블/시장 식별자는 내부 고정값이며 호출 실패는 기존처럼 호출자에게 전파된다.
- 재발 자동 감지: 국내·미국 query fixture가 양수 거래량 조건, 적격 보통주 조인, 일봉 품질 필터를 검사한다.
- 남은 위험/다음 조치: DB 상태 변경 규모와 downstream 스캔 영향은 미측정이다. 다음 활동 상태 동기화 후 재분류 행 수를 확인한다. 운영 health는 `/api/health` HTTP 200/status=ok로 확인했다.
- upstream 대조: price-detection, Discord log, gzip 및 DST 작업은 최신 구현이 이미 있어 재적용하지 않았다. 일봉 cache job 후처리 동기화는 양 시장에서 일봉 저장 성공 후 best-effort로 호출하며, 실패 시 기존 refresh 결과를 보존하고 오류 코드는 제한된 형식만 기록한다. KR job 실패 격리·force refresh 회귀 테스트를 추가했다.
- 상태: IMPLEMENTED; 양수 거래량 판정과 후처리 재조정 격리의 기능/실패 경로 테스트 및 최신 upstream 통합 기준 전체 `npm run deploy:verify` 통과.
- 배포: Deploy OCI #2022 (`49992355268`) 성공; 적용 SHA `5b5051dad15155607f7bf4f1a6095d7152ea78ea` 일치. `/health-check`, `/api/health` HTTP 200/status=ok, `/price-detection` HTTP 200 및 운영 스키마 이슈 0건 확인.

## CI-2026-12-17-144 — 시세감지 복수 종목 등록 DB 왕복 축소

- 발견일: 2026-12-17
- 영역: `/api/public/price-detection/rules/write`, `lib/price-detection-registration.ts`, `lib/price-detection-rules.ts`
- 문제/영향: 복수 등록은 종목별로 공식 보통주 적격성 조회, 연결 획득, transaction, advisory lock, 전체 count, INSERT를 순차 수행했다. 20개 요청에서 동일한 잠금 구간을 최대 20회 반복해 지연과 연결 점유가 커질 수 있었다. 사용자 등록 오류의 특정 ticker 원인은 운영 응답 자료가 없어 미확정이다.
- 변경: 시장별 JSONB recordset 조회로 적격성 검증을 묶고, 규칙 저장은 잠금·개수/중복 조회·bulk INSERT를 한 transaction으로 처리한다. 기존 부분 성공, 입력 순서, 비보통주 제외, KR 시가총액 하한, US 거래소 제안, DB 최대 500개, SQLSTATE 안전 로그를 유지한다.
- 성능 범위: 20개 같은 시장 등록 시 적격성 조회 20→1, 저장 transaction/잠금/INSERT 20→1로 줄인다. 서로 다른 두 시장은 적격성 조회 최대 2회다. 이 수치는 코드 경로 횟수이며 운영 latency 개선은 배포 뒤 측정해야 한다.
- 보안/재발 감지: 공개 write의 same-origin·rate limit·최대 batch 20은 유지한다. SQL 테이블/컬럼/조건은 코드 고정이며 요청 값은 parameter 처리, 웹훅/자격증명/예외 원문은 기록하지 않는다. registration 및 workbench 회귀 테스트와 전체 deploy verification으로 감지한다.
- 화면 기본값: 신규 등록/초기화는 기존 `blankDraft`와 화면 테스트에서 US/NAS로 확인했다. 이 요청 범위에서는 화면 기본값을 변경할 필요가 없다.
- 남은 위험: 사용자 등록 실패의 직접 원인과 실제 batch latency 효과는 아직 관측되지 않았다.
- 상태: IMPROVED (전체 검증 및 OCI 운영 배포 완료; 실제 batch latency 관측 전)
- 검증 결과: `npm run deploy:verify` 통과. 2,158 tests passed/27 skipped(372 files/7 skipped), Node test 1 passed, typecheck, build, standalone/Chrome smoke, dependency audit 0 vulnerabilities, API/auth/KIS/cron 및 docs audit 통과. Deploy OCI #2016 (`49973275787`) 성공; `/health-check` SHA `89b0f5803c1e726f808cd94c261b79ac4339968a` 일치, `/api/health` HTTP 200/status=ok, `/price-detection` HTTP 200.
- 다음: 실제 사용자 복수 등록 및 자연 요청 지연을 관측해 latency 개선과 남은 등록 오류 원인을 확인한다.

## CI-2026-12-17-143 — 미국 OBV 스냅샷 날짜 조회 인덱스 사용

- 발견일: 2026-12-17
- 영역: `lib/us-obv-divergence-scan.ts`, `us_instrument_universe_candles`, OCI release preflight
- 문제/영향: OCI activation run `49943649229`와 `49946856659`가 같은 `stockman-us-obv-snapshot` active transaction 및 parallel worker 때문에 read-only Flyway preflight에서 중단됐다. transaction age는 각각 189초, 396초였다. 기존 후보 조회는 각 종목의 모든 candle_date를 CASE/to_date/date cast로 변환·정렬해 `(market,code,timeframe,candle_date)` 인덱스로 날짜 범위와 정렬을 제한하지 못했다. 해당 scan이 장기 holder의 직접 원인인지는 기존 자료만으로 단정할 수 없다.
- 근본 원인 및 변경: 날짜 표현식이 기존 인덱스 key와 달라 bounded per-symbol 조회가 원시 날짜 인덱스를 사용할 수 없었다. compact `YYYYMMDD`와 ISO `YYYY-MM-DD`를 동일한 정렬키로 처리하고 V210 partial expression index `(market,code,timeframe,replace(candle_date,'-','') DESC,fetched_at DESC)`를 추가했다. 날짜 cutoff도 동일 key로 비교한다. 동시 인덱스 실패는 기존 OCI index preflight의 승인된 repair 목록에 등록했다.
- 의미 보존: 기존 날짜 변환이 정상 지원하던 compact 및 ISO 날짜만 조회하도록 명시한다. candle 입력 정규화는 ISO만 통과시키므로 결과 날짜 의미는 같다. 그 밖의 비표준 날짜 문자열은 현재 데이터 계약 밖이며 보존 여부는 운영 DB 점검이 필요하다.
- 보안: SQL은 서버 고정문이며 새로운 공개 route, 인증 예외, 외부 데이터, 자격증명 노출이 없다. 인덱스는 일봉 테이블에 concurrent 방식으로 빌드한다.
- 재발 자동 감지: snapshot query-shape 회귀 테스트, PostgreSQL integration 결과 parity 및 EXPLAIN index 사용 확인, CI Deploy OCI DB job, activation preflight의 active snapshot gate를 유지한다.
- 남은 위험: 운영 날짜 문자열 분포와 실제 실행계획/scan 소요 개선은 배포 후 관측 전이다. 반복 preflight holder의 원 요청은 아직 미확정이다. 성공적인 로컬/CI explain은 production latency를 보장하지 않는다.
- 검증: 아래 DEVELOPMENT_LOG 날짜 항목에 실행 결과를 갱신한다.
- 상태: 진행 중; 검증·배포 전.
- 2026-12-30 운영 재관측: Deploy OCI #2075 failed-job retry에서 `cache-lock preflight timed out after 1800s; held markets=US`가 다시 발생했다. 관련 `us-obv-divergence-snapshot` 요청은 600초 HTTP timeout을 기록했고 activation 복구 health probe가 한 차례 실패했다. 원시 query/특정 SQL 원인은 확인되지 않았다. 이후 운영 health는 회복됐고 Deploy OCI #2077 activation 성공으로 최종 SHA/health도 검증했다. holder 세션은 종료하지 않았다.
- 다음: 전체 `npm run deploy:verify`, 빌드·테스트·실행, 보안검수 후 OCI 정식 배포. 운영 SHA/health와 다음 자연 스냅샷 query duration·holder 발생을 확인한다.

## CI-2026-12-17-142 — 가격 감지 Discord 큐 실패 상태 진단

- 발견일: 2026-12-17
- 영역: /api/cron/price-detection, discord_delivery_queue, protected GET /api/debug/price-detection-status
- 문제/영향: 운영 scan에서 17 rules/16 unique quotes, quote failure 0, match 0이었으나 기존 delivery 전송과 결과 저장 실패가 확인됐다. 원인은 아직 미확정이다.
- 변경: CRON_SECRET 보호 진단은 bounded queue 집계와 최근 오류 class만 제공한다. worker는 상태 저장 오류를 SQLSTATE, claim 충돌, 일반 DB 오류로 집계한다.
- 등록 실패 탐지 보완: `registerPriceRule`의 예외 처리에서 일반 오류 응답은 유지하면서 서버에는 기능명과 PostgreSQL SQLSTATE/허용된 네트워크 오류 코드만 구조화해 남긴다. 제안 거래소 조회 실패도 동일하다. ticker, 입력 payload, 예외 원문과 비밀정보는 로그에 기록하지 않는다.
- 공식 근거: PostgreSQL은 오류 판별 시 현지화될 수 있는 메시지보다 안정적인 5자리 SQLSTATE를 사용할 것을 권고한다: [PostgreSQL Error Codes](https://www.postgresql.org/docs/current/errcodes-appendix.html).
- 검증: 등록 및 화면 테스트 8개 통과. 최신 변경 트리의 `npm run deploy:verify`도 dependency audit 0건, 2,157 tests passed/26 skipped, Node test 1, typecheck, build, standalone 및 Chrome desktop/mobile smoke를 통과했다.
- 보안/재발 감지: 인증 선행, read-only SELECT. SQLSTATE 분류·claim 충돌·민감 오류 문자열 비노출 회귀 테스트 15개 통과.
- 남은 위험/후속: 종목 등록 실패의 직접 원인은 사용자 입력 종목/응답이 없어 미확정이다. 운영 진단 API는 로컬 `.env.local`에 `CRON_SECRET`이 없어 큐 오류 분류를 조회하지 못했다. 오류 분류 로그는 이번 배포부터 관측 가능하다. 운영에서 필요 시 인증된 read-only 진단을 수행하고 SENDING은 재전송하지 않는다.
- 근거: Deploy OCI run `49940288095`의 activation/진단 단계 성공. 운영 `/api/health` 200/status=ok, `/health-check`, `/price-detection`, 공개 규칙 API HTTP 200 확인. 단일 health 응답은 3,369ms였으며 성능 분포 근거로 사용하지 않는다.
- 상태: 진단 API와 등록 오류 로그 보강 운영 배포 완료; 근본 원인 규명 PARTIAL.
- 배포: Deploy OCI run `49940288095`, 운영 `/health-check` SHA `4cb7f23df0110ada30668de6a98ff6377cf9f30b`, `/api/health` 200/status=ok 확인.
- 후속 문서 배포: run `49943649229`는 read-only Flyway preflight에서 미국 OBV snapshot 쿼리 및 parallel worker가 active(transaction age 189초)라 활성화 거부. 운영 safety gate가 release 활성화를 중단했고 기존 SHA `4cb7f23df0110ada30668de6a98ff6377cf9f30b`의 health는 정상 유지됐다. DB 세션은 종료하지 않았다. 이 운영 결과 기록은 snapshot holder가 해제된 뒤 OCI 배포로 반영한다.

## CI-2026-12-17-141 — 시세감지 배포 설계 문서와 구현 대조

- 발견일: 2026-12-17
- 영역/API: `/price-detection`, `POST /api/cron/price-detection`, OCI 전용 분당 timer, Discord delivery queue
- 문제와 영향: 설계 문서는 가격 스캐너·cron·Discord 전송이 미구현 또는 배포 대기라고 표시했으나 저장소에는 이미 scanner, per-symbol quote grouping, 제한 동시성, durable delivery/retry 및 전용 timer가 존재한다. 문서 불일치로 실제 범위와 미검증 운영 항목을 혼동할 수 있었다.
- 근본 원인: 단계별 구현과 배포 후 후속 기록을 설계 문서의 상태표와 수용 기준에 반영하지 않았다.
- 변경 및 결과: 설계 문서에 구현 연결 관계와 미국/NAS 신규값을 반영하고, 남은 미검증 사항을 실제 운영 scan 지연·KIS 실패율·자연 발생 Discord receipt로 한정했다. 구현 코드에서 종목 그룹 동시성은 4이며 기존 KIS throttle을 사용한다.
- 보안 영향: 공개 운영 GET과 저장소 정적 검토만 수행했다. webhook secret을 읽거나 노출하지 않았고 규칙 CRUD, KIS API 호출, Discord 메시지 전송은 실행하지 않았다.
- 재발 자동 감지: `npm run deploy:verify`의 테스트, `npm run cron:check`, 운영 health/SHA 및 독립 timer 상태를 유지한다. 문서 상태 변경은 코드와 서비스 unit 근거를 함께 확인한다.
- 남은 위험: 휴장일 달력이 없어 평일 휴장일에도 scan이 실행될 수 있다. 실제 규칙의 자연 발생 충족이 없어 production end-to-end Discord receipt와 운영 성능 분포는 미측정이다.
- 상태: PARTIAL
- 다음 개선: 배포 뒤 자연 발생 시그널에서 Discord receipt와 scan 지표를 확인한다. KIS 공식 상세 API 명세의 호출 제한·가격시각을 계속 대조한다.
- 검증: 소스 경로 정적 대조와 KIS Developers 공식 API 카탈로그 확인. `npm run deploy:verify` 통과(취약점 0건, Vitest 2,153 passed/26 skipped, Node test 1개, typecheck, build 및 runtime smoke). Deploy OCI #2000 (`49837496956`) 성공; 운영 `/health-check` SHA `aed4dae8e912bb2199aac1f09ea341ac3540d176` 일치, `/api/health` HTTP 200/status=ok/7,011ms, `/price-detection` HTTP 200.
- 운영 지연 해석: health 7,011ms는 단일 확인 표본이므로 성능 저하 추세나 원인으로 판단하지 않는다. 반복 계측을 남은 위험으로 유지한다.

## CI-2026-12-17-021 — Bollinger history top-N query 후보 측정

- 발견일: 2026-12-17
- 영역: `scripts/measure-bollinger-history.mjs`의 읽기 전용 history query
- 가설/영향: `ROW_NUMBER()`로 90일 history 전체를 순위화하는 대신 module당 `LATERAL ... LIMIT`을 쓰면 처리 행을 줄일 수 있다고 예상했다.
- 실험: 30,000개 합성 automation run을 넣은 PGlite에서 기존 query와 lateral 후보의 반환 행 parity 및 `EXPLAIN ANALYZE`의 relation row visits를 비교했다.
- 결과/결정: 두 경로 모두 30,000행 방문으로 집계됐고 lateral 후보의 정량 이득이 입증되지 않았다. 성능 주장을 보류하고 lateral 변경 및 불합격 assertion을 제거해 기존 query를 유지한다. 이 결과는 PGlite 관측이며 production PostgreSQL query plan 성능을 단정하지 않는다.
- 보안/재발 감지: 실 운영 DB나 종목/사용자 데이터를 읽지 않았다. 합성 fixture만 사용했다. Native PostgreSQL에서 동일한 인덱스/분포로 계획을 재측정할 근거가 생기면 후보를 다시 평가한다.
- 운영 상태: GitHub OCI run `49984671424`는 `Activate release`까지 성공했고 deploy SHA는 `a370172e…`이다. 해당 SHA의 GitHub 원본 KR/US Bollinger 파일에는 CI-018 날짜 fast path와 CI-019 scan metrics가 없어 운영 p50/p95는 여전히 미측정이다. CI-011..020을 통합한 작업 브랜치는 최신 `origin/oci` `5b5051da`까지 fast-forward됐다.
- 검증: PGlite 최종 회귀 2 tests 통과; candidate probe는 기존 대비 30,000→30,000 relation rows로 확인되어 적용을 취소했다. 최신 upstream 두 커밋 통합 후 `npm run deploy:verify` 통과(Vitest 375 files, 2,179 passed/27 skipped; Node test 1; typecheck/build/standalone HTTP·API 및 Chrome desktop/mobile smoke; docs·security·API/KIS/auth/cron/scope audits; production dependency audit 취약점 0건), 별도 `docs:check`도 통과했다. 최신 OCI 상태는 workflow run/job summaries에서 read-only 확인했다.
- 남은 위험/다음 개선: 코드·계측은 아직 운영 배포되지 않았고 실 DB 조회도 하지 않았다. 커밋 `ddcbb025`를 push하고 `oci` 대상 초안 PR #84를 생성했다. PR 병합 및 배포 후 운영 p50/p95 표본을 모아 변화량과 표본 수를 확인한다.
- 상태: UNCHANGED (측정 이득이 확인되지 않은 query 변경을 적용하지 않음; 신규 측정 기능은 최신 OCI SHA에 미포함).

## CI-2026-12-17-020 — Bollinger 운영 계측 p50/p95 읽기 전용 집계

- 발견일: 2026-12-17
- 영역: KR/US Bollinger automation history의 scanner 규모·시간 비교
- 문제/영향: CI-019에서 행 수와 단계별 시간 지표를 보존했지만, 해당 값을 운영 history에서 일관되게 요약하는 재현 가능한 측정 명령은 없었다. OCI blocker 때문에 현재 운용 DB에 접속하거나 실제 표본을 수집할 수 없다.
- 변경: `npm run measure:bollinger-history`를 추가한다. `.env.local`을 기존 측정 스크립트와 동일하게 주입하고, automation_runs만 `BEGIN READ ONLY`로 조회한다. 최근 90일의 성공 run 중 cache hit가 아닌 각 module 최대 10,000행을 대상으로 module/market/timeframe/**policy별** 표본 수와 candle rows, calculation/scan/automation duration p50/p95를 출력한다. ticker/원문 summary는 출력하지 않는다.
- 보안/재발 감지: query는 지정된 3개 module key와 시간 범위로 제한되며 DB transaction을 read-only로 고정한다. 출력에는 집계 수치와 비교를 위한 비밀이 아닌 scanner policy 설정만 포함하며 ticker나 종목명은 없다. 향후 측정에서 그룹별 표본 수와 p50/p95가 생성되는지 명령으로 감지한다.
- 회귀 테스트: `scripts/bollinger-history-report.test.ts`가 PGlite에서 대상 모듈·90일/성공/cache-hit 필터, 정책별 percentile 그룹화, 모듈별 독립 상한을 검증한다.
- 검증: 집중 테스트 1 file/2 tests 통과, `node --check scripts/measure-bollinger-history.mjs`, `git diff --check`, `npm run deploy:verify` 통과. 배포 검증은 dependency audit(취약점 0), OCI 사전검사 구조 smoke, docs/API/security/KIS/cron/scope audits, production build, standalone HTTP/API + Chrome desktop·390px mobile smoke, Vitest 375 files passed/6 skipped(2,173 passed/26 skipped), Node test 1 passed, typecheck를 포함한다. DB 조회는 수행하지 않았다.
- 남은 위험/다음 개선: 모듈당 최신 10,000행 상한 때문에 그보다 오래된 표본은 제외된다. 운영 표본과 ms/row는 아직 미측정이다.
- 상태: PARTIAL (측정 harness만 준비, 실제 운영 분포 미확인; OCI activation blocker 지속).

## CI-2026-12-17-019 — Bollinger scanner별 실행·입력 규모 계측

- 발견일: 2026-12-17
- 영역: KR/US daily Bollinger scan 결과 및 `automation_runs.summary`
- 조사 결과: US `durationMs`는 scanner의 종목 처리 단계만 재며 universe/candle 준비 시간을 제외했다. KR 결과에는 해당 단계 시간도 없었다. 양 시장 결과는 종목별 `candleCount`를 반환하지만 `compactAutomationSummary()`가 결과 배열 전체 대신 최대 3개만 남겨 전체 candle row 합계가 운영 이력에서 사라졌다. `automation_runs.duration_ms`는 completion handling을 포함하는 바깥 실행 시간이다.
- 근본 원인/영향: 공통 계측 DTO와 전체 입력량 합계가 없어 KR/US의 계산 시간, scanner 전체 시간, 입력 크기를 같은 운영 run 단위로 비교할 수 없었다.
- 변경: 두 scanner 결과에 `scanMetrics`를 추가해 `candleRowCount`, `calculationDurationMs`, `totalDurationMs`를 기록한다. 기존 `compactAutomationSummary()`는 이 bounded object를 그대로 보존하므로 automation run summary에서 조회 가능하다. 기존 US `durationMs` 호환 필드는 유지한다. result-cache hit은 `cacheHit: true`로 표시하고 그 metrics는 원래 계산된 결과의 수치다.
- 보안/재발 감지: 신규 기록은 총량·시간 세 수치로 제한하고 종목별 ticker/name, candle price, credentials는 담지 않는다. scanner test는 양 시장의 row sum, nonnegative duration, total≥calculation, compact summary 보존을 검사한다.
- 남은 위험/다음 개선: 실제 운영 표본은 아직 얻지 못했다. 새 버전이 OCI blocker 해소 후 배포되면 같은 market/policy의 successful runs에서 `candleRowCount`, `calculationDurationMs`, `totalDurationMs`, `automation_runs.duration_ms` p50/p95를 산출한다. context를 외부에서 주입하는 US 테스트 호출은 context 생성 시간을 scanner total에 포함하지 않는다.
- 상태: PARTIAL (계측 구현 및 자동 감지 추가, production 표본 미확보/운영 미배포).

## CI-2026-12-17-018 — KR/US Bollinger 날짜 정렬 fast path

- 발견일: 2026-12-17
- 영역: `calculateKrBollingerBands`, `calculateBollingerBands`
- 문제/근본 원인: 두 계산기가 종목별 candle 입력을 항상 locale sort했다. 실제 KR bulk query는 종목별 `candle_date DESC`를 반환하고 KR/US cache normalization도 DESC candle을 보존하므로 반복 정렬이 불필요한 경로다.
- 변경: `lib/candle-date-order.ts`는 이미 필터된 배열을 한 번 검사한다. strictly descending unique dates는 reverse, ascending은 no-op, mixed/tied dates는 기존 stable `localeCompare` sort를 유지한다. 각 계산기의 기존 candle validity filter, 밴드 수식, 출력과 입력 원본은 유지한다.
- 공식 기준: [ECMAScript 2024 Array.prototype.sort 명세](https://tc39.es/ecma262/2024/multipage/indexed-collections.html#sec-array.prototype.sort)는 comparator 결과가 같은 원소의 상대 순서를 안정적으로 유지하도록 요구한다. 동률 가능성이 있는 입력은 이 정렬 경로를 그대로 사용한다.
- 호출 경로 근거: `loadCachedKrDailyCandlesBulkUncached`는 각 ticker candle을 `ORDER BY c.candle_date DESC`로 수집하고 normalize 결과를 DESC로 정렬한다. US bulk query도 row를 candle_date DESC로 반환하고 cache normalizer가 DESC를 유지한다.
- 정량 검증: `npm run benchmark:bollinger-candle-date-order`, synthetic 300 instruments × 120 descending candles, KR+US 전체 band calculation, 6 passes × 7 교차 rounds. 두 실행에서 기존 filter+locale sort+계산과 전체 output parity 및 checksum 일치. 실행 A 1,561.98ms→1,169.93ms(25.1%), 실행 B 984.57ms→714.99ms(27.4%). runtime은 달랐으므로 개선율 범위로 기록한다. 합성 함수 benchmark이며 운영 scan 종단시간은 아니다.
- 검증기 후속: 첫 standalone mobile smoke에서 modal이 390×844 viewport 대비 390.00024×844.00061 CSS px로 측정되어 exact float equality가 실패했다. document scrollWidth는 390px였고 다른 overflow 조건도 통과해 실제 overflow는 아니었다. `scripts/charts-browser-smoke.mjs`는 크기 차이 1 CSS px 초과만 실패시키며 document overflow와 close control bounds는 계속 엄격히 검사한다.
- 보안/재발 감지: 수식·EMA/OBV/ADL·공통주 eligibility·데이터 범위·API/DB/auth/secrets/logging 변경 없음. helper tests는 descending/ascending/mixed/duplicate 입력을 검사하고 KR/US tests는 120봉 오름/내림 입력 전체 output 동일성을 검증한다.
- 남은 위험/다음 개선: 실제 KR/US 스캔 row count·stage duration 분포는 이번 측정에서 확보되지 않았다. 운영 telemetry에서 정렬 전후 종단시간 및 입력 순서를 판정한다.
- 상태: PARTIAL (합성 계산 경로 효과 확인, 운영 종단시간 미측정, 전체 로컬 검증 통과. OCI #2008 blocker로 운영 배포/적용 검증은 보류).

## CI-2026-12-17-017 — OBV/ADL 내림차순 candle 정렬 fast path

- 발견일: 2026-12-17
- 영역: KR/US Bollinger에서 공유하는 `calculateObvAdlSignal`
- 문제/영향: candle loader가 날짜 내림차순 결과를 보장하는데도 신호 필터가 종목마다 locale sort로 상승 순서를 다시 만들었다.
- 변경: close 유효 행을 모으며 방향을 확인한다. strictly descending input은 같은 결과 배열을 reverse, 이미 ascending은 no-op, mixed/tied descending은 기존 stable sort를 유지한다.
- 호출 경로 근거: KR loader의 `normalizeCachedCandles`는 날짜 내림차순으로 반환하며 US bulk query는 `ORDER BY c.candle_date DESC`를 사용한다.
- 정량 검증: synthetic 120 rows, 2,000 iterations × 9 interleaved rounds 및 parity. 실행 A 79.93→67.89ms(15.1%), 실행 B 125.54→90.95ms(27.5%) 감소.
- 전체 signal 함수 후속 검증: 300 synthetic instruments × 120 descending candles, 12 passes × 9 interleaved rounds. Legacy filter+locale sort+OBV/ADL+EMA 대비 current 결과를 300종목 모두 deep-equal 확인. 중앙값 382.54ms→268.07ms(29.9% 감소), checksum 일치. 합성 전체 함수 microbenchmark이며 운영 스캔 지연 개선을 뜻하지 않는다.
- 보안/재발 감지: signal formula, data eligibility/scope, API, secrets/logging 변경 없음. reference tests mixed/duplicate ordering와 input immutability를 검사한다.
- 남은 위험/후속: 수치는 synthetic filter/order stage 전용이며 full scanner runtime/운영 latency는 미측정이다. 운영 Bollinger telemetry로 candle rows와 stage duration을 확인한다.
- 추가 측정 한계: full signal 계산도 합성 300종목×120봉 기준이다. 실측 가능한 운영 row-count/stage-duration 자료로 효과를 다시 판정한다.
- 상태: PARTIAL (전체 운영 scan 영향 미측정, OCI activation blocker 지속).

## CI-2026-12-17-016 — 국내 분봉 버킷 OHLCV 집계 단일 순회

- 발견일: 2026-12-17
- 영역: `aggregateDomesticMinuteRows`의 grouped candle projection
- 문제/영향: 각 그룹에서 고가 배열과 저가 배열을 각각 생성·필터하고 거래량 reduce를 별도 수행했다.
- 변경: 한 순회에서 high/low 후보와 total volume을 집계한다. 후보가 없을 때 null, 숫자 선택, bucket 및 candle 순서는 유지한다.
- 정량 검증: 120행, 10,000회 반복, 1 warm-up + 9 교차 rounds. 5분 24 groups 118.80→33.76ms(71.6%), 임시 high/low arrays 48→0; 30분 4 groups 60.62→8.27ms(86.4%), 8→0; 60분 2 groups 53.05→9.78ms(81.6%), 4→0. 모든 결과 parity 통과.
- 보안/재발 감지: KIS boundary/auth, common-stock eligibility, API response/snapshot unchanged. route tests check aggregate OHLCV, invalid-row rejection and date bucket isolation.
- 남은 위험/후속: synthetic aggregation CPU만 측정했으며 KIS latency/API runtime distribution은 미측정이다. 기존 snapshots에는 interval별 input row count가 별도 보존되지 않는다.
- 추가 후보 판정: chart cache candle `flatMap`→loop 합성 microbenchmark는 2.7% 느려 적용하지 않았다.
- 상태: PARTIAL (운영 interval 분포/route 영향 미측정, OCI activation blocker 지속).

## CI-2026-12-17-015 — 국내 분봉 숫자 필드 fallback 임시 배열 제거

- 발견일: 2026-12-17
- 영역: 국내 `/api/kis/market-flow?mode=minute` 행 검증
- 문제/영향: 각 행에서 open/high/low/close/volume 후보값을 고르며 필드당 `keys.map(...).find(...)` 임시 배열과 callback을 만들었다.
- 변경: 최대 세 후보를 순서대로 직접 읽는다. null/undefined만 fallback하고 빈 문자열·잘못된 값은 기존처럼 실패하도록 보존한다.
- 정량 검증: 120행, 20,000회 × 9 교차 rounds, 값 결과 parity 통과. 기존 중앙값 4,961.98ms, 직접 검사 3,498.88ms(29.5% 감소), 필드당 임시 배열 1→0.
- 보안/재발 감지: KIS 경계, 인증, stock eligibility, response, snapshot 변경 없음. route test와 전후 reader parity benchmark로 검증한다.
- 남은 위험/후속: 합성 field extraction CPU일 뿐 route latency가 아니다. snapshot에는 요청 주기·input row count가 별도 기록되지 않아 자연 call distribution은 미확인이다.
- 상태: PARTIAL (운영 route 영향 미측정, OCI activation blocker 지속).

## CI-2026-12-17-014 — domestic minute 버킷 누적 배열 복사 제거

- 발견일: 2026-12-17
- 영역: `GET /api/kis/market-flow?mode=minute` 국내 다분 집계
- 문제/영향: 각 행마다 이전 bucket array를 spread 복사하고 새 배열로 교체해 같은 버킷에서 누적 복사가 발생했다.
- 변경: 버킷 생성 시 한 번 저장하고 이후 행은 동일 배열에 append한다. 정렬·그룹·응답 순서는 유지한다.
- 정량 검증: 합성 120행, 5,000회 × 9 교차 rounds. 5분 중앙값 383.19→334.12ms(12.8%), 복사 360→120; 30분 397.88→315.18ms(20.8%), 복사 1,860→120; 60분 425.49→322.80ms(24.1%), 복사 3,660→120. 세 결과 모두 parity 통과.
- 보안/재발 감지: KIS boundary/auth, common-stock eligibility, response 및 snapshot schema 불변. route test에서 5분 OHLCV aggregation 및 서로 다른 날짜 bucket 분리를 확인한다.
- 남은 위험/후속: synthetic grouping CPU이며 실제 KIS route latency는 미측정. 모니터링에서 interval 빈도와 운영 input rows를 얻을 수 있는지 확인한다.
- 상태: PARTIAL (운영 입력분포/지연 미계측, OCI activation blocker 지속).

## CI-2026-12-17-013 — 차트 봉 숫자 날짜 코드 단위 정렬

- 발견일: 2026-12-17
- 영역: `normalizeOHLCVCandles`의 disorder fallback sort
- 문제/영향: 정렬 비교마다 locale-aware `localeCompare`를 실행한다. 유효 날짜는 정규식으로 8자리 또는 14자리 숫자에 한정되어 locale collation이 필요하지 않다.
- 변경: 날짜 문자열 코드 단위 비교로 바꾸며 유효성 검사, last-write duplicate 처리, OHLCV normalization은 그대로 둔다.
- 정량 검증: 5,000개 역순 숫자 날짜 × 300회 × 9 교차 rounds. 최종 재실행 locale 비교 중앙값 319.39ms, 코드 단위 비교 44.33ms(86.1% 감소), sorted output parity 통과.
- 보안/재발 감지: API, response, eligibility, secret 경계 변경 없음. unit test는 일자/시각 혼합 정렬과 duplicate 결과를 확인한다.
- 남은 위험/후속: 합성 comparator 정렬의 CPU 시간이며 차트 전체 렌더링 및 unsorted 입력 비율은 미측정이다. 코드 조사 결과 현재 경로가 정렬 상태를 저장하지 않아 자연 disorder 빈도는 산출할 수 없다.
- 상태: PARTIAL (운영 입력빈도와 렌더 영향 미측정, OCI activation blocker 지속).

## CI-2026-12-17-012 — US retry row 인덱스 단일 순회

- 발견일: 2026-12-17
- 영역: US daily cache warm의 claimed retry row 인덱싱
- 문제/영향: 최대 500행 결과에서 keys, row lookup, timeframes를 별도 map/map/map으로 만들며 입력을 3회 순회하고 임시 배열 3개를 생성했다. composite key도 두 번 만들었다.
- 변경: 공통 `indexCandleCacheRetries` helper가 key Set, row Map, timeframe Set을 한 루프에서 채운다. US warm caller만 전환해 다른 caller의 메모리 비용은 늘리지 않는다.
- 정량 검증: 500행, 500회 반복 × 9 교차 rounds의 합성 parity benchmark에서 기존 경로 중앙값 417.23ms, 단일 순회 230.98ms(44.6% 감소). 순회 3→1, 임시 map 배열 3→0.
- 보안/재발 감지: SQL, retry lifecycle, eligibility, secrets 및 API 경계 불변. unit test가 key, row reference, timeframe 결과를 검사한다.
- 남은 위험/후속: 수치는 bounded synthetic JS indexing 전용이며 운영 row 분포/job 지연은 미계측이다. blocker 해소 및 배포 후 warm 단계 지연을 확인한다.
- 상태: PARTIAL (운영 영향 미측정, OCI activation blocker 지속).

## CI-2026-12-17-011 — candle retry 종목 정규화·dedupe 중간 배열 제거

- 발견일: 2026-12-17
- 영역: `listDueCandleCacheRetryTimeframes`, `loadDueCandleCacheRetries`
- 문제/영향: 입력 종목마다 `trim().toUpperCase()`를 key와 value 구성에서 각각 반복(시장/코드 총 4회 정규화)하고, `map`으로 전체 중간 배열을 생성한 뒤 Map에 전달했다.
- 변경: 입력을 한 번 순회하며 market/code를 각각 1회 정규화하고 바로 Map에 집어넣는다. 첫 등장 순서와 대소문자/공백 정규화 후 dedupe 동작을 보존한다.
- 정량 검증: 5,000개 input/3,000개 unique, 30 iterations × 9 interleaved rounds에서 기존 경로 59.74ms, 단일 순회 42.81ms(28.3% 감소). bind parameter 및 unique 결과 parity 통과.
- 보안/재발 감지: retry eligibility query, timeframe, claim/backoff 동작과 종목 eligibility는 변경하지 않는다. test가 혼합 case/공백 중복 입력의 query bind를 확인한다.
- 남은 위험/후속: 입력 크기는 합성 고정값이며 운영 retry 대상의 크기/중복률은 미계측이다. 차기 job telemetry에 aggregate input/unique counts를 추가할지 실제 scope 근거를 보고 판단한다.
- 상태: PARTIAL (CPU 결과는 합성 측정; job 운영시간 영향 미측정).

## CI-2026-12-17-010 — bulk candle 그룹 Map 저장을 그룹당 1회로 제한

- 발견일: 2026-12-17
- 영역: `GET /api/public/daily-candles?codes=...` 결과 그룹화
- 문제/영향: candle 한 행을 그룹에 append할 때마다 같은 mutable group을 `Map.set`으로 다시 저장했다. 300 groups × 120 candles에서 36,000회 set이 발생했다.
- 변경: 그룹이 없을 때만 객체를 만들고 Map에 저장한다. 이후 행은 해당 객체의 candle 배열만 갱신한다. 유효 candle이 없어도 첫 행에 그룹을 생성하는 동작을 유지한다.
- 정량 검증: 36,000행/300그룹 합성 입력 parity 통과. 20회 반복 × 9 interleaved rounds 중앙값은 기존 62.99ms, 그룹 첫 저장만 하는 경로 57.93ms(8.0% 감소). Map.set 호출은 36,000에서 300으로 99.2% 감소했다.
- 보안/재발 감지: SQL, query, 종목 eligibility, API DTO와 secrets는 바뀌지 않는다. benchmark가 그룹·candle 내용 parity 및 set 호출 수를 assert한다.
- 남은 위험/후속: 비용 및 시간 결과는 JS grouping CPU microbenchmark이며 운영 response latency는 미측정이다. 배포 후 `app` timing 및 반환 rows 표본으로 재평가한다.
- 상태: PARTIAL (OCI activation blocker 해소 전).

## CI-2026-12-17-009 — bulk 요청 코드 중복 제거 후 응답 순서 보존

- 발견일: 2026-12-17
- 영역: `GET /api/public/daily-candles?codes=...`
- 문제/영향: `codes` 입력에 동일 코드가 여러 번 있으면 SQL `unnest`가 해당 코드의 candle 행을 중복 반환하고, route grouping이 이를 같은 candle 배열에 누적했다. 응답 helper가 요청 중복을 다시 펼치면서 candle 수까지 중복될 수 있었다.
- 변경: DB 조회 전 `Set`으로 query code만 고유화한다. 원래 `codes` 배열은 결과 조립에 계속 사용해 요청한 중복 항목과 순서를 보존한다.
- 정량 결과: 동일 종목을 R회 요청하면 해당 종목의 DB candle 결과는 기존 최대 `R×limit`에서 `limit`으로 감소한다. 예: 동일 코드 2회, 120봉 요청은 240행에서 120행으로 50% 감소하며 응답은 각 120봉 항목 2개로 유지된다.
- 보안/재발 감지: API query cap 100과 eligibility predicate는 변경하지 않는다. route test는 SQL bind values에 고유 코드만 존재하고 두 응답 항목 각각에 candle 1개만 있는지 확인한다.
- 남은 위험/후속: unique code 비율이 높은 보통 요청은 결과행 수가 달라지지 않는다. 자연 duplicate 비율은 관측되지 않아 운영 전체 효과는 미확정이다.
- 상태: IMPROVED (중복 요청 정확성 수정 및 중복 DB row 제거; OCI 적용은 별도 배포 blocker 참조).

## CI-2026-12-17-008 — OHLCV 검증 scalar 분기 최적화 후보 기각

- 발견일: 2026-12-17
- 영역: `GET /api/public/daily-candles`의 `validDailyCandle`
- 가설: 봉마다 숫자 배열을 할당하고 `every`/`Math.min`/`Math.max`를 호출하는 대신 scalar 비교식을 쓰면 유효성 검사 비용이 감소할 수 있다.
- 검증: 유효·무효 OHLCV, NaN/Infinity, 음수 volume, invalid calendar date가 섞인 300 candle에서 두 구현의 판정 결과가 일치했다. 500회 × 9 interleaved rounds 중앙값은 배열식 250.20ms, scalar식 257.52ms로 scalar 후보가 2.9% 느렸다.
- 결정: 추측성 복잡도만 늘릴 수 있어 scalar 변경은 되돌렸다. production validator는 수정하지 않는다.
- 남은 위험/후속: CPU 노이즈가 있을 수 있지만 측정 이득이 없으므로 다시 최적화하지 않는다. 다른 병목 후보는 별도 근거로 선정한다.
- 상태: REJECTED (현 동작 유지).

## CI-2026-12-17-007 — 단일 일봉 응답 투영과 최신시각 계산 결합

- 발견일: 2026-12-17
- 영역: `GET /api/public/daily-candles?code=...`
- 문제/영향: 단일 종목 응답은 DB 행을 map/filter/reverse로 처리한 뒤, freshness metadata 계산에서 다시 순회하며 `fetched_at`을 ISO 문자열로 중복 변환했다.
- 변경: DB 결과를 뒤에서 앞으로 한 번 순회해 응답 오름차순 candle 배열을 구성하고, 같은 루프에서 기존과 동일하게 모든 행의 `fetched_at` 최댓값을 계산한다. OHLCV 검증에 탈락한 행도 metadata freshness에는 영향을 주며 fetchedAt 없는 유효 candle은 null로 포함한다.
- 정량 검증: 300행 중 malformed OHLCV 15행과 fetchedAt 결측을 포함한 합성 fixture의 parity를 확인했다. 300행×300회, 교차 9 rounds 중앙값은 기존 235.61ms, 결합 117.96ms로 49.9% 낮았다.
- 보안/재발 감지: SQL·인증·보통주 적격성 및 응답 계약은 변경하지 않았다. 회귀 테스트는 잘못된 OHLCV 행의 freshness 반영, candle 순서, fetchedAt null, metadata count를 확인한다.
- 남은 위험/후속: 성능값은 합성 route projection만 측정하며 DB/HTTP 운영 지연을 의미하지 않는다. 자연 운영 timing과 함께 평가한다.
- 상태: PARTIAL (OCI activation blocker 미해결; `DEVELOPMENT_LOG.md` 최신 항목 참조).

## CI-2026-12-17-006 — 벌크 일봉 역순 복사와 timestamp 최댓값 순회 결합

- 발견일: 2026-12-17
- 영역: `lib/daily-candle-bulk-items.ts`, bulk response DTO 조립
- 문제/영향: 각 그룹의 결과 배열을 복사·역순화한 뒤 동일한 candle을 다시 순회해 최신 `fetchedAt`을 찾았다. 300 groups × 120 candles 합성 입력에서 그룹당 두 번 읽는다.
- 변경: 역순 출력 배열을 채우는 한 번의 indexed loop 안에서 timestamp 최댓값도 계산한다. 원본 배열과 candle 객체는 변경하지 않고 결과 순서 및 metadata를 유지한다.
- 정량 검증: 출력 deep equality와 원본 입력 불변성을 확인했다. 100 codes, 300 groups, 120 candles/group, 30 iterations/round, 9 interleaved rounds의 합성 벤치마크 중앙값은 2-pass reference 30.88ms, fused 1-pass 27.53ms로 10.9% 감소했다.
- 보안/재발 감지: auth, SQL, 적격성, API schema 및 secrets 접근 변경이 없다. unit test와 benchmark가 동등성·입력 불변성을 검사한다.
- 남은 위험/후속: microbenchmark 결과는 production latency가 아니며 실제 분포·엔진 스케줄 영향은 미확정이다. 운영 배포 뒤 자연 요청 timing으로 재평가한다.
- 상태: PARTIAL (OCI activation은 active PostgreSQL snapshot으로 차단되어 있음; `DEVELOPMENT_LOG.md` 최신 항목 참조).

## CI-2026-12-17-005 — 일봉 API pool 대기와 query 왕복 계측 분리

- 발견일: 2026-12-17
- 영역: `GET /api/public/daily-candles`
- 문제/영향: 첫 `Server-Timing`의 `db`는 `pool.query()` 전체 경과시간이라 node-postgres pool checkout 대기도 포함했다. 이 값을 DB 작업시간으로만 해석하면 pool 포화 지연을 DB 실행 지연으로 잘못 분류할 수 있다.
- 근거: node-postgres 공식 Pool API는 `pool.query()`가 idle client를 내부적으로 acquire/release한다고 설명하고, `pool.connect()`는 모든 client가 사용 중이면 FIFO queue에서 대기한다고 명시한다: https://node-postgres.com/apis/pool.
- 변경: `pool`은 client checkout 대기, `db`는 checkout 후 `client.query()` 왕복시간, `app`은 응답 직렬화·gzip을 포함한 전체 route 처리시간을 별도 기록한다. `db`는 서버 내부 SQL 실행시간 단독값으로 문서화하지 않는다.
- 보안/재발 감지: 요청·종목·SQL 내용을 헤더에 포함하지 않는다. JSON/gzip timing 헤더와 query 실패 시 client release를 regression test로 확인한다.
- 남은 위험/후속: 로컬에서 metric contract와 client 반환 동작을 검증할 수 있지만, 자연 운영 분포는 OCI activation 전이라 미측정이다. 운영 관리자가 DB snapshot holder를 확인하고 preflight가 통과한 뒤 배포해 pool/db/app p50/p95를 수집한다.
- 상태: PARTIAL (OCI activation is blocked by the active PostgreSQL snapshot documented in `DEVELOPMENT_LOG.md`).

## CI-2026-12-17-004 — 공개 일봉 API 단계별 응답시간 계측

- 발견일: 2026-12-17
- 영역: `GET /api/public/daily-candles`
- 문제/영향: NGINX는 1초 이상 성공 요청만 기록하므로 sub-second bulk 요청의 서버 처리시간과 DB 소요시간을 구분할 수 없었다.
- 변경: 성공 JSON/gzip 응답에 표준 `Server-Timing`의 `db` 누적 쿼리시간과 `app` 전체 서버 처리시간을 밀리초로 제공한다. query 값·종목 식별자·비밀정보는 포함하지 않는다.
- 보안/재발 감지: 테스트가 JSON/gzip 헤더 형식과 OpenAPI 응답 헤더를 검사한다. 공개 응답은 이미 무인증이며 header에는 고정 metric명과 숫자만 담긴다.
- 정량 관측: 제어된 운영 GET 5회(US 8종목×60봉) 모두 HTTP 200, 8종목·480봉. client elapsed median 261.9ms, min 239.2ms, max 1,846.8ms. 이 값은 의도적으로 실행한 probe이며 자연 요청 분포/p50/p95를 대표하지 않는다. 이전 응답에는 단계별 서버 timing이 없어 DB 기여도는 분리할 수 없었다.
- 남은 위험/후속: 이 수정은 이후 요청만 계측한다. 배포 후 자연 운영 bulk 호출 표본을 모아 DB/app 분포와 관측 가능한 요청 수를 산출한다.
- 상태: PARTIAL.

## CI-2026-12-17-003 — 중복 bulk 요청의 candle 순서 안정화

- 발견일: 2026-12-17
- 영역: `lib/daily-candle-bulk-items.ts`, `GET /api/public/daily-candles?codes=...`
- 문제와 영향: 같은 코드를 codes 목록에 두 번 넣으면 출력된 복수 항목이 동일 candle 배열을 공유하고, 각 출력 시점마다 `reverse()`가 다시 적용됐다. 중복 횟수가 홀수/짝수인지에 따라 출력 candle 순서가 번갈아 뒤집히며 원본 grouped 배열도 변경됐다.
- 근본 원인: 그룹별 결과 정규화를 요청 코드별 반복 출력 안에서 수행해 공유 입력 배열을 가변 상태로 처리했다.
- 변경: 각 market/code 그룹을 한 번 복사·역순 정규화하고 metadata를 계산한 다음, 코드 요청 순서에 맞춰 정규화된 항목을 복제 배치한다. 중복 요청 2회·4개 결과의 모든 candle 날짜 순서가 같고 원본 그룹은 유지됨을 회귀 테스트로 검증한다.
- 정량 범위: 중복 요청 수가 `r`, 그룹 봉 수가 `c`일 때 metadata 방문 횟수를 이전 최대 `r×c`에서 `c`로 줄인다. 일반 단일 요청은 같은 그룹을 한 번 처리한다.
- 보안 영향: 공개 GET 인증·종목 적격성·SQL·응답 스키마는 변경하지 않는다. 코드와 시장 식별자는 기존 응답 범위 안에서만 사용한다.
- 재발 자동 감지: `lib/daily-candle-bulk-items.test.ts`에서 중복 코드의 전체 candle 순서와 입력 불변성을 검사한다.
- 남은 위험: 다중 거래소의 동일 코드는 거래소별 응답 항목을 계속 보존한다. 대규모 반복 요청의 운영 빈도는 미측정이다.
- 상태: IMPROVED (Deploy OCI #2005 성공; 운영 `/health-check` SHA 일치 및 `/api/health` 200/status=ok 확인)
- 다음 개선: 실제 운영 bulk 요청의 중복 코드 비율과 응답 지연 분포를 별도 근거가 확보될 때 측정한다.
- 검증: focused test 2개 및 전체 `npm run deploy:verify` 통과. Deploy OCI #2005 성공 및 운영 SHA/health 확인은 `DEVELOPMENT_LOG.md`에 기록한다. 단일 health responseTimeMs는 성능 분포 근거로 사용하지 않는다.

## CI-2026-12-17-002 — 일봉 bulk metadata 최댓값 단일 순회

- 발견일: 2026-12-17
- 영역: `lib/daily-candle-bulk-items.ts`, bulk response metadata
- 문제와 영향: 각 반환 그룹의 candle마다 `Array.reduce` callback으로 `dataUpdatedAt` 최댓값을 구했다. 300개 그룹 × 120봉이면 응답 1개 구성에 36,000회의 timestamp 방문이 발생한다. 기능 정확성 문제는 없고 운영 지연 기여도는 미측정이다.
- 근본 원인: 최댓값 축약을 callback 기반 reduce로 수행해 반복 호출/콜백 분배 비용을 더했다.
- 변경: reduce를 단일 indexed loop로 교체하고 마지막 candle 조회를 배열 인덱스로 바꿨다. requested code order, exchange order, candle reverse 결과, metadata와 API DTO는 유지한다.
- 측정 근거: Node v24.14.0, 100 codes, 300 groups, 120 candles/group, 30 iterations/round, 5 interleaved rounds. 세 실행에서 indexed reduce 16/20/18ms, loop 13/14/10ms; 집계 중앙값 15→10ms(33.3%). deep equality parity 통과. 기존 scan baseline은 별도 33/26/30ms라 개선률에 포함하지 않는다.
- 보안 영향: auth, DB/SQL, eligibility, secrets, response schema 변경 없음.
- 재발 자동 감지: `lib/daily-candle-bulk-items.test.ts`는 output order, exchange grouping, candle order, max fetchedAt, duplicate codes를 확인한다. `scripts/benchmark-daily-candle-bulk-items.ts`는 reduce parity 및 interleaved timing을 유지한다.
- 남은 위험: 값은 합성 CPU workload이며 실제 group/candle 분포와 endpoint p50/p95는 알 수 없다. 운영 개선 판정에는 natural request measurements가 필요하다.
- 상태: PARTIAL
- 다음 개선: 기존 운영 계측으로 bulk 요청 group/candle 수와 total duration을 얻을 수 있는지 조사하고 충분한 표본에서 p50/p95를 비교한다.
- 검증: focused test 2개 통과, benchmark 3회 parity와 측정 통과. 전체 deploy:verify 및 운영 배포는 `DEVELOPMENT_LOG.md`의 최신 작업 항목에서 추적한다.

## CI-2026-12-17-001 — 다중 시간봉 rebound 운영 관측 후속

- 발견일: 2026-12-17
- 영역/API: `lib/multi-timeframe-bb-rebound.ts`, bounded candle query, OCI Deploy, `/api/health`, `/health-check`
- 문제와 영향: 다중 시간봉 rebound가 30초 요청 deadline에 도달한 관측이 있었으나, 표본이 한 건뿐이고 전후 모두 timeout이라 운영 latency 효과 및 병목 phase를 판정할 수 없다.
- 변경 및 결과: 주봉·월봉 입력은 종목별 최신 20개로 bounded하고 일봉 전체 이력은 보존했다. 2 markets × 300 instruments × D420/W260/M120 합성 benchmark에서 입력 480,000→276,000 rows(42.5% 감소), indicator digest parity를 확인했다. ≥5초 요청만 market/phase duration, 집계 행 수, heap을 기록하도록 계측했다. Deploy OCI #1995와 후속 #1996이 성공했고 운영 `/health-check` 적용 SHA `8aa7c743e7fdd7756e71fab98d6656ba450f40f9`, `/api/health` 200/status=ok를 확인했다.
- 원인 판정: SQL row 처리량 개선과 의미 동등성은 확인했지만 실제 운영 지연의 근본 원인은 phase/heap 표본 미수집으로 미확정이다. #1992/#1993 snapshot 사전검사 차단과 #1994 cache-lock status timeout은 후속 배포에서 회복됐으나 그 요청의 원인은 귀속하지 않는다.
- 보안 영향: 계측은 market 및 aggregate counts/durations/heap만 남긴다. ticker, SQL, credential은 기록하지 않는다. 확인은 기존 배포 및 health 결과를 사용했고 scan을 인위적으로 재호출하지 않았다.
- 재발 자동 감지: benchmark digest parity, PGlite bounded-query 통합 테스트, 5초 threshold/비정상 duration 단위 테스트, Deploy OCI PostgreSQL gate 및 운영 SHA/health 검증을 유지한다.
- 남은 위험: 운영 latency p50/p95, heap 변화, 장기 snapshot holder와 scan 지연의 상관은 미측정이다. 기존 30초 timeout 표본은 우측 검열된 단일값이어서 분포로 해석하지 않는다.
- 상태: PARTIAL
- 다음 개선: 정상 요청에서 기록된 slow-scan 요약을 수집해 market별 phase 및 heap 분포와 DB snapshot 진단을 대조한다. 표본이 충분해지면 p50/p95를 계산하고 병목 원인을 확인한다.
- 검증: 합성 입력 42.5% 감소와 indicator digest parity, PGlite query test, observation threshold test, docs:check 및 전체 deploy:verify 통과를 확인했다. Deploy OCI #1998 (`49830987996`) 성공; 사전 PostgreSQL 검증, 배포 검증, Activate 및 query-plan 진단 통과, journal latency 진단 skipped. 운영 `/health-check` HTTP 200에서 SHA `019994f9ab15aa27df38f575209cd4cf95855894`, `/api/health` HTTP 200/status=ok/216ms를 확인했다.

## CI-2026-12-16-140 — 시세감지 등록 개선 운영 적용 및 배포 차단 해소

- 발견일: 2026-12-16
- 영역/API: OCI Deploy, `/price-detection`, `/api/health`, `/health-check`, `/api/public/price-detection/rules`
- 문제와 영향: 종목 등록 개선이 운영에 반영됐는지 불명확했고 이전 배포 activation은 오래된 PostgreSQL snapshot 때문에 차단됐다. 사용자가 겪은 개별 등록 실패는 ticker와 응답 코드가 없어 별도 원인이 미확정이다.
- 근본 원인: Deploy OCI #1993 로그는 `DataFileRead` 상태 client backend의 1,078초 transaction age를 근거로 preflight 차단을 확인했다. 해당 backend의 요청 소유 경로는 노출된 진단만으로 식별할 수 없다.
- 변경 및 결과: Deploy OCI #1995가 사전검사·`deploy:verify`·패키징·업로드·Activate까지 성공했고 운영 `/health-check`에서 SHA `10389ca1adfc0bff4bf8d47a8dee44499ee1dad8`가 일치했다. Health는 `status=ok`, 가격 감지 페이지 HTTP 200, public rules GET 17개다. 운영 JavaScript에서도 US/NAS 기본값과 batch/실패 안내 코드를 확인했다.
- 보안 영향: 공개 GET과 Actions job log만 확인했다. 가격 조건 쓰기, 인증 우회, 비밀정보 접근은 없었다.
- 재발 자동 감지: OCI snapshot preflight가 오래된 snapshot을 만나면 activation을 거부한다. `npm run deploy:verify`, workbench 회귀 테스트, 운영 SHA/health 확인으로 릴리스와 화면 상태를 점검한다.
- 남은 위험: #1995의 activation은 성공했으나 기존 snapshot 요청의 소유 경로는 여전히 미확정이다. 사용자의 실제 등록 성공/실패 원인도 ticker와 오류 정보 없이는 단정하지 않는다.
- 상태: PARTIAL
- 다음 개선: 실제 실패 ticker, UI 문구, HTTP 상태와 API error code를 확보해 종목 마스터·거래소 판정 및 저장 경로를 대조한다.
- 검증: #1995 Deploy OCI 전체 성공. 운영 health 200/status=ok, applied SHA 일치, `/price-detection` 200, public rules GET 200/17 rows. JavaScript 10개에서 등록 개선 경로 존재 확인.

## CI-2026-12-16-139 — 등록 응답 유실 뒤 목록 대조

- 발견일: 2026-12-16
- 영역/API: `components/price-detection-workbench.tsx`, `GET /api/public/price-detection/rules`
- 관찰된 위험: 등록 POST가 서버에 도달해 저장된 뒤 응답이 네트워크에서 유실되면 화면은 결과를 모른 채 입력을 보존한다. 이후 재시도는 중복 조건으로 거부될 수 있다. 이 실패 모드가 이번 사용자의 실제 증상인지는 미확인이다.
- 변경: POST 예외 후 기존 공개 목록을 다시 읽어 시장·거래소·종목·조건·기준값 일치 항목을 대조한다. 확인된 코드는 입력에서 제거하고 나머지는 보존한다.
- 보안/데이터 영향: 인증·rate limit·DB 저장 경로는 바꾸지 않는다. 목록 GET만 추가 호출한다.
- 재발 자동 감지: `components/price-detection-workbench.test.tsx`가 서버 저장 후 fetch 응답이 끊긴 경우 목록 대조와 POST 1회만 수행하는지 검사한다.
- 남은 위험: 저장 완료 여부를 재확인하는 GET도 실패하면 등록 결과는 계속 미확정이다. 실제 사용자 실패 원인은 ticker/응답 없이 단정하지 않는다.
- 상태: IMPROVED
- 다음 개선: 사용자의 실패 ticker와 오류 코드/HTTP 상태를 대조한다.
- 검증: 관련 UI 테스트 6개 통과. 전체 `npm run deploy:verify`는 배포 전 실행한다.
- 운영 후속 확인 (2026-12-16): Deploy OCI #1995 성공 후 `/health-check` 적용 SHA `10389ca1adfc0bff4bf8d47a8dee44499ee1dad8`, `/api/health` status=ok, `/price-detection` HTTP 200, 공개 규칙 GET 17개를 확인했다. 운영 JavaScript에 등록 개선 로직이 포함됨을 확인했으나 실제 사용자의 등록 결과와 최초 실패 원인은 ticker/응답 미제공으로 미확정이다.

## CI-2026-12-16-138 — 시세감지 등록 기본 시장 및 등록 실패 조사

- 발견일: 2026-12-16
- 영역/API: `components/price-detection-workbench.tsx`, 시세감지 공개 등록 API
- 문제와 사용자 영향: 사용자가 종목 추가 반복 실패를 보고했으며 등록 화면 기본 시장을 미국/NAS로 지정해 달라고 요청했다.
- 근본 원인: 신규 draft 기본값은 이미 US/NAS이고 미국 선택 전환도 NAS로 설정한다. 다중 ticker는 batch POST로 처리되고 항목별 결과 및 Retry-After 안내가 있지만 실제 실패 ticker/응답이 없어 재현 원인은 확정할 수 없다.
- 수정 범위 및 결과: 화면 기본값은 기존 구현으로 충족되어 소스 변경은 하지 않았다. 운영 `/price-detection`은 HTTP 200이며 공개 health와 health-check도 정상이다.
- 재발 자동 감지 방법: price detection workbench의 기본 draft/시장 변경 테스트와 다중 등록·429 Retry-After 테스트를 `npm run deploy:verify`에서 실행한다.
- 보안 영향: 공개 GET만 조회했고 보호 진단은 인증 정보가 없어 접근하지 않았다. 인증 우회나 비밀정보 노출은 없다.
- 남은 위험: 정확한 등록 실패 원인 및 운영 등록 rate limit 발생률은 미확정/미계측이다.
- 상태: PARTIAL
- 다음 개선: 실패 ticker와 응답 상태/오류 문구를 확보해 재현한다.
- 검증: `npm run docs:check`와 `npm run deploy:verify` 통과. Vitest 2,142 passed/26 skipped, Node 테스트 1개 통과, dependency audit 취약점 0건, build/runtime/browser smoke 및 typecheck 통과.
- 배포: Deploy OCI run `49788705731` 성공. `/health-check`는 SHA `f36428ca8686de7055c14e5aaf235af9039a7407`을 보고하고 `/api/health`, `/price-detection`은 HTTP 200이다.

## CI-2026-12-16-137 — 다중 시간봉 candle grouping 할당 축소

- 발견일: 2026-12-16
- 영역: `lib/multi-timeframe-bb-rebound.ts`, `lib/multi-timeframe-bb-rebound-query.ts`, `lib/multi-timeframe-bb-pullback.ts`, `lib/multi-timeframe-candle-grouping.ts`
- 문제와 영향: 두 스캐너가 DB candle row마다 `${market}:${code}` key를 만들고 기존 그룹도 매번 Map에 재저장했다.
- 근본 원인: 복합 identity 문자열 생성과 최초 그룹 생성 후 불필요한 Map write가 row 단위로 반복됐다.
- 변경: market→instrument nested Map helper를 공유하고 그룹은 최초 row에서만 등록한다. 정렬, 변환, SQL, eligibility, 응답 계약은 유지한다.
- 측정 근거: Node v24.14.0, 2 markets × 300 instruments × D420/W260/M120, 480,000 rows, 7회 교대 median 39.90→25.56ms(35.9% 감소), 전체 candle transform SHA-256 `e3a8b7bed32043547aacd2f1d303ec3b1963aae02cc82f7fb38ad2c12129a8ae` 일치. 합성 CPU kernel로 운영 API latency는 포함하지 않는다.
- 재발 감지: grouping 테스트에서 market/code/timeframe 분리, 순서와 1회 변환을 확인하고 `npm run benchmark:multi-timeframe-candle-grouping`에서 변환 digest parity를 검사한다.
- 보안 검토: SQL, auth, 종목 적격성, 시총 하한, 응답 DTO, secret logging 변경 없음.
- 후속 개선/측정: rebound 쿼리는 지표 요구량이 최근 20개인 주봉·월봉만 종목별 최신 20개로 읽고 일봉 전체 이력은 유지하도록 바꿨다. 2 markets × 300 symbols × D420/W260/M120 합성 데이터에서 SQL 결과 입력 행이 480,000→276,000(42.5%) 줄었고 최신 20봉 기준 window/OBV/ADL digest SHA-256 `c0b15972e4ef3ba01e0f95748e56172ccc2c10be32b920d35ad80876270be4b2`가 같았다. grouping median은 269.30→151.07ms(43.9%)였으나 합성 CPU 측정이다. `npm run benchmark:multi-timeframe-candle-bounds`와 PGlite 쿼리 실행 테스트가 회귀를 감지한다.
- 운영 진단 개선: 스캔이 5초 이상 걸리면 ticker·SQL·credential을 남기지 않고 market, 전체 phase duration, 종목/봉 행/qualified 개수, 시작·종료 heap 사용량을 단일 구조 로그로 기록한다. `lib/multi-timeframe-bb-rebound-observability.test.ts`가 경계값과 비정상 duration 필터를 확인해 다음 timeout에서 원인 phase를 구분할 근거를 남긴다.
- 운영 후 측정: 코드 변경 전 Deploy OCI #1987 다음 `/api/scan/multi-timeframe-bb-rebound?market=US&limit=30` 공개 GET 1회는 30초 deadline에 도달했으며 30,263ms 뒤 timeout이었다. 직후 `/api/health` 200/status=ok, external 3,348ms, internal responseTimeMs 2,110ms였다. 새로운 phase/heap 관측은 `10389ca1…`에 배포됐지만 slow-scan 로그는 5초 초과 scan 이후에만 생긴다. 인위적인 운영 scan은 반복하지 않았다.
- 해석 제한: 같은 scan의 pre-change 기록도 30초 timeout이었다. 두 값은 censored single samples라 p50/p95나 개선/회귀율을 산출할 수 없다. response는 instrument/evaluation count와 heap을 제공하지 않는다. `DATABASE_URL`, `.env.local`, localhost DB, 인증된 OCI 진단 접근이 없어 query plan/row count/per-phase timing/heap을 확인하지 못했다.
- 남은 위험과 다음 개선: 쿼리 문법과 결과 경계는 PGlite 및 Deploy OCI PostgreSQL bounded lookup에서 확인했다. phase/heap 계측은 적용됐으나 실제 slow scan 관측값과 p50/p95는 아직 없다. 자동 호출 또는 정상 사용에서 생기는 여러 실제 로그를 집계해 분포를 만들고, 장기 DB snapshot holder·OS memory와 시간 상관을 확인한다.
- 상태: grouping(`565fe809…`), candle bounds(`28ae468c…`) 및 slow-scan observability(`10389ca1…`) 배포·health 확인 완료. 측정은 synthetic benchmark와 SQL 검증에서 개선됐으나 운영 latency effect는 미입증.

## CI-2026-12-16-136 — 시장 시간 공통 모듈 적용 범위 보완

- 발견일: 2026-12-16
- 영역/API: `lib/accumulation-session.ts`, `lib/us-market-date.ts`
- 문제와 사용자 영향: 시장 시간/DST 공통 모듈이 스캐너 기본 일정과 장중 worker에는 연결되어 있지만, 누적 스크리너와 미국 일봉 기준일은 개별 `Intl.DateTimeFormat` 인스턴스를 사용했다.
- 근본 원인: 기존 함수별 시간대 변환이 정상적으로 DST를 처리했지만 공통 helper가 추가된 후 호출 경로가 완전히 통합되지 않았다.
- 우선순위와 이유: 보통. 동일 IANA 시간대 정책을 공용 모듈 한 곳에서 검증·재사용해야 시간 처리 회귀를 일관되게 감지할 수 있다.
- 측정 근거: 두 경로가 독립 formatter를 생성하고 있었으며 공용 `getZonedDateParts`는 같은 zone ID를 처리한다.
- 목표 및 수용 기준: 미국 기준 날짜·요일·장마감 로컬시각이 이전 결과와 같고, 공용 모듈의 DST/날짜 경계 테스트 및 전체 deploy verify를 통과한다.
- 수정 범위: 두 모듈을 `getZonedDateParts`에 연결하고 기존 업무 동작을 유지한다.
- 재발 자동 감지 방법: `us-market-date.test.ts`, `market-time.test.ts`, 누적 세션 관련 테스트 및 `npm run deploy:verify`.
- 배포 후 비교할 지표: KST/뉴욕 현지 날짜·장마감 판정과 미국 일봉 기준일의 DST 전후 운영 결과.
- 상태: IMPLEMENTED
- 남은 위험: 거래소 휴장일과 조기 폐장 일정은 이 시간대 helper의 책임이 아니며 기존 범위대로 별도 캘린더가 필요하다. 최신 운영 health/SHA는 별도 후속 기록 CI-2026-12-16-138에서 확인했다.

## CI-2026-12-16-135 — Flyway 사전검사의 장기 snapshot 안전 차단

- 발견일: 2026-12-16
- 영역: OCI Deploy #1981, `scripts/oci-flyway-v168-preflight.mjs`, `stockman-activate`
- 문제와 영향: Verify·패키징·업로드 성공 후 activation이 read-only index preflight에서 중단되어 후보 SHA가 운영에 적용되지 않았다.
- 근본 원인 범위: preflight가 old snapshot holder 3개를 발견했다. 한 active client backend는 `DataFileRead` 대기와 약 1,375초 transaction age를 보였고 parallel worker가 함께 있었다. 다른 active client는 약 47초였다. 호출 요청·SQL 원인은 확정하지 않는다.
- 수용 기준: snapshot holder가 없을 때만 activation이 migration/index 작업에 도달하며, holder가 있으면 운영 프로세스를 강제 종료하지 않고 안전하게 차단한다.
- 영향/보안 검토: workflow의 기존 fail-closed 동작이 작동했다. DB write, session termination, migration 및 credential 처리는 수행되지 않았다. 로그에 raw SQL·secret은 포함하지 않았다.
- 재발 자동 감지 방법: Deploy OCI activation의 read-only preflight 결과와 exit stage를 확인한다. holder count가 0이 아니거나 진단 실패면 release activation을 진행하지 않는다.
- 후속 조치: 보호된 read-only 진단으로 holder 자연 해제를 확인하고 0건일 때 새 run으로 재시도한다. 활성 SHA·Flyway·health를 확인하기 전 성능 개선 배포 완료로 판정하지 않는다.
- 상태: RESOLVED FOR DEPLOY #1983; localhost Nginx route probe warning remains
- 04:27 UTC 재확인: `/api/health` HTTP 200/status=ok/3,504ms, `/health-check` HTTP 200/5,195ms이며 정적 asset SHA는 이전 운영 버전 `dd052aff267df97670c8225d401f0b308f55afc4`다. 보호 daily-cache status GET은 HTTP 401, `.env.local`과 OCI/CRON environment credentials, SSH private key 및 local PostgreSQL endpoint가 없어서 snapshot count를 확인할 수 없다.
- 08:41 UTC run #1983: preflight는 invalid index 0, KR/US cache refresh·worker lock clear 및 snapshot holder 없음, Flyway V208을 확인했고 activation 성공했다. 세션 종료는 없었다.
- 08:43 UTC run #1983: localhost Nginx canonical HTTPS route probe는 실패 경고를 냈지만 release는 active로 남았다. 후속 외부 GET은 `/api/health` HTTP 200/status=ok, `/health-check` HTTP 200이며 asset SHA가 `1efc017025c7cff5e66b6b3c9e59a751abec8462`와 일치했다. 경고 원인은 미확정이며 Nginx 내부 route 점검이 남는다.
- 후속 확인: run `49754887399`는 SHA `1efc017025c7cff5e66b6b3c9e59a751abec8462` 적용에 성공했고 외부 health-check도 해당 SHA와 일치했다.
- 남은 위험: 보호 상태는 activation 시점에만 확인됐다. route probe 경고를 해결할 원인 자료와 운영 관찰이 필요하며 외부 health 성공만으로 localhost Nginx probe를 설명하지 않는다.

## CI-2026-12-16-133 — 시세감지 등록 제한 안내

- 원인: 공개 등록 API는 per-client 요청 제한과 `Retry-After`를 제공하지만 화면에서 대기 시간을 숨겨 재시도 시점을 알기 어려웠다.
- 변경: UI가 유효한 `Retry-After`를 초 또는 분으로 안내한다. 제한 기준과 DB 등록 정책은 유지한다.
- 재발 감지: workbench 테스트가 125초 응답 헤더의 안내와 입력 종목 보존을 확인하고 전체 배포 검증에 포함한다.
- 남은 위험: 실제 사용자 실패 원인은 ticker와 오류 내용을 확보해야 확정할 수 있다. 운영 등록 rate limit 발생 수는 별도 계측되지 않는다.
- 상태: IMPROVING
- 다음 개선: 배포 후 화면 안내를 확인하고 실제 사용자 실패 ticker 및 오류 문구와 대조한다.

## CI-2026-12-16-132 — KIS 요청 대기열 만료

- 원인: KIS 요청 대기열에는 최대 크기가 있었지만 in-flight 슬롯 대기 시간 제한이 없어 네트워크 전송 전에 장시간 정체할 수 있었다.
- 변경: 슬롯 대기를 기본 120초로 제한하고 만료 waiter를 큐에서 제거한다. 만료 요청은 슬롯 해제 뒤 실행되지 않으며 네트워크 재시도와 별도로 분류한다.
- 근거: OCI activation run 1978 journal에 KIS 호출 duration 65초·279초·493초와 US cache worker/refresh lock 지속이 기록됐다. 이 시간은 대기와 전송을 합산하므로 큐 체류 원인으로 확정하지 않는다.
- 재발 감지: throttle 회귀 테스트가 만료 후 미실행과 다음 요청 슬롯 회복을 확인하고 `npm run deploy:verify`에 포함한다. 배포 후 queue timeout·retry·cache 실행시간을 비교한다.
- 남은 위험: throttle은 프로세스별이므로 여러 인스턴스의 합산 KIS 요청 한도를 제어하지 않는다. 운영 잠금 원인은 미확정이다.
- 상태: IMPROVING
- 다음 개선: 운영 lock 해제와 health 정상 확인 후 배포하고 queue timeout, retry, cache 실행시간을 관찰한다.

## CI-2026-12-16-131 — 반등 스캔 미통과 후보 배열 제거

- 발견일: 2026-12-16
- 영역/API: `lib/multi-timeframe-bb-rebound.ts`, `collectRankedResults`, `/api/scan/multi-timeframe-bb-rebound`
- 문제와 사용자 영향: scan 결과를 만들 때 모든 적격 종목을 `map()`해 불합격용 null을 입력 수만큼 포함한 임시 배열을 만들고, 이를 다시 filter한 뒤 정렬·limit했다.
- 근본 원인: projection과 qualification을 분리한 배열 chain으로 표현해 불합격 행도 중간 배열에 기록했다.
- 우선순위와 이유: 보통. 최대 수천 종목 중 대부분이 조건에서 탈락할 수 있어 중간 null 배열과 필터링을 없애면 반복 스캔 할당을 줄인다.
- 측정 근거: Node v24.14.0, 4,820 symbols, 30개 결과 limit, 출력 hash를 매 iteration 검증하며 1,000회/sample·7회 교대. synthetic qualified ratio 1%에서 legacy 49.32ms→loop 10.27ms(79.2%), 20%에서 118.96→85.63ms(28.0%), 50%에서 168.14→131.79ms(21.6%). 각 profile의 결과 SHA-256이 일치한다. 실행시간은 결과 collection/ranking kernel이며 indicator, DB, 전체 endpoint는 포함하지 않는다.
- 목표 및 수용 기준: 기존 projection 결과 중 null만 제외하고 같은 comparator, 안정적 tie 순서, limit clamp에 대해 동일한 배열을 반환한다.
- 수정 범위: 반등 스캔 후보를 한 번 순회하며 비-null 결과만 수집하고 stable sort와 기존 limit slice를 적용한다. 평가 predicate, 지표, payload 및 `qualifiedCount` 의미는 유지한다.
- 보안 검토: 종목 eligibility, 시가총액 floor, scoring/filter 경계, API/auth, DB query 및 외부 연결은 변경하지 않았다.
- 재발 자동 감지 방법: `npm run benchmark:multi-timeframe-bb-ranking`은 1/20/50% qualification profile의 reference parity·checksum 및 median을 비교한다. `lib/multi-timeframe-bb-ranking.test.ts`는 0/1/20/50/100%, tie 순서 및 여러 limit에서 legacy array contract를 비교한다.
- 배포 후 비교할 지표: 실제 적격 종목 수와 비율, candidates evaluated, scan duration p50/p95, 반환 순서/qualifiedCount, memory peak. 합성 result-collection 측정을 API 개선률로 일반화하지 않는다.
- 상태: IMPLEMENTED
- 남은 위험: 실제 반등 후보율과 endpoint 병목 분포는 미측정이다. 2026-12-16 read-only 재확인에서 Deploy OCI #1980은 SHA `dd052aff267df97670c8225d401f0b308f55afc4`로 활성화됐고 KR/US refresh·worker lock clear, Flyway V208, route probe 성공을 확인했다. 공개 `/api/health`는 200/status=ok(외부 1,516ms, 내부 893ms), `/health-check`는 200(2,156ms)이었다. 다만 현재 최적화 worktree는 배포 SHA에 포함되지 않으며 운영 `/api/scan/multi-timeframe-bb-rebound?market=US&limit=30` GET은 30초 timeout이었다. 원인은 미확정이며 현재 측정으로 endpoint 최적화 효과를 주장하지 않는다.

## CI-2026-12-16-130 — 다중 시간봉 스캔 timestamp 변환 지연

- 발견일: 2026-12-16
- 영역/API: `lib/multi-timeframe-bb-pullback.ts`, `lib/multi-timeframe-bb-rebound.ts`, 다중 시간봉 BB scan
- 문제와 사용자 영향: 두 scan은 각 일·주·월봉 입력의 모든 `fetchedAt`을 봉 그룹을 만들 때 `Date`를 생성하고 ISO 문자열로 변환했다. 응답은 최신 D/W/M 봉의 timestamp만 내보내므로 나머지 봉의 변환은 버려지는 작업이었다.
- 근본 원인: 출력 필드 요구가 아닌 내부 Candle 저장 단계에서 즉시 직렬화했다.
- 우선순위와 이유: 높음. 종목 수와 history 길이 곱만큼 반복되는 timestamp parsing·문자열 할당을 실제 출력에 필요한 3개 timestamp로 제한한다.
- 측정 근거: Node v24.14.0, 4,820 symbols × D120/W52/M24 = 944,720 input timestamps, 7회 교대. 기존 전체 timestamp ISO 변환 median 370.08ms, 출력 timestamp 지연 변환 5.17ms(98.6% 감소), 선택된 D/W/M 출력 timestamp 전체 SHA-256 `115425640e53c5f6e2c4806b5483d79f29fc4ae3e3e3bfb0d4ca30781debcfaf` 일치. 격리 metadata transformation kernel이며 그룹 객체 생성, 지표 계산, DB 및 endpoint 시간을 포함하지 않는다.
- 목표 및 수용 기준: API가 선택한 최신 D/W/M 봉에 대해 기존 `new Date(value).toISOString()`과 같은 값과 null 처리를 보이고, 계산에서 쓰지 않는 bar의 fetchedAt은 변환하지 않는다.
- 수정 범위: 그룹 내 `fetchedAt`은 Date|string|null 원본을 보유하고 각 결과 DTO를 만들 때 선택된 최신 D/W/M 세 값만 ISO 변환한다. eligibility, candle query, 지표, 응답 schema와 provenance 정책은 유지한다.
- 보안 검토: 인증·권한·외부 입력·DB 접근 방식·secret/로그에는 영향이 없으며 DB timestamp 값이 내부 그룹에 변환 없이만 보관된다.
- 재발 자동 감지 방법: `npm run benchmark:multi-timeframe-candle-metadata`는 기존 전체 변환과 최신 D/W/M 결과의 checksum 및 중앙값을 비교한다. `lib/multi-timeframe-candle-metadata.test.ts`는 Date, timezone offset string 및 null parity를 확인한다.
- 배포 후 비교할 지표: 같은 market와 종목군에서 입력봉 수, 보정 건수(최신 3개/종목), 평가 duration p50/p95, 응답 timestamp parity, 전체 endpoint latency. metadata kernel 수치를 endpoint 성과로 일반화하지 않는다.
- 상태: IMPLEMENTED
- 남은 위험: 실제 입력 timestamp 분포 및 API 종단 지연은 미측정이다. 기존 Deploy OCI activation/readiness blocker로 운영 적용 버전 확인 및 배포 후 비교가 불가능하다.

## CI-2026-12-16-129 — 반등 스캔 RVOL 기준 배열 복사 제거

- 발견일: 2026-12-16
- 영역/API: `lib/multi-timeframe-bb-rebound.ts`, `calculateLatestDailyRvol`, `/api/scan/multi-timeframe-bb-rebound`
- 문제와 사용자 영향: 반등 스캔은 종목별 최신 RVOL 판정에서 직전 20개 거래량을 `slice()`로 복사한 후 합산했다. 수천 종목 처리 때 종목당 기준 배열 하나와 복사 비용이 반복된다.
- 근본 원인: 평균에 필요한 20개 값만 있으면 되는데 기존 배열 API를 사용해 새 baseline 배열을 만들었다.
- 우선순위와 이유: 보통. 개별 20값 연산은 작지만 universe 전체 종목 수만큼 누적되며 출력 계약을 바꾸지 않고 임시 배열을 없앨 수 있다.
- 측정 근거: Node v24.14.0, 4,820 symbols × 420 daily bars, 9회 교대. 기존 slice+reduce 중앙값 0.89ms, 직접 순회 0.70ms(21.4% 감소), RVOL 배열 SHA-256 `4f4e2b3a4cc54abd5ac534a757cbc6e964abd2218c1b1f4fb892297d54fc2a09` 일치. 측정 대상은 RVOL 계산 kernel이며 SQL·그룹 생성·EMA·전체 API 응답은 포함하지 않는다.
- 목표 및 수용 기준: 최근 21봉 입력에서 마지막 봉을 제외한 바로 이전 20개 volume 평균으로 나눈 RVOL을 기존 조건과 IEEE-754 결과대로 반환하고, 길이 21 미만 또는 baseline 평균이 양수가 아닌 경우 0을 반환한다.
- 수정 범위: baseline의 시작·종료 index를 직접 순회해 누적합을 계산하고 slice/reduce 배열을 제거했다. 공식 종목 적격성, 1.5x 기준, API, SQL, volume provenance는 바꾸지 않았다.
- 재발 자동 감지 방법: `npm run benchmark:multi-timeframe-bb-rvol`은 4,820×420 기존 reference와 전체 출력 checksum·중앙값을 대조한다. `lib/multi-timeframe-bb-rvol.test.ts`는 길이 0–500 및 zero/negative/NaN/infinite baseline 동작을 확인한다.
- 배포 후 비교할 지표: eligible universe 종목 수, RVOL 평가 횟수와 p50/p95, scan endpoint 전체 latency, qualified count. 합성 kernel 단축은 운영 개선률로 일반화하지 않는다.
- 상태: IMPLEMENTED
- 남은 위험: 운영 종목 수·봉 수 분포와 전체 scan latency는 미측정이다. 이번 변경과 함께 로컬 전체 게이트는 통과했으나, 현재 Deploy OCI activation failure/readiness blocker 때문에 운영 배포 및 종단 관측은 확인할 수 없다.

## CI-2026-12-16-128 — 60분 EMA 확인 정렬 입력 fast path

- 발견일: 2026-12-16
- 영역/API: `lib/daytrade-60m-confirmation.ts`, `evaluateSixtyMinuteEma10`, `/api/scan/intraday-rvol-ema10`, multi-timeframe recommendations
- 문제와 사용자 영향: 일반 호출자는 SQL aggregate 또는 KIS parser에서 이미 시간순 정렬·유효성 검증된 60분봉을 전달하지만 evaluator가 매번 filter, sort, close map, EMA용 values slice를 생성했다.
- 근본 원인: 정렬이 보장된 producer의 계약을 활용하지 않고 모든 입력에 일반 정규화 경로를 반복했다.
- 우선순위와 이유: 보통. 여러 종목에 대해 120봉 warmup EMA를 재계산하므로 불필요한 정렬/배열 할당을 제거하면 스캔 CPU를 줄일 수 있다.
- 측정 근거: Node v24.14.0, 4,820 symbols × 120 ordered bars, 7회 교대. 기존 filter/sort/map/slice median 167.20ms, ordered fast path 117.94ms(29.5% 감소), 전체 confirmation 결과 SHA-256 `3d18cc4ace9c0ddda6ea83e6fd5068b664904d1f0f11ab97b8913e97555eb2ce` 일치. 합성 계산이며 외부 API·DB·전체 endpoint latency를 포함하지 않는다.
- 목표 및 수용 기준: 이미 정렬되고 유효한 입력에서 전체-history EMA10, 최신 판정, 마지막 minCandles provenance를 그대로 반환한다. 역순·잘못된 close 입력은 이전 filter/sort 결과와 같아야 한다.
- 수정 범위: 시간키 오름차순·positive finite close를 한 번 검사해 common path는 입력 배열을 재사용하고 EMA를 index loop로 계산한다. 정렬 위반/invalid close가 있으면 기존 filter/sort로 fallback한다. `usedBars` tail copy와 API response는 유지한다.
- 재발 자동 감지 방법: `npm run benchmark:daytrade-60m-ema`는 4,820×120 기준 전체 output checksum parity 및 median을 비교한다. `lib/daytrade-60m-confirmation.test.ts`는 일반, 역순, invalid 입력 parity와 원본 input 불변을 확인한다.
- 배포 후 비교할 지표: 60분 history bars, evaluator 호출 수 및 p50/p95 latency, endpoint 전체 latency, qualified/rejected count, 응답 봉 provenance. 합성 kernel 개선률은 production 개선률로 일반화하지 않는다.
- 상태: IMPLEMENTED
- 남은 위험: 운영 종목별 bar 수 및 endpoint 전체 시간은 미측정이다. 전체 `npm run deploy:verify`는 로컬 통과했지만 운영 activation readiness는 별도 blocker로 남아 있다.

## CI-2026-12-16-127 — 누적 지표 feature 시계열 배열 제거

- 발견일: 2026-12-16
- 영역/API: `lib/accumulation-screener-core.ts`, `calculateAccumulationFeatures` 및 KR/US accumulation scan
- 문제와 사용자 영향: 종목별 feature 산출 때 close/volume, EMA9/20, volume EMA5, OBV, ADL, true-range, ATR20/5, turnover EMA5 전체 배열을 만들었으나 응답에는 최신값과 몇 개 lag 값만 사용했다. 결과는 히스토리 길이에 비례한 임시 배열 할당을 반복했다.
- 근본 원인: 전체 시계열 API인 `calculateEma`를 feature extraction에도 그대로 재사용하고, 마지막 20봉의 max/min도 배열+spread로 계산했다.
- 우선순위와 이유: 높음. 누적 스캔은 최대 수천 종목을 평가하므로 종목당 여러 배열 제거가 누적 비용을 크게 줄일 수 있다.
- 측정 근거: Node v24.14.0, 4,820 symbols × 120 daily candles, 7회 교대. 기준 array 기반 전체 feature 계산 중앙값 111.96ms, 단일-pass streaming 계산 18.44ms(83.5% 감소), 4,820개 전체 AccumulationFeatures JSON SHA-256 `9dc2c9883f4fa66c8061e53d6330b1b8664b2a8393405225770c1f11980ae27a` 일치. 합성 지표 계산이며 DB/API/전체 endpoint 지연은 포함하지 않는다.
- 목표 및 수용 기준: EMA seed/재귀·OBV/ADL·RVOL 기준 기간·golden-cross 최근 5봉 경계·ATR lag·error contract를 보존하고 모든 feature 출력 parity를 확인한다.
- 수정 범위: EMA/누적지표와 turnover EMA를 한 candle pass에서 갱신하며 OBV/ADL last-20, EMA/ATR 최신·필요 lag 값, 최근 cross 날짜 및 20봉 high/low만 보관한다. 비유한 turnover 입력 오류는 지연시켜 zero-volume baseline이 기존대로 우선한다.
- 재발 자동 감지 방법: `npm run benchmark:accumulation-features`는 기존 배열 기반 reference와 전체 결과 digest를 비교한다. `lib/accumulation-screener-core.test.ts`의 독립 지표·volume lag·golden cross·예외 회귀와 `lib/accumulation-scan.test.ts`를 함께 수행한다.
- 배포 후 비교할 지표: eligible 종목 수, 평가 건수, feature 산출 p50/p95, scan 전체 latency, process memory 및 response parity. 합성 kernel 향상률을 운영 성능 향상으로 일반화하지 않는다.
- 상태: IMPLEMENTED
- 남은 위험: 실운영 history distribution 및 scan latency/memory는 미측정이다. 초기 테스트는 `volume5` 이름 교체 누락을 검출했고 수정 후 통과했다. 첫 cross fixture는 최근 5봉 내 교차가 없었으므로 회귀 경로가 실제 발화하도록 synthetic 종가 시퀀스를 수정했다. zero-baseline과 turnover overflow의 예외 순서도 직접 검증했다. 이는 제품 입력 오류가 아니라 구현/fixture 검증 수정이다.

## CI-2026-12-16-126 — 반등 스캔 볼린저 밴드 배열 복사 제거

- 발견일: 2026-12-16
- 영역/API: `lib/multi-timeframe-bb-rebound.ts`, `/api/scan/multi-timeframe-bb-rebound`
- 문제와 사용자 영향: 종목별 D/W/M 이력 전체를 close 배열로 복사한 뒤 마지막 20봉만 밴드에 사용했고, 이전 D 밴드는 직전 이력 전체를 추가 복사했다. 이 처리 비용은 scan 대상과 이력 길이에 비례했다.
- 근본 원인: 기존 밴드 함수가 number[] 전체를 받는 구조라서, 실제 계산 범위가 20봉이어도 호출부의 map/slice가 전체 이력을 복제했다.
- 우선순위와 이유: 보통. 스캔 수천 종목의 반복 임시 배열 할당과 처리 시간을 줄일 수 있다.
- 측정 근거: Node v24.14.0, 4,820 symbols × 일 420/주 260/월 120봉, D 최신·직전 및 W/M 밴드 4개 계산, 9회 교대. 기준 map/slice 계산 중앙값 40.86ms, 직접 window 계산 4.88ms(88.1% 감소), 전체 band JSON SHA-256 `a6b89636890396d099e2193c92a706c971c2437d7885c7dfeb171c9a108311e2` 동일. 합성 calculation kernel이며 DB 및 전체 API latency를 포함하지 않는다.
- 목표 및 수용 기준: SMA 중단선과 population standard deviation을 보존하고, 기존과 같은 20봉 및 직전봉 범위의 전체 결과값을 정확히 일치시킨다. benchmark parity와 window 경계 테스트를 유지한다.
- 수정 범위: 기존 `calculateMultiTimeframeBbWindow(rows,endExclusive)`를 반등 스캐너에서 사용하고 기준/직전 구간에서 close 배열을 만들지 않는다. RVOL, OBV/ADL signal, 적격성, 정렬, 응답 계약은 변경하지 않는다.
- 재발 자동 감지 방법: `npm run benchmark:multi-timeframe-bb-rebound`가 4개 밴드 전체 결과 SHA 및 median timing을 비교하고 `lib/multi-timeframe-bb-window.test.ts`가 0–500봉, 직전 window, 비유한 값, boundary clamp를 확인한다.
- 배포 후 비교할 지표: 일·주·월 봉 길이, 대상 종목 수, qualification 비율, scan 전체 latency, query time, p50/p95 및 process memory. 합성 kernel 향상률을 운영 개선률로 일반화하지 않는다.
- 상태: IMPLEMENTED
- 남은 위험: 실운영 종목별 이력 분포 및 전체 scan latency는 측정하지 않았다. 전체 변경 묶음은 `deploy:verify`를 다시 통과해야 하며 production activation readiness도 별도로 충족해야 한다.

## CI-2026-12-16-125 — RSS 요약 정규화 중복 패스 제거

- 발견일: 2026-12-16
- 영역/API: `lib/market-rss-summary.ts`, RSS normalized summary 생성
- 문제와 사용자 영향: HTML 제거·entity decoding 후 이미 공백과 줄바꿈을 단일 공백으로 정규화했는데 다시 split/map/filter, boilerplate loop, join 및 공백 정리를 수행했다. 긴 RSS 본문마다 불필요한 문자열/배열 순회와 할당이 추가됐다.
- 근본 원인: 이전 줄 단위 정리 단계가 입력의 앞선 whitespace flatten 단계 뒤에도 유효하다고 가정해 중복 처리가 남아 있었다.
- 우선순위와 이유: 보통. RSS 수집 건별 비용은 작지만 수집량이 늘면 긴 본문 처리와 불필요한 allocation이 누적된다.
- 측정 근거: Node v24.14.0 기준, 256개 합성 HTML 요약 × 180문장, 6회/라운드, 9회 교대 benchmark. 기준 full extractor 중앙값 577.43ms, 변경 235.48ms(59.2% 단축), 전체 출력 parity. 이 합성 입력의 extraction kernel 측정이며 RSS batch/API 종단 지연이나 운영 효과를 뜻하지 않는다.
- 목표 및 수용 기준: 동일 입력의 전체 normalized output이 기준 구현과 일치하고, 문장/fallback/metadata/boilerplate 회귀 테스트가 통과한다. 동일 benchmark에서 checksum/output parity를 유지하며 중앙값을 비교한다.
- 수정 범위: 이미 정규화된 텍스트를 직접 사용하고 빈 값 및 선두 boilerplate만 확인하도록 정리한다. RSS 원문 저장, HTML decoding, fallback 계약, 응답 구조는 변경하지 않는다.
- 재발 자동 감지 방법: `lib/market-rss-summary.test.ts`의 formatter/boilerplate/fallback 사례와 `npm run benchmark:market-rss-summary`의 기준 full extractor parity·중앙값 측정을 실행한다.
- 배포 후 비교할 지표: 요약 처리 건수·입력 본문 길이 분포·normalized summary 결과·배치 처리시간. 합성 kernel 개선률을 production 개선률로 일반화하지 않는다.
- 상태: IMPLEMENTED
- 남은 위험: 실운영 RSS 본문 분포 및 batch 종단 latency는 측정하지 않았다. 같은 worktree의 다른 정량 개선 코드와 함께 로컬 게이트를 통과했으나, 운영 activation 실패와 보호 readiness 미확인으로 전체 성능 개선 묶음의 실제 적용은 대기 중이다.

## CI-2026-12-16-124 — 공개 health 지연 및 배포 readiness 재측정

- 발견일: 2026-12-16
- 영역/API: `/api/health`, `/health-check`, `/api/scan/us-accumulation?limit=10`, `lib/schema-health.ts`
- 문제와 사용자 영향: 공개 health는 정상 상태를 반환했지만 15.315초 내부 처리와 18.151초 벽시계 응답을 보였고, 상세 health와 accumulation scan은 30초 안에 응답하지 않았다. 현재 HEAD 배포도 activation 실패 기록이 있어 최근 성능 변경의 운영 적용 여부를 확인할 수 없다.
- 근본 원인: 미확정. 코드 조사에서 readiness schema 검사는 7개 catalog query를 동시에 요청하는 구조를 확인했으나, 이 경로가 운영 지연을 일으킨다는 증거는 없다.
- 우선순위와 이유: 높음. health·scan 응답성과 현재 활성 버전을 확인하지 못하면 운영 지표 비교와 장애 원인 분리가 어렵다.
- 측정 근거: `/api/health` HTTP 200/status `ok`, 내부 15,315ms, wall 18,151ms. 상세 health 및 scan은 각각 30,000ms timeout. GitHub Actions run #1978에서 HEAD `549760b6` activation 실패, 과거 SHA `d7a4b6ee`의 run #1977 성공 및 Flyway version 208 validation 확인.
- 목표 및 수용 기준: 보호 상세 health와 대표 scan이 응답하고 활성 SHA를 조회해 readiness 및 종단 지연을 기록한다. 기준 원인이 확인되기 전에는 catalog 쿼리 변경 효과를 주장하지 않는다.
- 수정 범위: 운영 응답과 Actions release 기록을 read-only로 확인하고 이 문서 및 `DEVELOPMENT_LOG.md`를 갱신했다. 코드·DB 변경은 없다.
- 재발 자동 감지 방법: 배포 후 동일 공개 GET 세 경로의 HTTP 상태·응답시간·body 수신 여부와 보호 readiness의 활성 SHA를 재측정한다. 상세 경로 30초 초과 또는 활성 SHA 부재 시 종단 성능 성과를 미판정으로 둔다.
- 배포 후 비교할 지표: health 내부/벽시계 latency, detailed health latency, accumulation scan latency·후보 수, 활성 SHA, DB pool 대기 및 schema inspect latency.
- 상태: INVESTIGATING
- 남은 위험: 인증된 상세 health 접근 정보가 없어 pool wait/schema inspect 분해와 활성 SHA health 확인을 못 했다. 현재 HEAD release activation은 실패했으므로 새 계산 최적화의 production 성과는 확인되지 않았다.
- 2026-12-16 추가 확인: `/api/health`는 HTTP 200/status `ok`, 내부 3,602ms·벽시계 4,219ms, `/health-check` HTML은 4,932ms에 응답했다. Actions run #1978은 계속 failure이며 이 공개 응답들에는 활성 SHA가 없어 readiness 해소로 판단하지 않는다.
- 이후 재확인: 같은 Actions run #1978은 completed/failure로 남았고 공개 `/api/health`는 10초 timeout이었다. `.env.local`과 로컬 `CRON_SECRET`이 없어 protected lock/readiness 진단은 수행할 수 없었다.

## CI-2026-12-16-123 — 반등 스캔의 OBV·ADL EMA 전체 배열 제거

- 원인: 반등 스캔은 종목별 전체 일봉에서 OBV 배열, ADL 배열, 각 EMA 배열을 모두 만들어 최근 두 값만 판정·응답에 사용했다.
- 변경: 봉을 한 번 순회하면서 기존 OBV·ADL 누적 및 EMA seed/재귀식을 그대로 적용하고 각 흐름 EMA의 최신·직전 값만 유지한다.
- 측정 근거: Node v24.14.0, 4,820 symbols × 420 daily candles, 9회 교대. 기준 전체 배열 73.03ms, streaming 계산 17.25ms(76.37% 단축), 4개 signal 전체 결과 checksum `551e9ae8bee848a2fdef3b9f2ef71e78f5e05f3f53ce83e0d5c2f66c603451f1` 일치. 합성 signal 계산이며 DB/전 endpoint 시간을 포함하지 않는다.
- 재발 감지: `npm run benchmark:multi-timeframe-bb-flow`는 full-array reference와 최근 네 signal parity/checksum 및 중앙값을 비교한다. `lib/multi-timeframe-bb-flow.test.ts`는 이력 0–500봉 및 flat/zero-range 봉에서 기존 EMA 결과를 비교한다.
- 보안·영향: scan 내부 CPU/memory만 변경했다. 공식 보통주 적격성, API, SQL 및 auth 경계는 바꾸지 않는다.
- 남은 위험과 다음 개선: 실제 종목별 일봉 길이·qualified ratio·endpoint latency는 미측정이다. 2026-12-16 재측정에서 `/api/health`는 HTTP 200/status `ok`였지만 벽시계 18.15초, 내부 responseTimeMs 15.315초였고 `/api/scan/us-accumulation?limit=10`와 `/health-check`는 각 30초 제한에 걸렸다. GitHub Actions에는 현재 HEAD `549760b6`의 release activation 실패가 기록되어 있고, 이전 SHA `d7a4b6ee` 활성화 성공 및 Flyway version 208 검증까지만 확인했다. 공개 health 응답은 현재 배포 SHA 확인 근거가 아니며 상세 health/scan 정상화와 활성 SHA 확인이 필요하다. `lib/schema-health.ts`의 7-query 동시 fanout은 후속 조사 후보로 발견했으나 운영 지연 원인이라고 확정하지 않았으며 코드 변경은 하지 않았다.

## CI-2026-12-16-122 — 다중 시간봉 볼린저 계산 중간 배열 제거

- 원인: 각 instrument의 일·주·월 밴드가 최근 20개 종가를 `slice().map()`으로 복사하고 평균·편차 두 번을 reduce했다. pullback은 이전 일봉 밴드를 구하려고 다시 이력을 slice했고, `all-middle-above`도 사용하지 않는 이전 밴드 계산을 수행했다.
- 변경: 20봉 경계를 직접 순회해 기존 SMA 중단선과 모집단 표준편차 정의를 보존한다. 이전 일봉은 원본 배열의 `endExclusive`만 줄여 계산하고, pullback에서만 계산한다.
- 측정 근거: Node v24.14.0, 4,820 synthetic symbols, 일/주/월 20봉 밴드와 이전 일봉 계산, 11회 교대. 최신 재측정 중앙값은 pullback 5.82→3.08ms(47.04%), all-middle-above 4.75→2.80ms(41.10%). 각 모드의 전체 계산 배열 checksum이 기준과 일치했다. DB/전체 endpoint 지연을 포함하지 않는 계산 kernel benchmark다.
- 재발 감지: `npm run benchmark:multi-timeframe-bb-window`는 두 모드에서 기준 구현 parity/checksum과 중앙값을 출력한다. `lib/multi-timeframe-bb-window.test.ts`는 이력 길이 0–180, 이전 구간, 비유한 값, 경계 clamp를 비교한다.
- 보안·영향: 메모리 내 계산만 변경했다. API/DB/종목 적격성/시장 판정과 인증 경계는 그대로다.
- 남은 위험과 다음 개선: 실제 운영 종목 분포와 전체 endpoint latency는 미측정이다. 운영 health 3개 공개 경로는 직전 확인에서 각각 8초간 응답하지 않았으므로, 운영 응답성 회복 후 전체 scan latency를 비교한다.

## CI-2026-12-16-121 — 적격 누적 이력의 불필요한 배열 복사 제거

- 원인: 모든 봉이 market anchor 이하인 보통의 입력에서도 `filter().slice(-120)`로 최대 120개 봉 배열을 두 번 복사했다.
- 변경: anchor 이후 봉이 없으면 원본 이력을 그대로 사용하고, 정책 이력보다 긴 경우에만 마지막 120개를 복사한다. anchor 이후 행이 있으면 기존 filter/slice 경로를 유지한다.
- 측정 근거: Node v24.14.0, 4,820개 종목 × 120봉 전체 scan, 7회 교대 benchmark. 미래 봉 비율 0%/1%/10%에서 기준→변경 중앙값은 각각 179.33→149.10ms(16.86%), 179.50→148.30ms(17.38%), 178.05→144.29ms(18.96%) 단축. 각 비율별 전체 report SHA-256이 기준 구현과 일치했다. 합성 dataset이며 운영 개선률로 일반화하지 않는다.
- 재발 감지: `lib/accumulation-scan.test.ts`의 미래 placeholder 테스트는 anchor 이후 행이 결과 봉에서 제외됨을, 긴 이력 테스트는 정확히 최근 120봉만 반환함을 확인한다. benchmark 결과 parity/checksum으로 전체 응답 계약을 재검증했다.
- 보안·영향: 읽기 전용 이력 배열의 소유권만 재사용한다. DB, API, 시장·적격성 정책, 인증 및 secret 경계는 변경하지 않는다.
- 남은 위험과 다음 개선: 공개 운영 `/api/scan/us-accumulation?limit=10`, `/api/health`, `/health-check` GET이 각각 8초간 응답 body 0 bytes로 timeout되어 운영 종단 지연·health·적용 상태를 확인하지 못했다. 원인은 미확정이며, 응답성 및 보호 readiness 접근 복구 후 scan timing을 비교한다. 전체 `npm run deploy:verify`는 audit 0건, 2,126 tests passed/26 skipped, typecheck, docs/API/KIS/auth/cron audits, build, standalone HTTP 및 Chrome desktop/mobile smoke를 통과했다.

## CI-2026-12-16-120 — 누적 스캔 봉 유효성 검사 단일 순회

- 원인: 종목별 최근 최대 120봉을 OHLCV·날짜·정렬 검사 후 다시 순회해 불완전 봉 여부를 확인했다.
- 변경: 한 순회에서 봉 유효성과 불완전 여부를 함께 확인한다. 유효성 오류를 먼저 판정해 기존 `INVALID_CANDLES` 우선순위를 유지한다.
- 측정 근거: Node v24.14.0, DB 로드 형태를 모사한 4,820개 종목 × 120봉 전체 scan, 기준 HEAD와 9회 교대 측정. 기준 중앙값 191.95ms, 변경 157.73ms(17.83% 단축). 전체 반환 JSON SHA-256 `947a091ef1c4cfdcb71d67f8f0a1aa5d9990686faf7cca198e118d3ce9817c15` 일치. 합성 데이터이므로 운영 지연 개선률로 일반화하지 않는다.
- 재발 감지: `lib/accumulation-scan.test.ts`는 불완전 이력 탐지 및 같은 이력에 잘못된 봉이 있을 때 `INVALID_CANDLES` 우선 판정을 확인한다. 필요 시 기준 구현 대비 전체 report checksum benchmark로 재측정한다.
- 보안·영향: 평가 내부 순회만 변경했다. 데이터 접근, 공개 API, 인증/권한, 외부 연결 및 비밀정보 경계는 변경하지 않았다.
- 남은 위험과 다음 개선: 운영 universe의 실제 봉 분포와 종단 지연은 아직 미측정이다. 배포 전 readiness를 확인하고 배포 후 스캔 duration을 기존 관측 지표로 비교한다.

## CI-2026-12-16-119 — RSS 항목 변환 루프 후보 기각

- 조사: `parseMarketRss()` 항목 변환의 `flatMap()`을 직접 누적 배열로 바꿀 때 항목별 임시 배열 비용이 줄어드는지 전체 파싱 기준으로 비교했다.
- 측정 근거: Node v24.14.0, 9회 교대, 라운드당 12개 feed. 항목 50개는 기준 7.90ms→직접 누적 7.61ms(-3.6%)였으나, 항목 500개는 72.34ms→76.31ms(+5.5% 느림)으로 방향이 달랐다. fixture output은 같았다. 예비 임시 측정에서는 둘 다 약 4% 개선이 나왔지만 내구성 benchmark에서 재현되지 않았다.
- 결정: 입력 크기별 방향이 안정적으로 일치하지 않아 제품 코드를 변경하지 않았다. 조사용 스크립트는 제거했다.
- 다음: 실제 입력 비율과 반복 실행에서도 재현되는 충분한 절감이 확보될 때만 변환 구조를 변경한다. RSS pipeline 운영 종단시간은 아직 별도 관측이 필요하다.

## CI-2026-12-16-118 — RSS 요약 앞부분 문장만 추출

- 원인: 요약에는 최대 세 문장만 쓰는데 기존 처리는 긴 본문 전체를 split/map/filter해 모든 문장 배열을 만들었다.
- 변경: 기존 문장 경계 정규식으로 순차 탐색하고 필요한 첫 세 문장에 도달하면 중단한다. 요약 텍스트 정리, 문장 경계 및 결과 제한 정책은 유지한다.
- 측정 근거: Node v24.14.0, 문장 180개짜리 256개 요약문, 9회 교대 중앙값에서 split 기준과 상위 3문장 순회는 107.68ms→1.18ms(98.9% 단축)였다. 추가로 HTML `<p>` 180문장 전체 요약문 256개 × 6회 처리에서 구형 전체 요약 구현과 현재 전체 추출 함수 비교는 469.42ms→419.73ms(10.6% 단축)였다. 두 구간의 전체 출력 parity와 checksum이 일치했다. 긴 합성 본문 결과이며 일반 RSS 종단 지연으로 일반화하지 않는다.
- 재발 감지: `npm run benchmark:market-rss-summary`는 split 단계와 HTML 정리를 포함한 전체 extractor에서 legacy 기준선 대 현재 경로를 비교하고 parity/checksum을 검사한다. `market-rss-summary.test.ts`는 대소문자 경계, 개행, 따옴표, 빈 입력, 제한값을 확인한다.
- 보안·영향: 요약 정규화 내부 연산만 변경했다. 외부 연결, HTML sanitization 범위, API, DB, 인증, secret 및 로그 경계는 변경하지 않는다.
- 남은 위험과 다음 개선: publisher 실제 요약 길이 분포와 운영 RSS 종단시간은 미측정이다. live throughput은 배포/readiness 회복 뒤 확인한다.

## CI-2026-12-16-117 — 부정 키워드 단일 정규식 후보 기각

- 조사: 제목마다 고정 부정 키워드 13개를 각각 순회하는 경로를 사전 합성 정규식 + 매치 집합으로 바꾸는 후보를 기존 `scoreNewsTitle()`와 비교했다.
- 근거: Node v24.14.0, 합성 제목 40,960개/라운드, 7회 교대 중앙값에서 현 경로 90.72ms, 후보 89.44ms(1.4% 단축). 512개 fixture의 전체 반환 객체 parity와 checksum은 일치했다.
- 결정: 1.4% 차이는 측정 변동과 구분하기에 작고, 후보는 정규식 match를 다시 사전 순서로 복원할 코드도 요구하므로 반영하지 않았다. 임시 스크립트는 제거했다.
- 다음: 더 큰 차이가 여러 교대 실행에서 재현되고 실입력 분포에서도 유지되는 후보가 나오기 전에는 현 경로를 유지한다. 운영 종단 지연은 별도 측정 대상이다.

## CI-2026-12-16-116 — 뉴스 제목 유니코드 정규화 단일 치환

- 원인: 제목 정규화가 구두점·기호 치환 후 연속 공백 축약을 별도 정규식 순회로 처리했다.
- 변경: NFKC와 소문자 변환 뒤 구두점·기호·공백 연속 구간을 하나의 Unicode 정규식으로 단일 공백 치환한다. 기존 문자열 출력과 이후 점수·매칭 계약을 유지한다.
- 측정 근거: Node v24.14.0, punctuation/Unicode whitespace fixture 40,960개, 7회 교대 benchmark의 full-score paired 개선률 네 번은 4.3%, 1.4%, 5.5%, 4.3%, 중앙값 4.3%다. 정규화 전용 다섯 번 측정 중앙값은 55.87ms→52.96ms(-5.2%)다. paired 실행마다 normalized string와 전체 filter result parity 및 checksum이 일치했다. 초기 임시 스크립트의 17.3% 결과는 재현되지 않아 성과값으로 채택하지 않았다.
- 재발 감지: `npm run benchmark:news-title-normalizer`는 이전 두 단계 정규화와 현재 구현의 정규화 및 실제 점수화 시간을 보고하고 결과 동등성을 검사한다. `lib/news-title-filter.test.ts`의 Unicode punctuation/whitespace 사례와 filter 전체 회귀 테스트를 유지한다.
- 보안·영향: 입력 정규화만 변경하고 외부 호출·DB·API·인증 경계는 바꾸지 않는다.
- 남은 위험과 다음 개선: 운영 Node/실제 headline의 Unicode 분포와 radar 종단 지연은 아직 측정하지 않았다. 01:10Z protected status에서 KR refresh/worker lock held(age 4,329/4,292초)/run `RUNNING`, US lock held(age 9,483/9,480초)/run `FAILED/AUTOMATION_RUN_STALE`였다. 운영 lock-held 동안 OCI 반영을 보류하고 readiness 회복 뒤 live duration을 비교한다.

## CI-2026-12-16-114 — 뉴스 레이더 티커별 거래소 탐색 재사용

- 원인: 같은 ticker가 한 번의 breaking-news radar 안에서 여러 headline에 나타나면, 매 후보마다 NAS→NYS→AMS 순으로 시장을 재탐색했다. NYS/AMS 종목은 이미 검증한 거래소를 다시 찾기 전 NAS 실패 요청을 반복할 수 있었다.
- 변경: `detectNewsCandidates()` 호출 범위에서 ticker별로 성공 응답을 검증한 시장만 기억하고 다음 headline에서 해당 시장부터 조회한다. 성공 시장이 바뀌거나 우선 시장이 실패하면 기존 전체 시장 fallback을 계속 수행한다. 뉴스 확인, ticker 검증, 후보 payload는 유지한다.
- 측정 근거: `lib/kis-news-radar.test.ts`의 동일 NYS ticker 3개 headline fixture에서 detail market 시도가 기존 순서 기준 6회에서 4회로 감소(33.3%)했다. 세 후보 모두 동일 market=NYS, valid=true, rate=1이고 성공 3건이다. 이 fixture는 의도된 반복 ticker 조건이며 실운영 중복률·end-to-end 시간 감소를 나타내지 않는다.
- 재발 감지: 이 회귀 테스트는 시장별 호출 순서/횟수와 후보 결과를 함께 확인한다. 전체 `npm run deploy:verify` 후 live news-radar의 `priceDetailAttemptCount`와 `tickerCount`를 시장별로 비교해 실제 중복 효과를 확인한다.
- 보안·영향: 프로세스 전역·영속 캐시가 아닌 요청 범위의 메모리만 사용한다. ticker는 기존 검증을 통과한 값이며 외부 데이터, DB, 인증, API 응답 구조 변경은 없다.
- 남은 위험과 다음 개선: radar 한 번에 중복 ticker가 적으면 이득도 작다. 01:10Z KR refresh/worker lock은 held, run `492697`은 계속 `RUNNING`; US lock도 held이고 run `492627`은 `FAILED/AUTOMATION_RUN_STALE`다. holder age는 KR 약 4,329/4,292초, US 약 9,483/9,480초이며 US summary는 실패 코드만 제공한다. 5분·10줄 `stockman-cron.service` read-only journal 요청은 앞서 28초 timeout됐다. 실행 단계 원인은 미확정이며 readiness 조건 미충족으로 배포를 보류한다. 회복 뒤 `priceDetailAttemptCount / tickerCount` 및 전체 duration을 측정한다.

## CI-2026-12-16-112 — 뉴스 제목 키워드 정규화 캐시

- 원인: 각 제목 판정마다 변경되지 않는 양성·음성 사전 40개 키워드에 NFKC·소문자·구두점 정규화를 반복했다.
- 변경: 고정 사전은 모듈 초기화 때 정규화하고 긍정 카테고리별 정규식 matcher를 한 번 컴파일한다. 점수 계산은 단일 순회로 누적해 중간 filter/reduce/flatMap 배열 생성을 줄이며 점수·match order·반환 계약은 유지한다.
- 측정 근거: Node v24.14.0, 512개 fixture를 80회 반복(라운드당 40,960개 제목), 7회 교대 측정 중앙값은 legacy 385.68ms, cached includes 90.78ms, regex+배열 66.12ms, regex 단일 순회 61.21ms다. 최종 경로는 regex+배열 대비 7.4%, legacy 대비 84.1% 짧았다. 각 positive/negative keyword input의 전체 응답 deep equality와 checksum을 확인했다. 이 합성 benchmark 결과를 실운영 RSS 전체 지연 개선률로 일반화하지 않는다.
- 최신 기준 재측정: 단일 치환 normalizer 적용 후 같은 filter benchmark는 legacy 307.80ms, cached includes 80.10ms, regex+배열 56.15ms, regex 단일 순회 49.66ms였다. 새 경로는 현 benchmark reference 대비 83.9%, 직전 regex+배열 대비 11.6% 낮았다. 절대치는 Node/JIT/시스템 부하 영향을 받아 앞선 측정과 직접 시계열 비교하지 않는다.
- 재발 감지: `npm run benchmark:news-title-filter`는 legacy 동적 reference, cached includes, regex+배열, 현재 단일 순회 버전을 비교하고 결과 동등성 및 각 단계 중앙값을 보고한다. `news-title-filter.test.ts`는 전각 NFKC, 다중 긍정·부정 키워드, 점수와 match 순서를 고정한다.
- 보안·영향: 외부 입력 경로, 키워드/점수 정책, API, DB, 인증 경계는 변경하지 않았다. 사용자 가시 분류 결과 parity를 검증했다.
- 후속 후보 측정: 여섯 그룹별 regex 검사를 긍정 키워드 전체의 단일 global regex `matchAll`로 합친 합성 후보는 40,960개 제목·7회 교대 측정에서 96.10ms→115.56ms(20.2% 느림)였다. 출력 parity는 확인했으나 단일 regex 스캔과 group 복원 비용이 커져 반영하지 않았다.
- 남은 위험과 다음 개선: 실제 KIS news-radar 종단 지연·제목 분포는 운영 측정이 필요하다. 최신 코드 `npm run deploy:verify` 통과했으나 00:50Z KR/US refresh·worker locks가 모두 held이고 OCI Flyway snapshot preflight 이력이 있어 운영 적용은 보류했다. lock 해제와 snapshot preflight 후 배포 및 health를 검증한다.

## CI-2026-12-16-111 — OCI activation과 일봉 작업 충돌

- 원인: 배포 전 KR·US 일봉 lock이 1,800초 이상 유지됐고, 후속 activation도 활성 US OBV DB snapshot 때문에 preflight에서 거부됐다.
- 변경: 운영 수정은 하지 않았다. 오류 대응 문서에 실패 근거와 안전한 후속 절차를 기록했다.
- 재발 감지: activation lock 대기·timeout, snapshot preflight, rollback health 및 실제 운영 SHA를 교차 확인한다.
- 측정 갱신: 2026-12-15T23:47Z health 0.17~0.23초, KR/US 상태 API 0.34~0.61초로 회복했으나, 다음 재측정은 health·US 상태 각 6초 timeout, grouped bounded profile 22초 timeout, journal 조회 30초 timeout이었다. 지연 원인은 확정하지 않는다.
- 최신 측정: 2026-12-16T00:07Z KR refresh/worker locks 모두 held, session idle, backend age 491/454초, run RUNNING since 00:00:07Z. US refresh/worker locks 모두 held, session idle, backend age 5,646/5,644초, run RUNNING since 2026-12-15T22:50:15Z. health 200/status=ok 및 `/health-check` SHA e9ee87b2, endpoint latency 3.0~4.7초. 목표 SHA 476c8698은 미적용이다.
- 최신 재측정 2026-12-16T00:10Z: KR API 278ms, refresh/worker held, idle session age 603초, run RUNNING since 00:00:07Z. US API 666ms, refresh/worker held, idle session age 5,791초, run RUNNING since 2026-12-15T22:50:15Z.
- GitHub OCI run `49676978145` (security patch base `549760b6`)는 Activate release Flyway preflight에서 실패했다. Sanitized holder fields: PID 1774097, `stockman-sec-event-materializer`, state active, transaction age 106 seconds, loopback client. Read-only candidate SELECT의 SQL문 원문은 수집하지 않았다. 이는 snapshot blocker가 US OBV holder에만 국한되지 않음을 보인다.
- 남은 위험: 두 시장 idle lock session과 materializer active snapshot의 종료 원인은 미확정이다. 조회 인덱스가 있어도 후보 SELECT가 오래된 snapshot을 106초 유지한 관측이 있어, 해제된 뒤 query plan/query age와 bounded service journal을 교차 조사해야 한다. 사전 승인된 recovery 조건 없이 세션을 종료하지 않고, 재시도 전 lock 및 Flyway snapshot preflight 통과를 확인한다.

### CI-2026-12-08-002 — 미국 일봉 전수 갱신 처리시간 단축

- 발견일: 2026-12-08
- 영역/API: `lib/us-daily-price-cache-warm.ts`, `lib/us-daily-price-cache.ts`, `/api/debug/us-daily-cache-status`
- 문제와 사용자 영향: 미국 전수 일봉 캐시 갱신이 약 4,820종목에서 42분 38초 걸려 시간당 cron 주기와 운영 window에 여유가 부족하다.
- 근본 원인 및 관측 한계: 성능 병목의 근본 원인은 아직 미확정이다. 다만 run `477260`은 `/api/public/daily-cache/us/refresh` 경로에서 시작됐고, 해당 경로의 `withAutomationRun` 호출이 worker `onProgress`를 연결하지 않아 실행 이력에 `progress.stage=starting`만 남았다. `stockman.service`와 `stockman-cron.service` journal API는 logs-only/DB 조회 생략 및 단일 unit·1행 요청도 timeout됐으며 운영 셸 접근이 없어 당시 stage 로그를 복구하지 못했다. 기본 worker 6 배포 후 실행은 2시간 뒤 `AUTOMATION_RUN_STALE`로 종료됐고, 마지막 시장별 candle fetch는 01:08Z였다. 따라서 worker 동시성이 정체 원인이라고 단정할 수 없다.
- 우선순위와 이유: 높음. 긴 실행은 다음 예약·배포 activation과 겹칠 수 있고, 처리 지연이 누락 복구 시간을 늘린다.
- 측정 근거: 2026-12-07 운영 run 4,820/4,820 성공, 실패 0, 응답 봉 저장 처리 481,423, 신규/변경 9,945, duration 42분 38초. 기준선 concurrency는 4이며 per-instrument latency 미계측.
- 목표 및 수용 기준: 같은 규모 전체 일봉 갱신에서 실패 0과 NAS/NYS/AMS 최신일 coverage 각 100%를 유지하며 30분 이내 완료(최소 29.6% 개선). 종목 수·변경 행 수·timeframe이 다른 실행은 동등 비교에서 제외한다.
- 수정 범위: 미계측 상태에서 적용했던 기본 worker 6은 검증 run stale로 baseline 4로 원복한다. 상한 8 및 KIS 공통 throttle은 보존한다. retry row 조회는 O(1) Map으로 유지하고 run summary에 fetch/save p50·p95 duration을 기록해 다음 실행에서 병목을 분리한다. `saveUsDailyCandles()`는 `ON CONFLICT DO UPDATE ... WHERE`가 변경 없는 충돌 행을 잠그고 RETURNING에서 제외하는 PostgreSQL 보장을 이용해 그 행들을 다시 찾는 종목별 SELECT를 제거한다. 공식 동작 설명: [PostgreSQL 15 INSERT](https://www.postgresql.org/docs/15/sql-insert.html). status API는 기존 무인증 UUID 경로에서 제한된 duration/p50/p95/카운터와 거래소 집계 coverage만 공개하도록 보완한다.
- 재발 자동 감지 방법: worker concurrency·run duration·fetch/save p50/p95·success/failure·실제 변경 row·거래소별 latest-date coverage를 다음 전수 실행에서 비교한다. 동일 범위 기준 30분 초과 또는 실패/coverage 저하는 목표 미달로 보고한다.
- 배포 후 비교할 지표: 전수 run wall duration, 종목 수, timeframe, 신규/변경 rows, fetch/save p50·p95, rate-limit/retry, DB pool 대기, 시장별 latest-date coverage.
- 상태: OBSERVING
- 개선 반영: US 일봉 worker가 planning/fetch-save/followups/coverage stage와 종목 progress를 내고, 두 public 수동 refresh 경로가 이를 automation history로 전달하도록 보완한다. stage 전환은 heartbeat 30초 rate limit과 무관하게 기록한다.
- 후속 개선: US cache upsert의 unchanged-date verification round trip 제거 및 public status의 안전한 performance/coverage serializer를 구현·검증했다. Legacy `/api/public/daily-cache/us/refresh`는 아직 UUID/statusUrl을 반환하지 않아 동일 status API의 추적을 제공하도록 개선한다. 이 변경만으로 벽시계 개선률을 주장하지 않으며 다음 동일 범위 forced D run으로 측정한다.
- 남은 위험: run `477260`은 2시간 후 stale로 종료됐고 latency p50/p95와 실패 summary는 확보되지 않았다. 원인 분석이 가능한 progress 계측을 배포하기 전 새 수동 전수 실행이나 concurrency 상향은 보류한다. 30분 목표 달성 전에는 목표 미달로 유지한다.
- 2026-12-11 재측정: 운영 run `480185`는 4,820종목 D-only, concurrency 4, 실패 0, 481,573봉 저장 처리·7,282행 실제 변경, 27분 53초(1,673.3초)로 완료했다. 2026-12-07의 동등 규모 42분 38초 기준선보다 34.6% 짧아 30분 목표를 충족했다. planning 293.280초 중 underfilled lookup이 287.175초로 잔여 지배 병목이다. fetch p50/p95 840/1,077ms, DB write p50/p95 91/1,017ms이며 이 값들은 종목별 구간값이고 누적 fetch/write는 병렬 시간 합계다. AMS/NAS/NYS 최신일 coverage 100%, 실패 0, health 200, lock 해제를 확인했다. 이 결과는 1회 재측정이므로 지속성은 후속 동등 run에서 관찰한다.
- 상태 업데이트: 30분 수용 기준은 한 번 달성했다. 성과 판정 IMPROVED (반복 관찰 중)로 변경하며, underfilled lookup 계획·인덱스와 처리시간 재현성은 계속 확인한다.

## 개선 루프

### 미국 일봉 fetch/save bounded pipeline 관찰

- 발견: US warm worker의 각 제한된 worker가 KIS fetch 뒤 해당 ticker의 DB save를 기다린 다음 다음 fetch를 시작해 두 단계의 latency가 겹치지 않았다.
- 변경: 제한된 producer/consumer pipeline으로 시세 fetch와 candle 저장을 overlap한다. 각 stage의 동시성은 기존 timeframe concurrency 이하, queue capacity는 동일 concurrency 이하로 제한한다. default 4에서 fetch 최대 4, DB save 최대 4, queued results 최대 4다. retry/status/progress 및 저장 semantics는 유지한다.
- 자동 검증: `lib/bounded-producer-consumer.test.ts`가 producer/consumer concurrency, queue cap, 모든 result drain 및 producer의 null skip을 확인한다. 전체 API 표면과 DB schema에는 변경이 없다.
- 성과 상태: PR #8 merge `7737743b5e9535e34980478777cd9f12dd074d63`, Deploy OCI #1854 적용 후 run `489660`에서 4,820/4,820 success, failure 0, 481,661 candles, 10,948 changed rows, 1,649.686초(27:29.7), concurrency 4를 기록했다. planning 12.184초, fetch p50/p95 975/2,208ms, DB write p50/p95 575/3,611ms, followups 9.702초; AMS/NAS/NYS 최신일 `20261214` coverage 100%, gap 0, locks 해제, `/api/health=ok`였다. 30분/무실패/coverage 기준은 한 번 충족했다. run `489098`과 universe·처리봉은 같지만 changed rows와 planning path가 달라 통제 A/B가 아니며 pipeline 인과효과로 일반화하지 않는다. 같은 규모 반복 run으로 재현성을 확인한다.
- 남은 위험: 30분 기준은 1회 충족했으며 pipeline 단독 인과효과는 분리되지 않았다. DB write p95 3,611ms와 KIS rate limit/retry, DB pool timeout을 다음 동등 규모 실행에서 확인한다.

```text
운영 지표 수집 → 이상·반복 패턴 탐지 → 개선 과제 등록 → 영향·우선순위 평가
→ 설계 변경 → 구현·회귀 테스트 → 배포 게이트 → 운영 결과 비교 → 과제 갱신
```

## 기능별 최소 관찰 지표

| 영역 | 필수 지표 | 개선 신호 |
|---|---|---|
| API | 요청 수, 성공률, p50/p95 응답시간, 비JSON·5xx 비율 | 오류율·p95 증가, 동일 오류 반복 |
| 외부 API | 호출량, rate limit, 재시도, 빈 응답, 최신 수집시각 | 제한 초과, 빈 응답 증가, 데이터 지연 |
| DB | 쿼리시간, timeout, 연결 오류, migration 상태 | p95 증가, 반복 timeout, 버전 불일치 |
| UI | 핵심 동작 성공률, 클라이언트 오류, 모바일 overflow | 클릭 실패, 콘솔 오류, 화면 잘림 |
| 배포 | 검증 실패 단계, 배포 성공률, smoke test 결과 | 같은 단계의 반복 실패 |

## 개선 과제 템플릿

```text
ID:
발견일:
영역/API:
문제와 사용자 영향:
측정 근거:
근본 원인 가설:
우선순위와 이유:
수용 기준:
수정할 코드·문서·테스트:
재발 자동 감지 방법:
배포 후 비교할 지표:
상태: BACKLOG | DESIGNED | IMPLEMENTED | VERIFIED | OBSERVING | IMPROVING
남은 위험:
```

## 운영 회고 규칙

- 배포마다 실패 단계, 실제 응답, 핵심 지표를 기록한다.
- 같은 오류가 두 번 발생하면 회고 대상, 세 번째 발생 전 자동 게이트 또는 회귀 테스트를 추가한다.
- 개선 과제는 수치 또는 재현 절차 없이 완료 처리하지 않는다.
- 배포 후 예상치와 실제치를 비교하고, 차이가 있으면 과제의 가설과 문서를 갱신한다.
- 오래된 문서는 현재 코드·API·DB 상태와 대조해 폐기·통합·갱신한다.

## 현재 백로그

### CI-2026-12-07-001 — 미국 일봉 schema failure의 누락 relation 진단

- 발견일: 2026-12-07
- 영역/API: US 일봉 캐시 planning query와 인증된 `GET /api/debug/daily-cache-status?market=US`
- 문제와 사용자 영향: 일봉 갱신이 일시적으로 schema SQL 오류로 실패하여 캐시 최신성이 멈출 수 있었다. 이어서 stale-run 기록이 남아 실패 원인을 schema 오류와 혼동할 수 있었다.
- 근본 원인: stored scope query가 alias 없는 `us_common_stock_universe` 조회에 `u`-qualified eligibility predicate를 사용했다. 진단 API는 원문을 노출하지 않으면서 오류 코드 및 허용된 SQLSTATE/table reference를 요약한다. 과거의 SCHEMA_TABLE_MISSING/stale 기록은 수정 전 이력이다.
- 수용 기준: 잘못된 alias predicate 회귀 테스트 통과, 전수 D-only refresh 성공, 운영 schema·stale 오류와 거래소별 최신일 coverage 확인.
- 수정할 코드·문서·테스트: `85282973`에 query alias fix와 회귀 테스트 반영. 이후 진단 보강 및 운영 run 이력은 하단 작업 로그에서 유지한다.
- 재발 자동 감지 방법: eligibility query unit/integration tests와 운영 refresh `failureCount`, schema diagnostics, stale status 및 exchange coverage를 함께 확인한다.
- 배포 후 비교할 지표: run duration/terminal status, SQLSTATE/error code, eligible/latest-date coverage, failed/stale run count.
- 상태: VERIFIED
- 남은 위험: stale 진단은 automation run 만료/복구 경로에 따라 일정 시간 성공 run 이후에도 과거 stale event를 포함할 수 있다. 최근 terminal run과 현재 coverage/lock을 함께 보고 현재 장애 여부를 판정한다.

- 상태: VERIFIED
- 완료 근거: run `475138`의 `missingTableReference=u`를 확인한 뒤 원인은 migration 부족이 아니라 alias 없이 실행한 eligibility query의 잘못된 `u` qualifier로 좁혀졌다. commit `85282973`의 alias fix 이후 run `475203`(2026-12-07)과 `480185`(2026-12-11)가 모두 D-only 4,820/4,820 성공, 실패 0으로 종료했다. 최신 run에서는 AMS/NAS/NYS 모두 `20261210` 100% coverage였고 refresh/worker lock이 해제됐다.
- 회고 정리: 아래의 과거 진단 API/SQLSTATE 보강 내용은 이 root-cause 과제의 이력이다. 현재 배포 진단은 최근 오류 필드도 요약하므로 이를 별도 미해결 백로그로 추적하지 않는다.

- 후속 관찰(2026-12-07): 첫 보강 API 배포 후 수동 run `475138`도 9.36초 만에 `FAILED`/SQLSTATE `42P01`로 끝났다. API는 오류 원문을 숨기며 `relationIdentified=false`였다. 42P01은 PostgreSQL의 `missing FROM-clause entry for table` 참조 오류에도 사용되므로, 이를 relation 부재와 분리하는 `schemaErrorKind` 및 안전한 `missingTableReference` 필드를 추가한다. 해당 run은 새 필드를 포함하지 않아 재배포 후 재조회가 필요하다.
- 수용 기준 추가: 실제 운영 run의 `schemaErrorKind`와 (해당 시) 안전한 table reference를 확인하고, 올바른 migration 또는 SQL 참조 수정 후 D-only refresh success 및 세 거래소 coverage가 최신 source 거래일에 도달해야 한다.
- 근본 원인 확인: run `475138`의 table reference는 `u`였다. `loadStoredUsInstrumentScopes()`가 `us_common_stock_universe`를 alias 없이 Drizzle 조회하면서 기본 `buildStoredUsEligibilityPredicate()`는 존재하지 않는 `u` alias를 사용했다. DB schema/migration 누락이 아니라 SQL alias scope 오류다. 조회 predicate를 무자격 컬럼으로 만들고 회귀 테스트를 추가한다.
- 상태 업데이트: 진단 API가 `schemaErrorKind=MISSING_FROM_CLAUSE_ENTRY`, `missingTableReference=u`를 반환해 원인을 특정했다. code fix와 미국 D-only 운영 재실행/전수 coverage 확인은 진행 중이다.
- 완료 결과(2026-12-07): alias fix commit `85282973` 배포 후 run `475203` SUCCESS(2,383.9초), 4,820/4,820 성공·0 실패·481,370봉 저장. AMS/NAS/NYS 전수 latest-date coverage가 모두 `20261204`(223/223, 2,926/2,926, 1,671/1,671)이며 refresh/worker lock 해제. 별도 migration은 필요하지 않았다.

- 발견일: 2026-12-07
- 영역/API: `GET /api/debug/daily-cache-status?market=US`, `automation_runs.error_message`
- 문제와 사용자 영향: 미국 일봉 run `474521`은 `SCHEMA_TABLE_MISSING`으로 실패했지만 기존 상태 API에는 오류 코드만 있어 운영 migration에서 누락된 relation을 특정할 수 없었다. NAS/NYS/AMS 캐시는 2026-12-02에 머물러 있었다.
- 근본 원인: run 완료 시 `automation_runs.error_message`에 오류 메시지가 보존되지만 진단 API는 `summary.diagnostics`의 안전 필드만 선택하고 저장된 error message를 원인 판별에 사용하지 않았다. journal API도 운영에서 응답하지 않았다.
- 우선순위와 이유: 높음. relation을 모른 채 migration을 적용하거나 refresh를 반복하면 안 되며, 일봉 최신성 회복이 차단되어 있다.
- 수용 기준: 인증된 read-only status GET이 schema failure에 대해서만 SQLSTATE와 문법 검증된 누락 relation을 보여 주고 오류 원문·SQL·자격증명을 노출하지 않는다. 배포 후 run `474521`을 재조회해 relation을 식별하고 Flyway 이력과 대조한 다음 D-only refresh를 재실행해 terminal success 및 NAS/NYS/AMS 전수 coverage를 확인한다.
- 수정할 코드·문서·테스트: `app/api/debug/daily-cache-status/route.ts`가 US/KR 모듈의 최근 automation error_message를 내부에서 읽고 schema 진단 serializer가 안전한 SQLSTATE/relation만 내보내도록 개선한다. `route.test.ts`의 정상·악성 입력 비노출 회귀와 운영 진단 문서를 갱신한다.
- 재발 자동 감지 방법: route test에서 표준 `relation "name" does not exist` 추출과 악성 identifier/error message 차단을 검증한다. 운영 refresh 점검은 run terminal/status·SQLSTATE·missingRelation·migration 이력·전수 최신일 coverage를 함께 대조한다.
- 배포 후 비교할 지표: `missingRelation`, SQLSTATE, run terminal/duration, migration floor, 거래소별 eligible/latest-date coverage, saved/failure count.
- 상태: VERIFIED (alias 오류의 수정 후 성공 run 및 최신 운영 진단 확인)
- 남은 위험: 운영 과거 기록에는 수정 전 SCHEMA_TABLE_MISSING 및 stale 실패가 남아 있다. 이는 현재 장애를 뜻하지 않는다. 새 실패는 최신 run의 schemaErrorKind/missingTableReference, SQLSTATE 및 coverage로 판정한다. 원문 오류 노출이나 관계명 추정은 하지 않는다.

### CI-2026-12-06-002 — 단타 결과 limit 스캔의 DB/KIS 준비 비용 축소

- 발견일: 2026-12-06
- 영역/API: `GET /api/scan/daytrade?market=KR|US&limit=1..100`
- 문제와 사용자 영향: limit=100 운영 스캔은 약 299초가 걸려 호출 완료가 지연된다. 단일 운영 응답에서는 4,300/4,820 후보를 검사해 100개 결과를 찾았고, 결과 자체의 일봉 RVOL≥2와 최신 완성 60분 EMA10 조건은 100/100 확인했지만 전체 `PARTIAL`은 데이터 불충분 5건을 포함했다.
- 근본 원인: 최초 코드에서는 각 후보 100개 묶음마다 동일 일봉 이력을 반복 조회하고 미국 후보별 KIS 설정·토큰 준비를 반복했다. 후속 운영 계측에서는 단일 bulk query가 전체 후보의 일봉 21봉을 source table에서 전달해 170초를 썼다. 빠른 종목별 최근 일봉 cache helper가 정규 일봉 저장 트랜잭션에서 한 번도 호출되지 않았고, V184 cache는 20봉뿐이라 RVOL에 필요한 21 완료봉(장중 미완성 당일봉 제외)을 담지 못했다. V187 이후에는 22봉 bounded cache로 바꿨지만 후보 전체(약 4,800종목)의 일봉 이력을 앱으로 가져와 RVOL 탈락 후보 자료를 버렸고, `(market,code)` 쌍을 수천 개 SQL bind placeholder로 펼쳤다.
- 우선순위와 이유: 높음. 필터 결과를 유지하되 30/100 limit 조회 지연 및 DB 왕복을 줄인다.
- 수용 기준: scalp 후보 정렬은 같은 의미를 유지한다. 두 text[] bind를 `unnest`해 candidate pairs를 복원하고, 완료·유효 일봉 21개에서 RVOL을 SQL로 산출한다. SQL/JS 부동소수 차이로 경계 후보가 누락되지 않도록 상세 21봉 query에는 RVOL `2 - 1e-9` 이상 후보를 넣고, 기존 JS evaluator가 최종 RVOL≥2를 판정한다. 최신 시장 날짜 조건도 유지하며, 필터/정렬/검색/limit/fail-closed/결과순서를 보존한다. bounded daily cache 22봉, 동일 트랜잭션 갱신, export summary 20봉 및 미국 KIS batch 준비/공유 throttle 정책을 유지한다. 운영에서 속도와 100개 전체 필터 parity를 재확인한다.
- 수정할 코드·문서·테스트: `lib/multi-timeframe-recommendations.ts`, `lib/recent-daily-candle-cache.ts`, KR/US daily persistence, `db/migration/V187__extend_recent_daily_candles_for_rvol.sql`, 해당 테스트, `docs/DAYTRADE_DETECTION_DESIGN.md`, 공개 매뉴얼 및 `DEVELOPMENT_LOG.md`.
- 재발 자동 감지 방법: focused/full tests가 bulk query 호출 1회, KIS 배치 공통 설정·토큰 1회, 개별/공유 실패 fail-closed와 limit 결과를 고정한다. 운영 scan response의 `dailyCandlesQueryDurationMs`, `sixtyMinuteCandidateFetchCount`, `sixtyMinuteFetchDurationMs`, `responseMeta.durationMs`와 0-filter-mismatch를 매 배포 관찰에 기록한다.
- 배포 후 비교할 지표: 같은 시장·limit의 end-to-end duration, daily DB query count/duration, KIS request candidate count/failure/rate-limit, 검사·일봉통과·60분 부족·qualified counts, 결과 필터 불일치, health/배포 SHA.
- 운영 관측: 최초 개선 SHA `8fe6b964c5d141b8fcfe87820e416389aa2586e4`, Deploy OCI #1782 성공, health HTTP 200/status=ok. 해당 SHA의 cache 만료 뒤 limit=100 신규 스캔은 248.5초, 4,300/4,820 후보 검사, 결과 100, 필터 불일치 0, 데이터 불충분 5, KIS 오류 0이었다. 일봉 bulk query 170.0초/1회, 후보선정 5.4초, 60분 fetch 68.5초/263종목. 별도 limit=99는 238.3초, 4,158 후보, 결과 99, mismatch 0이었다.
- V187 운영 관측: SHA `a8a07210f013fa2c663e3351dccfa331af303502`, Deploy OCI #1785 성공, health HTTP 200/status=ok, `health-check` 전체 SHA 일치. limit=100 scan은 `DB_DAILY_CACHE+KIS_LIVE_60M` 경로에서 202.1초, 4,300/4,820 후보 검사, 결과 100, RVOL/최신 완료 60분 EMA10 필터 불일치 0, 데이터 불충분 5, KIS 오류 0이었다. 일봉 bulk query 132.5초, 후보선정 18.9초, 60분 fetch 42.8초/263종목.
- 같은 V187 SHA 추가 limit=100 scan은 153.3초, 후보 4,300, 결과 100, 동일 필터 카운트·불일치 0, 데이터 부족 5, KIS 오류 0이었다. 일봉 query 70.7초, 후보 선정 8.1초, 60분 fetch 67.1초/263종목. 같은 버전에서 202.1초와 153.3초로 차이가 커 단일 실행 차이를 코드 개선률로 주장하지 않는다.
- 개선 반영 중: 약 4,800종목 pair를 개별 SQL placeholder로 만들던 것을 두 배열 bind로 줄이고, DB에서 RVOL을 계산해 상세 daily candle bulk query를 `RVOL >= 2 - 1e-9`·최신일 후보로 제한한다. JS evaluator에서 RVOL≥2 최종 판정은 유지한다. 경계 차이 후보를 상세 조회로 넘기는 집중 회귀 테스트는 통과했으며 운영 배포/성능/필터 parity 검증 전이다.
- RVOL 사전 필터 배포 관측: SHA `b006f2640f97b3b845d27b0b408c45870cf83e6d`, Deploy OCI #1787 성공, `/api/health` HTTP 200/status=ok 및 `/health-check` 전체 SHA 일치. 새 limit=100 운영 스캔은 57.209초, 4,300/4,820 후보 검사 후 결과 100개를 반환했다. 전체 `PARTIAL`, 데이터 불충분 5, KIS 오류 0, 60분 조회 후보 263. 결과 100/100에서 RVOL≥2 및 최신 완료 60분 close≥EMA10/EMA(10) 메타데이터 일치, mismatch 0이었다. 후보선정 5.493초, 상세 일봉 조회 0.443초, 60분 fetch 49.650초였다.
- 직전 동일 V187 코드 한 건(153.281초, 일봉 query 70.693초, 60분 fetch 67.058초)과 견주면 이번 실행은 총 62.7% 짧고 일봉 query는 99.4% 짧다. 두 실행뿐이고 동시 부하·시장·DB/KIS latency를 통제하지 않아 임시 관측치로만 취급한다. 새 실행에서도 주 병목은 60분 KIS fetch였고, 반복 표본과 p95 확인이 남았다.
- 후속 개선 구현 중: 이미 limit에 필요한 결과 수를 확보해도 현재 일봉 후보 묶음의 나머지 60분봉 KIS 호출을 전부 완료한 뒤에만 멈췄다. 점수 내림차순 후보를 최대 10건씩 요청하고 limit 도달 즉시 중단하도록 바꿨으며, 필터·점수 순서·fail-closed는 유지한다. limit=1의 첫 후보 통과/실패 후 다음 후보 진행 회귀 테스트와 전체 납품 게이트, 배포 후 호출 수·시간 측정이 필요하다.
- 상태: OBSERVING (RVOL 후보 사전 필터 배포 및 첫 limit=100 parity/계측 확인; 반복 운영 관측 중)
- 남은 위험: 현재 새 구현 운영 표본은 1회라 지속 성능 향상을 확정할 수 없다. 로컬 PostgreSQL/Docker 미실행으로 실제 실행계획은 미검증이다. 결과 상한 도달로 미검사 후보가 남으며, `PARTIAL`의 데이터 불충분 5건은 fail-closed로 계속 보고된다. 다음 측정에서 동일 시장·limit 반복값, KIS 오류/지연, query duration 및 결과 필터 불일치를 함께 관찰한다.

### CI-2026-12-07-002 — 결과 limit 달성 후 KIS 60분봉 요청 중단

- 발견일: 2026-12-07
- 영역/API: `GET /api/scan/daytrade?market=KR|US&limit=1..100`
- 문제와 사용자 영향: KIS 60분봉 응답을 후보 묶음 단위로 전부 기다린 후에 결과 상한을 확인한다. 묶음 일부로 limit을 달성 가능한 경우에도 남은 read-only API 요청이 전체 지연과 KIS 호출량을 늘릴 수 있다.
- 근본 원인: score 내림차순으로 정렬된 일봉 후보를 KIS batch 전체에 제출한 뒤 batch 응답을 모두 평가했으며, resultLimit 조건은 batch 처리 후에만 검사했다.
- 우선순위와 이유: 높음. 외부 API round trip은 기존 단일 limit100 관측에서 지배적 지연(49.65초)이었고, 불필요 호출을 제거하면 결과 상한에 빨리 도달하는 실행에서 응답과 KIS 부하를 함께 줄일 수 있다.
- 수용 기준: score 내림차순은 보존한다. KIS 60분봉은 최대 10건씩 가져오고 결과 limit을 채우는 첫 조건 통과 시 남은 요청·후속 후보를 건너뛴다. 통과 조건 `daily RVOL >= 2`와 `latest completed 60m close >= EMA(10)`, fail-closed 동작, 결과 limit, 반환 점수 순서를 유지한다. 결과·요청 계측 parity를 운영에서 확인한다.
- 수정할 코드·문서·테스트: `lib/multi-timeframe-recommendations.ts`, 관련 테스트, `docs/DAYTRADE_DETECTION_DESIGN.md`, 공개 매뉴얼, `DEVELOPMENT_LOG.md`.
- 재발 자동 감지 방법: limit=1 첫 score 후보가 통과하면 KIS GET 한 건만 발생하고, 그 후보가 EMA10 실패 또는 API 실패일 때 다음 후보를 계속 평가함을 회귀 검증한다. 운영 `sixtyMinuteCandidateFetchCount`, `sixtyMinuteFetchDurationMs`, 전체 duration 및 반환 결과 조건 mismatch를 확인한다.
- 배포 후 비교할 지표: 같은 market·limit의 qualified 수와 전체 소요시간, KIS 60분 후보 요청 수·실패·지연, 반환 후보 조건·점수순서, health 및 운영 SHA.
- 운영 관측(2026-12-07, US limit=100): OCI run #1795/#1796 성공 및 SHA 적용 후 4,820 후보 전수검사, 238건 KIS fetch, 99개 결과, 두 filter mismatch 0. `resultLimitReached=false`라 조기 중단 효과를 이 실행에서 측정하지 못했다. 총 295.011초(일봉 상세 query 18.282초, 후보 selection SQL 32.304초, KIS fetch 집계 211.929초), `PARTIAL`(60분봉 부족 7, stale 6, KIS 실패 0). 스캔 중 두 번째 activation/cache warm이 겹쳤다.
- 운영 health 후속: activation Nginx probe는 `canonical_https_health_request_failed` 경고를 남겼다. 이후 `/api/health` 200/583ms와 `/health-check` SHA를 일시 확인했으나, 스캔 뒤 health 및 단일 종목 DB GET이 30~60초 후 504를 반환했다. 배포 window·DB 부하와 스캔 영향을 분리하지 못해 운영 health 원인은 미확정이며 OCI journal 접근이 필요하다.
- 운영 관측(2026-12-07, US limit=30, run #1797 배포 완료 후): HTTP 202 이후 19.472초에 30개 결과 완료. 4,820 유니버스 중 690 후보까지 검사, analyzed 75, `resultLimitReached=true`, `allCandidatesScanned=false`. 74건 KIS fetch/11.526초, daily query 1.015초, candidate selection 4.876초, RVOL 미달 615, KIS 오류·60분 stale·부족 0. 반환 30/30 모두 일봉 RVOL≥2 및 최신 완료 60분 close≥EMA10, 점수 역전/mismatch 0. 실행 중 배포 겹침은 없었다. 단일 MSFT DB GET 및 후속 health는 HTTP 200, health 412ms.
- 상태: OBSERVING (결과 상한 조기 중단·limit=30 필터 parity 운영 확인; 동일 조건 기준선 대비 개선률 미확정)
- 남은 위험: limit 도달 이후 생략한 종목의 API 실패/데이터 부족은 카운트하지 않는다. limit=100 표본은 상한 미도달 및 배포/cache warm 중첩으로 비교 기준으로 쓰지 않는다. limit=30 반복 측정으로 요청 수·전체 시간 변동 범위를 확인하고, 필요하면 안정된 이전 동일 조건 계측과 비교해 성과를 갱신한다.
### CI-2026-12-04-013 — 판단 연구의 표본 밖 검증 (2026-12-09 폐기)

- 발견일: 2026-12-04
- 영역/API: 역사적 판단 연구와 `scripts/walkforward-daytrade.mjs` (관련 UI/API는 2026-12-09 제거)
- 문제와 사용자 영향: 현재 판단 MVP의 ATR 손절/2R 목표와 일봉·60분 조건은 수익성이 입증되지 않은 연구 시작값이다. 사용자가 목표로 한 승률 51% 이상을 현재 결과로 주장할 수 없다.
- 측정 근거: 운영 공개 일봉 2,033종목·259,650봉·2026-12-03 기준, 8,960 configs에서 훈련 양의 기대값 후보 899개, 상위 10개 선정 후 validation 승격 가능 후보 0개. 최종 holdout은 열지 않았다.
- 근본 원인 가설: 현재 사전 정의한 14개 일봉 profile과 위험 파라미터 후보가 최근 별도 validation 국면에서 비용 후 양의 기대값을 재현하지 못한다. 동시 보유·자본배분과 포트폴리오 drawdown도 runner 범위 밖이다.
- 우선순위와 이유: 높음. 검증 전 타점을 매수/매도 추천처럼 보이면 판단 기능의 신뢰를 해친다.
- 수용 기준: 전략 선택은 train/validation에만 한정하고 untouched final holdout을 보존한다. minimum 100 final outcomes, 비용 후 기대값 양수, 승률 Wilson 95% 하한 >51%, 1.5× 비용에서도 양의 기대값을 모두 통과한 경우만 후보 승격한다. 주문 경로는 계속 없어야 한다.
- 과거 수정 범위: read-only decision/API, fill simulator, feature profiles, public daily loader, walk-forward runner/tests 및 research design. 2026-12-09 UI/API와 해당 설계 문서를 폐기했다.
- 재발 자동 감지 방법: 별도 실행에서 dataset SHA/as-of/split/config/validation 후보 수/final holdout 결과를 기록하고 모든 승격 predicate를 테스트한다. 최종 holdout을 본 뒤 파라미터 변경이 발생하면 해당 holdout을 폐기한다.
- 배포 후 비교할 지표: 해당 UI/API는 폐기되어 운영 지표 비교 대상이 아니다. walk-forward research 도구의 데이터 최신성 및 split·비용 조건은 독립 유지한다.
- 상태: RETIRED (2026-12-09 UI/API 및 관련 테스트 코드 제거)
- 남은 위험: 최신 운영 데이터 1일 freshness는 확인했으나 표본 밖 승격 증거는 없다. 독립 신호 성과는 실제 포트폴리오 성과와 다르며 생존편향·체결 미끄러짐·장중 표본 부족이 남는다.

개선 과제는 작업 시 이 문서의 템플릿으로 등록하고, 완료 시에도 `OBSERVING` 상태로 남겨 운영 결과를 확인한다. 백로그가 비어 있는 것은 개선할 문제가 없다는 뜻이 아니라 다음 관찰 주기를 기다리는 상태다.

검증 파이프라인의 단계별 병목은 `npm run measure:verify`로 측정한다. 결과 JSON의 `stages[].durationMs`를 이전 실행과 비교해 성능 개선 근거로 사용한다.

연속 비교가 필요하면 `npm run measure:verify -- --out reports/verify-latest.json`처럼 결과 파일을 지정한다. 결과에는 Node 버전·OS·아키텍처·CPU 코어 수와 측정 시점·Git HEAD·작업 트리 변경 여부만 기록하며, 민감정보·명령 인자·환경변수·파일 내용은 기록하지 않는다. 비교 시 Git HEAD가 다르면 `CODE_MISMATCH`와 낮은 신뢰도로 표시한다.

기준 결과와 비교하려면 `npm run compare:verify -- reports/verify-baseline.json reports/verify-latest.json 0.2`를 사용한다. 기본 권장 임계치는 20%이며, 초과한 단계는 `REGRESSED`로 판정하고 명령을 실패시킨다.

비교 결과는 실행 환경이 다르면 `ENVIRONMENT_MISMATCH`와 `confidence: LOW`, 재측정 권고를 별도로 표시한다. 환경 차이는 성능 회귀와 분리해 판단하며, 원인 확인 없이 회귀로 확정하지 않는다.

기준 결과의 단계가 현재 결과에서 사라지면 `missingStages`로 표시하고 비교 명령을 실패시킨다. 새 단계는 `newStages`로 표시하고 `scopeStatus: REVIEW_REQUIRED`로 판정해 기준값 승인 전 비교 명령을 실패시킨다. 단계 범위가 동일할 때만 `scopeStatus: APPROVED`가 된다.

승인된 검증 단계는 `config/verify-scope.json`에서 관리한다. manifest에 없는 현재 단계는 `unapprovedStages`로 표시하고 비교를 실패시킨다.

manifest에는 변경 사유(`changeReason`), 승인 주체(`approvedBy`), 승인일(`approvedAt`)을 함께 기록한다. 세 메타데이터가 유효하지 않으면 비교 자체를 시작하지 않는다.

manifest를 변경할 때는 `npm run audit:verify-scope`로 변경 diff에도 세 메타데이터가 포함됐는지 확인한다.

## 변경 이력 자동 게이트

### CI-2026-12-04-009 — 단타 스캔 결과 상한과 후보 탐색 범위 분리

- 발견일: 2026-12-04
- 영역/API: `GET /api/scan/daytrade?market=KR|US&limit=1..100`
- 문제와 사용자 영향: 운영 응답에서 US limit 1은 0종목, limit 30은 3종목, limit 100은 7종목이었다. RVOL≥2와 최신 60분 종가≥EMA(10) 후보가 있었는데도 limit이 작으면 거래량 상위 소수만 검사하고 통과 종목을 놓칠 수 있었다. 응답의 COMPLETED 상태는 이 범위 누락을 나타내지 않았다.
- 측정 근거: limit1 응답 `candidateScopeCount=1, analyzedCount=0, qualifiedCount=0, status=COMPLETED`; limit30 `qualifiedCount=3`; limit100 `qualifiedCount=7`, 60분봉 거부 1. 공통 일봉 기준일은 `20261202`, 반환된 미국 60분봉은 `20261203 15:00 ET`였다. 같은 날 운영 `/api/scan/intraday-rvol-ema10?market=US`는 recent stored-minute coverage 316, 결과 0으로, 1분 저장관측 공급만으로는 live KIS 확인을 대신할 수 없음을 확인했다.
- 근본 원인: `resultLimit`을 일봉/60분 검사를 하기 전에 후보 거래량 순으로 잘랐다. 또한 scalp 판정기가 RVOL 외 EMA 정렬·양봉·OBV·ADL을 필수 조건으로 적용해 사용자가 지정한 두 필터와 달랐다. 완료 일봉 SQL이 정규장 종료 뒤에도 당일봉을 다음 현지 날짜까지 제외했다.
- 우선순위와 이유: 높음. 검색상한과 결과상한이 혼동되면 사용자 요청 limit가 후보 커버리지를 바꾸고 RVOL 통과 후보를 누락한다.
- 수용 기준: 통과 기술 필터는 RVOL 하한 2.0과 최신 완료 60분봉 종가 ≥EMA10 두 가지로 한정한다. limit는 결과 수의 상한으로 동작하고 거래량 순으로 묶음 검색을 반복해 통과 결과가 limit에 도달하거나 eligible 후보를 소진해야 한다. 완료된 당일 일봉은 KR 15:30 KST/US 16:00 ET 이후이면서 fetched_at도 정규장 종가 이후일 때만 사용한다. 응답은 candidate scanned/available, full scan, result cap 상태 및 RVOL 탈락 카운터를 제공한다. 오류가 있으면 PARTIAL을 유지한다.
- 수정할 코드·문서·테스트: `lib/multi-timeframe-recommendations.ts` 및 회귀 테스트, API/OpenAPI limit 계약, `docs/DAYTRADE_DETECTION_DESIGN.md`, `docs/ERROR_HANDLING.md`, 최신 `DEVELOPMENT_LOG.md`.
- 재발 자동 감지 방법: RVOL이 2 이상이면 일봉 EMA/양봉/OBV·ADL이 약해도 일봉 게이트를 통과하는지, 상위 30개가 탈락하면 limit1에서 31번째 통과 후보를 찾는지 Vitest로 검증한다. 60분 EMA10, US/KR 종가 및 당일 fetched_at 필터와 scan coverage metadata도 검사한다. 운영에서 limit1과 100을 조회해 RVOL/60분 EMA/기준시각과 검색 coverage를 대조한다.
- 배포 후 비교할 지표: universe/후보/검사 수, 전체 검사 여부, limit 도달 여부, RVOL 탈락·일봉 데이터 부족·KIS 실패/거부 카운터, qualifiedCount, 응답시간, latestDailyDate 대 최신 완료 60분 신호일, health SHA.
- 최신 운영 관찰: 최초 구현은 limit=1에서 HTTP 200·9.4초·30후보 검사·1개 적격을 확인했으나, limit=100은 약 60초 뒤 프록시가 JSON 대신 HTML timeout을 반환했다. 장시간 동기 요청도 사용자 관점의 누락이었다.
- 추가 수정: 전체 검색을 HTTP 응답 수명에서 분리했다. limit=1은 동기 처리하고 limit=2..100은 DB job과 advisory lock을 사용하는 Next.js after() 작업으로 수행한다. HTTP 202/Retry-After polling 후 완료 결과는 limit별 DB cache에서 HTTP 200으로 재사용한다. route maxDuration는 900초다.
- 추가 수용 기준: 운영 limit=100 polling이 202 이후 완료 JSON을 반환하고 모든 종목에서 일봉 RVOL ≥2, 최신 완료 60분 close≥EMA10, 결과 상한·전체검색 metadata가 맞아야 한다.
- 추가 회귀 감지: route tests가 1 동기/2..100 비동기, polling, fresh cache, lock 및 실패 경로를 검증한다.
- 운영 결과 (2026-12-05): Deploy OCI #1780 성공 후 limit=100은 HTTP 202를 즉시 반환하고 165초에 HTTP 200으로 완료했다. 4,300 후보 검사, qualified 100, resultLimitReached=true, allCandidatesScanned=false, KIS 60분 오류 0, 데이터 부족 5, 반환 결과 필터 불일치 0. 매 종목 RVOL≥2와 최신 완료 60분 종가≥EMA10을 대조했다. status=PARTIAL은 후보 5개의 데이터 부족을 반영하므로 전체 유니버스 전수성 증명으로 해석하지 않는다. 운영 health는 200/status=ok였다.
- 상태: IMPLEMENTED (배포 및 100개 반환 결과의 필터 확인; 전체 후보는 결과 상한 도달로 미검사)
- 남은 위험: 결과 상한에 도달하면 뒤 순위 후보는 검사하지 않는다. 결과가 limit 미만이면 전체 universe를 검사해 최대 수 분이 걸릴 수 있고 런타임 재시작 시 stale job은 10분 후 재시도한다. KIS 오류와 불충분한 일봉 이력은 fail-closed다. 조기종료 캘린더는 추론하지 않는다.
### CI-2026-12-04-003 — 내부 debug API 인증 집행

- 발견일: 2026-12-04
- 영역/API: `/api/debug/daily-cache-status`, `/api/debug/us-daily-cache-status`
- 문제와 사용자 영향: 공개 인터넷에서 secret 없이 KR timing 진단 GET을 호출해 HTTP 200과 10개 운영 timing을 받았다. 두 route handler 모두 인증 검사가 없었고, 내부 coverage·실행 요약·DB/journal 진단이 비인가 요청에서 접근 가능했다.
- 측정 근거: 무인증 `GET /api/debug/daily-cache-status?market=KR&exportTimingsOnly=true`가 HTTP 200을 반환했다. source 확인상 US 진단도 같은 guard 누락이었다. 내부 운영 문서에는 cron 인증 필수라고 적혀 있어 계약과 구현이 달랐다.
- 근본 원인: `scripts/api-surface.mjs`가 debug 경로를 public OpenAPI에서 제외했지만 이 분류는 runtime access control이 아니었다. route handler는 `middleware.ts`의 request ID 처리 외에 인증을 하지 않았다.
- 우선순위와 이유: 높음. internal-only diagnostic 데이터와 선택형 DB/journal 조회는 외부 공개 대상이 아니다.
- 수용 기준: secret 미설정·누락·불일치 시 두 진단 endpoint가 DB/journal 접근 전에 401을 반환한다. exact `x-cron-secret` 요청은 기존 response contract를 유지한다. 모든 debug route에 cron auth 또는 admin session guard가 있는지 게이트가 검사한다.
- 수정할 코드·문서·테스트: `lib/cron-auth.ts`, 두 debug route/테스트, `scripts/audit-bearer-auth.mjs`/테스트, `docs/ERROR_HANDLING.md`, `docs/operations/daily-candle-cache-refresh-diagnosis.md`, 공개 API reference.
- 재발 자동 감지 방법: helper UTF-8/constant-time comparison 테스트, route early-rejection 테스트, auth source audit.
- 배포 후 비교할 지표: 외부 무인증 응답 status, 유효 secret 요청의 status/응답, `/api/health`, `/health-check` SHA.
- 상태: OBSERVING
- 남은 위험: OCI run `47177245354` 성공. 운영 KR/US debug path 무인증 GET은 각각 HTTP 401, 유효 `x-cron-secret` GET은 각각 HTTP 200/`ok=true`였다. health 200/status=ok 및 SHA `c194d9c39cc476ebc516ba2dde5b004252979e32` 일치도 확인했다. 주기적 auth audit 및 신규 debug route 검사를 유지한다.

### CI-2026-12-04-004 — KR fundamentals 지연과 journal 범위 timeout 진단

- 발견일: 2026-12-04
- 영역/API: `instrument-fundamentals` schedule, `/api/public/instrument-fundamentals`, systemd journal diagnostics
- 문제와 사용자 영향: 운영 KR 활성 COMMON_STOCK fundamentals snapshot 전체가 stale이어서 시총/기본정보를 쓰는 화면과 분석이 오래된 값을 사용할 수 있다.
- 측정 근거: 운영 공식 활성 COMMON_STOCK universe 2,336건은 `2026-12-03T22:38:33Z` 기준 snapshot 2,336/2,336, fresh ≤72h 2,336, stale 0, missing/invalid 0으로 바뀌었고 fetchedAt은 `22:16:43Z`–`22:27:10Z`다. 이 변화는 배포된 24시간 재조회 fix와 시간상 맞지만 단독으로 원인성을 증명하지 않는다. US는 eligible/snapshot 5,011 중 fresh 1,464/stale 3,547, latest NAS fetchedAt `22:35:11Z`로 이후 `22:41:21Z` 관측까지 진전이 없었다. 인증 journal에서 첫 refresh request는 `22:15:08Z` 시작했고, 문서 배포 workflow `47217713673`이 `22:28:28Z` 시작·`22:37:19Z` 종료하는 동안 `stockman-fundamentals.service`가 `22:35:07Z` SIGTERM으로 중단됐다. `22:37:13Z` timer는 `already_running`, elapsed 1,285초를 반환했다. activation script가 배포 중 해당 service를 중지하는 것을 함께 확인했으므로 refresh interruption과 배포 겹침의 직접 증거다. 사전 job 15는 eligible 7,347 중 누적 SUCCESS 7,293, deferred FAILED 54, PENDING 0에서 시작했다. 로컬 DB는 운영 근거로 사용하지 않았다.
- 근본 원인: 장기 PARTIAL job에서 성공 항목은 `SUCCESS`로 영구 skip되고 실패 항목은 개별 backoff가 끝날 때까지 deferred된다. 운영 job 15는 7,293 success/54 deferred/pending 0으로 실제 provider 호출 없이 종료됐다. 이 때문에 성공 종목도 다시 갱신되지 않는 구조를 확인했다. 오래된 snapshot 전체를 item ledger와 종목별 대조하는 진단 API는 제거돼 있어 stale cohort와 54 failures의 일대일 관계 및 provider 실패 코드는 아직 미확인이다.
- 우선순위와 이유: 높음. 기본정보 신선도가 국내 시총 하한·종목 선별 및 사용자에게 표시되는 snapshot의 최신성에 영향을 준다.
- 수용 기준: 공개 coverage GET으로 전체 freshness를 측정하고 인증 journal에서 cron 결과를 확인한다. 장기 PARTIAL job에서도 마지막 provider 성공 후 24시간이 지난 SUCCESS 항목이 다시 조회되며, FAILED 항목은 기존 1·2·4·8·24시간 backoff를 유지해야 한다. 배포 중단 뒤에도 실제 refresh lock이 free인 경우 다음 timer tick에서 RUNNING 행을 안전하게 orphan 처리하고 durable item ledger를 재개한다. 배포 후 provider attempted 수와 KR/US fresh/stale 변화를 비교한다.
- 수정할 코드·문서·테스트: public aggregate coverage GET과 API 계약, 장기 PARTIAL job 성공 항목의 24시간 재조회, 성공 시 실패 횟수 초기화, 실제 refresh advisory lock 기반 orphan recovery, repository/route progress 테스트 및 운영 runbook.
- 재발 자동 감지 방법: public coverage 집계의 fresh/missing/stale 비율을 주기 관찰하고 retry deadline과 함께 기록한다. journal timeout 시 60분·10행으로 줄여 재시도한다.
- 배포 후 비교할 지표: eligible/fresh/missing/stale snapshot counts, field-invalid counts, latestFetchedAt, cron skip reason/retry nextRetryAt, 재시도 후 fresh coverage 변화.
- 상태: IMPROVING
- 남은 위험: commit `7f7104b32dea08e3e6f3faba79e54c19e2e0489e` OCI run `47212149410` 활성화 뒤 KR 2,336건이 갱신되고 US는 1,464/5,011만 fresh였다. 다음 docs-only 배포 `38f802f40fd9df5974e46beee3e2a1092e246b3a`의 activation이 refresh service를 중단했고 automation 행은 RUNNING으로 남았다. lock 검증 기반 orphan 회수 수정은 아직 미배포·미검증이다. provider failure code별 분포와 stale snapshot ↔ item ledger 대조도 불가하다.

### CI-2026-12-04-005 — fundamentals 배포 중단 후 자동 재개

- 발견일: 2026-12-04
- 영역/API: `POST /api/cron/instrument-fundamentals`, `stockman-fundamentals.service`, OCI activation
- 문제와 사용자 영향: 24시간 재조회 수정이 진행 중인 동안 문서 배포 activation이 전용 service를 SIGTERM으로 중단했다. 앱의 `automation_runs` 행은 `RUNNING`으로 남아, 다음 timer tick은 실제 worker 종료 여부를 확인하지 않고 5시간 이내 `already_running`으로 skip했다. 이는 남은 US fundamentals freshness를 지연시킨다.
- 측정 근거: deployment workflow `47217713673`은 `22:28:28Z`–`22:37:19Z` 실행됐고 service SIGTERM은 `22:35:07Z`였다. `22:37:13Z` cron journal은 elapsed 1,285초인 RUNNING 행을 보고했다. 같은 시간의 공개 coverage는 KR 2,336/2,336 fresh, US 1,464/5,011 fresh였다. refresh function이 run 전체에 PostgreSQL advisory lock을 보유하고 systemd activation이 fundamentals service를 명시적으로 stop하는 것을 코드에서 확인했다.
- 근본 원인: route는 `RUNNING` 상태 행을 실제 refresh lock 상태와 상관없이 활성 작업으로 취급했다. 배포 또는 프로세스 중단 뒤 lock이 이미 해제돼도 최대 5시간 동안 durable item ledger 재개가 막힌다.
- 수용 기준: lock을 실제로 보유한 worker만 `already_running` 처리하고, lock이 free인 경우 기존 RUNNING 행을 `AUTOMATION_RUN_ORPHANED`로 조건부 마감한 뒤 같은 timer 요청에서 ledger를 재개한다. Lock check 실패는 fail-closed 503이어야 하며 기존 활성 작업과 겹치지 않아야 한다.
- 공식 근거: PostgreSQL [Advisory Locks](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS)에서 session-level advisory lock은 세션이 종료되거나 명시적으로 unlock될 때까지 유지됨을 기준으로 worker 활성 상태를 판별한다.
- 수정할 코드·문서·테스트: cron route가 advisory lock lease를 소유하고 lock-held refresh 실행, module/id/status 제한 orphan update, active-lock skip 및 lock-free recovery 회귀 테스트, runbook/DEVLOG 갱신.
- 재발 자동 감지 방법: 배포 후 timer journal에서 orphan recovery와 재개된 job ID/attempted counts를 보고, US coverage latestFetchedAt과 fresh count가 전진하는지 공개 aggregate API로 확인한다.
- 상태: IMPROVING
- 남은 위험: focused/full local verification 통과했으나 운영 미배포다. 배포 후 lock-free RUNNING row가 자동 정리되고 US refresh가 이어지는지 입증해야 한다. 운영 US 3,547 stale 항목과 54개 provider failure는 재개 후에도 일부 남을 수 있으며 응답 journal이 넓은 시간창에서 timeout될 수 있다.

### CI-2026-12-04-006 — 공개 스캐너 집계 쿼리 비용 축소

- 발견일: 2026-12-04
- 영역/API: `GET /api/scan/intraday-rvol-ema10`
- 문제와 사용자 영향: US 스캐너 응답이 HTTP 504를 반환하고 KR 응답은 HTTP 200이어도 coverage가 0이었다.
- 측정 근거: 운영 공개 GET에서 US 504, KR 200/coverage 0을 확인했다. 후보 선정은 적격 universe와 기간 관측을 전체 집계하고 있었다.
- 근본 원인: 7일 분봉 후보를 먼저 축소하지 않고 기간 관측 전체를 ticker별 MAX/GROUP BY 집계했다.
- 수용 기준: 최근 7일 관측을 적격 종목별 indexed latest-row lookup으로 최대 500개까지 좁히고 기존 EMA/RVOL 판정은 유지한다.
- 수정할 코드·문서·테스트: scan route, focused tests, DEVELOPMENT_LOG.
- 재발 자동 감지 방법: route tests와 전체 deployment verification, 운영 KR/US status·latency·criteria를 확인한다.
- 상태: OBSERVING
- 남은 위험: production 재측정 대기.

### CI-2026-12-04-007 — fundamentals DB wait timeout과 progress logging

- 발견일: 2026-12-04
- 영역/API: `instrument-fundamentals` DB persistence, `/api/cron/instrument-fundamentals`, dedicated systemd journal
- 문제와 사용자 영향: 운영 US coverage 4,957/5,011 fresh 후 남은 54건이 6분 이상 정체했고 refresh automation은 RUNNING이었다. 제한된 journal 창은 비어 있었고 coverage GET에서 502가 한 차례 관측됐다.
- 측정 근거: `2026-12-04T00:11:25.961Z` 이후 `00:18:41Z`까지 coverage 변동이 없었다. API health는 재확인 시 200. 실행이 DB write, provider fetch 또는 후처리 중 어디서 기다렸는지 확정할 수는 없었다.
- 근본 원인: batch transaction에는 transaction-local `statement_timeout`/`lock_timeout`이 없고 cron route는 이미 구현된 progress callback을 연결하지 않아 장시간 wait 원인을 분리할 운영 증거가 부족했다.
- 수용 기준: fundamentals batch transaction만 lock 10초, statement 60초 timeout을 두고 초과 batch는 rollback/재시도/종목 실패로 기록한다. 100종목 진행 상태와 timing counters를 journal에 남긴다.
- 공식 근거: PostgreSQL [`statement_timeout`/`lock_timeout`](https://www.postgresql.org/docs/current/runtime-config-client.html) 및 transaction-local [`set_config`](https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADMIN-SET) 문서.
- 수정할 코드·문서·테스트: fundamentals writer, cron route, regression tests, 운영 runbook, `ERROR_HANDLING.md`, `DEVELOPMENT_LOG.md`.
- 재발 자동 감지 방법: focused/full verification에서 transaction-local timeout 설정과 progress log 연결을 검사하고, 배포 후 coverage aggregate·health latency·timer journal을 관찰한다.
- 상태: IMPLEMENTED (검증·배포 대기)
- 남은 위험: 실제 wait 원인은 미확정. 별도 provider failure 및 durable ledger 재시도는 남을 수 있다.

### CI-2026-12-04-008 — PARTIAL fundamentals refresh timer cooldown 제거

- 발견일: 2026-12-04
- 영역/API: `/api/cron/instrument-fundamentals`, `stockman-fundamentals.timer`
- 문제와 사용자 영향: timer가 5분마다 실행돼도 마지막 PARTIAL/FAILED automation run 이후 1시간 동안 `retry_cooldown`으로 종료해 5,011개 US universe 중 stale 54개의 복구가 지연됐다.
- 측정 근거: 운영 coverage는 4,957/5,011 fresh, 54 stale로 마지막 snapshot이 `2026-12-04T00:11:25.961Z`에 고정됐다. 인증 journal은 `2026-12-04T01:30:28Z`, `01:35:02Z`, `01:39:02Z`, `01:40:01Z`에 각각 `retry_cooldown`, `lastStatus=PARTIAL`을 기록했다. timer가 정상 동작하지만 refresh route 시작을 시간 gate가 차단했다.
- 근본 원인: `app/api/cron/instrument-fundamentals/route.ts`가 이전 실행이 SUCCESS인지와 무관하게 모든 비성공 실행에 최소 1시간 cooldown을 적용했다. 이 정책은 5분 단위의 dedicated timer 및 영속 종목별 ledger 재개와 충돌했다.
- 우선순위와 이유: 높음. 원장에 재시도 가능한 항목이나 PENDING이 있어도 한 시간 동안 새 작업을 시작하지 못한다.
- 수용 기준: 직전 실행이 SUCCESS일 때만 설정 주기의 cooldown을 적용한다. PARTIAL/FAILED는 다음 timer tick에 재개하며, 종목 provider backoff와 전체 범위 재조회 제한은 기존대로 지킨다.
- 수정할 코드·문서·테스트: fundamentals cron route/test, 운영 refresh runbook, DEVELOPMENT_LOG.
- 재발 자동 감지 방법: route tests가 최근 PARTIAL/FAILED 직후에도 재개와 SUCCESS cooldown 보존을 검증한다. 배포 후 journal의 retry_cooldown 부재와 provider attempted 수, coverage freshness 증가를 확인한다.
- 배포 후 비교할 지표: service 시작/완료와 응답 사유, provider attempted/saved/failure 수, eligible/fresh/stale coverage 및 fetchedAt.
- 상태: IMPLEMENTED
- 남은 위험: 개별 provider 실패 및 1~24시간 원장 backoff는 유지된다. 수정 배포 후 실제 재개 결과를 관찰해야 한다.

### CI-2026-12-03-011 — OCI health page streamed SHA 판독

- 발견일: 2026-12-03
- 영역/API: OCI activation Nginx route probe 및 `/health-check`
- 문제와 사용자 영향: activation run `47059516789`에서 HTTP redirect와 HTTPS health는 정상인데 streamed health page commit을 읽지 못해 probe가 false negative를 냈다.
- 측정 근거: 운영 `/api/health`는 HTTP 200/status=ok였고 health page streamed payload에서 배포 commit `b9c41ad99237ed4b8005c15d0e8108f2e587ceb4`를 확인했다.
- 근본 원인: probe는 응답을 literal `<dt>/<dd>` HTML로 가정했으나 실제 Next.js streamed response에는 해당 markup 대신 label 다음 text 안에 SHA가 실렸다.
- 우선순위와 이유: 높음. 운영 릴리스 자체는 정상인데 readiness/version probe가 실패로 기록되어 후속 운영 검증을 혼동시킨다.
- 수용 기준: canonical HTTP→HTTPS redirect 후 health 200/status=ok와 archive commit을 health page stream에서 판독하고 일치 여부를 로그한다.
- 수정할 코드·문서·테스트: `scripts/oci-nginx-route-probe.mjs`, Vitest, OCI 오류 처리, 개발 로그.
- 재발 자동 감지 방법: 8개 unit/integration tests가 streamed SHA, mismatch, missing label, wrong redirect 및 degraded health를 확인하고 activation preflight가 helper 배포를 검증한다.
- 배포 후 비교할 지표: `Nginx route probe passed` commit, health status, Flyway version.
- 상태: OBSERVING
- 남은 위험: OCI runs `47064711889`, `47068194751`에서 redirect, HTTPS health 및 streamed SHA probe 통과를 확인했다. 두 번째 run에서도 Nginx server-name warning이 재발해 후속 진단을 추가 중이다.

### CI-2026-12-03-008 — OCI Nginx 기본 vhost 선택 검증

- 발견일: 2026-12-03
- 영역/API: OCI activation의 Nginx reverse proxy와 `/api/health`
- 문제와 사용자 영향: activation마다 `conflicting server name "_" on 0.0.0.0:80, ignored` 경고가 반복된다. 설정 문법 검사는 통과하지만 실제 요청이 Stockman proxy server block으로 들어가는지는 확인되지 않는다.
- 측정 근거: OCI Deploy runs `47037203310`, `47044597082`, `47068194751`, `47101522087`, `47133244624`, `47137623360`, `47143739689`에서 warning 재발과 `nginx -t` 성공을 확인했다. run `47143739689`의 inventory는 http-level 20m body limit이 canonical TLS에 상속되고, TLS nested proxy timeout은 60s이며 별도 Stockman `_` location의 timeout은 4h25m임을 보였다.
- 근본 원인 가설: `_`를 catch-all로 간주해도 되는지와 기존 `/etc/nginx`의 `default_server`/중복 이름 설정을 운영 배포 전후에 검증하지 않았다. 공식 [NGINX server names 문서](https://nginx.org/en/docs/http/server_names.html)는 `_`가 특별한 이름이 아니며 기본 서버는 `listen default_server`로 결정된다고 설명한다.
- 우선순위와 이유: 높음. 잘못된 vhost 선택이면 외부 사용자에게 app 대신 기본 Nginx site가 응답할 수 있으나 기존 workflow는 loopback app readiness만 증명한다.
- 수용 기준: 전체 Nginx 설정이나 secret을 출력하지 않고, 설정 파일별 `listen`/`server_name`, HTTP/server/nested scope의 allowlisted request-limit/timeout 값과 proxy 존재 여부를 기록해 duplicate-name 및 적용 범위를 식별한다. Nginx loopback의 정식 Host HTTP→HTTPS redirect와 canonical HTTPS health 200/status=ok, 응답 commit과 배포 commit 일치도 확인한다.
- 수정할 코드·문서·테스트: `scripts/oci-nginx-vhost-inventory.mjs` 및 Vitest, `deploy/oci/stockman-activate`, OCI archive workflow, `deploy/oci/README.md`, 오류 처리 및 변경 기록.
- 재발 자동 감지 방법: route probe 및 vhost inventory unit/integration tests가 canonical redirect, streamed health-page commit, request-limit scope, sanitizer, health failure, commit mismatch를 확인하며 activation preflight가 helper packaging 및 비차단 경고 동작을 검사한다.
- 배포 후 비교할 지표: server-name 경고 발생 여부, Nginx route probe 결과/reason, health 응답 commit SHA.
- 상태: IMPROVING
- 남은 위험: canonical route probe와 외부 health/SHA는 통과하지만 duplicate server-name warning은 남는다. http-level 20m limit은 TLS에 상속된다. TLS proxy timeout은 60s이고 4h25m은 별도 `_` block에 있다. authenticated journal-only 운영 조회에서 `stockman-fundamentals.service` routeClass `loopback`을 7회 관측해 해당 job의 Nginx 장기 timeout 우려를 해소했다. explicit EnvironmentFile override 존재 여부는 미확인이다. 사용자 영향이 확인되기 전 Nginx 설정은 바꾸지 않는다.

### CI-2026-12-03-015 — OCI Nginx 설정 원문 비노출 vhost inventory

- 발견일: 2026-12-03
- 영역/API: OCI activation Nginx config validation and route readiness
- 문제와 사용자 영향: duplicate `server_name "_"` warning 때문에 요청 vhost 선택을 설명하기 어려웠다.
- 측정 근거: OCI run `47101522087`의 sanitized inventory에서 `conf.d/stockman.conf`와 `sites-enabled/default`의 중복 `_`, 후자의 `default_server`를 확인했다. activation route probe는 health_request_failed였으나 별도 live `/api/health`와 `/health-check`는 SHA `beb71b72`로 정상 확인됐다.
- 근본 원인: distro `sites-enabled/default`와 Stockman `conf.d/stockman.conf`가 port 80 `_`를 중복 선언한다. 요청 시 실제 routing 및 timeout 차이는 여전히 확인해야 한다.
- 우선순위와 이유: 높음. 근거 없이 기본 vhost를 비활성화하거나 listener를 바꾸면 서비스 경로를 바꿀 수 있다.
- 수용 기준: `nginx -T` 설정 원문·location·upstream·인증서를 출력하지 않으면서 파일명·listen·server_name inventory를 기록하고, 진단 오류가 배포를 막지 않는다.
- 수정할 코드·문서·테스트: `scripts/oci-nginx-vhost-inventory.mjs`, Vitest, OCI archive 및 activation preflight, 배포 문서.
- 재발 자동 감지 방법: unit tests가 중복 vhost fixture 추출, 민감한 directive 비출력, 실패 시 reason-only 결과를 검사한다.
- 배포 후 비교할 지표: inventory의 duplicate-name 출처와 `default_server`, 기존 server-name 경고, route probe commit SHA.
- 상태: IMPLEMENTED
- 남은 위험: duplicate source와 default server는 식별됐고 run `47107235778`의 route probe/health/commit은 통과했다. 중복 warning의 정리는 upload/proxy/TLS 영향을 조사한 다음 검토한다.

### CI-2026-12-03-016 — OCI Nginx route probe 단계별 실패 사유

- 발견일: 2026-12-03
- 영역/API: `scripts/oci-nginx-route-probe.mjs` 및 OCI activation 진단
- 문제와 사용자 영향: 로컬 Nginx HTTP 연결 실패와 canonical HTTPS health 연결 실패가 모두 `health_request_failed`로 기록되어 운영 원인을 분리할 수 없다.
- 측정 근거: OCI run `47101522087`의 probe warning은 public health 응답이 정상임에도 발생했으나, 기존 단일 reason code로는 어느 요청 단계에서 실패했는지 판별할 수 없었다. 후속 run `47107235778`은 route probe를 통과했으므로 이 현상이 매번 재현되는 것은 아니다.
- 근본 원인: 두 단계의 네트워크 예외를 하나의 reason code로 합쳤다.
- 우선순위와 이유: 보통. 경고 자체는 비차단이지만 정확한 원인 확인 및 안전한 후속 조치가 지연된다.
- 수용 기준: 로컬 HTTP 요청과 canonical HTTPS health 요청이 서로 다른 reason code를 반환하고, 예외 상세·비밀값은 로그에 노출하지 않는다.
- 수정할 코드·문서·테스트: `scripts/oci-nginx-route-probe.mjs`, Vitest, 오류 대응 및 개선 로그.
- 재발 자동 감지 방법: 각 요청 단계에서 별도 실패를 주입하는 테스트를 유지한다.
- 배포 후 비교할 지표: OCI activation에서 출력된 단계별 route probe reason과 같은 배포의 public health/commit SHA.
- 상태: OBSERVING
- 남은 위험: run `47109438404`에서 canonical HTTPS 연결 단계만 실패함을 확인했다. public DNS hairpin 의존 제거는 CI-2026-12-03-017에서 추적한다.

### CI-2026-12-03-017 — OCI route probe의 public DNS hairpin 제거

- 발견일: 2026-12-03
- 영역/API: OCI activation의 canonical HTTPS route probe
- 문제와 사용자 영향: 서버가 public URL로 자체 HTTPS 요청을 보내면 외부 health는 정상이어도 인스턴스 네트워크의 hairpin 경로 때문에 probe가 실패할 수 있다.
- 측정 근거: run `47109438404`에서 로컬 HTTP redirect는 통과했지만 `canonical_https_health_request_failed`가 발생했다. 후속 OCI run `47124489831`에서 수정 후 route probe가 통과했고, 외부 `/api/health`는 200/status=ok, `/health-check`는 배포 commit `23298572da9328cc53492100ac0cd36ef05a1510`을 반환했다.
- 근본 원인: canonical hostname을 그대로 public DNS에 해석해 서버 외부 라우팅으로 재진입했다. Node.js 공식 [HTTP request options 문서](https://nodejs.org/api/http.html#httprequestoptions-callback)는 요청의 custom `lookup`을 지원한다.
- 우선순위와 이유: 높음. readiness probe가 네트워크 hairpin 정책에 좌우되면 정상 릴리스에서도 잘못된 경고가 발생한다.
- 수용 기준: HTTPS URL hostname과 SNI/인증서 검증 및 Host 헤더는 유지하면서 socket lookup만 `127.0.0.1`로 연결한다. 실제 OCI route probe가 health와 release SHA에 통과하고 외부 live health도 동일 SHA를 반환한다.
- 수정할 코드·문서·테스트: `scripts/oci-nginx-route-probe.mjs`, 대응 Vitest, `deploy/oci/README.md`, 오류 대응 및 작업 기록.
- 재발 자동 감지 방법: lookup callback의 일반/all 결과 형식과 probe 요청의 canonical Host/lookup 연결을 테스트한다.
- 배포 후 비교할 지표: route probe reason, TLS hostname/SNI 성공, probe SHA와 public health SHA.
- 상태: IMPLEMENTED
- 남은 위험: loopback route probe의 TLS/SNI/Host 검증 및 외부 health/SHA 일치는 OCI에서 확인됐다. OCI Nginx duplicate `_` 경고 및 관련 기본 vhost/TLS/proxy/upload 구성이 남은 별도 조사 항목이다.
- 배포 검증: OCI run `47124489831` 및 후속 문서 commit의 run `47133244624`가 모두 성공했고, route probe와 외부 live health/commit이 일치했다. 문서 변경은 `npm run deploy:verify` 전체 게이트도 통과했다.

### CI-2026-12-03-005 — US 소형주 이벤트 배치 자동 발견

- 발견일: 2026-12-03
- 영역/API: `docs:check`의 review/ledger 데이터 검증
- 문제와 사용자 영향: 신규 배치마다 `package.json`에 고정 명령을 추가해야 하므로 등록 누락 시 문서 게이트가 해당 데이터를 검증하지 않을 수 있다.
- 측정 근거: 저장소에 9개 배치 쌍이 있으며 기존 목록은 배치마다 개별 명령으로 관리됐다.
- 근본 원인: 검증 대상 파일 집합과 실행 목록이 수동 중복 관리됐다.
- 우선순위와 이유: 중간. 누락된 리뷰 배치가 문서 검사 없이 운영 데이터에 반영될 위험이 있다.
- 수용 기준: 저장된 모든 유효 쌍이 실행되고, 잘못된 파일명·짝 누락·batch ID 불일치·validator 실패 시 검증이 실패한다.
- 수정할 코드·문서·테스트: `scripts/validate-us-smallcap-event-batches.mjs`, 대응 Vitest, `package.json`, 변경 기록.
- 재발 자동 감지 방법: `npm run docs:check`가 데이터 디렉터리를 검색하고 모든 발견 쌍에 validator를 실행한다.
- 배포 후 비교할 지표: review/ledger 쌍 수와 validator 실행 수가 일치하는지 확인한다.
- 상태: OBSERVING
- 남은 위험: `20261104-b03` 레거시 review/ledger에는 batch ID가 없어 해당 기존 쌍은 batch ID 전달·일치 검사를 생략한다.

### CI-2026-12-03-007 — 검증 출력 경로의 OS 중립 테스트

- 발견일: 2026-12-03
- 영역/API: `scripts/verify-measure-failure.test.mjs`의 atomic output 경로 검사
- 문제와 사용자 영향: Windows 절대 경로를 고정한 두 테스트가 Linux OCI 게이트에서 실패해 검증·패키징·운영 활성화를 차단했다.
- 측정 근거: OCI Deploy OCI run `47022741967`에서 1,811개 테스트 통과, 4개 skip과 함께 경로 관련 두 테스트가 실패했다.
- 근본 원인: `node:path`의 기본 `resolve` 결과는 운영체제에 따라 다르지만 테스트는 `C:\workspace` 형식만 허용했다.
- 우선순위와 이유: 높음. 거짓 회귀 실패가 배포를 차단하고 실제 런타임 코드와 무관한 경로 차이를 제품 결함으로 오인하게 했다.
- 수용 기준: 생성 경로를 현재 OS의 temp 디렉터리로 구성하고 Windows와 Linux에서 같은 테스트가 통과한다.
- 수정할 코드·문서·테스트: `scripts/verify-measure-failure.test.mjs`, `DEVELOPMENT_LOG.md`, 오류 처리 기록.
- 재발 자동 감지 방법: 해당 Vitest를 Windows·Linux에서 모두 실행하고 `npm run deploy:verify` 전체 suite 게이트에 포함한다.
- 배포 후 비교할 지표: 동일 test file의 OS matrix 결과와 OCI workflow Verify deployment 단계 성공 여부.
- 상태: OBSERVING
- 남은 위험: tempdir assertion을 포함한 `397edca8` 배포와 운영 health 확인은 완료됐다. Linux에서는 Windows 전용 측정 실행 테스트가 skip되므로 Windows runner를 추가할 경우 CI matrix에 포함한다.

작업 유형별 최소 기록 항목과 배포 적용은 [delivery-lifecycle.md](/manuals/development/delivery-lifecycle.md)를 따른다. 모든 작업은 `DEVELOPMENT_LOG.md`의 최신 날짜 항목에 `### 목표`, `### 반영`, `### 검증`, `### 다음 개선`, `### 개선 과제`와 `커밋·푸시·배포` 상태를 기록한다. 개선 과제에는 `CI-YYYY-MM-DD-NNN` 형식의 고유 ID, 허용된 성과 판정, 판정의 `근거:`를 남긴다. `### 검증`에는 실제 실행 명령 또는 측정값을, `### 다음 개선`에는 구체적인 목록을 포함한다. 배포 상태는 `미실행`, `완료`, `실패`, `차단` 중 하나로 기록하고, 완료 시 커밋 식별자를 남긴다. `npm run docs:check`가 이 계약과 값 형식, 전체 ID 중복 여부를 자동 검사하므로, 다음 개선이나 근거 있는 성과 판정 없이 기록만 누적되는 작업은 배포 전 게이트에서 차단한다.

## CI-2026-12-16-108 — 최신 MACD 누적 계산

- 원인: 최신 MACD 요청도 전체 EMA·MACD·신호 배열과 모든 지점을 생성한다.
- 변경: EMA 상태를 순회하며 최근 두 지점만 반올림해 교차를 판정한다.
- 재발 감지: 기간·이력 길이별 전체 시계열과 값·교차 플래그를 비교한다.
- 남은 위험: 합성 지표 비용만 측정했다. 운영 스캔 시간은 미측정이다.

## CI-2026-12-16-106 — 최신 MFI 구간 계산

- 원인: 최신 MFI 요청이 전체 이력의 MFI 구간을 계산한다.
- 변경: 최신 구간에 필요한 직전 대표가격과 자금 흐름만 계산한다.
- 재발 감지: 기간·길이·제외 봉별 전체 시계열 마지막 값과 비교한다.
- 남은 위험: 합성 계산만 측정했다. 운영 추천 전체 지연은 미측정이다.

## CI-2026-12-16-104 — 기술 진입 분석 DMI 최근 지점 계산

- 원인: DMI 전체 이력을 최대 세 번 계산해 최근 두 지점만 사용했다.
- 변경: 전체 입력의 방향성 이력은 유지하고 최근 두 지점의 지표만 계산한다.
- 재발 감지: 기간·길이·정렬·제외 봉별로 전체 계산의 마지막 두 결과와 비교한다.
- 남은 위험: 합성 DMI 비용만 측정했다. 전체 추천 지연은 미측정이다.

## CI-2026-12-16-102 — 다중 시간봉 날짜·자금 흐름 순회 통합

- 원인: 전체 일봉 날짜를 펼쳐 정렬하고 자금 흐름 누적 배열을 별도로 생성했다.
- 변경: 최신 날짜는 최댓값 순회로 찾고 OBV·ADL과 EMA를 함께 계산한다.
- 재발 감지: 빈 이력부터 1,000봉까지 기존 계산과 정확히 비교한다.
- 남은 위험: 합성 계산만 측정했다. 운영 DB 조회 및 전체 추천 시간은 미측정이다.

## CI-2026-12-16-100 — 볼린저 구간 임시 배열 제거

- 원인: 매 봉의 종가 구간을 복사하고 변환한 뒤 평균과 분산을 계산했다.
- 변경: 국내·미국 공통 함수에서 종가를 순서대로 두 번 읽어 동일한 계산을 수행한다.
- 재발 감지: 기간별 기존 배열 계산과 평균·분산의 정확한 일치를 검사한다.
- 남은 위험: 합성 구간 벤치마크이며 운영 전체 스캔 시간은 미측정이다.

## CI-2026-12-16-097 — 일봉 OBV·ADL 계산 순회 통합

- 원인: 두 누적 지표와 EMA 계산에 중간 배열과 반복 순회가 필요했다.
- 변경: 정렬된 유효 봉을 한 번 순회하며 누적값과 EMA를 계산한다.
- 재발 감지: 기존 구현과 길이·순서·누락값·기간별 결과를 비교한다.
- 남은 위험: 합성 계산 시간만 측정했다. 전체 스캔 시간은 미측정이다.

## CI-2026-12-16-096 — 미국 일봉 지연 통계 정렬 공유

- 원인: 수집과 DB 쓰기 표본을 P50·P95마다 각각 복사하고 정렬한다.
- 변경: 표본별 한 번 정렬해 두 백분위수를 계산한다. 기존 최근접 순위와 반올림을 유지한다.
- 재발 감지: 빈 표본, 원본 불변, 기존 계산과의 동등성을 단위 시험으로 검사한다.
- 남은 위험: 합성 정렬 비용만 측정했다. 전체 수집 시간에 미치는 영향은 미측정이다.

## CI-2026-12-16-095 — SEC 수집 상태 계약

- 원인: SEC 수집 요약에 화면 판정에 필요한 미확인·저장·원본 건수 필드가 없었다.
- 변경: 실제 제출 동기화 결과로 필드를 계산하고 후속 실패에도 성공 결과를 보존한다.
- 재발 감지: 수집 요약과 공시 상태 투영의 계약 및 후속 실패 테스트를 실행한다.
- 남은 위험: 과거 실행 기록은 그대로이며 운영 수집 대상과 다음 실행 결과는 추가 확인이 필요하다.

## CI-2026-12-16-094 — 공시 RSS 본문 복원 쿼리 간소화

- 원인: 선택된 RSS ID 조회에서 검색 조건과 정렬을 반복한다.
- 변경: 같은 읽기 스냅샷의 내부 ID로 본문을 읽고 기존 페이지 순서로 복원한다.
- 재발 감지: PostgreSQL 결과 동등성과 정렬 노드 제거를 OCI에서 검사한다.
- 남은 위험: 운영 데이터의 검색·전송 비용과 hydrate 시간은 별도 측정이 필요하다.
- 공식 근거: [PostgreSQL repeatable read](https://www.postgresql.org/docs/current/transaction-iso.html).

## CI-2026-12-16-093 — SEC 공시 선택 행 조회

- 원인: 깊은 페이지 병합 전에 선택되지 않을 SEC 행의 스냅샷까지 조회한다.
- 변경: accession과 접수일로 병합한 뒤 선택된 행의 스냅샷만 조회한다.
- 재발 감지: 선택 accession·순서·누락 단위 테스트와 PostgreSQL 통합 시험을 유지한다.
- 남은 위험: 추가 SQL 왕복이 발생하며 운영 SEC 지연 개선 폭은 미확인이다.

## CI-2026-12-16-092 — 공시 페이지 정렬 객체 경량화

- 원인: RSS 키마다 본문용 빈 필드와 배열을 만들어 병합한다.
- 변경: 정렬 필드만 투영하고 선택된 행을 완전히 조회한다.
- 재발 감지: 날짜 정밀도별 정렬 필드·객체 크기와 PostgreSQL 혼합 페이지를 검사한다.
- 남은 위험: 키 개수는 페이지 깊이에 비례한다. 운영 힙과 지연은 미측정이다.

## CI-2026-12-16-091 — 깊은 페이지 RSS 본문 조회 제한

- 원인: 깊은 페이지에서 병합 후 버리는 RSS 행의 본문까지 DB에서 읽는다.
- 변경: 정렬 키를 먼저 조회하고 선택된 페이지의 RSS 본문만 읽는다.
- 재발 감지: 선택 ID·순서·누락 검증과 운영 rows·hydrate 시간을 확인한다.
- 남은 위험: 추가 SQL 왕복 비용과 원문 검색 조건의 DB 읽기 비용이 남는다.

## CI-2026-12-16-090 — 국내 기술 스캔 공통 DB 로드

- 원인: 국내 기술 스캔 3개가 매집 로드 캐시를 우회한다.
- 변경: 시장·기준일별 공통 로더로 동시 요청을 합치고 15초 캐시를 공유한다.
- 재발 감지: 4개 요청의 단일 로드와 시장·기준일 분리 및 실패 재시도를 테스트한다.
- 남은 위험: 프로세스 간 공유는 없으며 운영 동시 요청 비율과 메모리 영향은 추가 측정이 필요하다.
- 공식 근거: [Node.js global](https://nodejs.org/api/globals.html#global).

## CI-2026-12-16-089 — 공시 응답 시간 측정

- 원인 범위: 운영 10페이지 단일 요청이 1,123ms였고 단계별 기여도는 미확인이다.
- 변경: 공시 응답의 Server-Timing에 건수 조회, 행 조회, 응답 조립, 전체 시간을 기록한다.
- 재발 감지: 주입 시계를 이용한 시간 계산 테스트와 운영 응답 헤더를 확인한다.
- 남은 위험: 네트워크 시간과 개별 SQL 시간은 이 헤더에서 구분되지 않는다.

## CI-2026-12-16-088 — 공시 수집 상태 과거 이력 탐색 제한

- 원인: 운영 상태 조회 두 방식이 8초 제한에 걸렸다. 과거 이력 탐색이 원인인지는 추가 확인이 필요하다.
- 변경: 기간 내 시작 실행 우선 조회와 완료시각 인덱스 기반 과거 조회를 적용한다.
- 재발 감지: PostgreSQL의 결과 동등성·방문 행과 OCI 제한 진단을 확인한다.
- 남은 위험: 인덱스 구축 IO와 장기 미완료 실행 분포에 따른 비용이 있다.
- 공식 근거: [PostgreSQL 표현식 인덱스](https://www.postgresql.org/docs/current/indexes-expressional.html).

## CI-2026-12-16-087 — 공시 상태 조회 시간 초과 진단

- 원인 범위: 운영 상태 조회 두 방식이 8초 제한에 걸렸다. 잠금과 실행계획의 기여도는 미확인이다.
- 변경: 인덱스 유효 상태, 잠금 종류별 수와 실행 전 계획을 수집한다.
- 재발 감지: 운영 진단의 시간 초과 코드와 계획을 확인한다.
- 남은 위험: 진단은 제한된 읽기 부하를 발생시킨다.

## CI-2026-12-16-086 — 일봉 최신 조회 범위 제한

- 원인: 날짜 유일 제약이 있는 일봉에서도 전체 이력에 순위를 계산한다.
- 변경: 유효 봉을 날짜 역순으로 제한 조회한다.
- 재발 감지: PostgreSQL 결과 동등성과 EXPLAIN ANALYZE 방문 행을 OCI 검증에서 검사한다.
- 남은 위험: 운영 데이터 분포에 따른 실행 계획과 실제 지연은 추가 측정이 필요하다.
- 공식 근거: [PostgreSQL 인덱스 정렬](https://www.postgresql.org/docs/current/indexes-ordering.html).

## CI-2026-12-16-085 — 시세 감지 복수 종목 등록

- 원인 범위: 종목별 요청이 쓰기 제한을 소진하거나 거래소가 마스터와 다를 수 있다. 사용자 요청의 직접 원인은 미확인이다.
- 변경: 최대 20개를 한 요청으로 처리하고 항목별 결과와 검증된 거래소 제안을 제공한다.
- 재발 감지: 기본값, 부분 실패, 거래소 선택, 등록 오류 테스트를 실행한다. 쓰기 제한은 종목 수에 비례한다.
- 남은 위험: 마스터에 없는 종목과 DB 장애는 등록할 수 없다.

## CI-2026-12-16-084 — 공시 운영 계획 진단

- 원인: SEC 조회 지연 편차의 DB 기여도가 확인되지 않았다.
- 변경: OCI에서 날짜 count와 상태 조회 계획을 제한된 읽기 전용으로 측정한다.
- 재발 감지: 스크립트 변경 시 배포 워크플로가 계획·시간·오류 코드를 출력한다.
- 남은 위험: 제한된 읽기 부하가 발생하며 실제 HTTP 지연에는 연결 비용도 포함된다.

## CI-2026-12-16-083 — 일봉 일괄 응답 코드 색인

- 원인: 요청 코드마다 전체 조회 그룹을 복사하고 필터링한다.
- 변경: 코드별 그룹 색인을 한 번 생성한다.
- 재발 감지: 순서·거래소·메타데이터 테스트와 합성 벤치마크를 사용한다.
- 남은 위험: 운영 전체 요청에서 DB·직렬화·네트워크 비용은 별도 측정이 필요하다.

## CI-2026-12-16-082 — 공시 상태 최신 실행 조회

- 원인: DISTINCT ON이 겹치는 실행 이력을 다수 읽을 수 있다.
- 변경: 모듈별 인덱스 조회에서 최신 한 건만 선택한다.
- 재발 감지: PGlite 결과 일치와 EXPLAIN ANALYZE 방문 행 테스트를 유지한다.
- 남은 위험: 운영 데이터 분포와 오래 열린 실행에 따라 탐색 비용이 달라진다.
- 공식 근거: [PostgreSQL LATERAL](https://www.postgresql.org/docs/current/queries-table-expressions.html#QUERIES-LATERAL).

## CI-2026-12-16-081 — 차트 봉 정규화 선형 처리

- 원인: 정순 입력에도 중간 배열·맵·정렬이 실행된다.
- 변경: 유효 봉을 단일 순회하고 엄격한 날짜순이면 즉시 반환한다.
- 재발 감지: 중복·역순·비정상 값과 합성 벤치마크를 사용한다.
- 남은 위험: 실제 차트 요청에서 이 단계의 지연 기여는 미확인이다.
- 공식 근거: [ECMAScript 문자열 비교](https://tc39.es/ecma262/multipage/text-processing.html#sec-string.prototype.localecompare).

## CI-2026-12-16-080 — SEC 공시 날짜 인덱스

- 원인: SEC 날짜 단독 조건에 맞는 선두 인덱스가 없다.
- 변경: filing_date·accession 동시 인덱스 생성과 OCI 복구 검사를 연결한다.
- 재발 감지: PGlite 실행계획과 결과 동등성, OCI 사전 검사 테스트를 사용한다.
- 남은 위험: 생성 IO·디스크 비용이 발생한다. 운영 지연 개선은 추가 확인이 필요하다.
- 공식 근거: [PostgreSQL CREATE INDEX](https://www.postgresql.org/docs/current/sql-createindex.html).

## CI-2026-12-16-079 — 공시 배치 PostgreSQL 회귀 검증

- 원인: 배치 계획 단위 테스트만으로 실제 PostgreSQL 읽기 결과와 호출 수를 확인하기 어렵다.
- 변경: 임시 테이블에서 이전 방식과 배치 계획의 결과 및 쿼리 수를 비교한다.
- 재발 감지: OCI PostgreSQL 검증 단계에서 테스트를 실행한다.
- 남은 위험: 운영 쿼리 지연과 대규모 OFFSET 비용은 추가 측정이 필요하다.

## CI-2026-12-16-078 — 공시 배치 조회 절감

- 원인: 전체 건수를 기준으로 반복하면서 이미 소진된 출처도 조회한다.
- 변경: 출처별 남은 건수에 따라 배치 크기와 호출 여부를 결정한다.
- 재발 감지: 불균형 건수·빈 결과·마지막 배치 테스트를 유지한다.
- 남은 위험: 큰 OFFSET 비용과 운영 지연은 추가 관찰이 필요하다.
- 공식 근거: [PostgreSQL LIMIT 및 OFFSET](https://www.postgresql.org/docs/current/queries-limit.html).

## CI-2026-12-16-077 — SEC 공시 스냅샷 중복 조회 제거

- 원인: 스냅샷 ID와 시각의 별도 하위 쿼리가 같은 원문을 반복 검사한다.
- 변경: 최신 일치 스냅샷에서 두 필드를 함께 조회한다.
- 재발 감지: PostgreSQL 결과 일치 및 EXPLAIN 스캔 횟수 테스트를 OCI 게이트에서 실행한다.
- 남은 위험: 원문 JSON 검사 비용과 운영 지연은 추가 확인이 필요하다.
- 공식 근거: [Drizzle lateral join](https://orm.drizzle.team/docs/joins#left-join-lateral), [PostgreSQL LATERAL](https://www.postgresql.org/docs/current/queries-table-expressions.html#QUERIES-LATERAL).

## CI-2026-12-16-076 — 매집 이력 검사 재사용

- 원인: 동일한 버전의 모든 봉을 반복 검증한다.
- 변경: 저장소 소유의 동결된 이력에만 지역별 검사 요약을 약한 키로 저장한다.
- 재발 감지: 기준시각 경계·미래 수집·변경 가능 입력의 동등성 테스트와 반복 벤치마크를 사용한다.
- 남은 위험: 초기 검사 비용과 요약 메모리가 추가된다. 운영 지연을 확인한다.
- 공식 근거: [ECMAScript WeakMap](https://tc39.es/ecma262/2025/multipage/keyed-collections.html).

## CI-2026-12-16-075 — 시장 RSS 동일 원문 파싱 재사용

- 원인: 같은 XML을 주기적으로 다시 검증하고 파싱한다.
- 변경: 동일 출처·URL·원문에 한해 파싱 결과를 복제해 반환한다.
- 재발 감지: 변경·만료·격리·크기 제한 테스트와 반복 파싱 벤치마크를 사용한다.
- 남은 위험: 프로세스 메모리 사용량과 운영 적중률은 추가 측정이 필요하다.
- 공식 근거: [Node.js structuredClone](https://nodejs.org/docs/latest-v24.x/api/globals.html#structuredclonevalue-options).

## CI-2026-12-16-074 — 매집 재사용 운영 측정

- 원인: 반복 조회의 이력 전송 비용이 컸다.
- 변경: 배포 버전의 읽기 전용 재사용률과 응답시간을 측정했다.
- 재발 감지: packed 적중·재사용 건수와 로드·평가 시간을 함께 확인한다.
- 남은 위험: 단일 표본으로 장기 성능을 판단할 수 없다. 메모리와 평가 지연을 관찰한다.

## CI-2026-12-16-073 — 매집 이력 버전 재사용

- 원인: 반복 조회에서도 동일한 이력 전체가 DB에서 전송된다.
- 변경: 캐시 행 변경마다 UUID를 갱신하고 동일 스냅샷에서 버전이 일치하는 이력만 재사용한다.
- 재발 감지: KR·US PostgreSQL 동등성 및 변경·무효화 테스트와 전송량 벤치마크를 사용한다.
- 남은 위험: 캐시 메모리와 백필 WAL이 증가한다. 운영 지연과 재사용률을 확인한다.
- 공식 근거: [PostgreSQL UUID](https://www.postgresql.org/docs/current/functions-uuid.html), [트랜잭션 격리](https://www.postgresql.org/docs/current/transaction-iso.html).

## CI-2026-12-16-072 — 매집 캐시 적중 집계 생략

- 원인: 캐시 적중에도 LATERAL 집계가 종목마다 실행됐다. 운영 표본은 4,820건 모두 캐시 적중이었다.
- 변경: 원본 집계를 CASE의 미적중 분기로 이동한다.
- 재발 감지: PostgreSQL 실행계획에서 전체 적중 시 집계 실행 횟수 0을 확인한다. 기존 대체 조회 통합 테스트를 유지한다.
- 남은 위험: 합성 계획 시간 감소는 확인했으나 운영 전송시간과 전체 지연 효과는 미확인이다.
- 공식 근거: [PostgreSQL 조건식](https://www.postgresql.org/docs/current/functions-conditional.html).

## CI-2026-12-16-071 — 매집 JSON 저장 공백 제거

- 원인: PostgreSQL JSON 생성 시 배열 구분자 주변 공백이 전송에 포함된다.
- 변경: 문자열 밖 공백을 쓰기·백필 시 제거한다. 원본 JSON과 구조를 유지한다.
- 재발 감지: PostgreSQL 문자열·숫자·트리거·백필 일치 테스트와 전송량 벤치마크를 사용한다.
- 남은 위험: 백필 WAL 및 쓰기 CPU가 증가한다. 운영 응답시간은 추가 확인이 필요하다.
- 공식 근거: [PostgreSQL JSON](https://www.postgresql.org/docs/current/datatype-json.html), [정규식](https://www.postgresql.org/docs/current/functions-matching.html), [트랜잭션](https://www.postgresql.org/docs/current/plpgsql-transactions.html).

## CI-2026-12-16-070 — 매집 캐시 적중 집계

- 원인: 쿼리 시간이 길지만 파생 이력 캐시 사용 여부가 관측되지 않았다.
- 변경: 조회 행의 캐시 적중·압축 열 적중·원본 대체 건수를 집계한다.
- 재발 감지: 캐시 무효화와 재생성 PostgreSQL 테스트 및 집계 단위 테스트를 사용한다.
- 남은 위험: 집계는 DB 실행시간과 네트워크 시간을 분리하지 못한다.

## CI-2026-12-16-069 — 매집 DB 로드 단계별 계측

- 원인: 전체 로드 시간만으로 연결 대기와 DB 왕복·매핑 비용을 구분하기 어려웠다.
- 변경: 지연·실패 로드의 단계별 횟수·합계·최댓값을 비식별 로그로 기록한다.
- 재발 감지: 합계 및 병렬 경과시간 단위 테스트를 사용한다.
- 남은 위험: 쿼리 시간에는 네트워크와 드라이버 디코딩이 포함된다. 실제 DB 실행시간은 별도 실행계획으로 확인한다.
- 공식 근거: [PostgreSQL EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html).

## CI-2026-12-16-068 — 매집 스캔 메모리 상한

- 원인: 전체 원본 파티션이 매핑 결과와 동시에 유지되고 만료된 보고서는 접근 전까지 남았다.
- 변경: 파티션별 매핑과 보고서 봉 수 상한·자동 만료를 적용한다.
- 재발 감지: 스냅샷 일치, 선행 매핑, 캐시 만료·상한 테스트와 합성 힙 벤치마크를 사용한다.
- 남은 위험: 운영 504 원인은 미확인이다. 캐시 적중률과 운영 힙을 추가 관찰한다.

## CI-2026-12-16-002 — 명시 기준시각 결과 캐시 분리

- 원인: 분 단위 결과 키가 같은 분의 서로 다른 명시 기준시각을 구분하지 않았다.
- 변경: 명시 기준시각은 밀리초 단위로 구분한다. 현재시각 조회의 짧은 캐시는 유지한다.
- 재발 감지: 같은 분에 완료 여부가 바뀌는 봉과 checkedAt을 동시 요청으로 검사한다.
- 남은 위험: 현재시각 응답은 15초 캐시 기간 동안 기존 평가 결과를 재사용한다.

## CI-2026-12-16-001 — 매집 봉 시각 지연 변환

- 원인: 밀리초로 받은 전체 봉 시각을 ISO로 변환한 후 장마감 판정에서 다시 파싱했다.
- 변경: 안전한 정수 시각은 판정에 직접 사용하고 선택된 결과를 반환할 때 ISO로 변환한다.
- 재발 감지: ISO 보고서 동등성, 장마감 경계 및 PostgreSQL 통합 테스트를 실행한다. `scripts/benchmark-accumulation-timestamps.ts`로 처리시간을 비교한다.
- 남은 위험: 합성 CPU 개선은 운영 DB 전송 및 실제 요청 지연 개선을 보장하지 않는다.

## CI-2026-12-15-068 — 시세 감지 등록 안내

- 원인: 화면은 한 코드만 허용했고 실패 조건별 재시도 정보가 부족했다. 사용자의 최초 실패 원인은 미확인이다.
- 변경: 복수 코드를 순서대로 등록하고 실패 코드만 입력에 보존한다. 미국/NAS 기본값과 서버 검증을 유지한다.
- 재발 감지: 기본값, 중복 입력, 부분 실패와 네트워크 실패 화면 테스트를 실행한다.
- 남은 위험: 공개 쓰기 요청 제한에 도달할 수 있고, 응답 유실 시 저장 여부를 목록에서 확인해야 한다.

## CI-2026-12-15-067 — 매집 일봉 전송 시각 압축

- 원인: 운영 US 표본에서 갱신시각 대부분이 고유해 반복 문자열 제거만으로는 전송량 감소가 제한적이었다.
- 변경: 별도 캐시 열에 시각을 밀리초로 저장한다. 원본 열과 미변환 값의 조회 경로를 유지한다.
- 재발 감지: PostgreSQL 왕복 결과 일치 및 JSON 크기 테스트, 합성 전송량·매핑 벤치마크를 사용한다.
- 남은 위험: 저장 공간과 갱신 비용이 증가한다. 운영 응답시간 개선은 미확인이다.
- 공식 근거: [PostgreSQL 날짜 함수](https://www.postgresql.org/docs/current/functions-datetime.html), [JSON 함수](https://www.postgresql.org/docs/current/functions-json.html), [트랜잭션 제어](https://www.postgresql.org/docs/current/plpgsql-transactions.html).

## CI-2026-12-15-066 — 매집 UTC 시각 변환

- 근거: 운영 US 표본은 갱신시각 대부분이 고유했다.
- 변경: 유효한 표준 UTC 문자열을 직접 정규화한다. 나머지는 Date 파싱을 사용한다.
- 재발 감지: 윤년·범위 초과·시간대·잘못된 값에 대해 Date 결과와 비교한다.
- 남은 위험: 합성 CPU 개선은 확인했으나 운영 DB 전송 지연은 별도다.

## CI-2026-12-15-065 — 매집 시각 변환 캐시 상한

- 원인: 고유 시각이 많을 때 캐시가 매번 첫 항목을 삭제했다.
- 변경: 8,192개 이후에는 새 값을 저장하지 않아 삭제 반복을 방지한다.
- 재발 감지: 상한 이후에도 기존 변환값이 재사용되는지 테스트한다. 운영 진단은 크기와 반복 수만 기록한다.
- 남은 위험: 실제 갱신시각 분포와 DB 전송 비용은 배포 후 확인한다.

## CI-2026-12-15-064 — 매집 입력 캐시 비용 측정

- 근거: 입력 재사용의 시간·메모리 효과를 동일 조건으로 재현할 필요가 있다.
- 변경: 합성 JSON 파싱·매핑과 실제 입력 캐시를 비교하는 벤치마크를 추가한다.
- 재발 감지: 캐시 사용 여부에 따른 로드 횟수와 참조 동일성을 검증한다.
- 남은 위험: 합성 결과는 운영 DB·네트워크·GC 부하를 대변하지 않는다.

## CI-2026-12-15-063 — 매집 필터 조회 재사용

- 원인: 필터별 완료 결과 키가 달라 연속 요청도 DB 이력을 다시 읽었다.
- 변경: 시장·기준일별 성공 이력을 15초간 재사용하고 각 필터는 별도로 평가한다.
- 재발 감지: 만료·시장 분리·실패 후 재시도 테스트를 적용한다.
- 남은 위험: 최대 두 시장의 이력이 메모리에 남으며 원본 변경 반영이 최대 15초 지연될 수 있다.

## CI-2026-12-15-062 — 매집 일봉 이력 캐시

- 원인: 종목마다 원본 유효 일봉 인덱스를 반복 조회해 운영 스캔의 읽기 비용이 커졌다.
- 변경: 공식 활성 보통주의 120봉을 캐시하고 원본 변경 시 무효화한다. 과거 기준일과 캐시 미적중은 원본을 조회한다.
- 재발 감지: PostgreSQL 통합 테스트에서 캐시·원본 결과와 원본 실행 반복 수를 비교한다. 유효봉과 종목 적격 조건의 SQL 일치도 검사한다.
- 남은 위험: 초기화 및 저장 비용이 추가된다. 운영 적중률과 응답시간은 배포 후 측정한다.
- 공식 근거: [PostgreSQL 트리거](https://www.postgresql.org/docs/current/sql-createtrigger.html), [트랜잭션 제어](https://www.postgresql.org/docs/current/plpgsql-transactions.html), [Flyway 스크립트 설정](https://documentation.red-gate.com/flyway/reference/script-configuration).

## CI-2026-12-15-061 — 매집 연속 갱신시각 파싱 재사용

- 원인: 동일 갱신시각도 봉마다 반복 파싱했다.
- 변경: 연속된 동일 시각의 파싱값만 재사용한다. 검사 기준시각은 매번 비교한다.
- 재발 감지: 잘못된 시각과 변경된 검사 기준시각 테스트를 유지한다.
- 남은 위험: 봉별 시각이 모두 다르면 성능 개선 효과가 제한적이다.

## CI-2026-12-15-058 — Nginx 배포 점검 재시도

- 근거: 운영 배포에서 HTTPS 점검 경고가 발생했다. 당시 네트워크 원인은 미확인이다.
- 변경: 일시 연결 실패와 502·503·504를 한 번 재시도하고 전체 요청 기한을 둔다.
- 재발 감지: 영구 실패 및 복구 후 커밋 검증 테스트를 유지한다.
- 남은 위험: 실제 TLS 또는 경로 장애는 재시도 후에도 점검 실패로 보고한다.

## CI-2026-12-15-056 — 매집 적격 표본 진단

- 원인: 기존 표본은 적격 판정 전에 제한되어 유효 이력이 없는 종목을 측정할 수 있었다.
- 변경: 적격·유효 이력이 있는 종목에서 표본을 선택한다. 실행계획에 힙 조회 수를 추가한다.
- 재발 감지: PostgreSQL 호환 테스트에서 양 시장의 표본과 전체 조회 결과를 비교한다.
- 남은 위험: 진단은 표본에 한정된다. 운영 전체 스캔 성능은 별도 확인한다.

## CI-2026-12-15-054 — 매집 장마감 판정 재사용

- 원인: 전체 봉을 두 번 검사하면서 동일한 장마감 시각 판정이 반복됐다.
- 변경: 첫 순회의 미완성 봉을 두 번째 순회에서 재사용한다.
- 재발 감지: 매집 스캔의 미완성 과거 봉 및 시점 경계 테스트와 보고서 일치 검증을 유지한다.
- 남은 위험: 미완성 봉이 많으면 추가 메모리가 필요하다. 운영 DB 병목은 별도 관찰한다.

## CI-2026-12-15-020 — 매집 일봉 커버링 인덱스

- 근거: 운영 표본에서 종목별 일봉 인덱스 읽기가 반복됐고, 일괄 조회와 중첩 루프 억제도 15초 내 완료하지 못했다.
- 변경: KR·US 일봉 인덱스에 조회에 필요한 시간·OHLCV를 포함한다. 동시 인덱스 생성과 유효성 검사를 적용한다.
- 재발 감지: PostgreSQL 호환 인덱스 검사와 배포 후 제한된 실행계획으로 확인한다.
- 남은 위험: 인덱스 저장 공간과 쓰기 비용이 증가한다. 실제 index-only 효과는 visibility map과 운영 계획에 좌우된다.
- 공식 근거: [PostgreSQL 커버링 인덱스](https://www.postgresql.org/docs/current/indexes-index-only-scans.html), [동시 인덱스 생성](https://www.postgresql.org/docs/current/sql-createindex.html)

## CI-2026-12-15-019 — 매집 조인 계획 비교

- PR #34의 일괄 후보도 추정 계획에서 중첩 루프를 선택했고 양 시장 모두 15초 내 완료하지 못했다.
- 진단 트랜잭션에서만 `enable_nestloop=off`를 적용해 대체 계획을 측정한다. 운영 설정은 유지한다.
- [PostgreSQL 계획 설정 문서](https://www.postgresql.org/docs/current/runtime-config-query.html)를 참고했다. 상태: PARTIAL.

## CI-2026-12-15-018 — 매집 일괄 조회 후보 검증

- 근거: 운영 적격 종목 KR 2,029개, US 4,820개. US 10종목은 약 901ms였고 100종목은 5초 제한을 넘었다. KR 100종목은 약 1.65초였다.
- 후보는 최근 210일을 일괄 순위화하고 120봉 미만이면 이전 유효봉을 보충한다. 날짜 범위는 최종 봉 수를 제한하지 않는다.
- PGlite에서 기존 조회와 후보의 결과를 비교한다. 운영에서는 후보 EXPLAIN ANALYZE를 15초로 제한한다.
- 상태: 코드·운영 배포 완료; 원인 진단 PARTIAL. 후보는 진단 전용이며 운영 조회에는 아직 적용하지 않았다.

## CI-2026-12-15-017 — 매집 조회 구간별 측정

- PR #32 운영 계획은 양 시장에서 인덱스를 사용했으나 전체 ANALYZE는 12초 제한에 걸렸다.
- 적격 종목 수와 1·10·100종목 실행계획을 각각 5초 내 측정한다. 실제 행 수·반복 수·필터 제거 수만 기록한다.
- 상태: 코드·운영 배포 완료; 원인 진단 PARTIAL. 표본 결과에 따라 실제 비용이 큰 단계부터 개선한다.

## CI-2026-12-15-016 — 운영 매집 실행계획 측정

- 근거: PR #31 후에도 미국은 약 30초에 503, 국내는 40초 내 시간 초과였다. DB 실행계획이 없어 지연 원인은 미확정이다.
- 변경: 배포 SSH에서 동일 SQL의 제한된 읽기 전용 EXPLAIN 및 실행계획을 측정한다. 진단 스크립트 변경 시에만 실행하며 수동 선택도 지원한다.
- 보안: 서비스 환경의 DB URL은 출력하지 않는다. 권한을 stockman으로 낮춘 뒤 연결하고 계획의 필터·SQL·행 값은 기록하지 않는다.
- 제한: 연결 5초, 문장 12초. 진단 실패는 릴리스 활성화 결과를 변경하지 않는다.
- 상태: 코드·운영 배포 완료; 원인 진단 PARTIAL. 운영 계획 수집 후 쿼리 비용과 대기 원인을 확인한다.

## CI-2026-12-15-015 — 매집 일봉 전송 행 수 축소

- 근거: PR #30 배포 후 국내·미국 매집 GET은 약 30초에 HTTP 503을 반환했다. 정상 결과는 아직 확인되지 않았다.
- 변경: 종목별 최대 120봉을 SQL에서 배열로 집계해 종목당 한 행을 반환한다. 전역 일봉 정렬과 반복 종목 메타데이터 전송을 제거한다.
- 재발 감지: PostgreSQL 실행 테스트에서 양 시장의 봉 순서·상한·필터·빈 이력을 검사한다.
- 상태: 코드·운영 배포 완료; 원인 진단 PARTIAL. 운영 실행 시간과 SQL 실행계획은 배포 후 검증이 필요하다.

## CI-2026-12-15-014 — 매집 스캔 중복 조회 및 대기 제한

- 근거: PR #28 이후에도 운영 양 시장 GET이 60초 내 응답하지 않았다. 지연 단계는 미확인이다.
- 변경: 같은 시장·기준일의 동시 DB 조회를 공유하고 연결 획득 5초, SQL 실행 30초 제한을 적용한다.
- 재발 감지: 실패 롤백, 늦은 연결 반환, 중복 조회 및 재시도를 테스트한다.
- 상태: 코드·운영 배포 완료; 원인 진단 PARTIAL. 운영 지연과 조회 계획은 배포 후 확인해야 한다.
- 공식 근거: [PostgreSQL statement timeout](https://www.postgresql.org/docs/current/runtime-config-client.html), [node-postgres 트랜잭션](https://node-postgres.com/features/transactions)

## CI-2026-12-15-013 — 매집 스캔 쿼리 제한 및 실행 검증

- 운영 미국 매집 GET 3회가 각각 45초 내 응답하지 않았다. 기존 SQL은 유효 이력을 전체 순위화했다.
- 종목별 인덱스 조건을 사용하는 LATERAL 조회에서 유효 일봉 최대 120개를 선택한다. 국내 쿼리의 시총 통화 필터에 필요한 `currency` 투영 누락도 수정했다.
- [PostgreSQL LATERAL 문서](https://www.postgresql.org/docs/current/queries-table-expressions.html)와 [PGlite 실행 문서](https://pglite.dev/docs/)를 근거로 양 시장 SQL 실행 테스트를 추가했다.
- 재발 감지에 SQL 실제 실행과 유효봉 상한·보통주 필터 테스트를 사용한다. 합성 데이터에서 기존 순위 조회와 결과가 일치했다.
- 상태: PARTIAL — 운영 쿼리 계획과 응답 지연은 배포 후 확인이 필요하다.

## CI-2026-12-15-012 — 테스트 환경 초기화 비용 감소

- 문제: 서버 및 순수 로직 테스트까지 jsdom을 초기화해 전체 테스트 실행 비용이 커졌다.
- 근거: 이전 전체 테스트 260.81초, 환경 분리 후 61.78초가 관측됐다. 실행 부하가 달라 수치는 단일 관측값이다.
- 변경: 기본 환경은 node로 설정하고 DOM 컴포넌트 테스트는 파일별 jsdom 주석을 사용한다. DOM 매처는 DOM 환경에서만 로드한다.
- 재발 자동 감지: 전체 테스트와 배포 검증에서 DOM 및 서버 테스트를 모두 실행한다.
- 남은 위험: 신규 DOM 테스트에는 `@vitest-environment jsdom` 지정이 필요하다.
- 공식 근거: [Vitest 테스트 환경 문서](https://vitest.dev/guide/environment.html)

## CI-2026-12-15-011 — journal 진단 배포 비용 제한

- 근거: PR #25 운영 측정에서 root 조회 4건은 모두 시간 초과했고 stockman 조회 4건은 종료 코드 1이었다. 정확한 권한 실패 원인은 확인되지 않았다.
- 변경: `journal_probe`를 수동 workflow 실행 시에만 선택하도록 제한한다. 일반 배포에서는 진단을 건너뛴다.
- 재발 자동 감지: workflow 조건과 수동 실행 입력을 검토한다. 운영 health 검증은 기존대로 수행한다.
- 남은 위험: journal 조회 지연은 지속된다. 수동 진단도 조회당 최대 8초가 필요하다.

## CI-2026-12-15-010 — OCI 호스트 journal 조회 진단

- 발견일: 2026-12-15
- 영역/API: OCI 배포 workflow, `scripts/oci-journal-probe.sh`
- 문제와 사용자 영향: 보호 journal 조회가 시간 초과해 운영 오류와 지연 원인을 확인하기 어렵다.
- 근본 원인 및 관측 한계: main 대체 조회는 0건, cron 대체 조회는 시간 초과였다. 호스트 권한과 journal IO 원인은 아직 미확정이다.
- 우선순위와 이유: 높음. 운영 성능 개선 효과를 확인하는 데 필요한 진단 경로다.
- 측정 근거: PR #24 배포 후 main 30분/100행 36.2초, cron 10분/30행 28.2초.
- 목표 및 수용 기준: 호스트에서 권한과 검색 방식별 성공 여부 및 시간을 확보해 다음 조치를 결정한다.
- 수정 범위: 배포 SSH에서 고정 unit과 두 조회 방식의 읽기 전용 probe를 실행한다. 우선순위만 읽고 시간·종료 코드·행 수만 출력한다.
- 재발 자동 감지 방법: 배포 workflow의 `JournalProbe` 결과를 확인한다.
- 상태: PARTIAL — PR #25 배포에서 root 조회 시간 초과 4건, stockman 종료 코드 1이 4건 확인됐다.
- 남은 위험: probe당 8초 제한으로 최대 약 64초가 추가될 수 있고 모든 조회가 실패할 수 있다.
- 후속 개선: 측정 결과에 따라 journal 접근 권한 또는 조회 부하를 개선한다.

## CI-2026-12-15-009 — journal 서비스 필드 직접 조회

- 발견일: 2026-12-15
- 영역/API: `lib/server-journal.ts`, 보호된 journal 진단 GET
- 문제와 사용자 영향: 기존 대체 조회 배포 후에도 main과 cron journal이 시간 초과해 장애 분석이 지연됐다.
- 근본 원인 및 관측 한계: 두 경로 모두 `--unit` 검색을 사용했다. 호스트 IO 원인은 미확정이다.
- 우선순위와 이유: 높음. 운영 오류 조사와 복구에 필요한 기록 접근이 막힌다.
- 측정 근거: PR #23 배포 후 main 30분/100행 34.5초, main 1분/5행 44.9초, cron 10분/30행 35.2초에 모두 timeout.
- 목표 및 수용 기준: 대체 조회의 성공 여부와 시간 범위를 확인하고 반환 범위를 명시한다.
- 수정 범위: 대체 조회에 고정 unit의 `_SYSTEMD_UNIT` 필드 검색과 `--system`을 사용한다. [공식 journalctl 문서](https://www.freedesktop.org/software/systemd/man/latest/journalctl.html)
- 재발 자동 감지 방법: 대체 조회 인자, 시간 필터, sourceScope 회귀 테스트를 실행한다.
- 배포 후 비교할 지표: 응답 시간, available, readMode, sourceScope, 오류 코드.
- 상태: PARTIAL — 운영 재측정 대기.
- 남은 위험: 대체 조회는 서비스 자체 메시지만 포함한다. 호스트 IO 문제가 지속되면 시간 초과할 수 있다.
- 후속 개선: 동일 요청을 재측정해 호스트 진단 필요 여부를 판단한다.

## CI-2026-12-15-008 — 운영 journal 조회 시간 초과 대응

- 발견일: 2026-12-15
- 영역/API: `lib/server-journal.ts`, 보호된 journal 진단 GET
- 문제와 사용자 영향: 운영 main 및 cron journal 조회가 반복 시간 초과해 오류 원인을 조사하기 어렵다.
- 근본 원인 및 관측 한계: 제한 행·시간을 줄여도 timeout이 반복됐다. 호스트 journal IO나 systemd 내부 원인은 아직 확인되지 않았다.
- 우선순위와 이유: 높음. 운영 오류 분석과 성능 측정에 직접 영향을 준다.
- 측정 근거: main 30분/100행 timeout, main 1분/5행 27.5초 후 timeout, cron 10분/30행 31.7초 후 timeout.
- 목표 및 수용 기준: 시간 범위 조회 실패 시 제한된 최근 기록으로 복구하고 지정 시간 범위 밖의 항목은 반환하지 않는다.
- 수정 범위: JSON 출력 필드를 제한하고 15초 timeout 뒤 최대 10초의 최근 기록 조회를 수행한다. [공식 journalctl 문서](https://www.freedesktop.org/software/systemd/man/latest/journalctl.html)
- 재발 자동 감지 방법: 조회 인자, timeout 대체 경로, 시간 필터 및 기존 마스킹 회귀 테스트를 실행한다.
- 배포 후 비교할 지표: 조회 소요 시간, `readMode`, `available`, 오류 코드.
- 상태: PARTIAL — 운영 재측정 대기.
- 남은 위험: 호스트 IO 문제가 지속되면 두 조회 방식 모두 실패할 수 있다.
- 후속 개선: 배포 후 동일 unit의 조회 결과를 비교하고 필요하면 호스트 journal 상태를 조사한다.

## CI-2026-12-15-007 — 미국 분봉 감지 데이터 완전성 및 로그 감소

- 발견일: 2026-12-15
- 영역/API: `lib/kis-us-minute-turnover.ts`, `lib/us-minute-obv-adl.ts`
- 문제와 사용자 영향: 후속 페이지 실패와 누락 거래량이 신호 계산에 사용되어 잘못된 알림과 캐시가 생길 수 있다. 종목별 요청 로그도 반복된다.
- 근본 원인 및 관측 한계: 첫 응답의 성공과 전체 페이지 완료를 분리하지 않았고 누락 거래량을 0으로 변환했다. 운영에서 잘못된 알림 발생 여부는 확인되지 않았다.
- 우선순위와 이유: 높음. 거래량 기반 신호의 정확성과 분당 로그량에 영향을 준다.
- 측정 근거: KIS 조회 코드와 감지기 경로에서 누락을 확인했다. 보호 journal은 KST 09:43 무렵 skip 중심이었고 별도 요약 3건은 `outside_schedule`이었다.
- 목표 및 수용 기준: 불완전한 페이지에서 신호와 캐시가 생성되지 않고, 누락 거래량을 0으로 계산하지 않으며, 감지의 종목별 상세 로그를 줄인다.
- 수정 범위: 페이지 종료 상태와 누락 거래량을 분류하고 감지기의 실패 처리 및 로그 옵션을 변경한다. 명시된 0 거래량은 유지한다.
- 재발 자동 감지 방법: 페이지 종료, 감지 실패, 캐시 미저장 및 로그 옵션 테스트를 전체 배포 게이트에서 실행한다.
- 배포 후 비교할 지표: 활성 구간 failureCodeCounts, 실행 duration, fetch p50/p95, journal 로그량.
- 상태: PARTIAL — 로컬 검증 완료, 운영 활성 구간 관찰 대기.
- 남은 위험: 기존 10페이지 상한은 유지한다. 실제 페이지 실패 빈도와 로그 감소량은 미확인이다.
- 후속 개선: 활성 시간 journal에서 실패 유형과 지연을 측정하고 원인별로 개선한다.

## CI-2026-12-15-006 — OCI 배포 사전 검증의 실제 대기 제거

- 발견일: 2026-12-15
- 영역/API: `scripts/test-oci-activation-preflight.mjs`, `npm run deploy:verify`
- 문제와 사용자 영향: preflight의 backoff 검사가 실제 sleep을 실행해 모든 배포 검증을 불필요하게 약 80초 지연시켰다.
- 근본 원인 및 관측 한계: 운영 backoff 조각을 테스트 harness에서 실행하면서 sleep을 대체하지 않았다. 변경 전후 로컬 Windows 각 1회만 측정했다.
- 우선순위와 이유: 중간. 배포 검증마다 반복되는 지연이며 운영 서비스의 실행 시간에는 영향이 없다.
- 측정 근거: 변경 전 preflight 91,926ms, 변경 후 11,067ms 통과. 약 80,859ms 단축.
- 목표 및 수용 기준: 실제 대기 없이 동일한 backoff 배열과 sleep 호출 인자를 검증하고 전체 배포 게이트를 통과한다.
- 수정 범위: 해당 테스트 harness에서만 sleep을 인자 검증 함수로 대체한다. 운영 activation 코드는 유지한다.
- 재발 자동 감지 방법: preflight가 delay 배열과 sleep 인자 일치를 검사하며 전체 배포 검증에서 실행된다.
- 배포 후 비교할 지표: preflight 및 전체 verify 소요 시간, 성공 여부.
- 상태: PARTIAL — 로컬 전체 deploy verify 통과, preflight 11,312ms. CI/운영 배포 검증 대기.
- 남은 위험: 다른 실행 환경에서는 전체 시간과 단축 폭이 달라질 수 있다.
- 후속 개선: 다음 정식 배포의 preflight 시간과 전체 게이트 결과를 확인한다.

## CI-2026-12-15-005 — 운영 health 지연 및 배포 전환 5xx 재현성 조사

- 발견일: 2026-12-15
- 영역/API: 운영 공개 `GET /api/health`, `/health-check`, OCI 배포 activation
- 문제와 사용자 영향: health에서 10,056ms 단일 응답과 배포 활성화 중 502 한 번이 관측되어 운영 health 지연 또는 전환 중단이 반복될 경우 감시·화면 요청에 영향을 줄 수 있다.
- 근본 원인 및 관측 한계: 두 이상 표본의 원인은 확인되지 않았다. 반복 8회는 모두 `ok` (server p50/p95 181/380ms), 추가 6회도 모두 `ok` (120/197ms)였고, 502는 배포 activation 중 한 번 발생한 뒤 약 15초 내 복구됐다. 임시 지연 원인을 DB, 네트워크, cold start 중 하나로 단정할 수 없다.
- 우선순위와 이유: 중간. 증상은 일시적이고 자동 복구됐으나, 재현되면 health/API 요청에 장시간 대기 또는 짧은 실패를 줄 수 있다.
- 측정 근거: 2026-12-15 UTC 00:05–00:14 운영 API 표본, PR #20 activation 시각, 배포 SHA `0213262a8dc5b46e8b5b9a87206c93b8cc76af82`; 상세 결과는 `DEVELOPMENT_LOG.md` 최신 날짜 항목.
- 목표 및 수용 기준: 같은 배포 전환을 포함한 반복 표본에서 health 5xx 재발 여부를 확인한다. 지속 지연이 같은 운영 조건에서 재현될 경우에만 구체적인 서버 병목 증거를 확보해 수정한다.
- 수정 범위: 현재 코드 변경 없음. 공개 health GET을 순차 측정하고 health status/SHA를 대조했다.
- 재발 자동 감지 방법: OCI 배포 workflow의 activation 검증과 `/api/health`·`/health-check` 운영 확인, 동일 URL의 6–8회 순차 응답시간 표본을 사용한다. 반복 5xx 또는 높은 지연 시 protected logs와 서버 측 metrics로 조사한다.
- 배포 후 비교할 지표: API status, server `responseTimeMs` p50/p95/max, client duration, deploy activation 중 5xx 횟수, 복구 시간, deployed SHA.
- 상태: PARTIAL — 단일 이상 표본은 연속 측정에서 재현되지 않았다. 원인 판별을 위한 server trace와 장기 자료는 없다.
- 남은 위험: 간헐적 cold instance 또는 DB/네트워크 구간 지연을 배제하지 못했다. 다음 활성 scan 구간을 포함한 배포 샘플이 필요하다.
- 후속 개선: 이후 배포의 health 표본 및 활성 구간 journal과 함께 재발 여부를 비교하고, 동일 원인이 확인되면 해당 경로만 수정한다.

## CI-2026-12-15-004 — 분당 OBV/ADL journal 운영 지표 접근성

- 발견일: 2026-12-15
- 영역/API: 보호된 `GET /api/debug/daily-cache-status?market=US&includeServerLogs=true&logsOnly=true&logUnit=stockman-us-minute-obv-adl.service`
- 문제와 사용자 영향: 공개 health만으로 분당 runner의 실제 cadence, 오류 분류, scanner 지연을 확인할 수 없어 배포 기능의 운영 효과 및 재발 여부를 측정할 수 없었다.
- 근본 원인 및 관측 한계: 기존 보호 journal unit allowlist에 전용 service가 빠져 있었고, 로컬 실행 환경에 `CRON_SECRET`/`.env.local`이 없어 인증된 운영 조회도 수행할 수 없었다. 기존 구간은 기능 활성 시간 전의 공개 health 표본뿐이다.
- 우선순위와 이유: 높음. 주기 실행의 유효성 및 실제 병목·실패 원인을 확인해야 기능 완성 여부와 안전한 성능 개선을 판단할 수 있다.
- 측정 근거: 2026-12-15 UTC 00:06–00:14의 공개 health 14회가 모두 `ok`; 첫 8회 server p50/p95 181/380ms, 이어진 6회 p50/p95 120/197ms. 별도 단일 표본 10,056ms는 재현되지 않았다. PR #20 배포 활성화 중 502 한 번 뒤 약 15초 내 `ok`로 복구됐고 `/health-check` SHA와 배포 SHA가 일치했다. 모든 표본은 KST 17:00 시작 전이다.
- 목표 및 수용 기준: 활성 구간에서 인증된 journal의 연속 실행 시각, 실행 duration, 실패 코드, fetch p50/p95를 모아 실제 운용·성능 여부를 판단한다. 같은 운영 기간과 scanner 대상 기준으로 반복 가능한 병목이 확인돼야 코드 개선을 승격한다.
- 수정 범위: 기존 보호 read-only journal 경로의 정확한 systemd unit을 허용하고 UI/API의 지원 unit 목록을 공통화했다. 이번 health 표본만으로 코드는 변경하지 않았다.
- 재발 자동 감지 방법: `server-journal.test.ts`가 unit 허용과 lookback/line bound를 검증한다. 배포 후 공개 health와 health SHA로 서비스 상태/적용 버전을 확인하고, 다음 활성 구간의 보호 journal로 cadence와 실패/지연 통계를 감시한다.
- 배포 후 비교할 지표: trigger 시작 간격, 실행 duration, overlap, success/failure count, failure category, fetch p50/p95, health status 및 배포 전환 중 5xx 복구 여부.
- 상태: PARTIAL — journal 진단 경로와 배포/health SHA를 확인했으나 활성 시간 운영 지표는 미측정이다. health의 10초 단일 지연은 반복되지 않았고 일시 502 원인은 특정되지 않았다.
- 남은 위험: CRON_SECRET/SSH 접근이 없으면 보호 journal을 읽을 수 없다. 다음 활성 구간 지표가 없는 상태에서 KIS 부하나 minute timer 성능 개선을 주장할 수 없다.
- 후속 개선: KST 17:00 이후 보호 journal 접근을 확보해 실제 실행 자료를 수집하고, 반복 확인된 오류·병목만 수정·재측정한다.

## CI-2026-12-15-003 — 미국 1분 OBV/ADL 예약 주기와 내부 실행 인증

- 발견일: 2026-12-15
- 영역/API: `deploy/oci/stockman-cron.timer`, `stockman-us-minute-obv-adl.timer`, `POST /api/cron/us-minute-obv-adl`
- 문제와 사용자 영향: OBV/ADL module은 `intervalSeconds=60`, top 100, concurrency 최대 8을 설정했으나 hourly shared cron 후반에 호출돼 실제 알림과 진단 갱신이 한 시간 이상 늦어질 수 있었다. 동일 POST route에는 CRON_SECRET 검사가 없어 외부 요청자가 예정 외 KIS/DB/Discord 실행을 일으킬 수 있었다.
- 근본 원인 및 관측 한계: interval 설정과 OCI timer 주기를 다른 파일/계층에 나눠 두고 `cron:check`가 minute job과 hourly job 간격 parity를 검사하지 않았다. middleware는 request id만 처리한다. 악용 여부 또는 실제 공급자 호출량은 확인하지 않았다. 사용자 가격 감지는 별도 minute RSS timer가 이미 호출한다.
- 우선순위와 이유: 높음. 알림 속도·장애 관찰 주기와 내부 실행 endpoint 보안에 직접 영향을 준다.
- 측정 근거: `feature-module-settings.ts`의 US minute OBV/ADL interval 60초/100종목 설정, `stockman-cron.timer` hourly cadence, route의 cron auth 부재, scanner bounded concurrency≤8, shared KIS throttle≤10 TPS.
- 목표 및 수용 기준: 전용 분당 timer를 설치하고 route의 60초 schedule/feature guards를 통과시킨다. 인증 없는 POST는 settings/DB/KIS 전에 401이어야 한다. 장중 활성 운영 run이 중첩 없이 예정 cadence에서 완료되며 safe timing/failure metrics를 제공해야 한다.
- 수정 범위: 전용 `oci-us-minute-obv-adl-cron.sh` + service/timer로 분리하고, hourly pipeline 호출을 제거한다. runner는 CRON_SECRET으로 요청하고 제한된 safe summary만 남긴다. auth audit, activation rollback/diagnostics, deployment archive 및 구조 audit을 갱신한다.
- 재발 자동 감지 방법: route auth test와 `audit:bearer-auth`가 missing guard를 실패시키고, `cron:check`가 1-minute timer, bounded authenticated runner, KIS throttle, activation/package wiring과 hourly separation을 검증한다.
- 배포 후 비교할 지표: trigger 시작 간격, scanner duration, concurrency overlap, instrument success/failure, failure code, fetch p50/p95, provider rate-limit count, Discord status.
- 상태: PARTIAL — 코드 검증과 배포 뒤 timer active check가 필요하며, 장중 성능·rate-limit 효과는 다음 session 관측을 기다린다.
- 남은 위험: 장중 100종목×매분 요청은 공용 throttle을 사용하지만 외부 호출/타 서비스와 합산된 KIS 부하는 운영에서 측정해야 한다. 실행시간이 60초 이상이면 timer는 중첩을 피하고 다음 기회를 지연시킬 수 있다.
- 후속 개선: 분당 timer 배포와 active 확인은 완료했다. 다음 활성 window에서 보호된 `GET /api/debug/daily-cache-status?market=US&includeServerLogs=true&logsOnly=true&logUnit=stockman-us-minute-obv-adl.service`로 safe summary를 읽고 cadence·실행시간·실패 category를 확인한다. 고부하 또는 interval 초과가 반복되면 종목 수·필요 데이터량·공급자 제한 근거를 함께 계측해 조정한다.

## CI-2026-12-15-002 — 미국 1분 OBV/ADL 실패 분류와 fetch 지연

- 발견일: 2026-12-15
- 영역/API: `lib/us-minute-obv-adl.ts`, `GET /api/health`, `/health-check`
- 문제와 사용자 영향: 운영 health에서 118개 중 90개가 실패로 집계됐지만 보호된 journal 조회는 `JOURNAL_READ_TIMEOUT`으로 개별 원인을 제공하지 못했다. 스캐너는 provider 응답 오류를 빈 봉 부족으로 오분류할 수 있었다.
- 근본 원인 및 관측 한계: scan 경로가 turnover fetch의 HTTP/provider 상태를 평가하지 않고 봉 계산을 실행했으며 catch 예외 원문을 결과로 돌려줄 수 있었다. journal timeout으로 운영의 90건 각각의 원인은 미확정이다. 확인된 것은 코드의 실패 분류 결함이며 실제 KIS 장애 원인은 아니다.
- 우선순위와 이유: 높음. 건강 상태의 90/118 실패가 데이터 부족인지 token/provider/timeout/network인지 알아야 장애 대응 및 반복 API 지연을 줄일 수 있다.
- 측정 근거: 운영 health 28 success/90 failure, instrumentCount 118. 상세 service journal은 두 unit 모두 read timeout. 변경 전에는 개별 KIS 요청 latency histogram 및 안전한 provider code aggregate가 없었다.
- 목표 및 수용 기준: 다음 활성 실행에서 failure code 및 요청 지연 통계를 제공해 지배 실패 원인을 분리한다. 원인 식별 뒤 해당 경로를 최소 수정하고 동일한 universe/schedule 조건의 반복 실행에서 실패율·지연 감소를 확인한다.
- 수정 범위: 응답 HTTP/KIS 오류를 봉 부족과 분리하고, KIS timeout/request/token class, per-request duration, fetch total/p50/p95, whole-run duration을 수집한다. raw provider/error message는 반환하지 않고 안전한 code 집계만 health에 허용한다.
- 재발 자동 감지 방법: OBV/ADL scanner 및 health serializer tests가 오류 분류, 봉 부족 구분, 예외 원문 제거와 allowlisted metric serialization을 검사한다. 배포 후 failureCodeCounts/providerMessageCodeCounts와 latency summary를 비교한다.
- 배포 후 비교할 지표: instrument success/failure, 각 failure code count, safe provider code count, fetch p50/p95, total duration.
- 상태: PARTIAL — 전체 게이트와 운영 배포/health SHA 확인 완료. 다음 활성 스케줄의 실패 category·지연 관측과 원인별 개선 효과 검증은 대기.
- 남은 위험: journal timeout이 계속되면 개별 실패 로그의 원인 분석은 막힌다. 기록된 원인이 실제 공급자/네트워크 문제라면 계측 변경은 실패율 자체를 개선하지 않는다.
- 후속 개선: 전체 deploy verify와 정식 배포 뒤 다음 활성 스케줄에서 안전 metric을 수집한다. 주된 원인을 확인한 뒤 운영 조건을 맞춰 다시 측정한다.

상태가 `완료`로 끝나는 기능은 없다. 배포된 기능은 항상 운영 관찰 대상이며, 관찰 결과는 개선 백로그의 입력이 된다.

### CI-2026-12-14-001 — 미국 일봉 underfilled 계획 병목·오류 진단

- 발견일: 2026-12-14
- 영역/API: `lib/us-daily-price-cache-warm.ts`, protected `GET /api/debug/daily-cache-status?market=US`, UUID `GET /api/public/daily-cache/refresh/status`
- 문제와 사용자 영향: US 일봉 약 4,820종목 run의 underfilled planning이 run `480185`에서 287.175초, `487933`에서 553.335초, `488049`에서 645.204초였다. `487933`의 gap/failure는 다음 실행에서 모두 해소됐으나 planning 지연은 반복된다.
- 근본 원인 및 관측 한계: underfilled SQL은 종목별 35개 유효 봉 및 빈 raw payload 여부를 상관 하위쿼리로 검사한다. 세부 IO/scan 원인을 확인할 운영 실행계획은 아직 없다. `487933`의 단일 실패는 aggregate `OTHER`이며 journal timeout으로 원문을 복구하지 못했다.
- 우선순위와 이유: 높음. `488049`에서 데이터 정합성은 회복됐으나 반복 planning 비용만 10분 45초로 전체 32분 51초 run의 상당 부분을 차지했다.
- 측정 근거: `480185`는 4,820 대상, 481,573봉, 7,282행 변경, 1,673.3초. `487933`은 4,819/4,820 success, 481,561봉, 18,625행 변경, 2,609.8초. `488049`은 4,623/4,820 due 종목 성공, failure 0, 462,300봉, 4,625행 변경, 1,971.9초. 두 최신 run의 처리 행 규모가 달라 전체 wall time을 직접 비교하지 않는다. `488049` AMS 223/223, NAS 2,926/2,926, NYS 1,671/1,671 최신일 `20261214`.
- 목표 및 수용 기준: 동일 대상/timeframe 및 비슷한 변경 행 수에서 30분 이내, 실패 0, NAS/NYS/AMS 최신일 coverage 각각 100%. underfilled scan은 계획/실행 비용이 확인된 뒤 기준보다 감소해야 한다.
- 수정 범위: phaseElapsedMs progress, 보호 recent-run summary의 planning duration allowlist, public status 숫자 serializer를 구현해 배포했다. 이번 반복 run으로 계측 효과는 확인했으며 쿼리·인덱스 실행계획 기반 최적화는 다음 조치.
- 재발 자동 감지 방법: run `status`, failureCount, per-market latestDateCount, underfilledLookupDurationMs, p95 및 locks를 terminal까지 확인한다. `OTHER` 분류를 보호 진단에서 허용된 안전 class로 더 구체화한다.
- 배포 후 비교할 지표: planning subphase duration, worker total duration, changed rows, fetch/save p50/p95, 실패/재시도 class, market latest-date coverage.
- 상태: PARTIAL — 분기 병목 원인 및 V190 수정 배포 완료, 동일 규모 운영 성능 검증 대기.
- 개선 반영: commit `864f9248`, OCI Deploy `49211787464` 성공; health 200/status=ok, 적용 SHA 확인.
- 후속 개선: `487933`의 PARTIAL은 run `488049`에서 recovery되어 4,623 due 성공·failure 0·전 시장 최신일 coverage 100%로 확인됐다. 다만 underfilled lookup은 645.204초로 반복됐다. 실패 분류는 보호 집계 `OTHER`로 남아 원인 미확정. 동일 worker SQL로 보호된 read-only EXPLAIN 경로를 추가하고 계획과 기존 인덱스 비용을 확인한 뒤 최적화한다.
- 남은 위험: 매 실행 9–11분 planning 비용으로 30분 목표 미달 가능성이 높다. 실행계획 전에는 원인별 scan 비용·쓰기 부하를 알 수 없으며, 새 대형 인덱스는 여전히 보류한다.
- 계획 수집 경로: authenticated `GET /api/debug/daily-cache-status?market=US&underfilledPlanOnly=true`는 worker와 공유하는 `buildUsUnderfilledDailyWarmQuery()`의 동일 SQL을 `EXPLAIN (FORMAT JSON)`으로만 계획한다. `underfilledPlanCandidate=grouped`는 worker와 동일한 공식 종목 적격성/유효 봉 규칙의 grouped single-pass 후보를 계획할 뿐 worker를 변경하지 않는다. 응답은 node/relation/index 이름 및 planner estimated cost/rows/width allowlist다. raw predicate, output/ticker, SQL, error message는 응답하지 않고 `ANALYZE`도 실행하지 않는다. PostgreSQL 문서상 일반 `EXPLAIN`은 planner가 만든 계획을 표시하고 실제 실행/IO runtime을 측정하지 않는다. 따라서 후보의 추정 비용만으로 실행시간 개선을 주장하지 않고, 구현 전에 실제 계획과 별도 통제된 D-only run으로 검증한다. [PostgreSQL EXPLAIN](https://www.postgresql.org/docs/current/sql-explain.html).
- 운영 관찰: correlated plan root estimated cost 1,831,223.74/rows 71; universe active-common index scan과 candle derivation index-only 및 candle lookup index scan을 선택했다. grouped candidate root estimated cost 321,159.14/rows 63이며 candle Seq Scan→aggregate/sort/parallel gather→merge join을 선택했다. 플래너 cost만 보면 grouped가 82.5% 낮지만 candle table live estimate는 2,566,233 rows, candidate valid-D scan estimate는 29,420 rows로 약 87배 차이가 있다. table 3.24GB, index 2.15GB, all-visible 99.71%, `pg_stat_statements` 미사용. 두 plan은 모두 non-ANALYZE라 실제 runtime/IO를 보여주지 않고, grouped candidate는 full relation scan과 group/sort 비용이 있다. worker 교체 및 대형 추가 인덱스는 보류하고, stats source/age/target을 확인한 뒤 비운영 benchmark로 runtime을 검증한다.
- 통계 원인 구분을 위해 protected `exportStorageOnly=true`에는 `pg_stat_user_tables`의 manual/auto analyze 시각, `n_mod_since_analyze`, analyze counts, `pg_class.reltuples` 대비 `n_live_tup`, candle의 `market/code/timeframe/candle_date` `pg_stats` numeric summary와 `attstattarget`만 추가한다. MCV 값, histogram 경계, SQL 표현식, ticker는 반환하지 않는다. 이 경로는 읽기 전용이며 ANALYZE나 통계 변경을 실행하지 않는다. PostgreSQL 문서: [`pg_stat_all_tables`](https://www.postgresql.org/docs/current/monitoring-stats.html), [`pg_stats`](https://www.postgresql.org/docs/current/view-pg-stats.html).
- 운영 통계 관찰: last autoanalyze `2026-12-06T17:14:22Z`, `n_mod_since_analyze=139,559`(live estimate 2,566,233의 5.44%), manual analyze 없음. timeframe distinct 3. Threshold/scale factor override와 D/W/M 분포는 아직 노출하지 않아 autoanalyze threshold 미도달인지, D row fraction/quality-filter selectivity 오추정인지 분리되지 않았다. 다음 route 증분은 table reloptions 및 server defaults에서 analyze threshold/scale만 허용해 반환하고, timeframe MCV는 알려진 D/W/M 코드의 빈도/추정 행 수로 축약한다. 이로부터 전체 값 배열이나 code/ticker는 내보내지 않는다.
- 후속 진단 배포: protected storage 진단 route에서 `pg_stats` MCV anyarray unnest/type 및 alias 오류를 운영 SQLSTATE `42804`/`42846`/`42703`으로 순차 식별하고 수정했다. 현재 Deploy #1839 SHA 일치, health 200, endpoint 200. 운영에서 D/W/M 비중은 49.573%/27.840%/22.587%, 추정 행 1,272,167/714,439/579,626. autovacuum analyze 예상 threshold 256,674행 대비 변경 139,559행으로 trigger 미도달과 일치한다. grouped plan의 valid D rows 추정 29,420은 D MCV 행 추정치보다 약 43배 낮아 planner selectivity 오류가 확인됐지만, runtime 성능 원인은 아직 결론 낼 수 없다. production ANALYZE/worker 변경은 하지 않았으며 통계 조정 및 grouped 후보는 비운영 복제본 benchmark 뒤 검토한다.
- 최신 query evidence: Deploy #1839 protected plan route를 다시 조회해 기존 추정치(원 correlated 1,831,223.74 cost/71 rows, grouped 321,159.14/63 rows 및 Seq Scan 29,420 rows)가 현재도 그대로임을 확인했다. relation에는 D+close NOT NULL partial `us_daily_weekly_derivation_idx`가 216MB이고 본문 quality predicate는 포함하지 않는다. 새 predicate estimate endpoint 운영 조회에서 timeframe-only 1,272,167, date regex 1,272,098, basic numeric 1,271,565, full-valid 29,420으로 줄었다. 문자열 형식과 단순 양수 범위 검사는 행추정을 거의 바꾸지 않으나 나머지 품질 검사 조합은 약 97.7% 감소시킨다. 날짜 calendar/finite numeric/OHLC consistency 추정을 각각 비교하도록 동일 production calendar SQL 조각을 재사용하고 7단계로 넓혔다. `EXPLAIN (FORMAT JSON)`만 사용하고 ticker/SQL/predicate/ANALYZE는 반환·실행하지 않는다. 다음 배포 뒤 조건별 estimates를 확인한 뒤 비운영 runtime 실험 범위를 좁힌다.
- 세부 estimate: Deploy #1842에서 calendar-valid 개별식은 265,035행, finite numeric 1,270,964행, OHLC consistency 58,897행, 전체 품질 predicate 29,420행으로 추정됐다. 달력과 OHLC consistency가 각각 planner 추정에 큰 감소를 만들지만 서로 독립 추정이라 combined result의 원인은 단일 조건으로 확정되지 않는다. 실제 25개 ticker hash sample을 사용해 worker와 동일한 underfilled EXISTS predicate를 실행하는 보호 프로파일 경로 `underfilledSampleAnalyzeOnly=true`를 추가했다. `BEGIN READ ONLY` + transaction-local 15s statement timeout 안에서만 `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)`를 수행하며 응답은 ticker/SQL/predicate를 제거한 plan node rows/loops/buffers와 execution time allowlist다. 이는 작은 deterministic sample runtime이지 전체 4,820 ticker workload의 대체 근거는 아니며, full run 전 실제 row pattern/비용을 판별하는 기준점이다. 관련 공식 명세: [PostgreSQL EXPLAIN](https://www.postgresql.org/docs/current/sql-explain.html), [transaction modes](https://www.postgresql.org/docs/current/sql-set-transaction.html), [SET/statement_timeout](https://www.postgresql.org/docs/current/runtime-config-client.html#GUC-STATEMENT-TIMEOUT).
- bounded profile 실측(Deploy #1843, verified SHA `c0ca61af`, 후속 통계는 #1844): deterministic sample 25종목 실행 6,543.6ms 및 반복 조회 7,543.1ms, 결과 24종목 underfilled, top plan shared hit 922–924/read 4,371–4,380 blocks. candle validity Index Only Scan은 estimated 4 rows vs actual 35 rows × 25 loops, index `us_daily_weekly_derivation_idx`; raw_payload lookup Index Scan은 1 row × 25 loops, 2,966–2,967 shared read blocks, `Rows Removed by Filter=167` aggregate. 두 run 사이 결과가 근접해 raw payload lookup의 긴 탐색과 cold/read I/O가 underfilled 비용의 유력 후보지만 sample이 25 ticker뿐이고 ticker plan은 aggregate라 full workload 인과·latency로 일반화하지 않는다. history-count와 empty-payload 조건 각각을 같은 deterministic sample에서 분리 profile하도록 `underfilledSamplePart=short_history|empty_payload` 옵션을 추가한다. 프로덕션 worker SQL·인덱스·DB 통계는 수정하지 않았다.
- 분기별 bounded profile은 short-history 0/25, 100.2ms; empty-payload 24/25, 1,719.9ms를 보였다(Deploy #1845/SHA `ff09209b`). V90 legacy backfill의 빈 raw payload가 최근 KIS 응답 범위 밖에서 계속 남는 구조를 확인했다. V190은 성공한 D fetch/save 뒤 종목별 분류 fingerprint 상태를 일봉 lane 끝에서 한 번의 batch upsert로 기록해 종목별 DB 왕복을 추가하지 않고 동일 분류의 빈 과거 payload가 전체 이력을 매시간 반복 탐색하는 것을 방지한다. fingerprint가 변경되면 재검사하고, 실패 경로는 기록하지 않는다. 35봉 부족 조건과 신규 종목 판정은 유지한다. 새 상태 테이블은 ticker당 한 행이며 신규 candle index는 없다.
- 배포 결과: commit `b918c92196b11c8ea6a4bb03e7f0b2e1c00d9366`, OCI Deploy #1846 (`49286764888`) 성공. `/api/health` 200/status=ok 및 `/health-check` SHA 일치. protected `underfilledPlanOnly=true`는 `executed=false`/`explainAnalyze=false`로 성공해 V190 relation 및 새 SQL 문법을 계획했다. post-activation US refresh/worker locks는 false.
- diagnostic regression 수정 및 배포: 배포 뒤 25-stock `empty_payload` profile이 SQLSTATE `42703`을 반환했다. profile `sample_universe` CTE에 fingerprint input fields 투영이 빠진 원인을 고치고 테스트로 고정했다. targeted 39/39/full deploy:verify 통과 후 commit `c08b5c74125bdc8c034315f74fcf482b7ed5e8b2`, OCI Deploy #1848 성공, live health/SHA 확인. 당시 state relation은 0 rows였고 pre-state sample은 empty payload 24/25였다. 첫 성공 D lane 이후 결과는 아래 run `489098` 관측을 참조한다.
- 회귀 자동 감지: `us-daily-price-cache-warm.test.ts`는 worker 및 bounded sample SQL이 raw payload backfill state와 eligibility fingerprint를 사용하고 short-history 규칙을 유지하는지 확인한다. 배포 후 V190 적용 및 lock-free condition을 확인하고 동일 universe D-only 실행에서 underfilled duration, total duration, failure, changed rows, NAS/NYS/AMS coverage를 비교한다.
- V190 첫 D-only 전수 운영 측정(#1849/SHA `79f4cdd0`, run `489098`): 4,820/4,820 success, failure 0, 481,661봉 처리·9,473행 변경, concurrency 4, 3,486.82s(58:06.82). Planning 957.949s 중 underfilled lookup 943.467s(98.5%). AMS 223/223, NAS 2,926/2,926, NYS 1,671/1,671은 모두 `20261214` 최신일·gap 0. 이전 run `488049`는 4,623 success/4,625 writes/1,971.38s로 처리량과 변경량이 달라 full wall-time을 직접 비교하지 않는다.
- 상태 적재 뒤 같은 hash sample profile의 empty-payload 매치는 24/25에서 1/25, combined 80.3ms, short-history 311.2ms로 관측됐다. 이는 V190 state가 동작한다는 sample evidence이나 전체 worker runtime을 증명하지 않는다. 실제 첫 전체 실행의 underfilled 단계는 이전보다 길었으며 30분 목표는 미충족이다.
- correlated plan-only cost는 1,881,936.93/71 estimated rows, grouped 후보는 321,159.14/63 rows다. grouped plan은 candle relation Seq Scan과 aggregation을 사용하고 실제 행 선택도 추정이 크게 낮을 수 있어 cost 비교는 runtime 개선 근거가 아니다. grouped candidate에 fingerprint join을 추가해 worker semantics를 맞추고 deterministic 25종목의 bounded read-only EXPLAIN ANALYZE 비교를 만든다. profile 성공 후에도 full worker SQL 교체 전까지 execution cost, coverage, memory/temp IO 위험을 검토한다.
