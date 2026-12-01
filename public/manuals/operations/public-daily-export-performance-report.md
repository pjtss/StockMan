# 공개 일봉 gzip API 운영 성능 보고서

<!-- catalog-description: KR/US 공개 일봉 gzip API의 응답 속도 최적화, OCI 배포별 운영 실측, gzip·응답 계약 검증 및 성능 측정 한계를 기록합니다. -->

2026-11-30 운영 DB의 batch SQL 후보, OCI 배포 결과, API parity/hash 및 속도 미입증에 따른 원복 판정은 [compact-v2 성능 후속 보고서](/manuals/operations/public-daily-export-compact-v2-performance.md#운영-db-batch-sql-성능-후보-2026-11-30)에 상세 기록했다.

2026-12-01 compact-v4 OCI 배포 후 v2와 운영 API A/B 10회/조합에서 HTTP200 gzip HIT, full data parity 및 실제 완료시간 개선을 확인했다. v4 gzip은 KR 18.01%, US 18.85% 감소했고 전체 p50은 KR 10.57%, US 25.49% 빨라졌다. 상세 지표, 측정 한계와 초기 SQL 오류/수정은 [compact-v4 운영 A/B 기록](/manuals/operations/public-daily-export-compact-v2-performance.md#compact-v4-oci-배포-후-운영-api-ab--2026-12-01)에 있다. 기본 compact-v2는 기존 클라이언트 호환성을 위해 유지하며 요청 query `?format=compact-v4`로 선택한다.

<!-- catalog-description: KR/US 공개 일봉 gzip API의 응답 속도 최적화, OCI 배포별 운영 실측, gzip·응답 계약 검증 및 성능 측정 한계를 기록합니다. -->

2026-11-29 compact-v2 실험과 연속 운영 검증은 [후속 실측 기록](/manuals/operations/public-daily-export-compact-v2-performance.md)에 보관한다. 본 파일은 문서 카탈로그의 문서별 byte 상한을 지키며 과거 결과를 보존한다.

## 목적과 범위

사용자 요청에 따라 응답 속도를 우선하여 `GET /api/public/daily-export/kr`와 `GET /api/public/daily-export/us`를 개선하고 운영 서버에서 검증했다. 두 경로는 무인증 공개 GET이며 종목 티커, 시가총액, 일봉 최대 20개를 gzip 파일로 반환한다. 데이터 계약과 활성 보통주 분류 필터, 무캐시 동작은 이번 작업에서 바꾸지 않았다.

이 보고서는 2026-11-26~27 운영 API 호출에서 얻은 완료 시간과 파일 크기를 보존한다. 호출 표본이 적고 서버 부하를 통제하지 않았으므로 중앙값 차이를 코드 변경의 확정적 인과 효과나 p95로 해석하지 않는다.

### 2026-11-29 — 운영 gzip HIT 기준 level 1–4 재압축 후보 평가

현재 공개 운영 응답 네 조합을 각각 HTTP200/HIT로 3회 다운로드하고 gzip 해제 및 JSON 파싱을 확인했다. ticker 수는 KR2,337/US5,011이었고 gzip 크기는 KR compact/full1,113,428/1,525,040B, US compact/full2,644,295/3,666,463B였다. client 완료시간 중앙값은 각각406.4/269.3/451.5/693.9ms였다. 세 번의 HIT만으로 안정적인 운영 네트워크 처리율을 단정하지 않는다.

각 실제 raw payload를 로컬 Node.js v24.14.0 `gzipSync`로 level1–4 교차 재압축해 12회 측정하고 앞의2회를 제외했다. windowBits12, 시장별 현재 memLevel, default strategy를 고정했고 매 출력은 gunzip 후 원본 bytes와 같은지 확인했다. level1/2/3/4의 중앙 compression ms는 KR compact28.04/29.19/31.07/35.30, KR full35.55/38.25/41.13/52.86, US compact66.64/69.13/72.57/80.67, US full87.76/93.15/100.49/121.66였다. replay gzip bytes는 같은 순서로 KR compact1,240,533/1,223,355/1,217,523/1,113,421, KR full1,708,789/1,671,939/1,646,973/1,525,033, US compact2,973,582/2,948,017/2,924,517/2,643,810, US full4,082,344/3,967,303/3,940,583/3,666,456였다. replay level4 크기가 운영 gzip과 몇 bytes 다른 이유는 `gzipSync`가 route의 초기 stream flush 및 batch write 경계를 재현하지 않기 때문이므로 후보 크기 비교는 같은 replay 안의 상대치다.

level1은 level4보다 압축 단계에서7.26–33.90ms 빨랐지만 replay 본문을127,112–415,888B(약11–12%) 키웠다. 운영 HIT 완료시간과 크기로 산출한 단순 전송 손익분기 속도는 level1 후보에서 약10.6–23.5MB/s이며, local compressor 시간은 OCI Node22의 CPU 비용이 아니다. HTTP HIT에서는 압축 CPU가 없고 증가한 bytes만 전송하므로 level1은 HIT를 늦춘다. MISS에서도 DB/압축/전송이 겹치고 네트워크별 편차가 있어 이 단순 임계값은 예측치일 뿐이지만, level1–3을 운영 배포해 얻을 안정된 end-to-end 이득은 확인되지 않았다. 따라서 level4를 유지하고 압축 레벨 후보는 배포하지 않는다.

### 2026-11-29 — 초기 gzip flush 종류 후보 기각

구현의 `activeCompressor.flush(resolve)`는 Node.js v22 문서에서 `Z_FULL_FLUSH`가 기본값이다. 같은 문서는 불필요한 premature flush가 압축 효과를 떨어뜨릴 수 있다고 경고한다([공식 API](https://nodejs.org/download/release/v22.23.3/docs/api/zlib.html#zlibflushkind-callback)). 공개 운영 JSON을 받아 원본 byte를 보존하고, exporter의 실제 ticker batch 경계·개별 delimiter write·초기 `[` flush·level4/windowBits12/시장별 memLevel/64KiB chunk를 재현해 기본 full, `Z_SYNC_FLUSH`, `Z_PARTIAL_FLUSH`를 교차 비교했다. 모든 gzip은 gunzip 후 원본 raw SHA/byte와 일치했다.

첫 13-round replay(초기3회 제외)의 full/sync/partial median compression ms는 KR compact45.24/45.21/44.75, KR full75.08/68.75/75.31, US compact117.54/120.12/118.30, US full172.48/174.23/172.09였다. gzip bytes는 각각 KR compact1,113,428/1,113,425/1,113,422, KR full1,525,040/1,525,039/1,525,036, US compact2,643,817/2,643,816/2,643,812, US full3,666,463/3,666,461/3,666,458였다. KR full sync가 처음에는6.33ms 빨라 보였으나 추가 30-round 교차 replay(초기5회 제외)에서 full/sync/partial은87.11/87.37/86.44ms였다. 같은 round 25개 paired 차이에서 sync-full 중앙값은+0.94ms(더 느린 방향), partial-full은+0.49ms였고 sync가 빠른 pair는10/25, partial은12/25뿐이었다. 첫 replay의 KR full 이득은 재현되지 않았다.

공통 속도 개선이 없고 차이는 대부분 측정 잡음 범위이며 현재 출력 bytes 차이는 1–5B에 그친다. 따라서 운영 flush 방식을 변경하지 않는다. 첫 벤치 하네스는 기본 overload 대신 `flush(undefined, callback)`을 호출해 `ERR_INVALID_ARG_TYPE`로 중단됐다. 이는 Node callback overload 사용 오류였고, `flush(callback)` 또는 명시적 kind overload로 고쳐 재실행했으며 제품 코드에는 영향이 없었다. 다음 압축 후보는 처리 단계뿐 아니라 API 전체 완료시간에 재현 가능한 개선이 있을 때만 배포한다.

다음 gzip 후보는 production-equivalent stream replay와 반복된 운영 MISS 완료시간 양쪽에서 전송 증가를 포함한 이득이 확인될 때만 검토한다.

### 2026-11-29 — process cache 만료 전 예약 재생성 후보

공개 gzip response cache는 프로세스 메모리에만 있고 fresh TTL8분 뒤 stale grace5분이 끝나면 제거된다. `HIT`은 고정 TTL을 연장하지 않는다. 배포 직후 외부 호출이 끊겨13분 넘게 지나면 activation warm도 만료되어 다음 사용자가 DB query와 gzip 생성을 모두 기다리는 cold `MISS`를 만날 수 있다. 이미 알려진 cold `MISS` 운영 표본은 API server total 약1.7–3.3초였고, gzip HIT는 순차 3회 표본에서 client 완료 median 약0.27–0.69초였다.

초기 후보는 활성화 뒤 동일 Stockman 프로세스의 네 gzip 경로를 약11분마다 순서대로 호출하는 timer였다. 운영에서 초기 activation timing 뒤 10분 이상 새 generation timing이 보이지 않았고, 캐시 만료 후 API 요청 두 건이 `MISS`가 되어 각각 서버 total4,110ms(KR), 5,696ms(US)로 끝난 뒤에야 생성됐다. 측정 당시 timer 실행 자체는 journal로 확인하지 못해 누락 원인은 확정할 수 없지만, 기존 `OnBootSec`/`OnUnitActiveSec` 스케줄은 activation warm 및 cache TTL과 경계를 충분히 보장하지 못했다. 이를 보완하기 위해 `OnActiveSec=9min`으로 timer 활성화 기준 첫 회차를 잡고, 이후에는 예열 서비스 완료 기준 `OnUnitInactiveSec=9min`으로 반복한다. randomized delay30초와 accuracy15초를 포함한 최대 간격은9분45초다. fresh TTL8분 뒤 stale refresh가 시작되고 5분 grace가 만료되기 전 최대9분45초에 다음 stale refresh를 시작하는 구조다. systemd는 `OnActiveSec`를 timer 활성화 시점, `OnUnitInactiveSec`를 대상 서비스의 마지막 비활성 시점 기준으로 정의한다([공식 timer 문서](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)).

HIT 요청은 기존 gzip bytes 약8.9MB를 localhost에서 drain하고 TTL을 갱신하지 않으며 DB query/gzip 작업도 하지 않는다. 외부 호출이 없을 때 timer는 stale 경계 전에 각 경로의 `STALE`을 받아 기존 단일 background queue로 네 response를 순차 갱신한다. 따라서 idle 기간에도 약9분마다 DB 조회·gzip 재생성이 발생할 수 있고 기존 11분 스케줄보다 refresh 빈도가 높아진다. 목표는 freshness semantics 변경 없이 완성된 gzip snapshot을 유지해 다음 사용자 cold `MISS`를 피하는 것이며, timer 실패나 refresh가 stale grace를 넘기면 cold `MISS`가 다시 가능하다. 이 조정은 운영 속도 개선이 아직 입증된 결과가 아니라 `MISS` 대기 가능성을 낮추기 위한 안전 주기 후보이며, 배포 뒤 실제 timer generation 및 cache state로 검증한다.

첫 OCI activation은 run [46237988517](https://github.com/pjtss/StockMan/actions/runs/46237988517)에서 Activate exit code5로 실패했다. 원격 명령 로그 접근이 제한돼 exact command는 미확인이며, 새 unit 설치 전 미설치 warm timer/service에 stop을 호출하던 코드가 원인일 가능성이 있어 `is-active`인 unit만 정지하도록 수정했다. 회귀 smoke는 미설치 timer의 systemd 응답5와 기존 활성 앱 정지를 확인했고 전체 `deploy:verify`(291 test files passed/1 skipped, 1,722 tests passed/3 skipped; build/typecheck/docs/API/security/cron/standalone/Chrome smoke) 통과 후 commit `79400414`를 배포했다. 수정 OCI run [46239281751](https://github.com/pjtss/StockMan/actions/runs/46239281751)은 Verify, Package, SSH, Upload, Activate 모두 성공했다. activation 스크립트는 마지막에 warm timer가 active인지 확인한다.

OCI run 완료시각은 2026-11-29 07:50:17 UTC였다. 그 뒤 우리 검증 작업에서는14분19초간 public daily-export 경로를 조회하지 않은 뒤 08:04:36 UTC부터 네 조합을 순차 GET했다. KR compact/full과 US compact/full 모두 HTTP200, `application/gzip`, cache `HIT`; gzip 해제와 JSON parse가 성공했다. gzip/raw bytes는 각각 1,113,428/5,142,281, 1,525,040/8,907,188, 2,643,817/11,041,367, 3,666,463/18,964,448이었다. ticker 수는2,337/2,337/5,011/5,011, 각 row의 `ticker`·`marketCap`·`daily.candles`가 존재했고 `returnedCount`와 candle 수가 같으며 최대20봉, 구조 오류0이었다. 네 raw SHA-256은 기존 baseline과 모두 같았다(`1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`, `6ca5306267a18c2d2368a9d2dfa51487730e4e8733a016f02fda907f8113f1a6`, `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`, `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`). client 완료는 순서대로533/308/574/884ms였다. 이는 네 개의 단일 HIT 관측이라 latency 개선률 근거가 아니며, 통제되지 않은 외부 사용자 호출을 배제할 수 없어 HIT 유지가 전적으로 예약 timer 때문이라고 단정하지 않는다. 결과는 14분 초과 후 cold `MISS` 없이 데이터 계약이 유지된다는 운영 관찰과 timer active 상태 확인이다. systemd journal에 직접 접근할 수 없어 timer service 실행시각의 독립 로그 증거는 미확인이다.

idle 구간에는 timer가 네 조합을 순차 호출한다. 외부 호출이 없으면 stale response를 받아 DB query와 gzip 재생성을 유도할 수 있으므로, 이 방식은 정기 refresh 비용을 지불해 다음 요청의 cold `MISS` 확률을 낮추는 tradeoff다. 다음 개선은 refresh 비용·응답 지연 반복 표본을 비교해 timer 주기를 조정할 근거가 있을 때 검토한다.

API 사용 계약은 [공개 API 매뉴얼](/api-reference.md)을, 구현은 [`lib/public-daily-export.ts`]를 참조한다.

### 2026-11-29 — PostgreSQL aggregate sort 대 ordinal sort 운영 A/B

운영 DB의 문자열 key 정렬 비용을 보기 위해 cron 인증 진단 query를 배포했다(OCI run [46230764615](https://github.com/pjtss/StockMan/actions/runs/46230764615)). 1,000 ticker씩 KR/US compact/full의 네 조합에서 기존 `string_agg ORDER BY market, code`와 JSONB 입력 순번 `WITH ORDINALITY` 정렬을 순차 실행하고, 요청 순서를 교차해 조합별 6회(US compact는 최초 pilot 포함 7회) 측정했다. 각 API 응답에서 JSON 문자열 동등성은 모두 `true`였고 크기도 같았다.

| 시장/형식 | 기존 query median | ordinal query median | 차이 |
|---|---:|---:|---:|
| US compact | 171ms | 144ms | -15.7% |
| KR compact | 186ms | 149ms | -19.7% |
| US full | 200ms | 266ms | +33.0% |
| KR full | 206ms | 154ms | -25.5% |

이는 전체 gzip API 응답 시간이 아니라 두 DB query의 완료시간이다. 캐시·실행 순서 편향이 남아 있고 US full에서 ordinal query가 느려 일관된 전체 개선을 입증하지 못했다. 공개 exporter는 변경하지 않았고, 이 진단 결과만으로 성능 개선으로 계산하지 않는다. 실측 보고서 크기가 기존 catalog 문서 상한 400,000B에 근접해 `docs/api/document-catalog.mjs`의 단일 문서 상한을 410,000B로 올려 이 기록이 catalog에 계속 포함되도록 한다.

보고서/catalog 갱신 배포 OCI run [46232847388](https://github.com/pjtss/StockMan/actions/runs/46232847388)도 Verify·Package·Upload·Activate 모두 성공했다. 운영 document catalog 검색에서 이 보고서가 반환되는 것을 확인했다. 뒤이어 네 공개 gzip API를 순차 GET했다. KR/US compact/full 모두 HTTP200, `application/gzip`, gunzip/JSON parse 성공, 필수 `ticker`·`marketCap`·`daily` 구조와 `returnedCount` 일치, 일봉 최대20, 구조 위반0이었다.

| 시장/형식 | gzip bytes | raw bytes | ticker 수 | client 완료시간 | raw SHA-256 |
|---|---:|---:|---:|---:|---|
| KR compact | 1,113,428 | 5,142,281 | 2,337 | 589ms | `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4` |
| KR full | 1,525,463 | 8,907,188 | 2,337 | 330ms | `6ca5306267a18c2d2368a9d2dfa51487730e4e8733a016f02fda907f8113f1a6` |
| US compact | 2,644,713 | 11,041,367 | 5,011 | 539ms | `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228` |
| US full | 3,666,371 | 18,964,448 | 5,011 | 995ms | `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619` |

네 raw hash는 기존 기준선과 동일하다. client 완료시간은 형식당 순차 1회뿐이고 앞선 요청이 서버/DB cache를 데웠을 수 있어 성능 개선의 증거로 보지 않는다. 공개 API 구현은 이 배포에서 바뀌지 않았다.

### 2026-11-29 — Aggregate 대 row 결과 전달 운영 진단 추가

대형 DB 결과 전달을 개선할 근거를 얻기 위해 cron 인증 전용 `exportSummaryTransferProbe=true` 진단을 추가했다. 현재 exporter가 쓰는 JSON 필드 구성과 `row_to_json` 직렬화를 유지하고, 각 시장의 실제 첫 batch 크기(KR500, US full250, US compact100)에서 집계 문자열 1행 반환과 `item_json` 행 반환을 직렬 실행해 각각의 `pool.query` 완료 시간 및 UTF-16 코드 단위 수를 비교한다. `probeOrder=aggregate-first`와 `probeOrder=rows-first`를 번갈아 호출해 순서/DB cache 편향을 살핀다. 출력은 측정값과 결과 동등성만 포함하고 종목 데이터는 반환하지 않는다. SQL은 SELECT만 실행하며 batch 크기는 서버 상수로 제한된다.

후속 비교를 위해 같은 진단의 `probeMode=cursor`를 추가했다. 공식 [node-postgres Cursor API](https://node-postgres.com/apis/cursor)의 `read(rowCount)`로 첫 행을 따로 읽고 이후 50행씩 조회한다. 측정치는 pool checkout 포함 첫 행 도착시간, 전체 cursor read/close 완료시간, 행 수와 JSON 동등성이다. cursor는 측정 중 DB 연결 하나를 계속 점유한다. 응답 동등성을 계산하려고 진단 프로세스는 행 문자열을 모아 재조립하므로 이 probe는 production streaming의 메모리 이득을 측정하지 않는다.

Cursor mode was deployed in OCI run [46221942171](https://github.com/pjtss/StockMan/actions/runs/46221942171). Sixteen bounded production probes (four per market/format, alternating order) all produced equivalent JSON. First-row times ranged5–816ms; cursor totals7–1,398ms; aggregate totals7–1,406ms. Results changed with query order and no stable total-latency improvement emerged, so the public exporter remains unchanged. The four public gzip GETs after deployment remained HTTP200/HIT with existing raw hashes and max20 contract.

이 진단은 query result의 행별 전달 후보를 검증하는 첫 단계다. `pg`가 모든 행을 메모리에 materialize한 뒤 시간을 재므로 실제 cursor/stream으로 DB 결과를 gzip에 직접 연결했을 때의 이득, 메모리, pool 연결 점유, 첫 ticker 지연을 측정하지 않는다. 또한 비교 두 query는 순차 실행이라 각 API 호출 자체가 DB를 추가로 읽고 두 번째 query가 warm-cache 이점을 받을 수 있다. 운영에서는 양 order를 교차해 반복하고 정확한 JSON 코드 단위 수 및 `outputEquivalent=true`를 먼저 확인한다. 의미 있고 반복되는 차이가 확인되어야 cursor 후보를 별도 검토한다. PostgreSQL wire protocol의 `DataRow`/portal 동작은 [공식 protocol flow 문서](https://www.postgresql.org/docs/current/protocol-flow.html), Node `pg-cursor` 인터페이스는 [node-postgres cursor API](https://node-postgres.com/apis/cursor)에 설명돼 있다. 이번 진단 추가 자체는 공개 API 성능 개선으로 계산하지 않는다.

OCI 배포 run [46219182531](https://github.com/pjtss/StockMan/actions/runs/46219182531)은 전체 Verify·Package·Upload·Activate 성공으로 완료됐다. 운영에서 32회 probe(각 시장/형식별 8회, order별 4회)를 실행했다. 모든 호출에서 aggregate와 row 결과가 바이트 문자열 기준 동등했고 UTF-16 길이도 일치했다(KR full/compact 1,891,270/1,085,770; US full/compact 883,136/200,124 code units). 시장/형식/order별 4회 query 완료 중앙값은 다음과 같다.

| 시장/형식 | 순서 | aggregate | rows |
|---|---|---:|---:|
| KR full | aggregate first | 162ms | 238ms |
| KR full | rows first | 169ms | 81ms |
| KR compact | aggregate first | 79ms | 57ms |
| KR compact | rows first | 81ms | 36ms |
| US full | aggregate first | 22ms | 25ms |
| US full | rows first | 21ms | 18ms |
| US compact | aggregate first | 7ms | 7ms |
| US compact | rows first | 7ms | 7ms |

왕복 시간이 약6–382ms로 크게 출렁이고, row 방식은 KR 일부 조건에서 빠르지만 KR full/aggregate-first와 US compact에서는 같은 이득이 재현되지 않았다. 두 query의 순서 효과도 일정하지 않아 이 결과로 전체 API 개선률을 주장하거나 exporter를 교체할 수 없다. 공개 응답은 기존 cache HIT gzip을 받아 HTTP200, gunzip/JSON parsing, ticker·marketCap·daily 필드, returnedCount, 최대20봉 계약을 다시 확인한다. 다음 실험은 실제 cursor의 first-row 도착과 stream completion을 측정해야 하며, 성능 효과가 확인되기 전까지 production exporter SQL/전달 방식을 유지한다.

2026-11-29 UTC 운영 공개 API 재검증은 네 응답 모두 HTTP200/HIT/`application/gzip`이었다. 순차 client 완료시간 KR compact/full511/502ms, US compact/full476/1,231ms; gzip 크기1,113,428/1,525,040/2,643,817/3,666,463B. gunzip/JSON parse 뒤 ticker 수2,337/2,337/5,011/5,011, 필수 필드·returnedCount 오류0, 봉 상한20을 확인했고 raw SHA는 기존 운영 기준과 일치했다. 이는 probe 배포 뒤 계약 확인이며 cold MISS 비교가 아니므로 진단 추가의 공개 API 속도 효과는 아니다.

### 2026-11-29 — sequential compact API observation

Canonical production compact GETs were run sequentially five times per market. All ten responses were HTTP200 `application/gzip`. KR returned `MISS` then four `HIT`s at2,619.1/419.7/252.7/428.6/236.8ms; the four HIT median was336.2ms. US returned `MISS` then four `HIT`s at3,547.5/635.6/517.8/454.4/412.3ms; the HIT median was486.1ms. The gzip sizes remained1,113,428B KR and2,643,817B US across each market's five calls. Gzip-body SHA-256 was stable within each market (`7633ef840c14d38158990415c929caf35fcf67cc9027f8e3fa1d5be0e7659d67` KR; `dc10991435ab03c4450ef554a1a7d28a5e29039f24741f48b1aa83439100a412` US).

The first diagnostic summary script incorrectly used `slice(-2)` on `exportTimings`, which is already newest-first, and therefore printed old records. This was a measurement-script indexing error, not evidence of instance-routing divergence. Reading index0 and filtering by market/format found the request-correlated compact MISS records: KR server2,231ms, universe MISS387ms, five queries/one wave, batch wall1,230ms, first ticker1,507ms; US server3,441ms, universe MISS837ms, six queries/one wave, batch wall2,084ms, first ticker1,122ms. These records matched the public sequence by market, format, MISS status, time window and gzip bytes. The previous inference that timing reads indicated another process is withdrawn.

To collect fresh full-format MISS evidence, both market full GETs were downloaded and immediately followed by the authenticated timing read. First pair: KR returned client1,515ms/server1,230ms, universe HIT, five queries/one wave, batch wall822ms, first ticker432ms, gzip1,525,040B/raw8,907,188B. US returned client10,889ms/server10,803ms, universe HIT, seven queries/one wave, batch wall4,811ms, summed query completion21,023ms, max query4,609ms, pool acquisition891ms (max300ms), pool waiting peak6, first ticker508ms, gzip3,666,596B/raw18,964,448B. Process CPU6,558ms is process-wide and cannot be attributed to this export.

After the eight-minute cache TTL and 60-second stale grace elapsed, a second pair produced fresh `MISS` responses (not `STALE`). KR client/server was3,621/3,341ms, universe MISS306ms, five queries/one wave, batch wall2,280ms, first ticker2,313ms, gzip1,525,040B. US client/server was8,063/7,847ms, universe MISS734ms, seven queries/one wave, batch wall3,705ms, summed query completion19,184ms, max query3,585ms, pool acquisition720ms (max115ms), pool waiting peak6, first ticker1,497ms, gzip3,666,506B. Process CPU4,757ms remained process-wide. Both pairs' full payloads gunzipped and parsed with established raw SHA (KR `6ca5306267a18c2d2368a9d2dfa51487730e4e8733a016f02fda907f8113f1a6`, US `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`), ticker counts2,337/5,011, required fields present, max20 candles and zero returnedCount mismatches. Server time and batch wall fell in the second US sample while universe cache changed HIT→MISS; this shows material run-to-run variation but does not isolate its cause. Neither pair justifies changing batch size, pool limits or gzip settings.

A third US full MISS at21:09:52Z returned client3,378ms/server3,076ms, universe MISS172ms, seven queries/one wave, batch wall2,088ms, summed query completion10,933ms, max query1,918ms, pool acquire847ms (max174ms), pool waiting peak6, first ticker541ms, gzip3,666,463B/raw18,964,448B. The single `exportActivityOnly` snapshot ran at21:09:54.926Z, after the request's2,088ms batch wall had elapsed; it returned zero active sessions/exporter queries. This timing is too late to infer an absence of DB contention. Process CPU3,153ms is process-wide. The payload raw SHA remained `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`; ticker5,011, required fields present, max20 and returnedCount mismatch0. Across the three US full MISS samples, server total/batch wall were10.803/4.811s,7.847/3.705s,3.076/2.088s with stable raw SHA and row count. Query completion varied with them while summed pool acquisition stayed0.720–0.891s in the slower pair and0.847s in the faster sample; process-wide waiting peak6 is not a request-specific queue duration. The activity read did not resolve the cause. If further diagnosis is needed, move the one snapshot to immediately after response headers rather than increasing polling frequency.

At21:18:58.709Z, another US full fresh MISS was measured with the activity diagnostic started immediately after response headers. Client time was5,677ms (headers355ms); the matched exporter timing was server5,357ms, universe HIT1ms, seven queries/one wave, batch wall4,013ms, sum query completion22,562ms, max query3,912ms, pool acquire697ms/max203ms, waiting peak0, first ticker1,292ms, gzip3,666,579B. The authenticated activity query completed about1.07s after it started and saw six active exporter queries with `wait_event_type` and `wait_event` null; it caught the query wave in progress. This indicates those six sessions were reported active without a PostgreSQL wait event at that instant, but one snapshot cannot distinguish executor CPU from result serialization or other short phases.

A subsequent authenticated `exportSummaryAnalyzeBatchOnly=true&format=full` ran the existing full-summary query plan for1,000 eligible US keys. PostgreSQL reported planning5.376ms, execution318.076ms, 5,842 shared buffer hits, zero shared reads and zero temp I/O. The plan used nested loops, 1,000-loop index-only scans of `instrument_fundamental_screener_latest_idx`, and 1,000-loop index scans of `public_daily_export_candle_summaries_pkey`; the requested function scan estimated100 rows but produced1,000. This diagnostic returns an EXPLAIN plan rather than the large aggregate result, so its execution time excludes the production result transfer to Node and is not a direct replacement for the 800-key runtime query. Together with the active-query snapshot and runtime `queryExecutionDurationMs`, the evidence points to the DB query/result path rather than the Node pool queue, but it does not isolate server execution from DB-to-app result transfer. Do not change query shape, indexes or pool limits from this alone. The next useful improvement is a low-overhead per-batch result-size/receive measurement or a matched candidate that reduces DB-to-app bytes while preserving the public compact/full contracts.

#### Request-time DB activity recheck and per-batch result sizing

At21:18:58.709Z, an additional US full fresh MISS was measured with the authenticated `exportActivityOnly` request started immediately after the gzip response headers arrived. The public response completed in5,677ms (headers355ms); its matched exporter timing was server5,357ms, batch wall4,013ms, 22,562ms summed query completion, max query3,912ms, pool acquire697ms/max203ms, pool waiting peak0, and first ticker1,292ms. The activity read completed1.068s after starting and saw six active exporter queries with null `wait_event_type`/`wait_event`; unlike the prior delayed snapshot, it sampled the query wave while active. This is one point-in-time sample and does not establish a stable CPU-vs-transfer cause.

The existing full-format 1,000-key `EXPLAIN ANALYZE` was then read once: execution318.076ms, 5,842 shared hits, no shared reads/temp I/O, with actual1,000 rows where the function scan estimated100. Its plan omits sending the large aggregate result to the application, so comparing318ms directly with a runtime 800-key query completion is not an apples-to-apples performance estimate. To resolve the remaining boundary, authenticated internal timing now pairs each batch's query completion milliseconds with the result string's UTF-16 code-unit count. This uses the existing string `.length` metadata, adds no SQL or response fields, and does not scan/copy the string. Focused tests26/26 and full `npm run deploy:verify` passed (291 test files,1,712 tests; build, typecheck, documentation/API/security/cron audits and standalone HTTP/Chrome smoke). Commit `fb141138` activated successfully in OCI run [46192446823](https://github.com/pjtss/StockMan/actions/runs/46192446823). Production timing records contained KR full/compact totals of1,310/4,508ms across5/5 query samples and US full/compact totals of4,793/3,109ms across7/6 samples. Their summed result-string sizes were8,886,826/5,121,919 and18,897,046/10,973,966 UTF-16 code units respectively. These are query-completion strings, not wire bytes. The four public API formats were then requested and all returned HTTP200/HIT with `application/gzip`; gzip decompression and JSON parsing passed, ticker/marketCap/daily fields were present, ticker counts were KR2,337/US5,011, daily candles were capped at20, and returnedCount matched. Gzip bytes were KR compact/full1,113,428/1,525,040 and US compact/full2,643,817/3,666,463; raw-body hashes matched the recorded production baselines. This instrumentation narrows future diagnosis but is not itself claimed as an API speed improvement. The report and these production values were published in docs commit `3c9eb91f`, OCI run [46194231145](https://github.com/pjtss/StockMan/actions/runs/46194231145); the public health and Markdown report GETs both returned HTTP200 and the report GET served381,074 bytes.

#### Cold-cache cycle after ten minutes of inactivity — 2026-11-28

Two sequential four-format production cycles were captured after each response cache's8-minute fresh TTL plus60-second stale grace elapsed. Each public response was decompressed and parsed; gzip hashes/bytes, raw hashes, ticker/marketCap/daily fields, ticker counts2,337/5,011, returnedCount and max20 were unchanged. The first cycle returned fresh MISS for all four formats with universe HIT. KR compact client/server was4,806/3,921ms, first ticker2,989ms, pool acquire4,811ms, batch wall2,911ms, five queries, gzip1,113,428B. KR full was2,099/2,011ms with acquire52ms, batch wall1,195ms, gzip1,525,040B. US compact was3,072/2,921ms with acquire117ms, batch wall1,910ms, six queries, gzip2,643,817B. US full was3,392/3,330ms with acquire39ms, batch wall1,607ms, seven queries, gzip3,666,463B.

After the next cache expiry, the same order again produced four fresh MISS responses. KR compact was7,275/4,829ms client/server, first ticker4,002ms, universe MISS1,802ms, pool acquire755ms, batch wall2,276ms and gzip1,113,428B. KR full was1,374/1,318ms, universe HIT, pool acquire13ms, batch wall621ms. US compact was2,445/2,385ms, universe MISS71ms, pool acquire14ms, batch wall1,366ms. US full was2,496/2,434ms, universe HIT, pool acquire25ms, batch wall1,326ms. All query waves remained one wave and payload validation passed.

The large KR pool-acquire figure did not repeat in the second cycle, so a persistent-connection or pool-size change is not justified. The reproducible design gap is that the eligible-universe in-process TTL was10 minutes while a public gzip cache can be gone after9 minutes; if there is no request during stale grace, an inactivity gap beyond10 minutes makes the first fresh export re-run the eligible-universe query. The second cycle directly measured a1,802ms KR universe miss before first ticker and7,275ms client completion. The candidate raises only the in-process universe snapshot TTL to15 minutes, retaining the same eligibility SQL and public response/cache TTLs. This can leave a master-list membership change unseen for up to5 additional minutes. Post-deploy verification below confirmed a fresh response MISS with universe HIT after more than11 minutes; the bounded membership staleness remains a known tradeoff.

### 2026-11-29 — 15-minute eligible-universe cache deployment verification

OCI workflow [46197880442](https://github.com/pjtss/StockMan/actions/runs/46197880442) completed Verify, Package, Configure SSH, Upload and Activate successfully; activation completed at22:48:42Z. Health returned HTTP200 and the report endpoint returned HTTP200/UTF-8 Markdown. At22:59:52Z,11m33s after the first activation warm KR compact timing, the first public KR compact request was HTTP200/fresh `MISS`. Its matched authenticated timing record reported universe `HIT`, `universeQueryMs=0`, batch wall1,780ms, first ticker1,693ms, server total2,775ms, pool acquire193ms, 2,337 tickers and gzip1,113,428B. Thus the candidate avoided the separately observed1,802ms eligible-universe lookup in this post-deploy fresh-MISS sample. This is phase-level evidence; there is no controlled paired test to claim a percentage reduction in total request latency.

The remaining fresh-MISS requests returned KR full at server2,018ms, US compact at3,285ms and US full at3,132ms; all three also reported universe `HIT`/0ms. Sequential client downloads during the same window were3.2–3.5s, with network/request timing varying. Subsequent HIT validation gunzipped and parsed all four current market/format payloads: HTTP200/HIT, KR/US ticker counts2,337/5,011, ticker code plus marketCap value and daily.candles present, maximum20 candles. `daily.metadata.returnedCount` equaled `daily.candles.length` for every ticker. Gzip bytes remained KR compact/full1,113,428/1,525,040 and US compact/full2,643,817/3,666,463; raw SHA-256 matched the established values in the preceding report entries. The 15-minute TTL keeps the official master membership snapshot up to5 minutes longer, which remains the explicit freshness tradeoff.

### 2026-11-29 — Stale gzip cache window candidate

After the latest deployment's response cache expired, four sequential public fresh MISS requests completed in client/server milliseconds as follows: KR compact2,412/2,054; KR full1,955/1,721; US compact3,121/2,636; US full3,047/2,802. All four matched authenticated timings with eligible universe `HIT` and0ms lookup; batch query wall was1,450/1,093/2,019/2,009ms, first ticker write1,394/1,098/424/392ms, and gzip bytes1,113,428/1,525,040/2,643,817/3,666,463 respectively. Gzip bodies parsed with stable raw hashes, required ticker/marketCap/candles fields, counts2,337/5,011, max20 and `daily.metadata.returnedCount` equality. This shows that when a request arrives outside the current8-minute fresh +1-minute stale window, it waits roughly2–3 seconds for a cold response despite an eligible-universe HIT.

The candidate extends only stale grace from1 to5 minutes. Requests during cache age8–13 minutes can receive the previous complete gzip snapshot immediately while a deduplicated background refresh updates the process-local cache; this bounds the maximum snapshot age at13 minutes. The API continues to expose `X-Public-Daily-Export-Cache: STALE`, its original candle/fundamental observation timestamps, and HTTP `no-store`. SQL, gzip, payload, fresh8-minute TTL, and universe eligibility are unchanged. The added tradeoff is up to4 extra minutes of snapshot age. Unit coverage checks HIT before8 minutes, STALE through12m59s, and eviction at13 minutes.

OCI run [46203776172](https://github.com/pjtss/StockMan/actions/runs/46203776172) passed Verify, Package, Configure SSH, Upload and Activate; run completion/activation was00:02:02Z. After more than8 minutes with no public daily-export calls, all four production GETs returned HTTP200/`application/gzip`/`STALE`. Client completion was KR compact1,080ms, KR full1,090ms, US compact1,740ms and US full1,571ms. Against the immediately preceding fresh-MISS sample1 (2,412/1,955/3,121/3,047ms in the same market/format order), these observations were44–55% lower, but they are not a controlled paired latency estimate because request timing/load differed. The stale bodies gunzipped and parsed with their established raw SHA values, ticker counts2,337/5,011, all required fields, max20 and `daily.metadata.returnedCount` equal to candle count. Stale gzip sizes were1,113,428/1,525,040/2,643,817/3,666,579B.

Matched authenticated timing showed that background refresh actually ran to completion for all four keys; each eligible universe was a HIT/0ms, with refresh server totals KR compact7,872ms, KR full7,004ms, US compact6,793ms and US full5,910ms. Following public requests were HTTP200/`HIT`; those refreshed bodies also parsed with the same raw SHA, field/count/candle/metadata checks. Their gzip lengths were1,113,848/1,525,189/2,644,260/3,666,576B. Thus the API caller received the prior gzip while the slower refresh proceeded, and the refreshed cache became available. The observed client latency is lower; maximum snapshot age and asynchronous DB load increase by the documented bound. Keep5-minute grace provisionally and monitor stale age/refresh failure logs. Revert to60 seconds if consumers require a shorter freshness bound, refresh failures accumulate, or stale-path completion regresses.

### 배포 activation에서 full gzip도 사전 가열 — 2026-11-29

기존 activation은 compact 기본 응답만 process cache에 미리 넣었다. 같은 API가 제공하는 `?format=full`의 첫 공개 요청은 직전 운영 계측에서 US client/server4,166.6/3,913ms, KR1,923.3/1,856ms의 cold `MISS`였다. 이후 시장별 full GET을 10회씩 요청해 모두 `HIT`와 기존 payload를 확인했으며, 완료 중앙값은 KR265.6ms(212.4–817.7ms), US541.9ms(489.7–646.0ms)였다. 이번 배포는 activation의 warm helper에 format을 추가하고 KR/US compact/full 네 조합을 순차로 drain하여 process-local response cache를 채웠다. OCI run [46184867019](https://github.com/pjtss/StockMan/actions/runs/46184867019)은 Verify/Package/Upload/Activate가 모두 성공했다. activation 완료 로그는 KR compact/full1,113,428/1,525,040B, US compact/full2,644,295/3,666,463B를 각각 `MISS`로 생성해 저장했음을 보였다. 네 gzip의 관측 합은8,949,226B, 최대 entry3,666,463B로 response cache의 32MiB 전체 및 16MiB entry 제한 이내다.

배포 후 각 market/format 조합의 첫 외부 GET은 모두 HTTP200/`HIT`였다. KR compact/full 완료870.8/1,084.5ms, US compact/full423.5/1,174.3ms였다. gzip decode 후 ticker 수(KR2,337/US5,011), `ticker`·`marketCap`·`daily`, `returnedCount`, 최대20봉 및 invalid0을 확인했고 compact/full raw SHA는 기존 값과 같았다(KR compact `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`, full `6ca5306267a18c2d2368a9d2dfa51487730e4e8733a016f02fda907f8113f1a6`; US compact `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`, full `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`). 직전 unpaired full `MISS` client 관측 KR1,923.3ms/US4,166.6ms보다 이 첫 `HIT` 표본은 짧았지만 시점·네트워크 부하가 통제되지 않아 개선률을 인과 수치로 단정하지 않는다. 확정된 운영 결과는 release 후 최초 full 외부 요청도 DB/gzip cold `MISS` 없이 `HIT`으로 응답하고 data contract를 유지한 것이다. warm failure는 기존처럼 warning 처리하고 release를 유지한다.

### 운영 공개 API 최신 기준선 확인 — 2026-11-28

운영 공개 compact GET을 순차 호출해 현행 payload와 다운로드 완료시간을 확인했다. KR은 HTTP200/2,073ms, gzip1,113,428B/raw5,142,281B, 2,337 ticker였고 US는 HTTP200/2,561ms, gzip2,643,817B/raw11,041,367B, 5,011 ticker였다. 양쪽 모두 `application/gzip`이었으며 gunzip/JSON 파싱 성공, 필수 `ticker`·`marketCap`·`daily` 구조 유효, 봉 상한20, 구조 위반0이었다. raw SHA는 기존 운영 데이터와 일치했다(KR `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`, US `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`).

직후 인증 진단에서 KR/US 각각 한 건의 compact 타이밍이 확인됐다. KR universe HIT, batch wall1,272ms, query completion 합계4,766ms, pool acquisition 합계332ms, first ticker988ms, stream1,670ms, server total1,677ms, process CPU 합계1,259ms였다. US는 universe HIT, batch wall1,576ms, query completion 합계7,172ms, acquisition28ms, first ticker168ms, stream/total2,164ms, process CPU1,442ms였다. query 합계는 병렬 쿼리 누계라 경과시간보다 클 수 있고 CPU는 프로세스 전역 사용량이다. 요청 시작시각과 public GET을 신뢰성 있게 1:1 연결하지 못했고 운영 프로세스별 ring은 각 요청 때 조회한 경우 비어 있었으므로 이 timing 두 건을 위 다운로드 시간과 짝지어 해석하지 않는다. 단일 시점이며 쿼리 부하도 통제되지 않았다.

이 측정에서는 응답 계약과 gzip 결과가 정상임을 재확인했지만, batch 크기·동시성·SQL을 바꿀 근거가 되는 반복 가능한 개선 효과는 관측되지 않았다. 그러므로 런타임 설정은 그대로 유지했다. 다음 개선 후보는 동일 instance/request ID를 수집하는 측정 경로를 활용해 여러 fresh MISS의 batch wall, first ticker, total을 시장별로 비교한 뒤 결정한다. 검증된 runtime 개선이 나오면 전체 배포 검증 후 OCI에 배포하고 공개 API 응답을 다시 검사한다.

추가 후보로 batch 입력의 `jsonb_to_recordset($1::jsonb)`를 세 개의 typed array를 받는 `unnest`로 바꾸는 방안을 검토했다. 기존 SQL과 같은 eligible ticker batch를 사용한 read-only A/B, 출력 바이트 동등성 및 시장별 반복 시간이 필요하다. 현재 worktree `.env.local`은 DB host `localhost`를 가리키고 실행 환경에는 로컬 PostgreSQL이 열려 있지 않아 접속이 거부됐다. 따라서 SQL A/B는 수행하지 못했다. 운영 DB에 후보 쿼리를 임의로 실행하거나 이 입력 방식이 더 빠르다고 가정하지 않았으며 코드/SQL 변경과 배포는 없다. 다음 유효 조치는 운영 접근 가능한 실제 query benchmark 경로를 확보해 같은 query/batch 조건에서 측정하는 것이다.

### 운영 full gzip level4 대 5 replay — 2026-11-28

기존 full API는 level5를 사용한다. 배포된 응답을 운영 GET에서 가져와 gunzip한 정확한 raw JSON을 ticker별 원문 slice로 분리하고 현재 stream의 실제 query batch 경계(KR `[500,500,500,500,337]`, US `[250,800,800,800,800,800,761]`)와 `flush`/write 순서를 재현했다. zlib 설정은 `windowBits=12`, `chunkSize=64KiB`, `Z_DEFAULT_STRATEGY`, KR `memLevel=8`/US `memLevel=9`로 고정했다. 시장별 level마다 20회 interleaved replay를 하고 warmup2회 및 양 끝 outlier를 제외한 중앙값을 계산했다. 모든 replay gzip은 gunzip 후 원문 바이트와 일치했고 level5 재생 출력 크기는 KR 운영 본문과 일치, US는 6B 차이였다.

| 시장 | level | gzip replay median | gzip bytes | level5 대비 크기 | 운영 cache HIT 수신시간 중앙값 |
|---|---:|---:|---:|---:|---:|
| KR full | 4 | 77.54ms | 1,525,040 | +152,585B (+11.1%) | level5: 211ms |
| KR full | 5 | 88.66ms | 1,372,455 | 기준 | 211ms |
| US full | 4 | 174.87ms | 3,666,463 | +341,557B (+10.3%) | level5: 513ms |
| US full | 5 | 199.39ms | 3,324,906 | 기준 | 513ms |

각 시장의 운영 gzip HIT는 순차 5회 모두 HTTP200/HIT였다. KR 수신은551/426/211/210/210ms, US는383/406/591/513/765ms였고 중앙값으로 계산한 관측 전송률은 약6.5MB/s다. level4 압축 단계는 KR11ms/US25ms 줄지만, gzip 증가분은 그 전송률에서 약24ms/53ms 전송시간에 해당한다. 단순 합산은 전체 완료시간에 KR 약13ms/US 약28ms 불리한 방향을 시사하지만 압축과 전송의 중첩 및 서버 부하를 생략한다. 후속 full MISS에서는 server total 2.858/5.212초와 process-wide CPU delta3.029/5.282초가 관측돼, 압축 replay/HIT 합산만으로 실제 MISS를 예측하기 부족하다는 점이 확인됐다. CPU delta는 프로세스 전역이라 exporter 압축만의 값이라고 볼 수 없지만, 실제 OCI MISS에서 level4가 파일 증가분을 상쇄하는지 직접 확인할 후보 근거로 삼는다. 따라서 이번 차수에서는 full만 level4로 낮춘 release를 시험 배포하고, post-deploy 양 시장 MISS 완료시간·gzip bytes·JSON 계약을 확인한다. 개선이 재현되지 않거나 늦어지면 full level5로 되돌린다. 이 후보는 level4 replay가 운영 server CPU에 동일하게 적용된다는 가정이 아니라 OCI 전체 응답으로 판정한다.

운영 full fresh MISS도 양 시장 각 1건 연결했다. KR client3,457ms/server2,858ms, universe HIT, batch wall1,444ms, pool acquisition 합계725ms/max343ms, post-checkout query completion 합계3,712ms/max1,103ms, first ticker961ms, gzip1,372,455B였다. US client5,321ms/server5,212ms, universe HIT, batch wall1,817ms, acquisition238ms/max102ms, query completion 합계9,645ms/max1,809ms, first ticker402ms, gzip3,324,912B였다. KR pool total peak7/waiting peak0, US peak9/waiting peak6이었다. query completion은 PostgreSQL 실행만이 아니라 결과 직렬화·전송과 driver completion을 포함한다. full payload 각각 2,337/5,011 ticker, raw 8,907,188/18,964,448B였으며 raw SHA는 `6ca5306267a18c2d2368a9d2dfa51487730e4e8733a016f02fda907f8113f1a6`/`51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`이다. request gzip bytes가 timing ring과 같아 요청을 연결했지만 한 건씩이며 process/database 부하가 통제되지 않아 pool max/concurrency를 바꾸는 근거로 사용하지 않았다. 특히 US waiting peak만으로 pool queue가 batch wall을 유의하게 늘렸다고 단정할 수 없고, KR acquisition은 새 연결 개설 비용과 checkout wait를 분리하지 않는다.

커밋 `cdf2c167`은 local `npm run deploy:verify` 통과 뒤 `oci` branch에 push했고 OCI workflow [46141518207](https://github.com/pjtss/StockMan/actions/runs/46141518207)에서 Verify/Package/Upload/Activate가 모두 성공했다. workflow activation 후 첫 fresh full MISS는 두 시장 모두 HTTP200/MISS였고 gzip level4 응답을 반환했다. 다음 만료 시 stale-while-revalidate가 시작한 두 번째 fresh refresh도 request ID와 gzip bytes로 진단 ring에 연결했다.

| 시장 | level5 직전 MISS client/server | level4 activation 직후 MISS client/server | level4 만료 후 background MISS server | level4 gzip bytes | 직전 대비 client 변화 |
|---|---:|---:|---:|---:|---:|
| KR full | 3,457/2,858ms | 2,513/2,273ms | 2,330ms (universe MISS125ms) | 1,525,040 | −944ms (−27.3%) |
| US full | 5,321/5,212ms | 5,092/5,014ms | 3,514ms (universe MISS645ms) | 3,666,469 first; 3,666,463 second | −229ms (−4.3%) |

level4 배포 첫 요청과 기존 level5 MISS는 sequential/unpaired 표본이며 host와 DB 부하를 통제하지 않았다. 그래도 양쪽에서 관측 완료시간이 더 짧았고, fresh background refresh의 level4 total도 level5 기준보다 짧았다. 두 번째 refresh는 universe miss 비용을 포함하고도 KR 2.330s/US3.514s였다. process CPU delta도 level5 대비 낮았지만 process-wide 지표라 exporter gzip CPU만을 뜻하지 않는다. 데이터 전송량은 KR +152,585B(+11.1%), US 약+341.6KB(+10.3%)로 증가했다. 현재 증거는 level4가 운영 full MISS에서 속도 후보로 유효하다는 방향을 지지하나, 반복/통제된 성능비교를 확정하지는 않는다. speed-first 목표로 full level4를 유지하고 다음 운영 MISS에서도 두 시장 결과를 계속 누적한다. 첫 ticker write는 level5보다 늦게 관측됐다(KR961→1,172/1,564ms, US402→707/1,094ms). 따라서 전체 파일 완료는 빨라졌지만 첫 유효 ticker 도착은 늦어지는 tradeoff가 남아 있다.

refresh 이후 public full HIT는 KR631ms/gzip1,525,040B, US913ms/gzip3,666,463B였다. 두 본문을 gunzip/JSON parse했고 raw SHA는 기존 full payload와 일치했다(KR `6ca5306267a18c2d2368a9d2dfa51487730e4e8733a016f02fda907f8113f1a6`, US `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`). ticker 수2,337/5,011, 필수 `ticker`/`marketCap`/`daily` 누락0, `returnedCount` mismatch0, max20이다. 응답은 HTTP200 `application/gzip`, cache HIT. 이번 한 차수에서는 속도/계약 확인을 완료했고 rollback은 필요하지 않았다.

실측 보고서를 포함한 문서-only commit `1dfa5836`도 OCI run [46143458259](https://github.com/pjtss/StockMan/actions/runs/46143458259)에서 Verify/Package/Upload/Activate 성공했다. 같은 runtime level4를 재활성화한 뒤 health HTTP200, 운영 full KR/US fresh MISS와 published report GET을 확인했다. KR client5,720ms/server5,176ms, batch wall4,023ms/max query4,018ms, gzip1,525,198B였다. US client4,339ms/server3,977ms, batch wall2,966ms/max query2,958ms, gzip3,666,463B였다. 양쪽 raw SHA·ticker 수·필수 필드·returnedCount/max20 계약은 기존 값과 같았고 보고서 GET은 HTTP200 `text/markdown; charset=UTF-8`로 level4 MISS/refresh 결과를 포함했다.

이 재활성화 후 MISS는 level4 압축 후보의 통제 A/B가 아니다. KR batch wall은 직전 level5 표본1,444ms, 두 앞선 level4 표본1,773/1,490ms보다 길게 변했고 US batch wall도1,817ms baseline 및1,817/1,960ms 앞선 level4보다 길었다. `queryExecutionDurationMs` 최대가 batch wall에 근접해 DB/query-result 구간 변동이 크게 관측됐다. 따라서 KR 전체시간 5.176초가 level4 때문이라고 보지 않는다. level4 후보 첫 MISS/refresh가 두 시장 모두 level5 단일 기준보다 빠른 결과와 US의 두 번째 full MISS 속도 우위는 유지하되, KR/US 모두 환경 편차가 있으므로 단일 baseline에 대한 인과 개선률은 미확정으로 남기고 다음 matched MISS 표본을 누적한다.

### Pool acquisition과 PostgreSQL query 실행 시간 분리 계측 후보 — 2026-11-28

현 운영 instrumentation은 `pool.query()` 호출 전체시간과 process-wide pool counter의 순간값만 기록한다. `pool.query()`는 pool connection acquisition과 DB command 결과 대기를 모두 포함하므로 batch wall이 높은 원인을 분리하지 못한다. 최근 운영 샘플에서 US full pool total peak10/waiting peak7이 관측됐으나 exporter-active query 분류는 비어 있었고, 응답 뒤 activity sampling은 query 완료를 놓쳤다.

node-postgres의 [Pool API](https://node-postgres.com/apis/pool)에 맞춰 exporter의 유니버스/배치 query를 `pool.connect()` 후 `PoolClient.query()`로 수행하고, pool acquisition 경과시간과 checkout 후 query 경과시간의 합계/최댓값을 기록하도록 바꿨다. SQL, concurrency, pool size, gzip 및 공개 payload는 불변이다. query 실패 시 오류를 release에 전달해 pool이 해당 연결을 제거하도록 한다.

Focused route/timing suite25/25, typecheck, 전체 `npm run deploy:verify`가 통과했다(290 files passed/1 skipped,1,700 tests passed/3 skipped). commit `857f9d1e`는 OCI run [46127279109](https://github.com/pjtss/StockMan/actions/runs/46127279109)에서 Verify/Package/Upload/Activate 성공으로 배포됐다. 운영 US compact MISS는 client4,271ms, gzip2,454,714B/raw11,041,367B, SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`,5,011 tickers, 필드 누락0, returnedCount mismatch0,max20이다. 같은 request timing `39b1ca23-5190-4466-8b40-72b8ceb7c5bf`는 universe HIT,6 batches/1 wave, batch wall2,597ms, batch query duration sum12,407ms, pool acquisition sum490ms/max87ms, post-checkout `client.query()` sum11,900ms/max2,515ms, pool total peak6/idle min0/waiting peak0, first ticker579ms, total3,709ms를 기록했다.

이 MISS 표본에서는 pool acquisition 대기가 큰 비중은 아니며 post-checkout query/result completion 구간이 더 길다. 다만 `client.query()` duration에는 PostgreSQL 처리와 결과의 DB→app transfer/driver completion이 포함되어 서버 내부 SQL execution을 직접 분리하지 않는다. 기존 운영에서는 batch wall이2.5–8.7초로 크게 흔들렸으므로, 다음 query/index/data-shape 변경 전 동일 format·universe cache state의 timing 표본을 누적하거나 신뢰 가능한 plan/DB buffer 근거를 확보한다. 새 계측은 병목 분리를 위한 관측성이며 이 결과만으로 query tuning 효과를 주장하지 않는다.

같은 배포에서 순차 실행한 full format MISS는 client4,871ms/server4,565ms, gzip3,274,760B/raw18,964,448B였고 timing `7e28c649-85b3-4ff0-b002-222baa0f891f`는 universe HIT,7 batches/1 wave,batch wall3,298ms, batch query duration sum19,086ms, acquisition sum553ms/max104ms, post-checkout query completion sum18,516ms/max3,271ms,pool total peak7/waiting0을 보였다. compact와 비교하면 full의 raw body가 약72% 크고 query completion sum은 약56% 컸으며 pool acquisition 합계는 비슷했다. 포맷별 SQL 표현과 batch size가 다르고 운영 부하도 통제하지 않아 bytes가 원인이라고 결론내리지 않는다. 그래도 현재 sample에서는 connection checkout보다 쿼리 결과 completion 구간이 주 비용이라는 점이 두 형식에서 일관됐다. 다음 성능 후보는 compact default query가 돌려주는 uncompressed DB→app result bytes/serialization을 줄일 여지가 있는지 검토한다. 단, API payload와 gzip contract는 보존하고 적절한 read-only plan 또는 matched query result measurement 없이 SQL을 바꾸지 않는다.

### 서버 시작 시 대상 유니버스 예열 배포 검증 — 2026-11-28

시작 시 KR/US eligible ticker universe를 process-local 10분 캐시에 채워 첫 export 요청의 cold universe query를 피하는 후보를 구현했다. Next.js 공식 [Instrumentation 가이드](https://nextjs.org/docs/pages/guides/instrumentation)에 맞춰 Node instrumentation의 `register`에서 동적 import를 시작하되 background IIFE를 기다리지 않도록 해 서버 ready 지연을 피한다. 후보 `284a9828`은 OCI workflow [46119218620](https://github.com/pjtss/StockMan/actions/runs/46119218620)에서 Activate release까지 성공했다.

배포 후 운영 KR compact GET은 HTTP200, client 관측 445ms(별도 동일 형태 요청에서는 525ms 및 1,485ms), `application/gzip`, gzip 1,043,357B, gunzip JSON 5,142,281B였다. JSON 파싱 결과 2,337 ticker와 일봉 최대20개를 확인했고 SHA-256은 `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`로 앞선 동일 payload 실측과 일치했다. 이후 cron 인증 timing 조회(2026-11-28 07:13:24Z)는 동일 KR compact 완료 기록을 찾아 `universeCacheStatus=HIT`, `universeQueryMs=0`, batch wall1,871ms, server total2,215ms, 첫 ticker write1,692ms를 반환했다. 이는 운영 process-local universe cache가 실제 요청에 제공됐다는 직접 증거다. 별도 startup journal 조회는 18초 timeout되어 이 HIT가 instrumentation startup warm 또는 그 이전의 요청 중 어느 경로로 채워졌는지 확정할 수 없다. US timing route는 조회 시점에 record가 없어 US warm 수행도 미확인이다. 이전 cold 표본(총4.807s, universe MISS1.100s)과 이번 요청은 단일 비대응 표본이므로 총시간 감소를 warmup의 인과 효과로 주장하지 않는다.

재발 감지/후속: 운영에서는 KR 첫 compact 요청의 `HIT` 및 0ms universe query를 확인했다. startup journal 지연으로 warm 완료 로그와 US 동작은 아직 미확인이다. 다음 안전한 운영 기회에 US의 first-request timing과 startup 로그를 확인한다. 예열 쿼리가 시작 구간 DB 부하를 높이거나 cold export latency를 악화하면 instrumentation 예열을 되돌린다. 현재 표본은 반복 횟수가 적고 통제되지 않아 일반적인 latency 개선률이나 인과효과로 해석하지 않는다.

추가 운영 대조: GitHub Actions run metadata의 실제 release 활성화 workflow는07:00:54Z 시작,07:07:26Z 완료였다. KR timing은07:10:19Z 시작된 요청에서 universe HIT/0ms였고, 배포 완료 약3분 뒤 관측됐다. US compact MISS timing은07:18:46Z 시작,07:18:52Z 완료, total5,224ms, universe MISS1,209ms, 6 batches/1 wave, batch wall2,913ms, first ticker1,726ms, stream4,013ms, gzip2,454,714B, 5,011 tickers였다. 이 US 요청은 배포 종료 뒤 약11분20초에 시작되어 10분 universe TTL이 경과한 시점과 부합한다. 따라서 MISS는 startup warmup 실패의 증거로 분류하지 않는다. 같은 시간대 public US GET은 HTTP200 및 gzip2,454,714B를 받았으나 최초 검사기는 `Content-Encoding` 헤더 부재를 고려하지 않아 gunzip 없이 JSON 파싱을 시도했다. 재요청은 `application/gzip`을 명시적으로 gunzip해 성공했고 raw JSON11,041,367B, 5,011 ticker, 필수 fields 누락0, returnedCount 불일치0, 최대20 candles, 기존 SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`를 확인했다. 이 두 응답의 gzip byte와 시각은 일치하지만 첫 client 측 검증은 잘못되어 폐기했으며, 진단 timing은 서버 측 실측으로만 보고 client 완료시간을 연결하지 않는다. startup journal은18초 timeout이라 warm 완료 log 자체는 여전히 미확인이다.

응답 캐시 5분 경과 뒤07:25:01Z에는 두 번째 US compact fresh MISS를 관측했고, gzip body는 이전과 같은 SHA/길이/5,011 ticker/max20이었다. 근접 timing record `a2499ccd-1ac2-4dcb-8e1c-c1c835fe2d9c`는 universe HIT/0ms, 6 batches/1 wave, batch wall2,516ms, first ticker686ms, stream3,594ms, total3,601ms, process CPU2,630ms를 기록했다. public body client 완료는3.972초였다. 앞선7:18 MISS 대비 universe phase 제거1,209ms와 일치하는 방향으로 server total은1.623초, first ticker는1.040초 짧았고, batch wall도397ms 낮았다. 두 timing은 동일 배포·형식·batch config이며 gzip 크기 같지만 서로 다른 요청/부하이고, 전 요청의 초기 parser 오류 때문에 client timing 비교에는 이를 사용하지 않는다. 서버 timing은 phase evidence이며 반복쌍 없이 안정적인 개선률이나 오직 warmup의 인과 효과로 일반화하지 않는다. batch wall이2.5–2.9초 수준으로 남아 있어 아직 batch size 변경을 정당화할 재현 증거가 없다.

### US compact 첫 batch 100→50 실험 후보 — 2026-11-28

The experiment candidate used a50-key ordered first batch followed by1,000-key batches. The validated five-minute response-cache MISS at07:25:01Z under the preceding100-key config had universe HIT/0ms, batch wall2,516ms, first ticker write686ms, server total3,601ms and six batches/one wave. The earlier MISS had first ticker1,726ms but included a1,209ms universe query. Because batch wall still spans2.5–2.9s across only two unpaired samples, this did not identify a query-size bottleneck; the smaller first batch tested only the ordered first-useful-data delay. Current deployed code has been restored to100.

With5,011 eligible US tickers, 50 + five later batches produces `[50, 1000, 1000, 1000, 1000, 961]`, retaining six concurrent queries in one wave. The focused route suite passes24/24. Its controlled-delay case confirms the smaller first batch is yielded before later 1,000-key query completions and preserves first/last ticker order. This is a scheduling regression test, not a production performance result. The experiment does not change gzip format/level, fields, master predicate or max20 candle selection. The full verification and deployment result plus first production sample follow.

Commit `d397258c` passed local `npm run deploy:verify` (290 files passed/1 skipped;1,700 tests passed/3 skipped; typecheck, docs/security/API/cron audits, Next build and standalone HTTP/Chrome smoke) and activated successfully in OCI run [46121955239](https://github.com/pjtss/StockMan/actions/runs/46121955239). The first post-activation US compact MISS returned HTTP200 in3.786s client time with gzip2,454,714B/raw11,041,367B, established raw SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`,5,011 tickers, no missing required fields, no returnedCount mismatch and max20. The nearby timing record showed universe HIT/0ms, six batches/one wave, batch wall2,623ms/max2,622ms, first ticker write329ms, stream3,460ms, server total3,461ms, process CPU2,277ms, same gzip bytes. Compared with the prior100-key unpaired HIT-universe sample (first ticker686ms, batch wall2,516ms, server3,601ms), first ticker was52% earlier and total140ms shorter while batch wall was107ms longer.

At the next response-cache expiry, the public request returned STALE with the established raw SHA/count/max20. Its associated background refresh timing (request ID `2a8fedf3-d6a2-457b-a475-69a6ab98eb67`) showed universe HIT/0ms, six batches/one wave, batch wall4,295ms/max4,271ms, first ticker3,707ms, stream7,920ms and total7,921ms; gzip2,455,213B. The following HIT returned that body and validated the unchanged raw SHA. This is a different request/process interval and not a controlled A/B; the high timing could be host/DB load. Still, the first-data improvement did not repeat, so the candidate failed its stated acceptance rule.

Rollback commit `f278aba2` restored100 and passed the same local full verifier. OCI run [46123414989](https://github.com/pjtss/StockMan/actions/runs/46123414989) completed successfully, including Activate release. The post-rollback public US compact MISS was HTTP200/6.644s client, gzip2,455,188B/raw11,041,367B with the established SHA,5,011 tickers, required fields present, returnedCount consistent and max20. Nearby timing record `00b640f7-15bb-458b-8dd4-beb98b50c112` showed universe HIT/0ms, six batches/one wave, batch wall4,996ms/max4,995ms, first ticker1,299ms, stream6,000ms, server total6,002ms and process CPU2,957ms. It confirms the restored release is serving the contract; the high/variable phase values are not comparable enough to claim a 100-vs-50 effect. The experiment did not establish a general speed gain. Continue from the established100-key configuration and target a bottleneck with repeatable matched production evidence.

### 응답 gzip 캐시 TTL 5→8분 속도 후보 — 2026-11-28

현재 process-local gzip response cache는 5분 fresh + 1분 stale grace다. 직전 TTL 변경 실측에서 cache HIT는 약0.3–0.9초, MISS 생성은 다수 샘플에서 수초였으며 TTL 60→300초는 60초가 지난 반복 요청을 재생성 없이 HIT로 제공했다. 여기서 추가로 fresh TTL을480초로 늘리면 steady repeated-request pattern에서 재생성 기회를 줄이는 후보가 된다. 10분 후보는 응답 캐시와 eligible-universe cache가 모두10분이어서 stale refresh 시 유니버스 cache도 동시에 만료될 수 있어 선택하지 않았다. 8분은 10분 유니버스 TTL 전에2분 여유를 둔다.

이번 변경은 전체 gzip 응답 fresh 기간을 기존5분에서8분으로 늘려 최대 stale age를 기존6분에서9분으로 증가시키는 명시적인 신선도 tradeoff다. ticker eligibility 목록 TTL10분, stale grace60초, public `Cache-Control: no-store`, gzip body/schema/source query와 max20은 변경하지 않는다. `marketCap`의 observedAt/fetchedAt 및 `daily.metadata`의 latest/dataUpdatedAt을 유지해 소비자가 데이터 시점을 확인할 수 있다. Response cache는 process-local이며 32MiB 총 메모리 상한을 유지한다.

Focused response-cache/route tests pass28/28. 전체 `npm run deploy:verify` 통과(290 files passed/1 skipped,1,700 tests passed/3 skipped) 후 commit `081119cc`를 OCI run [46124929810](https://github.com/pjtss/StockMan/actions/runs/46124929810)으로 배포했고 Verify/Package/Upload/Activate 성공을 확인했다.

운영 US compact MISS는 HTTP200/client13,445ms, gzip2,455,711B/raw11,041,367B, raw SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`,5,011 ticker, 필수필드 누락0, returnedCount 불일치0,max20이다. 연결 timing request `e1ee3e92-2e41-4a00-80b5-f61fd535c348`는 universe HIT/0ms,6 batches/1 wave, batch wall8,711ms, first ticker write1,503ms, total11,722ms, process CPU user/system8,646/950ms를 기록했다. 직후 HIT는678ms였고, cache 생성 뒤 약6분 시점인 08:28:06Z에도 HIT/746ms, 동일 gzip/raw bytes와 SHA 및 데이터 계약을 반환했다. 따라서 같은 인스턴스에서 기존 5분 경과 후 8분 전까지 fresh HIT 연장을 운영 확인했다. process-local cache routing 특성상 이 표본은 multi-instance hit ratio나 일반 latency 개선률을 증명하지 않는다. 8분 이후 STALE은 unit test만으로 확인했고 운영에서는 미측정이다.

테스트는5분 경과 뒤 `HIT`,8분 이후 `STALE`, stale grace 종료 시 eviction, stale-triggered background refresh/coalescing을 검증한다. 8분 fresh window로 최대 응답 age는9분이다. `marketCap`/daily source timestamps와 소비자용 시점 정보는 유지한다. Freshness가 기대 범위를 벗어나거나 반복 HIT 비율 이득이 확인되지 않으면5분으로 복구한다.

### gzip compression level 후보 검토 — 2026-11-28

같은 운영 US compact raw payload(11,041,367B, SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`)를 로컬 Node zlib에서 운영 옵션 `windowBits=12`, `memLevel=9`, `chunkSize=64KiB`, `Z_DEFAULT_STRATEGY`로 비교했다(각 레벨 8회, 앞 2회 제외, interleaved). level4는80.03ms/2,643,810B, level5는106.15ms/2,502,903B, level6는117.31ms/2,501,195B, level7은117.34ms/2,454,707B였다. 직전 턴의 level4/7 수치(92/229ms)는 기본 windowBits/memLevel을 써서 운영 설정과 다르므로 무효로 정정한다. 운영과 동일 설정에서는 compact level5의 CPU 이득이 약11ms(4.8%)인 반면 body가48,196B(2.0%) 커지고, level4는37ms 절약 대189,103B(7.7%) 증가라 기본 compact level7을 유지한다. 올바른 운영 설정 replay에서 US full level5는 level7보다 CPU 약16% 감소, gzip 크기 약1.5% 증가였으므로 이번 변경은 full에만 level5를 적용하고 compact는7을 유지한다. Node 공식 문서는 낮은 `level`이 더 빠르지만 압축률이 낮아진다고 설명한다([Node.js zlib API](https://nodejs.org/download/release/v22.23.5/docs/api/zlib.html#threadpool-usage-and-performance-considerations)). 운영 streaming/query와 겹친 실제 end-to-end 효과는 배포 뒤 full MISS로 별도 확인하며 local microbenchmark를 운영 속도 결과로 일반화하지 않는다.

8분 응답 캐시 경과 뒤 수행한 추가 US compact MISS는 client4,024ms, timing `71c8d217-498e-4b2f-add5-bc8fc97908aa` 기준 universe MISS529ms, six batches/one wave, batch wall2,497ms, summed query duration12,022ms, first ticker write1,236ms, server total3,849ms였다. 앞서 기록한 같은 배포의 batch wall8,711ms/total11,722ms와 큰 차이가 있어 이 구간의 가변성이 크다. API activity sampler는 응답 완료 뒤 실행되어 query active snapshot을 포착하지 못했다. 이 두 표본은 여러 host/process/DB load가 통제되지 않았으므로 query plan, batch size 또는 concurrency 조정 근거로 부족하다. 다음 개선은 대표 조건에서 반복되는 query-phase 측정 또는 실제 query plan 확보 후에 정한다.

### gzip level5 full-format speed candidate — 2026-11-28

운영 설정과 동일한 zlib replay에서 US full level5는 level7보다 compression CPU median이155.77ms 대186.06ms로 약16.3% 낮고, body는3,324,899B 대3,274,753B로 약1.5% 크다. KR full은63.17ms 대88.56ms(-28.7%), body 약1.1% 증가였다. compact payload에서는 level5 CPU 차이가 작고 body가 약2% 커져 compact는 level7을 유지하고 full만 level5로 낮췄다. 변경은 gzip 단일 stream·JSON/schema·API fields·max20에 영향이 없다.

Focused tests 및 전체 deploy verifier 통과 뒤 commit `22a6fd1a`를 OCI run [46128908438](https://github.com/pjtss/StockMan/actions/runs/46128908438)으로 배포해 Verify/Package/Upload/Activate 성공. 배포 후 US full MISS 두 건의 gzip body 모두 gunzip/JSON 검증,5,011 ticker, `ticker`/`marketCap`/`daily`, max20, `returnedCount`, raw SHA `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`를 통과했다.

| US full MISS | Client / server total | Universe | Batch wall | Pool acquire sum / max | `client.query()` sum / max | Gzip bytes |
|---|---:|---:|---:|---:|---:|---:|
| level5 #1, request `bf7f73f3-77aa-41ea-a655-cce24aa9db0d` | 8.369 / 7.924s | HIT / 0ms | 5.182s | 245 / 80ms | 26.381 / 5.175s | 3,324,998 |
| level5 #2, request `af100292-83bf-4b2e-ada4-d553f4b2a707` | 5.121 / 4.799s | MISS / 611ms | 3.164s | 836 / 156ms | 18.053 / 3.012s | 3,324,906 |

이전 level7 full sample는 client4.871s/server4.565s, universe HIT/0ms,batch wall3.298s,gzip3,274,760B였다. 두 level5 표본의 분산이 크고 두 번째는 universe MISS라 이 결과만으로 full end-to-end 속도 개선을 입증하지 못한다. 비교 가능한 같은-phase query wall은 두 번째에서 level7 baseline보다134ms 짧았으나 cache/host load가 맞지 않는다. level5 gzip은 기존 level7 gzip보다 약50KB(1.53%) 크며 raw SHA/contract는 같다. Full level5는 provisional로 유지하고 이후 matched low-load full MISS pair에서 client/server latency 및 batch wall을 함께 판정한다. 속도 이득이 없거나 transfer 비용이 이를 상쇄하면 full도 level7로 복구한다.

### level5/7 실제 배치 경계 gzip replay — 2026-11-28

이전 level5/7 비교는 운영 zlib 옵션과 64KiB 입력 chunk를 맞췄지만 API가 전달하는 250+1,000개 단위 JSON write 경계와 backpressure 대기를 재현하지 않았다. 공개 US full gzip HIT 원문을 gunzip해 길이18,964,448B와 raw SHA `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`를 확인한 뒤, JSON top-level item을 현재 full 배치 `[250, 1000, 1000, 1000, 1000, 761]`로 묶어 Node `createGzip`에 callback 완료를 기다리며 순서대로 썼다. 두 레벨 모두 opening `[` write 후 flush, closing `]`, windowBits12, US memLevel9, chunkSize64KiB, default strategy를 사용했고 결과 gunzip bytes가 원문과 완전히 일치함을 검사했다. 순서를 교차한8회 실행에서 앞 2회를 제외한 중앙값은 level5 197.62ms/3,324,906B, level7 234.35ms/3,274,760B였다. 이 로컬 조건에서 level5 압축 구간은 약15.7% 짧고 body는50,146B(1.53%) 증가했다. 이는 동일 Node process에서 compressor write/backpressure 패턴을 반영한 실험이며 OCI CPU 및 API 전체 완료시간/전송 이득을 증명하지는 않는다.

추가 read-only 운영 확인은 US full API HTTP200, `application/gzip`, cache HIT, gzip3,324,906B를 받았다. gunzip/JSON 검사에서 raw18,964,448B, 동일 SHA, 5,011 ticker, `ticker`/`marketCap`/`daily` 필드 누락0, candle-count metadata 불일치0, 최대20봉을 확인했다. payload/데이터 계약은 보존됐다. level5는 exact-stream 재생에서 압축 구간 비용이 낮아 provisional로 유지하고 다음 운영 fresh MISS에서 matched client/server 완료시간 및 batch timing을 확인한다. 재발검증은 교차순서 stream replay, raw hash, gzip bytes, row/schema/count/max20으로 하며 matched 운영 client 시간이 개선되지 않으면 level7로 복구한다.

### Compact gzip level4 후보 — 2026-11-28

양 시장 compact의 실제 운영 fresh MISS 응답을 받아 각 raw payload를 level1–7의 production zlib 설정·정확한 ticker batch/write/backpressure 경계로 여섯 번 교차 재생했다. 앞 두 회를 제외한 중앙값과 gzip bytes는 다음과 같다. 모든 출력은 gunzip 후 각 운영 원문과 byte-identical했다.

| 시장/형식 | 현재 level7 | 후보 level4 | 절감/증가 |
|---|---:|---:|---:|
| US compact | 153.03ms / 2,454,714B | 113.56ms / 2,643,817B | 압축39.47ms 감소 / body189,103B(+7.70%) |
| KR compact | 72.61ms / 1,043,357B | 47.75ms / 1,113,428B | 압축24.86ms 감소 / body70,071B(+6.72%) |

동일 구간에서 level5는 level7보다 US compact 13.82ms 빠른 대신48,195B(1.96%) 크고, KR compact 9.11ms 빠른 대신21,595B(2.07%) 컸다. 따라서 compact 전체의 단순 level5 저하는 CPU 절감이 작아 우선 후보로 적합하지 않았다. 운영 HIT로 추가 측정한 기존 gzip 응답은 KR compact 1,043,357B가 5회 중간값272ms, US compact 2,454,714B가 중간값331ms였으며 이 값에는 server header/route/network 지연이 섞여 throughput으로 직접 해석할 수 없다. body 크기 비율로 계산하면 level4 전송 증분은 현재 body 수신시간의 약6.7%/7.7%로 상한을 추정할 수 있다. 운영 MISS 전체는 초 단위이며 DB/query 구간이 대부분이라 gzip 감소가 실제 end-to-end에 미치는 양은 배포 뒤 확인한다.

후보는 default compact에서만 level7→4로 변경하고 full은 level5를 유지한다. 단일 gzip, 헤더·schema·ticker universe·max20 및 DB SQL은 불변이다. 전체 검증 뒤 배포하고 양 시장 fresh MISS에서 client 완료시간, gzip size, raw hash·ticker/schema/returnedCount/max20을 확인한다. 안정된 end-to-end 이득이 없거나 응답시간이 악화하면 compact level7로 복구한다. level4가 level5보다 효율적일 수 있는지는 Network path를 포함한 운영 MISS로 재검증한다.

커밋 `91660ace`의 OCI 배포 [run 46131845603](https://github.com/pjtss/StockMan/actions/runs/46131845603)이 remote Verify·Package·Upload·Activate 모두 성공했다. 활성화 직후 Node fetch로 시장·형식별 공개 GET을 순차 실행했고, 네 요청 모두 HTTP200/fresh MISS였다. API 응답은 `application/gzip` 첨부 본문으로 내려와 content-encoding은 없었다. 각 body를 gunzip/parse하고 필수 object fields, returnedCount, max20을 검사했다.

| 운영 응답 | Client 완료 | Gzip bytes | Raw bytes / SHA-256 | 티커 / 필드누락 / count불일치 / max봉 |
|---|---:|---:|---|---:|
| KR compact level4 | 2.186s | 1,113,428 | 5,142,281 / `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4` | 2,337 / 0 / 0 / 20 |
| US compact level4 | 3.572s | 2,643,817 | 11,041,367 / `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228` | 5,011 / 0 / 0 / 20 |
| KR full level5 | 1.403s | 1,372,455 | 8,907,188 / `6ca5306267a18c2d2368a9d2dfa51487730e4e8733a016f02fda907f8113f1a6` | 2,337 / 0 / 0 / 20 |
| US full level5 | 2.702s | 3,324,906 | 18,964,448 / `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619` | 5,011 / 0 / 0 / 20 |

The first deployment's compact gzip byte lengths exactly matched the level4 replay. After documentation commit `5c83ff13` was activated by OCI run [46132942993](https://github.com/pjtss/StockMan/actions/runs/46132942993), a second fresh-MISS set returned KR compact1,113,844B and US compact2,644,255B while raw byte lengths and SHA values stayed identical. This small gzip size variation on the same raw bodies means comparisons should use repeated stream samples rather than a single exact length. The new release health was HTTP200 and the report was served as UTF-8 markdown. Four post-release API responses were HTTP200/MISS with the same row counts, schema, returnedCount and max20.

The measured client completion values are one-off post-restart MISS samples without prior-deployment matched samples or authenticated server phase timings, so they validate service and output but do not establish causal latency improvement. Keep compact level4 provisionally because exact-stream CPU savings exceed the observed body-size transfer budget estimate; collect repeated same-instance MISS timings, and restore level7 if client completion regresses consistently.

### Compact level4 windowBits follow-up replay — 2026-11-28

After selecting compact level4, exact KR/US production raw bodies were replayed with the API's batch write/backpressure shape while sweeping only `windowBits=9..15`; all outputs gunzipped byte-identically to source. Five interleaved rounds were run and the first two excluded. The level4/window12 baseline median was KR62.76ms/1,113,428B and US139.86ms/2,643,817B. The nearest candidate was KR window14 at59.10ms/1,136,308B (+22,880B, +2.05%) and US window13 at136.93ms/2,653,338B (+9,521B, +0.36%). Thus the apparent CPU savings were only3.66ms and2.93ms in the remaining three samples; adjacent windows were slower in one or both markets, and KR's larger body could consume the time difference in transfer. Windows9–11 increased sizes by roughly39–49% and were rejected. Keep windowBits12; do not deploy this noisy marginal candidate. Revisit only if a longer repeated replay shows stable improvement with transfer-inclusive operating MISS measurements.

### Compact gzip output chunkSize 64/128KiB follow-up — 2026-11-28

The earlier seven-round replay suggested US compact might benefit from increasing zlib output `chunkSize` to128KiB. To check whether that survived a longer sample and affected other formats, exact KR/US compact/full raw bodies were replayed at the deployed level4/level5, windowBits12, market memLevel, default strategy, and ordered ticker write/backpressure boundaries. Only `chunkSize` varied between64 and128KiB. Twelve alternating pairs were run per payload and the first three excluded; each gzip decompressed byte-identically and gzip byte size was unchanged.

| Market / format | 64KiB median | 128KiB median | Difference |
|---|---:|---:|---:|
| KR compact | 57.44ms | 62.96ms | 128KiB +9.6% |
| US compact | 134.34ms | 134.30ms | effectively tied |
| KR full | 96.00ms | 97.28ms | 128KiB +1.3% |
| US full | 228.43ms | 226.40ms | 128KiB -0.9% |

The earlier US compact improvement was not reproduced; cross-format differences are small and point in mixed directions. Keep `chunkSize=64KiB` for both markets and formats. No runtime change or deployment follows. Change the output slab only after repeated results show a stable compact speed gain for both markets without a larger full response regression.

## 배포별 동시성 변경

각 ticker batch는 500개다. 공유 PostgreSQL pool의 기본 최대 연결 수는 10이다.

| 버전 | 커밋 / OCI run | batch 동시성 | 운영 순차 KR 중앙값 | 운영 순차 US 중앙값 |
|---|---|---:|---:|---:|
| 기준 | `87059c21` / `45754074044` | 5 / 5 | 8.558초 | 71.051초 |
| 1차 후보 | `0ffb7903` / `45759426955` | 10 / 10 | 10.922초 | 42.882초 |
| 시장별 후보 | `edeea6ba` / `45761566890` | KR 5 / US 10 | 14.447초 | 36.885초 |

1차 후보는 US 순차 시간이 짧아졌지만 KR+US 동시 호출에서 pool 경합이 관측됐다. 그래서 KR 동시성은 5로 복구하고 US만 10으로 두었다. 시장별 후보의 KR 순차 중앙값은 기준보다 느렸다. 운영 측정 편차가 크므로 KR 속도가 개선됐다고 주장하지 않는다. US 순차 측정은 기준 대비 짧았지만, 서버 부하·DB 상태·시점 차이를 통제하지 않아 단일 요인으로 설명할 수 없다.

## 운영 API 반복 측정

### 1차 후보: 두 시장 동시성 10

OCI run `45759426955` 성공 후 순차 호출을 각 3회 실행했다.

| 시장 | 완료 시간 (초) | 중앙값 | gzip bytes | 티커 수 |
|---|---|---:|---:|---:|
| KR | 14.085 / 10.922 / 8.779 | 10.922 | 약 1,524,715 | 2,337 |
| US | 38.829 / 51.744 / 42.882 | 42.882 | 3,464,301–3,464,955 | 5,011 |

같은 배포본에서 KR+US 병렬 호출 2회는 아래와 같았다.

| 회차 | KR 완료 시간 | US 완료 시간 |
|---|---:|---:|
| 1 | 27.121초 | 57.040초 |
| 2 | 15.860초 | 59.467초 |

### 시장별 동시성: KR 5, US 10

OCI run `45761566890` 성공 후 순차 호출을 각 3회 실행했다.

| 시장 | 완료 시간 (초) | 중앙값 | gzip bytes | 티커 수 |
|---|---|---:|---:|---:|
| KR | 22.335 / 14.447 / 3.557 | 14.447 | 1,524,715–1,524,937 | 2,337 |
| US | 35.118 / 52.114 / 36.885 | 36.885 | 3,464,593–3,464,789 | 5,011 |

두 시장 동시 요청은 2회 실행했다.

| 회차 | KR 완료 시간 | US 완료 시간 |
|---|---:|---:|
| 1 | 20.361초 | 58.854초 |
| 2 | 15.732초 | 61.236초 |

추가 계약 확인은 2026-11-26 `05:41:16Z`부터 `05:43:01Z`까지 실행했다. 순차 KR은 19.441초, US는 39.686초였다. `05:42:15Z`에 시작한 동시 호출은 KR 18.141초, US 45.152초였다. 이 1회 검증은 HTTP 200, ticker 수 KR 2,337/US 5,011, gzip XFL=0, `Content-Type: application/gzip`, `Content-Encoding` 없음, `no-store`, gzip 해제 및 JSON 파싱, top-level `ticker`/`marketCap`/`daily`, `returnedCount` 일치, 일봉 최대 20개를 확인했다.

모든 순차 반복에서도 같은 gzip/JSON/20봉 계약을 검사했다. KR은 모든 적격 종목에서 20봉, US는 데이터가 없는 종목을 포함해 0–20봉이었다. 압축 파일의 크기 편차는 스트림 flush/압축 chunk 분할을 포함하며 payload ticker 수와 봉 수는 반복 간 동일했다.

## 초기 batch 동시성 비교 요약

2026-11-26 baseline에서 KR/US 동시성5/5 대비10/10의 warmed local median은 각각 KR356→359.5ms, US751→689ms, 병렬 완료979.5→886ms였다. 후속 US batch1,000/concurrency6 운영 중앙값은40.937초로 기존500/10의36.885초보다 약11% 느려500/10으로 복귀했다. 이 초기 phase 결과는 현재 compact1,000/full800 설정의 근거가 아니며, 전체 이력 및 배포별 상세는 아래 항목에 남겨둔다.
### US batch 1,000 실험 후속

커밋 `662680cb`(OCI run `45767914380`)에서 US batch를 1,000개, 동시성을 6으로 조정했다. US 순차 운영 응답 3회는 38.570/43.290/40.937초(median 40.937초)였다. 이 설정 전 batch500/동시성10의 순차 중앙값 36.885초보다 약 11% 느려졌다. KR+US 동시 요청은 US 58.764초, KR 18.782초였다. 압축 전후 파일 계약은 유지됐고, US 5,011 ticker 및 최대20봉, gzip XFL=0, no-store를 확인했다.

동일 로컬 DB에서는 US median이 약 8% 짧았지만 운영에서 재현되지 않았다. 한 query가 처리하는 row/JSON이 두 배가 되며 늘어난 query별 대기시간이 wave 절감보다 컸을 가능성이 있으나, 운영 query phase를 직접 계측하지 않아 원인은 추정이다. 이 설정은 채택하지 않고 US batch500/동시성10으로 복구했다. 한 grouped 운영 측정은 연결 종료로 완성되지 않아 표본에서 제외했다.

### US batch 500 복구 배포 후 운영 확인

복구 커밋 `1790f95b`의 OCI run `45770981889`은 2026-11-26 06:56:47Z에 성공 완료했다. 이후 공식 운영 호스트 `https://stockman.r-e.kr`의 공개 GET을 순차로 2회씩 호출했다. 각 응답을 전부 받아 gzip 해제·JSON 파싱 후 항목별 `ticker`, `marketCap`, `daily.candles`, `daily.metadata.returnedCount`를 확인했다.

| 시장 | 완료 시간 (초) | 티커 | gzip bytes | 원본 bytes | 봉 범위 |
|---|---|---:|---:|---:|---:|
| KR | 11.540 / 6.999 | 2,337 | 1,524,715 | 8,925,884 | 20–20 |
| US | 34.304 / 42.522 | 5,011 | 3,464,301 / 3,464,587 | 19,004,536 | 0–20 |

검증 시각은 2026-11-26 06:57:47Z, 06:58:50Z–06:59:32Z, 07:00:00Z–07:00:51Z다. 네 응답 모두 HTTP 200, `Content-Type: application/gzip`, `Content-Encoding` 없음, `Cache-Control: no-store`, gzip XFL=0이며 전체 JSON 계약과 일봉 최대20개가 유효했다. 운영 소요시간은 두 번뿐이고 서버 부하를 통제하지 않았으므로 복구 전 후보와의 성능 차이를 원인적으로 판정하지 않는다. 1,000/6 후보가 느려 복구한 설정의 배포·응답 계약은 확인했지만, 이 작은 표본만으로 500/10이 최적이라고 단정하지 않는다.

### US trading_value 컬럼 부재 경로 최적화 후보

V67 기준 US 봉 테이블에는 `trading_value` 열이 없다. 기존 코드는 런타임 `pg_attribute` 검사 결과가 열 부재여도 각 봉마다 `to_jsonb(c)` 변환 후 키를 검사하고, 없을 때 `close * volume`을 사용했다. 후보는 컬럼 부재가 확인된 경우 이와 동일한 fallback 식을 직접 사용하여 JSON 변환을 제거했다. 컬럼이 있는 환경에서의 기존 검증·사용 로직은 유지한다.

scripts/dev-server.mjs 로컬 API에서 변경 전 US warmed 완료 시간은 0.960/0.715/0.706초(중앙값 0.715초; 최초 cold 요청 제외), 후보는 0.704/0.684/0.737/0.691/0.671초(중앙값 0.691초)였다. 후보의 로컬 중앙값은 약 3.4% 짧았고 gzip 크기는 두 설정 모두 3,403,223B였다. 11개 경로 테스트가 통과했고 후보 응답 HTTP200, XFL=0, no-store, 5,012 ticker, 최대20봉, JSON 계약을 확인했다. 표본·차이가 작으므로 이 결과는 로컬 신호이며 운영 효과는 배포 후 같은 운영 GET 계약과 시간 비교가 필요하다.

## 변경 및 배포 기록

- `0ffb7903`: 동시성 5에서 10으로 상향, OCI run `45759426955` 성공.
- `edeea6ba`: KR 5 / US 10으로 시장별 상한 적용, OCI run `45761566890` 성공.
- `662680cb`: US batch1,000/concurrency6 실험 배포. 운영 개선이 재현되지 않아 후속 커밋에서 US batch500/concurrency10으로 복구하고 실측·배포 결과를 기록한다.
- `1790f95b`: US batch500/concurrency10 복구, OCI run `45770981889` 전체 성공. 운영 KR/US gzip GET을 각 2회 검증했다.
- `690607e7`: `trading_value` 컬럼 부재 fallback에서 per-candle `to_jsonb(c)` 변환을 제거하고 동일한 `close * volume` fallback을 직접 사용한다. 전체 검증 및 OCI run `45774860704` 성공.
- gzip level4 후보(commit `9948d0b4`, OCI run `45779156775`)는 배포와 운영 계약 검증에 성공했다. 로컬 레벨3→4로 US 크기는 약 5.95% 줄었지만 gzip CPU는 늘었다. 운영 level4에서 KR 1회는 23.113초/1,433,407B, US 2회는 전송 도중 스트림 오류(첫 시도)와 69.459초/3,244,621B(재시도)였다. US 재시도는 gzip 해제·JSON 파싱 및 5,011 ticker·0–20봉 계약까지 통과했다. 이전 level3의 유효 gzip 크기 KR 1,524,715B, US 3,464,301–3,464,986B보다 각각 약 6.0%/6.3% 작다. 그러나 운영 응답 완료시간은 비교 표본이 적고 부하가 통제되지 않았으며 US 재시도 시간도 이전 level3 범위보다 길어, 속도 향상은 입증되지 않았다. 초기에는 운영 표본이 작아 판단을 보류했으나, 아래 5회 재측정 후 속도 우선 원칙으로 level3 복귀를 결정했다. 다음에는 phase 계측과 반복 표본으로 DB/query/압축/전송 시간을 분리한다.

### 2026-11-26 구형 candle schema fallback 최적화 확인

V67 기준 US 봉 테이블에는 `trading_value` 컬럼이 없다. 컬럼 부재 분기에서 기존 쿼리는 각 봉을 `to_jsonb(c)`로 변환해 키를 검사한 뒤 없는 경우 `close * volume`을 사용했다. commit `690607e7`는 컬럼 존재 여부 조회를 유지하면서 부재가 확인된 경우 같은 계산을 직접 수행한다. 이 변경은 ticker/marketCap/daily 구조와 ticker 수를 바꾸지 않고, 컬럼이 있는 스키마에서 기존 공식 turnover 읽기/검증을 유지한다.

로컬 warmed API 중앙값은 기존 715ms에서 변경 후 691ms였으며 gzip bytes는 양쪽 3,403,223으로 같았다. 배포 run `45774860704` 후 운영 GET은 KR 두 번 12.371/10.566초와 US 다섯 번 45.618/59.056/36.585/45.042/36.746초(median45.042초)였다. 이전 복구 배포 후 측정된 US 표본 34.304/42.522초보다 수치상 높지만 비교군이 2회뿐이고 운영 부하를 제어하지 않았으므로 인과적 회귀로 판정할 수 없다. 모든 운영 응답은 HTTP200, gzip XFL0, no-store, gzip 해제 후 JSON 구조와 최대20봉을 통과했고 payload ticker 수/원본 bytes도 KR 2,337/8,925,884B, US 5,011/19,004,536B였다. 따라서 의미상 동일한 낮은 연산량 경로는 유지하되 운영 완료시간 개선은 아직 입증하지 않은 상태로 둔다.

### Gzip 압축 수준 3과 4 로컬 비교

로컬 US export 응답은 레벨3에서 3,403,223B, 레벨4에서 3,200,714B였다(-5.95%). API warmed 중앙값은 기준 레벨3 0.712초, 레벨4 0.744초였으나 반복 편차가 크고 local network가 운영 전송 환경과 다르므로 끝까지 걸리는 시간은 개선되지 않았다고 단정하거나 개선됐다고 주장할 수 없다. 동일한 19,399,949B payload를 gzipSync로 압축했을 때 레벨3 median CPU 98.555ms, 레벨4 119.695ms였다. 후속 운영 5회 재측정과 속도 우선 판정은 아래 절에 기록했다.
- 문서·회귀 테스트 변경 후 최종 검증 및 문서 커밋/배포 결과는 [`DEVELOPMENT_LOG.md`]에 기록한다.

### gzip level4 운영 배포 및 검증

commit 9948d0b4의 Deploy OCI run 45779156775는 2026-11-26에 CI 검증 및 Activate release를 성공 완료했다. 서비스 health가 200으로 복구된 뒤 운영 공개 GET을 수행했다. 초기 요청 중 한 번은 스트림이 중간 종료돼 재시도했다.

| 시장 | 완료 시간 (초) | gzip bytes | 원본 bytes | 티커 | 봉 범위 |
|---|---:|---:|---:|---:|---:|
| KR | 23.113 / 10.722 | 1,433,407 / 1,433,839 | 8,925,884 | 2,337 | 20–20 |
| US | 69.459 | 3,244,621 | 19,004,536 | 5,011 | 0–20 |

두 응답은 HTTP 200, application/gzip, Content-Encoding 없음, Cache-Control: no-store, XFL=0을 확인했다. US 응답은 gzip 해제 및 JSON 파싱 후 5,011 ticker, 각 항목의 ticker/marketCap/daily 필드, returnedCount 일치, 최대20봉을 확인했다. KR 두 응답도 gzip 해제 및 JSON 검증 후 2,337 ticker, 필드·returnedCount 일치, 20봉을 확인했다. 운영 gzip 크기는 level3 표본 대비 KR 약 6.0%, US 약 6.3% 감소했다. 완료 시간은 서버 부하 통제 및 충분한 반복이 없어 level4의 인과적 속도 효과를 판정할 수 없다. 이번 완료 시간은 KR 23.113/10.722초, US 69.459초였고 level3 대비 속도 개선은 입증되지 않았다. 따라서 결과는 전송 용량 개선으로 기록하고 end-to-end 속도 개선으로 표현하지 않는다.

## 다음 속도 개선의 측정 게이트

### 2026-11-27 운영 전송 대역폭 기반 gzip level9 후보

운영 API를 각 시장 1회 전체 GET해 전송 구간 기준선을 얻었다. KR은 HTTP200/9.929초/first byte0.653초/gzip1,524,637B, US는 HTTP200/28.148초/first byte0.379초/gzip3,542,002B였다. 다운로드 속도는 각각153,548B/s 및125,835B/s였다. 원본 크기는 KR8,907,188B, US18,964,448B이며, 응답은 gzip 해제 및 ticker·marketCap·daily·returnedCount·max20 검증을 통과했다. 이 한 번씩의 표본은 운영 부하를 통제하지 않았다.

로컬 API payload를 Node.js `gzipSync`로 8회 압축했다. KR level3→9은 median CPU42.53→349.25ms, 크기1,506,858→1,201,811B였다. US level2→9은 CPU78.97→483.06ms, 크기3,491,020→2,828,157B였다. Node.js 공식 문서는 높은 level이 압축률을 높이는 대신 처리시간을 늘린다고 설명한다([Node.js v22 zlib](https://nodejs.org/download/release/latest-v22.x/docs/api/zlib.html)). RFC 1952에서는 XFL=2가 maximum compression을 나타낸다([RFC 1952](https://www.rfc-editor.org/rfc/rfc1952)). 이번 운영 전송 속도에 로컬 크기 차이를 적용하면 추정 전송 절감은 KR 약2.10초/US 약5.67초이고, local compression CPU 증가는 약0.31/0.40초다. 서로 다른 환경에서 얻은 값을 결합한 예상치이므로 실제 운영 개선의 증거는 아니다.

양 시장 level9 후보를 local Next API에서 6회 확인했다. 첫 요청을 제외한 median은 KR629ms, US1,202ms로 현재 level3/2의 기준 300/778ms보다 느렸다. Gzip 크기는1,201,818/2,828,164B(각각 약20.3%/19.0% 감소), raw JSON bytes 및 ticker 수/필드는 동일했다. HTTP200, gunzip/JSON, 최대20봉, returnedCount, XFL=2가 확인됐다. local link에서는 CPU 비용이 더 컸지만 운영 GET 표본은 전송 구간이 대부분이어서 양 시장 level9를 OCI에 배포해 실제 전체 수신시간으로 판정할 후보로 선택했다. 해당 후보의 route 테스트 15/15는 통과했으며 full deploy verification, OCI deployment, post-deploy operating GET은 아직 진행 중이다. 결과가 느리거나 개선이 없으면 기존 KR3/US2 설정으로 복구 배포한다.

### 2026-11-27 현행 API 재측정 및 SQL 계획 조사

현재 배포 코드의 local warmed endpoint를 `scripts/dev-server.mjs`와 `.env.local`의 로컬 DB 경로로 각 시장 6회 호출했다. 첫 cold 호출을 제외한 다섯 요청의 내부 `totalElapsedMs` median은 KR 256ms(218–327ms), US 587ms(531–740ms)였다. KR은 2,352 ticker/1,506,865 gzip bytes, US는 5,012 ticker/3,491,027 gzip bytes였다. 응답은 모두 gzip 해제 및 JSON 파싱 후 `ticker`, `marketCap`, `daily`, `returnedCount` 일치, 최대20봉을 확인했다. 이 로컬 수치는 운영망으로 일반화하지 않는다.

개발 서버 구조화 로그에서 KR 단계 median은 universe 5ms, batch DB wall 149ms, stream 250ms였고 US는 93ms, 323ms, 498ms였다. DB query는 동시 실행되며 stream과 겹치므로 이를 더해 endpoint 시간으로 해석하지 않는다. PostgreSQL 공식 `EXPLAIN` 문서는 `ANALYZE`가 SELECT를 실제 실행하고 node timing 계측 오버헤드가 있을 수 있다고 설명한다([공식 문서](https://www.postgresql.org/docs/current/sql-explain.html)). `.env.local` host가 localhost인지 확인한 다음 실제 API에서 prepared SQL과 500-key 입력을 포착해 로컬 read-only 트랜잭션의 `EXPLAIN ANALYZE`에 전달했다. 한 batch 실행시간은 KR 63.4ms(9,569 shared-hit/990 read blocks), US 83.1ms(6,994 hit/3,134 read)였다. 양쪽 모두 candle lookup index로 `(market,code,timeframe)`를 찾고 ticker당 recent candle 20행을 읽었다. 처음 만든 representative query와 alias scope 오류(42P01)가 난 임시 재현은 endpoint와 일치하지 않아 최적화 근거에서 제외하고 트랜잭션을 롤백했다. exact route plan은 이보다 나중에 별도 실행해 정상 완료했다.

현 최종 상태에서 기능 코드는 기준 구현으로 복구되어 있고 운영 배포는 하지 않았다. 원인은 아직 확정되지 않았고, 이 조사만으로 SQL/index/concurrency 후보를 정당화할 수 없다. 다음 단계는 endpoint의 정확한 SQL과 입력을 재현하는 로컬 진단, 이후 운영 단계 로그를 읽을 권한이 있는 경로를 확인하는 것이다. 잘못된 계획 재현을 최적화 근거로 쓰지 않으며, 후보 변경 시 기존의 전체 응답 계약·속도 반복 측정·`npm run deploy:verify`·운영 배포 후 GET 확인 절차를 적용한다.

### 요청 순번 정렬 후보 기각

batch SQL 최종 `ORDER BY u.market, u.code`를 요청 CTE에 추가한 `WITH ORDINALITY` 순번 정렬로 바꾸어 결과를 같은 순서로 유지하면서 문자열 두 열 비교를 줄이는 후보를 측정했다. SQL text가 바뀌므로 node-postgres prepared statement name도 `v1`에서 `v2`로 변경했다. 첫 문법 표현은 PostgreSQL 42601을 반환했으며, `ROWS FROM(jsonb_to_recordset(...) AS (...)) WITH ORDINALITY` 형태로 수정한 다음 대상 route 테스트 15/15와 실제 로컬 API GET을 통과했다. 이 첫 SQL 오류는 운영 배포 전에 로컬 smoke에서 발견되어 바로 수정했다.

같은 로컬 Next API/DB에서 시장별 요청을 6회 실행하고 첫 요청을 제외해 비교했다. 기존 SQL median은 KR 300ms, US 778ms였고 순번 정렬 후보는 KR 411ms, US 779ms였다. gzip bytes와 압축 해제 payload bytes는 KR 1,506,865/8,966,992B, US 3,491,027/19,359,853B로 동일했다. 양쪽 2,352/5,012 ticker였으며 `ticker`·`marketCap`·`daily`, `returnedCount`, 최대20봉 검증도 통과했다.

후보는 KR 전체 응답에서 약37% 느리고 US도 개선되지 않아 기각하고 코드 및 테스트 파일을 기존 구현으로 복구했다. 운영 배포하지 않았다. 근본 원인은 요청 순번 정렬이 PostgreSQL executor에서 비용을 줄이지 못했고 API 전체 응답에 이득을 만들지 못한 것으로 보인다(단, local sample에 한정한 관찰). 회귀 감지는 양 시장 반복 전체 응답시간과 gzip/payload 비교로 유지한다. 다음 후보는 정확한 route query plan에서 발견한 안정적 비용 기회에 근거해 선정하고 실제 DB API 호출 후 평가한다.

### 날짜 유효성 predicate 후보 기각

현재 일봉 품질 predicate는 문자열 형식 검증 후 연도 substring을 반복해 정수 변환한다. 해당 연도 범위를 ASCII 고정폭 범위 비교로 대체하고 기존 month/day 및 윤년 조건은 유지하는 후보를 실제 route에서 얻은 SQL에 적용했다. PostgreSQL은 text 비교에서 collation을 사용하므로 bytewise 순서를 명시하기 위해 `COLLATE "C"`를 사용했다([공식 collation 문서](https://www.postgresql.org/docs/current/collation.html)). 1~400년 날짜 조합, 9999년, 윤년 세기 경계, 잘못된 포맷·월·일을 포함한 184,815개 입력에서 기존과 후보 predicate 결과가 모두 일치했다. API KR/US 각 500-key batch에서 반환된 `item_json` 500행도 기존과 후보가 같았다.

동일 로컬 DB 연결에서 기존/후보 batch query를 번갈아 8회 수행했다. 첫 회 제외 median은 KR 64.09→66.68ms(+4.0%), US 74.40→72.51ms(-2.5%)였다. 시장별 성능 방향이 달랐고 US 개선폭이 작아 전체 API에서 안정된 속도 향상이라고 판정하지 않았다. 후보 predicate는 코드에 적용하지 않았고 운영 배포도 하지 않았다. 다음 후보의 채택 기준은 계속 양 시장 전체 응답 반복측정과 gzip/payload 계약이다.

### Positive/zero volume 분리 조회 후보 기각

기존 positive-volume partial covering index를 이용하기 위해 `volume > 0` 행과 `volume = 0` 행을 별도 분기로 조회한 뒤 최신 20봉을 합치는 exact route SQL 후보를 조사했다. 현재 API 결과에는 0 거래량 봉이 KR 347/46,996, US 747/99,486개 있어 0 거래량을 제외할 수 없다. 계획 비교는 로컬 read-only 트랜잭션에서 기존 SQL과 split SQL을 각각 `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`으로 실행했다.

기존 500-key batch 실행시간은 KR 71.3ms/US 79.4ms였고 split 후보는 KR 1,048ms/US 4,833ms였다. 0 거래량 분기는 전용 index가 없어 ticker마다 candle lookup index를 오래 훑고도 첫 500-key batch에서는 0건을 찾았으며 shared block reads가 KR 13,129, US 52,100으로 늘었다. PostgreSQL 문서가 설명하는 `EXPLAIN ANALYZE` 계측 오버헤드가 있으나 차이는 각각 약14.7배/60.8배였다. 후보는 즉시 기각했고 코드·schema를 변경하거나 배포하지 않았다. 별도 zero-volume index는 크기·갱신 비용과 positive branch의 heap fetch 비용을 실제 API 전체시간에서 상쇄한다는 근거가 확보되기 전에는 추가하지 않는다.

- 현재 쿼리는 ticker universe를 읽은 뒤 500개씩 나누고 US 10개/KR 5개 query를 `Promise.all`로 실행한다. 5,011개 US ticker면 11개 batch를 2개 wave로 처리하고, 마지막 wave는 1개 query다. 속도 후보는 batch 크기나 동시 query 수를 함께 변경하지 말고 한 번에 하나만 바꾼다.
- 후보 비교는 같은 배포 호스트·같은 시장·같은 API 응답 계약으로 기준/후보를 번갈아 최소 5회씩 측정한다. 전체 응답 완료시간, gzip bytes, 첫 body byte 시각, 응답 크기, HTTP 결과를 기록한다. 각 JSON 응답을 gzip 해제해 ticker 수, 최대 20봉, `returnedCount` 일치와 주요 필드를 확인한다. 시간 개선이 측정 편차를 넘어서 재현되지 않으면 채택하지 않는다.
- 쿼리 병목을 고칠 때는 운영 DB의 `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` 결과를 read-only 트랜잭션에서 얻고, 유효 ticker/candle 행 수와 선택된 인덱스를 함께 기록한다. 운영 DB에 통계 초기화, 설정 변경, 인덱스 생성/삭제, 쓰기 쿼리를 실행하지 않는다. `EXPLAIN ANALYZE`가 부담스럽거나 허가된 read-only 경로가 없으면 로컬 복제 스키마에서만 실험하고 운영 원인으로 확대 해석하지 않는다.
- API 단계별 구분은 instrumented candidate에서 universe query, batch DB query 누적/최대 지연, gzip transform의 CPU 경과, 첫 byte, 마지막 byte를 계측한다. 계측이 배포 응답 계약이나 payload를 바꾸지 않는지 테스트하고, 계측 오버헤드도 report에 명시한다.
- 2026-11-26 작업에서 로컬 psql 실행 경로를 찾지 못했고 공개 US GET이 20초 안에 완료되지 않았다. 운영 level4 결과는 이전 level3 비교보다 충분한 반복을 포함하지 않는다. 그러므로 현재 동시성·batch 설정의 최적성은 미확정이며 추가 변경 근거로 사용하지 않는다.
### gzip level4 재측정 및 속도 우선 판정

level4 운영 설정의 재현 기준선을 만들기 위해 2026-11-26에 같은 호스트에서 KR/US를 각각 순차 5회 요청했다. 전체 gzip 본문을 읽고 gzip 해제, JSON 및 항목별 티커/시가총액/일봉 계약까지 확인했다.

| 시장 | 완료 시간 (초) | gzip bytes 범위 | 원본 bytes | 유효 응답 |
|---|---|---:|---:|---:|
| KR | 28.928 / 7.705 / 8.363 / 10.826 / 25.656 | 1,433,407–1,434,290 | 8,925,884 | 5/5 |
| US | 62.285 / 72.635 / 68.069 / 47.494 / 61.826 | 3,243,685–3,245,798 | 19,004,536 | 5/5 |

중앙값은 KR 10.826초, US 62.285초다. 직전 level3 운영 측정의 US 중앙값 45.042초보다 38.3% 길다. 요청 시점 부하가 통제되지 않았으므로 이를 압축 레벨의 확정 인과 효과로 볼 수는 없다. 동일 로컬 DB/Next API의 직전 level4 3회 warmed 표본(KR median 398ms, US 804ms)과 level3 코드 변경 후 5회 표본(KR median 311ms, US 760ms)에서도 level3가 각각 약 21.9%, 5.5% 짧았다. 로컬 압축 크기는 level3 KR/US 1,506,947/3,403,223B, level4 1,433,407/3,200,714B로 level4가 작지만 CPU 비교에서는 level4가 더 오래 걸렸다.

속도가 최우선인 요구에 따라 level4를 유지하지 않고 level3로 복귀한다. 크기 절감은 확인됐지만 현재 관측에서 전체 처리시간 이득이 증명되지 않았고 압축 CPU 비용은 증가했다. 복귀 배포 run `45787463222` 후 KR/US 각 5회 유효 응답을 확보했다. 상세 중앙값과 속도 판정은 아래 level3 운영 결과에 기록한다. 운영 시간의 변동폭이 커 DB/query 대기 및 네트워크 상태가 주요 혼입 요인일 수 있다는 점은 남은 위험이다.
### gzip level3 복귀 배포 후 운영 재측정

커밋 `586fb91d`(OCI run `45787463222`)에서 gzip level3로 복귀했다. 복귀 배포 후 공개 API를 KR/US 각각 순차 5회 측정했고, 모든 유효 응답에서 gzip 본문 전체를 읽고 해제한 뒤 JSON 항목 계약을 확인했다.

| 시장 | 완료 시간 (초) | 중앙값 | gzip bytes | 원본 bytes | 티커·봉 | 유효 응답 |
|---|---|---:|---:|---:|---|---:|
| KR | 15.748 / 10.934 / 12.358 / 9.994 / 16.840 | 12.358 | 1,524,715–1,525,103 | 8,925,884 | 2,337 · 20–20 | 5/5 |
| US | 56.361 / 62.293 / 61.286 / 53.865 / 50.032* | 56.361 | 3,464,597–3,465,388 | 19,004,536 | 5,011 · 0–20 | 5/5 |

*US 다섯 번째 시도는 본문 전송 중 연결이 종료되어 표본에서 제외하고 한 번 재시도했다. 재시도 전체 gzip 다운로드와 JSON 계약은 유효했다.

기존 level4 다섯 회 중앙값(KR 10.826초, US 62.285초)과 비교하면 level3는 KR이 14.2% 느리고 US가 9.5% 빠르다. 앞선 로컬 DB/Next API 순차 비교에서는 level3가 level4보다 KR 21.9%, US 5.5% 짧았다. 운영 표본은 서버 부하·전송 상태를 통제하지 않았으므로 각 시장의 시간 차이를 gzip 수준만의 인과 효과로 단정하지 않는다. 속도 우선으로 로컬 CPU/응답시간과 US 운영 결과가 더 나은 level3를 현 설정으로 채택하되, KR 운영 시간은 개선되지 않은 것으로 기록한다. gzip은 여전히 단일 스트림이며 payload와 20봉 계약은 유지됐다.
### gzip level1·2·3 로컬 속도 후보 비교

같은 로컬 DB와 Next.js 개발 API에서 각 수준을 바꾼 후 시장별 5회 순차 요청했다. 첫 요청을 제외한 4회 중앙값을 warmed 비교값으로 사용했다.

| gzip level | KR warmed median | US warmed median | KR gzip bytes | US gzip bytes | XFL |
|---:|---:|---:|---:|---:|---:|
| 1 | 323.5ms | 655.5ms | 1,585,372 | 3,584,665 | 4 |
| 2 | 299.5ms | 644ms | 1,552,305 | 3,493,095 | 0 |
| 3 | 303ms | 737.5ms | 1,506,947 | 3,403,223 | 0 |

level2는 level3 대비 KR 약 1.2%, US 약 12.7% 짧았으며, US gzip은 2.64% 커졌다. level1은 level2보다 US가 약간 느리고 gzip이 더 컸으며 XFL=4를 반환한다. 기존 XFL=0, 단일 gzip header 및 API 계약을 보존한 level2 후보를 배포했다. 뒤이은 운영 반복은 US 개선/KR 지연으로 갈려 시장별 level2(US)/level3(KR) 후보를 평가한다.
### gzip level2 단일 설정의 운영 결과와 시장별 후보

커밋 `2f83f798`(OCI run `45790675516`)에서 gzip level2를 KR/US 양쪽에 배포했다. 전체 응답을 순차 5회 다운로드해 gzip 해제·JSON 계약을 검사했다.

| 시장 | 완료 시간 (초) | 중앙값 | gzip bytes | 원본 bytes | 티커·봉 | 유효 |
|---|---|---:|---:|---:|---|---:|
| KR | 21.035 / 21.015 / 13.877 / 10.612 / 9.823 | 13.877 | 1,562,780–1,563,066 | 8,925,884 | 2,337 · 20–20 | 5/5 |
| US | 42.438 / 52.211 / 51.508 / 67.332 / 55.848* | 52.211 | 3,543,075–3,543,643 | 19,004,536 | 5,011 · 0–20 | 5/5 |

*US 한 회는 63.541초에 스트림이 종료되어 제외하고 재시도했다. 재시도 본문 전체와 API 계약이 유효했다.

level3 운영 중앙값(KR12.358초/US56.361초)과 비교하면 level2는 KR 12.3% 느리고 US 7.4% 빠르다. 압축 크기는 두 시장 모두 약 2.5% 커졌다. 총 소요시간의 편차와 네트워크 종료가 관측되어 이 차이를 압축 수준 하나의 인과 효과로 단정하지 않는다.

속도 우선 후보는 KR level3, US level2로 분리한다. 같은 운영 level2/3 결과에서 KR은 level3, US는 level2 중앙값이 짧았고 로컬 per-market API smoke에서도 각각 gzip XFL=0 및 예상 크기(level3 KR 1,506,947B / level2 US 3,493,095B)를 확인했다. 이 설정을 배포 후 각 시장 반복 실측으로 재평가한다.

### gzip 시장별 설정 배포 후 운영 실측

커밋 `4bce6a68`(OCI run `45794000840`, 성공)에서 KR level3/US level2를 배포했다. 배포 후 헬스체크는 HTTP 200이었고, 두 시장 공개 API를 각각 순차 5회 호출해 응답 본문 전체를 받아 gzip 해제 및 JSON 계약을 확인했다.

| 시장 | 완료 시간 (초) | 중앙값 | gzip bytes | 원본 bytes | 티커·봉 | 유효 |
|---|---|---:|---:|---:|---|---:|
| KR (level3) | 10.807 / 5.950 / 8.705 / 3.760 / 3.339 | 5.950 | 1,524,715–1,525,055 | 8,925,884 | 2,337 · 20–20 | 5/5 |
| US (level2) | 45.406 / 60.268 / 63.608 / 36.412 / 50.560 | 50.560 | 3,542,946–3,543,067 | 19,004,536 | 5,011 · 0–20 | 5/5 |

10개 응답 모두 HTTP 200, `application/gzip`, `Content-Encoding` 없음, `Cache-Control: no-store`, gzip XFL=0이었다. 압축 해제 후 최상위 JSON 배열과 ticker·marketCap·daily, `returnedCount`와 candles 수의 일치, 최대20봉을 확인했다. 직전 level2 양시장 설정의 운영 5회 중앙값(KR13.877초/US52.211초)과 단순 비교하면 KR 57.1%, US 3.2% 짧다. 다만 실행 시점 서버 부하·네트워크를 통제하지 않았고 시간 분산도 크므로 시장별 레벨의 인과 효과는 미확정이다. 관측상 KR level3/US level2 조합은 현 후보로 유지하며, 계측된 반복에서 회귀가 확인되면 재조정한다.

### 다음 운영 속도 개선을 위한 단계별 계측

현재 운영 완료시간만으로는 종목 universe 조회, 병렬 candle batch의 DB 대기, gzip 스트림 생성 중 어느 구간이 지연을 만드는지 분리할 수 없다. `lib/public-daily-export.ts`는 전체 gzip 스트림 완료 시 구조화된 한 줄 로그로 시장·ticker/batch 수, universe query 시간, batch query 수·wave 수·누적 wall 시간·개별 query 최대/누적 시간, 첫 gzip byte까지의 시간, 스트림 및 전체 경과시간, gzip bytes를 기록한다. ticker 코드, 이름, 시가총액, 일봉은 기록하지 않으며 HTTP 응답 헤더·body 계약은 변경하지 않는다.

이 계측은 배포 후 서버 로그에서 구간별 시간 분포를 확인하고, 가장 오래 걸리는 구간만 다음 후보로 개선하기 위한 것이다. 전체 요청 완료 시점의 로그이므로 브라우저/네트워크의 마지막 byte 수신시간은 보여주지 않으며, gzip 비동기 스트림 시간은 DB 대기 및 backpressure와 겹칠 수 있어 순수 CPU 시간으로 해석하지 않는다. 완료 전에 연결이 끊긴 요청은 완료 로그가 남지 않는다. 운영 로그 접근이 가능한 환경에서 시장별 유효 표본을 모은 뒤에야 다음 쿼리/동시성 변경을 결정한다.

계측 커밋 `d74c2a8b`(OCI run `45801396076`, 성공) 후 운영 API를 다시 순차 호출했다. KR 유효 5회 완료시간은 17.322/6.491/2.882/3.292/3.358초(중앙값3.358), gzip 1,524,715B, 원본 8,925,884B였다. US 유효 5회는 51.024/57.913/59.936/56.997/53.413초(중앙값56.997), gzip 3,543,082–3,543,666B, 원본 19,004,536B였다. 모두 HTTP 200, gzip XFL=0, 무캐시, 티커·시가총액·일봉 JSON 계약과 20봉 상한이 유효했다. US 한 응답은 전체 본문 수신 중 연결 오류가 나 재시도 응답으로 대체했다.

이 환경에서는 OCI SSH 자격증명 및 journald 읽기 도구가 없어 운영 구조화 로그의 개별 단계 숫자를 직접 회수하지 못했다. 따라서 이번 운영 API 완료시간은 직전 표본과 인과 비교하지 않으며 DB batch 동시성/query 변경도 보류한다. 운영 로그 접근이 확보되면 `market=KR/US` 완료 로그를 회수해 DB batch wall/query 최대시간과 stream elapsed의 분포를 보고 다음 병목 후보를 선정한다.

동일 배포 코드의 로컬 `scripts/dev-server.mjs`/로컬 DB 응답으로 새 계측이 동작하는지 확인했다. KR은 2,352 ticker/5 batch/1 wave, universe query 63ms, batch query wall 1,075ms(개별 query 누적5,108ms·max1,074ms), time-to-first-gzip-byte 70ms, stream 1,203ms, 내부 total 1,268ms, gzip1,506,947B였다. US는 5,012 ticker/11 batch/2 waves, universe149ms, batch wall1,630ms(누적14,692ms·max1,602ms), first byte151ms, stream1,876ms, internal total2,026ms, gzip3,493,095B였다. 클라이언트 경과시간은 KR3.210초/US2.492초였으나 최초 요청 Next dev compile이 포함되어 운영 기준으로 사용하지 않는다. 이 측정은 계측 구현과 로컬 개발 데이터 경로 검증이며 운영 DB 단계별 결과를 대체하지 않는다.

### US ticker batch 500→750 운영 후보

로컬 계측으로 US의 500개 batch 기준을 새로 5회 측정한 뒤 batch 크기만 750으로 바꾸고 같은 API/DB 경로에서 5회 반복했다. 500개 기준의 첫 컴파일 요청을 제외한 client warmed median은 0.752초, 내부 `totalElapsedMs` median 713.5ms, `batchQueryWallMs` median 352ms였다. 750개 후보는 각각 0.673초/640ms/316.5ms로 약 10.5%/10.3%/10.1% 짧았다. 후보는 5,012 ticker를 11개 batch/2 wave에서 7개 batch/1 wave로 바꾸며, DB query concurrency 상한 10과 KR batch500은 유지한다. 로컬 gzip bytes와 raw bytes는 기준과 후보 모두 3,493,095B/19,399,949B다.

후보 커밋 `734eadf4`(OCI run `45809274075`, 성공) 배포 후 KR 공개 API 5/5는 유효했으며 13.316초 중앙값, gzip1,524,715–1,525,115B, raw8,925,884B였다. US는 9회 시도 중 4회만 전체 수신됐고 5회는 전송 중 연결 오류로 끝났다. 네 유효 완료시간 69.692/44.622/67.408/64.490초의 median은 65.949초로, 직전 level2 US 표본 5/5 중앙값56.997초보다 15.7% 길었다. 유효 응답의 gzip bytes는 3,542,720–3,543,416B, raw19,004,536B, 5,011 ticker·0–20봉이며 gzip/JSON contract는 통과했다.

이전 batch1,000/concurrency6 후보와 마찬가지로 로컬 속도 이득이 운영에서 재현되지 않아 750 후보를 기각한다. commit `09a3cf3a`(OCI run `45813113553`, 성공)에서 US batch500으로 복구했다. 복구 후 KR 5/5 유효(3.326/3.746/5.366/7.271/31.529초, median5.366), US 6회 중 5/5 유효(58.130/48.690/56.973/65.449/65.308초, median58.130)였다. 복구 US gzip bytes는 3,543,018–3,543,592B, raw19,004,536B, ticker5,011·0–20봉이다. 두 시장 유효 응답은 HTTP200/application-gzip/Content-Encoding 없음/no-store/XFL0 및 JSON/max20 계약을 통과했다. 복구 후에도 US 한 응답이 전송 중 종료되어 해당 원인과 간헐 연결 종료는 확정되지 않았다. 결과가 근접하므로 500이 750보다 빠르다는 인과 주장은 하지 않으며, 현행 batch500을 유지하고 운영 단계 로그를 확인할 수 있을 때까지 batch/concurrency를 재변경하지 않는다.

### gzip JSON write 묶음 크기 50→250 로컬 후보 기각

`lib/public-daily-export.ts`에서 gzip 스트림에 전달하는 JSON item 묶음을 50에서 250으로 늘려 로컬 API에서 시장별 5회 전체 응답을 비교했다. 기준 50의 warmed median은 KR 0.350초, US 0.706초였다. 250 후보는 KR 0.334초, US 0.753초로 KR 차이는 16ms에 그쳤고 US는 약 6.7% 느렸다. 전체 로컬 payload/gzip 크기는 KR 8,985,808/1,506,947B, US 19,399,949/3,493,095B로 동일했고 ticker 수는 2,352/5,012였다. 응답은 HTTP200이며 gzip 해제와 JSON 파싱이 성공했다.

차이가 작고 시장 간 방향이 달라 속도 개선 근거가 없으므로 후보를 기각하고 묶음 크기 50으로 복구했다. DB query batching, 응답 schema, gzip level, flush heartbeat는 변경하지 않았다. 운영 배포하지 않았다. 로컬 API는 dev compile/cache 영향을 포함하며 운영 성능을 대표하지 않는다. 다음에는 운영 로그 단계 계측을 읽을 수 있는 접근이 마련되기 전 DB 동시성·batch 변경을 하지 않고, 로컬 후보도 충분히 반복되고 양 시장에서 안정된 이득이 보여야 운영 배포한다.
### gzip write 후보 문서 커밋 배포 후 운영 확인

write 묶음 후보를 기각하고 코드 변경 없이 기록한 커밋 `c3ac04f3`는 OCI run `45818683801`에서 전체 검증, standalone 패키징, 활성화까지 성공했다. 활성화 후 `stockman.r-e.kr` 공개 GET으로 전체 응답을 받아 gzip 해제·JSON 필드·최대20봉을 확인했다.

| 시장 | 전체 수신시간 | gzip bytes | 원본 bytes | 종목 수 | 종목당 최대 봉 | 확인 |
|---|---:|---:|---:|---:|---:|---|
| KR | 32.342초 | 1,525,055 | 8,925,884 | 2,337 | 20 | HTTP200, application/gzip, Content-Encoding 없음, no-store, XFL0, 계약 통과 |
| US | 75.861초 | 3,543,788 | 19,004,536 | 5,011 | 20 | HTTP200, application/gzip, Content-Encoding 없음, no-store, XFL0, 계약 통과 |

각 시장 1회 표본으로 네트워크와 서버 부하는 통제하지 않았다. 이 값은 배포 후 동작·데이터 계약 확인용이며 성능 회귀나 개선을 판정하는 반복 표본이 아니다. gzip 입력 묶음은 50개, KR level3/US level2, ticker DB batch500 설정이 기존대로 서비스된다. 운영 health GET도 HTTP200이었다.
### zlib 출력 chunkSize 16 KiB→64 KiB 로컬 후보 기각

Node.js 공식 zlib API에서 스트림 `chunkSize` 기본값은 16 KiB다. 출력 callback/ReadableStream enqueue 호출을 줄일 수 있는지 64 KiB를 임시 적용하고 `scripts/dev-server.mjs`의 로컬 DB/API에서 시장별 5회 전체 응답을 측정했다. 후보 warmed 값은 KR 0.367/0.418/0.347/0.324초(중앙값0.357초), US 0.749/0.753/0.721/0.720초(중앙값0.735초)였다. 기존 16 KiB 기준 warmed 중앙값 KR0.350초/US0.706초보다 약 2.0%/4.1% 느렸다. 압축 전/후 bytes와 데이터 건수는 변하지 않았고 HTTP200, gzip 해제, ticker·marketCap·daily, returnedCount, 최대20봉 계약이 통과했다. XFL은0이었다.

후보는 기각하고 공식 기본 `chunkSize`를 사용하도록 복구했다. 운영 배포하지 않았다. 더 큰 출력 slab이 이벤트 횟수를 줄이더라도 이 환경에선 zlib/stream 처리시간 또는 변동을 상쇄하지 못했다. 실제 운영 전송이 KR32.342초·US75.861초인 동안 로컬 endpoint는 1초 미만이어서 네트워크/운영 실행 환경 차이가 지배할 수 있지만, 운영 phase 로그를 직접 읽지 못해 원인은 아직 inference다. 다음 최적화는 운영 Nginx `$request_time`·`$upstream_response_time`·`$bytes_sent` 또는 앱 구조화 timing 로그를 확보해 server time과 클라이언트 전체 수신시간을 분리하는 것이다. 출처: [Node.js zlib 공식 문서](https://nodejs.org/api/zlib.html).
### zlib memLevel 8→9 로컬 후보 기각

Node.js 공식 zlib 문서는 더 큰 메모리 설정이 한 번의 write에서 더 많은 입력을 처리해 호출 수를 줄이고 속도를 높일 수 있다고 설명하며, 메모리 증가를 비용으로 든다. 현재 gzip stream의 `memLevel` 기본값 8을 9로 임시 변경해 로컬 API에서 시장별 6회 전체 요청을 수행했다. 첫 compile/cold 요청을 제외한 5회 warmed 중앙값은 KR0.344초, US0.862초였다. 같은 로컬 DB/API의 기본 설정 직전 warmed 중앙값(KR0.350초/US0.706초)과 비교하면 KR은 약1.7% 짧고 US는 약22.1% 길었다. gzip bytes는 KR1,506,947→1,504,980(-0.13%), US3,493,095→3,488,107(-0.14%)로 조금 줄었고 raw bytes와 ticker 수/봉 계약은 동일했다.

시장별 결과가 엇갈리고 US 지연 회귀가 커 후보를 기각해 기본 `memLevel: 8`로 복구했으며 운영 배포하지 않았다. Node 공식 문서의 메모리 산식 기준으로 기본 memLevel8의 deflate 메모리는 약256 KiB이고 9는 약384 KiB여서 동시 요청당 약128 KiB가 추가될 수 있다. 근거: [Node.js v22 zlib 메모리 튜닝](https://nodejs.org/download/release/latest-jod/docs/api/zlib.html#memory-usage-tuning). 다음 최적화는 압축 설정의 로컬 차이를 운영 전송 개선으로 간주하지 않고, 단계별 운영 timing 또는 다회 운영 표본을 확보해 판단한다.
### 2026-11-26 SQL compact row serialization candidate

The current endpoint asks PostgreSQL to produce each top-level JSON item with `json_build_object(...)::text`. PostgreSQL's text rendering includes formatting whitespace. The candidate keeps the same nested JSON values, aliases the three top-level fields (`ticker`, `marketCap`, `daily`) in a lateral row, and uses `row_to_json(payload)::text` to serialize that row compactly. The API response contract and single gzip stream are unchanged.

Local baseline from the previous implementation (same dev API/DB, warmed median, first compile request excluded) was KR 0.350s / US 0.706s. Candidate was exercised six sequential times per market, first cold request excluded: KR 0.36s median (range 0.32–0.38s), US 0.75s (range 0.72–0.83s). These timings are within local noise and do not establish a CPU speedup. Candidate gzip size was KR 1,506,865B and US 3,491,027B, versus the measured operating baseline medians 1,524,910B and 3,543,221B (about 1.18% and 1.47% smaller). Raw candidate JSON was 8,966,992B KR and 19,359,853B US. Local payloads parsed to 2,352 KR / 5,012 US tickers, had required ticker/marketCap/daily fields, returnedCount matched candle count, and no ticker exceeded 20 candles. HTTP 200, application/gzip, gzip decompression, XFL=0 and no-store were checked. Target route tests passed (12/12).

The operating baseline for the current SQL (3 valid downloads per market) was KR 14.187/19.509/11.103s (median 14.187s; gzip median 1,524,910B) and US 60.800/60.649/53.494s (median 60.649s; gzip median 3,543,221B). Two additional US attempts ended with a terminated connection and are excluded. These are end-to-end client-path observations and do not isolate server or network time. Since payload transfer dominates observed completion time while local query/serialization changes are small, the smaller SQL text representation is a candidate to verify in production; it is not yet an established speed improvement. Keep or revert after at least three valid post-deploy responses per market and contract checks. Record connection failures separately. No candle, market eligibility, cap, ordering, or output schema rules should change.

Regression detection: route tests assert the compact serializer expression and `marketCap` alias; a gzip API smoke must decompress and validate every record and the 20-candle cap. Remaining risks are that `row_to_json` may have different database CPU characteristics, PostgreSQL numeric textual representations can differ while preserving JSON numeric values, and operating timing is noisy. Next measure server phase logs alongside full client completion when access permits.

### Compact SQL serialization deployment check

Commit `43f000a8` deployed through OCI workflow `45827914492`, with verify, standalone packaging, upload, and activation all successful. Health returned HTTP200. Three full response downloads per market completed and all gzip/JSON checks passed:

| Market | Total seconds (3 runs) | gzip bytes (range) | raw bytes | tickers | max candles | valid | failed attempts |
|---|---|---:|---:|---:|---:|---:|---:|
| KR | 22.36 / 12.51 / 8.10 | 1,524,637–1,525,011 | 8,907,188 | 2,337 | 20 | 3/3 | 0 |
| US | 62.37 / 44.54 / 75.82 | 3,542,002–3,542,764 | 18,964,448 | 5,011 | 20 | 3/3 | 0 |

All six responses were HTTP200, `application/gzip`, no `Content-Encoding`, no-store, XFL0. Full gunzip and JSON parsing confirmed top-level ticker/marketCap/daily fields, returnedCount consistency and a 20-candle maximum. Median completion times are KR12.51s and US62.37s. Compared with the three-response current-SQL baseline (KR14.187s/US60.649s), KR median is 11.8% lower and US 2.8% higher. This small, noisy operating sample does not establish an across-market end-to-end speed improvement; it also does not show a material US regression. The candidate is retained for the confirmed 1.18%/1.47% smaller local gzip output, while speed benefit remains unproven. Continue collecting same-client operating measurements; investigate server-side phase logs when accessible.

## Completed-batch streaming overlap candidate

The exporter previously awaited `Promise.all` for every DB query in a concurrency wave before yielding any of the wave's rows to gzip. A slow query in the wave therefore held back earlier batches that had already completed; gzip encoding and transmission could not overlap the remaining query work. The candidate still starts at most 5 KR / 10 US queries concurrently and preserves the public `(market, code)` order, but awaits batch promises and yields rows in batch order. Faster earlier batches can now be compressed and sent while later promises continue. Wave DB wall timing is captured when all queries settle, independent of how long downstream streaming takes.

Local `scripts/dev-server.mjs` API comparison on the same DB and ticker universe, six sequential calls per market, first cold/compile call excluded:

| Market | Before warmed times (s) | Candidate warmed times (s) | Median before → candidate | Change | gzip bytes |
|---|---|---|---:|---:|---:|
| KR | 0.45 / 0.37 / 0.33 / 0.42 / 0.35 | 0.36 / 0.34 / 0.31 / 0.34 / 0.30 | 0.37 → 0.34 | -8.1% | 1,506,865 (unchanged) |
| US | 0.76 / 0.77 / 0.83 / 0.73 / 0.71 | 0.79 / 0.67 / 0.71 / 0.68 / 0.84 | 0.76 → 0.71 | -6.6% | 3,491,027 (unchanged) |

Completed-response server stream medians were KR 290ms→266ms and US 577ms→528ms, about 8.3%/8.5% lower. The DB wave timings were similar, consistent with better overlap rather than fewer DB operations. Candidate gzip outputs were fully decompressed and parsed: 2,352 KR/5,012 US tickers, required fields present, returnedCount matched candles, max20, XFL0. Route tests pass 13/13, including a delayed later batch proving that an earlier completed batch reaches the stream before that delay finishes, and the sorted output remains intact.

This local dataset is smaller than operating production, and it does not prove an operational speed gain. The change is a viable candidate for deployment and same-client repeat measurement; keep it only if operator results improve without API-contract violations or a meaningful total-time regression. Failed downloads are excluded and recorded separately. No DB schema/index or output contract changes are part of the candidate.

### Completed-batch streaming overlap deployment measurement

Commit `51ba4782` deployed through OCI workflow `45832024763`; verify, standalone packaging, upload, and activation succeeded. After deployment, five valid full-response downloads per market were collected from the same public host. Every successful response returned HTTP200 and `application/gzip`, omitted `Content-Encoding`, decompressed as gzip, parsed as the expected ticker/marketCap/daily array, had matching `returnedCount`, and stayed at or below 20 candles. Ticker counts were KR2,337 and US5,011; raw sizes were 8,907,188B and 18,964,448B.

| Market | Before times (s), 3 valid | Candidate times (s), 5 valid | Median before → candidate | Median change | Candidate gzip range | Failed attempts |
|---|---|---|---:|---:|---:|---:|
| KR | 22.36 / 12.51 / 8.10 | 40.88 / 14.75 / 9.73 / 4.68 / 8.21 | 12.51 → 9.73 | -22.2% | 1,524,637–1,525,025B | 0 |
| US | 62.37 / 44.54 / 75.82 | 41.38 / 44.16 / 55.09 / 54.83 / 43.41 | 62.37 → 44.16 | -29.2% | 3,542,645–3,543,073B | 1: connection terminated after 60.31s; retry succeeded |

This is a strong positive operating signal consistent with the local warmed improvement (KR -8.1%, US -6.6%) and lower server stream timing, while response sizes remained essentially unchanged. The before sample has only three valid calls, operating load is uncontrolled, and one US candidate call failed; therefore the percentages are observed medians, not a controlled causal estimate or availability improvement. Keep the candidate deployed, continue gathering repeated same-client measurements, and treat connection termination as a separate reliability issue. Response schema, ordering, gzip level, concurrency, DB batch size, and candle limit were not changed.

## Sliding DB batch scheduling candidate rejected

The current deployed code emits completed DB batches in market/code order and runs no more than the market concurrency. A candidate used a fixed pool of workers to start the next batch as soon as any query slot freed up, rather than waiting until all queries in a 10-query group completed before starting the final US batch. Output ordering and the 10-query limit were preserved. A targeted delayed-query test passed 14/14 overall and showed the final batch starting before the slower first-group queries finished.

For an apples-to-apples local `scripts/dev-server.mjs` comparison, the same local database was measured in two baseline/candidate blocks, six sequential full API responses per market per block, first compile/cold response excluded:

| Block | KR baseline → candidate median | US baseline → candidate median |
|---|---:|---:|
| A | 0.37s → 0.40s | 0.71s → 0.73s |
| B | 0.37s → 0.41s | 0.71s → 0.73s |

Gzip output sizes were unchanged (KR1,506,865B, US3,491,027B). Because full-response times were consistently not faster in either market, despite the queued batch starting earlier, the candidate was rejected and the implementation was restored to the existing fixed-wave scheduler. The candidate route suite passed 14/14 including its temporary scheduling assertion; that assertion was removed with the rejected candidate. Final route test after rollback passed 13/13. This scheduling candidate was not deployed; the already-deployed completed-batch streaming change remains. The experiment suggests that the small final DB batch is not the dominant client completion bottleneck in the local dataset. The retained regression suite continues to check bounded concurrency and ordered streaming contracts.

## Covering-index split candidate rejected (2026-11-26)

The existing candle covering indexes have a `volume > 0` partial predicate, while the public export's validity predicate also admits zero-volume candles. A candidate split recent-candle lookup into positive and zero-volume branches to let the first branch use that index while preserving zero-volume output. Read-only PostgreSQL `EXPLAIN (ANALYZE,BUFFERS)` confirmed that the baseline US lookup chose the regular lookup index (AAPL execution 0.179ms in one warm-cache sample) and a positive-only lookup could choose the covering index (0.230ms in one sample); the zero-volume branch fell back to the regular index and took 4.570ms for that ticker. These single-ticker plans were only a hypothesis, not evidence of whole-request improvement.

Local full API baseline after excluding the first warmed call used the same database and 2,352 KR / 5,012 US symbols. Seven sequential baseline requests measured KR 0.44/0.34/0.31/0.30/0.34/0.39/0.30s and US 0.72/0.68/0.70/0.69/0.72/0.72/0.69s; medians 0.34s and 0.70s. Gzip output stayed 1,506,865B KR and 3,491,027B US.

The first candidate implementation caused PostgreSQL syntax errors at `UNION` for both routes (HTTP500); this was visible in actual route calls and was corrected with parenthesized limited branches. The next candidate run exposed that the US branch also needed to carry the source `trading_value` field used by the existing serializer (HTTP500); this was corrected without changing the response contract. With both branches executing successfully, seven warmed US candidate calls measured 1.48/1.47/1.15/1.24/1.28/1.22s, median 1.26s (about 80% slower than the 0.70s baseline); first request 3.32s excluded. KR successful candidate calls after syntax correction were 0.45/0.14/0.14/0.23/0.12/0.11s after the first 0.86s compile/cold call, but that speed signal is not accepted because US regressed materially. Both outputs retained the exact baseline gzip sizes. Candidate was reverted before any deployment. Baseline source was restored; no schema or response change deployed.

Cause: the extra per-ticker union and merge/order work outweighed the partial-index benefit at full request scale; local single-ticker plans did not predict the broad batched query workload. Detection: keep an actual full API contract and repeated warmed comparison as the gate for query plan changes; current route tests alone mock database execution and did not catch SQL syntax/column errors. Risk/next: local data/host differs from OCI production; pursue candidates that reduce completed end-to-end latency for both markets and validate PostgreSQL execution on real route traffic before considering deployment. No commit/push/deploy was performed for this rejected candidate.

## Initial gzip flush removal candidate rejected (2026-11-26)

The stream writes `[` then performs `Z_SYNC_FLUSH` before waiting for database rows. I removed only this initial flush temporarily so the opening bracket could share the first item write; gzip compression remained one gzip stream at KR level3 / US level2. Same local Next API and database, six sequential calls per market per version, with first cold/compile request excluded:

| Market | Baseline warmed full API (s), median | No-initial-flush candidate warmed (s), median | Baseline → candidate gzip bytes |
|---|---|---|---|
| KR | 0.40 / 0.33 / 0.31 / 0.30 / 0.34; 0.33 | 0.36 / 0.29 / 0.29 / 0.30 / 0.30; 0.30 | 1,506,865 → 1,506,858 |
| US | 0.65 / 0.69 / 0.65 / 0.70 / 0.75; 0.69 | 0.69 / 0.72 / 0.67 / 0.66 / 1.10; 0.69 | 3,491,027 → 3,491,020 |

The complete candidate gzip responses decompressed and parsed: KR2,352 / US5,012 records; every record had ticker, marketCap and daily fields, daily candles arrays within 20, and `daily.metadata.returnedCount` equal to candle count. Candidate response sizes were seven bytes smaller per market. Server timing showed KR warmed stream median approximately289→261ms, but US 546→562ms; warmed client median US was unchanged. Removing the flush did not materially improve both-market completion speed, and KR's small difference is within local timing noise. Candidate was rejected and the original initial flush restored before deployment. No code/schema change deployed.

The initial flush sends a tiny gzip prefix before DB results arrive; keeping it preserves immediate stream-start behavior. Detection/next: compare median full-response completion and server phase values, not first-byte or byte count alone; avoid reworking this flush unless a repeatable end-to-end gain appears without a market regression. The initial-flush control itself is not currently asserted by the mocked route suite.

## 2026-11-26 operating API baseline refresh

Downloaded the current deployed public endpoints sequentially through `PUBLIC_BASE_URL`, saving the complete gzip bodies. Three full downloads per market completed: KR 11.01/10.43/14.24s (median11.01s), US55.73/48.49/52.94s (median52.94s). Gzip sizes were KR1,524,948/1,524,954/1,524,637B and US3,542,658/3,542,680/3,542,756B. Every saved body decompressed and parsed as the established contract: 2,337 KR / 5,011 US ticker records, raw bytes8,907,188/18,964,448, ticker/marketCap/daily fields, returnedCount matches candle count, and max20 candles. A `-PassThru` confirmation request per market explicitly returned HTTP200 and `application/gzip`; no `Content-Encoding` was present, and cache policy was `no-store` (plus existing no-cache directives).

The first two PowerShell measurements per market initially appeared as failed because `Invoke-WebRequest -OutFile` returns no response object by default; accessing `$response.Headers` then threw after the full body had already been saved. This was a measurement-harness classification error, not an HTTP failure. The saved files were independently gzip-decoded and validated, and a follow-up with `-PassThru` captured status and headers. Future `-OutFile` samples must use `-PassThru` to inspect headers, and classify completion from both request outcome and file/body validation.

Compared with the earlier five-response deployed sample (KR median9.73s, US44.16s), these observed medians are 13.2% and19.9% higher. The sample is small and server load/network path are uncontrolled, so it does not establish a regression or cause. OCI host phase logs remain inaccessible in this environment (`~/.oci/config` absent; SSH directory contains only known-host files and no SSH keys); local PostgreSQL/Next timings cannot explain the operating transfer difference. Current production source is unchanged; this is a measurement refresh only. Next priority is obtaining accessible server timing/logs or a production-side repeat with controlled client/network conditions before selecting a code change from this gap.

## Removed a redundant candle sort key (2026-11-26)

The per-ticker candle query selected the latest rows using `ORDER BY candle_date DESC, fetched_at DESC`, but both daily-candle tables enforce `UNIQUE (market, code, timeframe, candle_date)`. For a given ticker/timeframe there cannot be two rows with the same date, and the response's candle array is separately ordered by date ascending. Thus `fetched_at DESC` could never resolve a tie or affect output. PostgreSQL nevertheless planned an Incremental Sort with this extra key. Removing it lets the existing `(market, code, timeframe, candle_date DESC)` lookup index satisfy the top-20 ordering directly.

Actual read-only local PostgreSQL plans changed from `Incremental Sort -> Index Scan` to `Index Scan` with no sort. One warm AAPL plan reported 0.515ms total with the old order and 0.146ms with date-only order; cache state differed, so this per-ticker figure is illustrative, not causal. Full API comparison used two sequential blocks, six calls per market per version, excluding each first post-change/cold response:

| Block | KR baseline → date-only median | US baseline → date-only median |
|---|---:|---:|
| A | 0.32s → 0.34s | 0.74s → 0.71s |
| B | 0.33s → 0.31s | 0.72s → 0.69s |
| Combined warmed median | 0.325s → 0.315s (-3.1%) | 0.73s → 0.69s (-5.5%) |

The per-block KR difference changed direction, indicating a small/noisy signal. US improved by about4% in both blocks; combined medians improved in both markets. Gzip output bytes were identical (KR1,506,865B; US3,491,027B). Full candidate gzip responses decompressed and parsed and were byte-for-byte identical to their same-data baseline counterparts: 2,352 KR / 5,012 US tickers, matching raw bytes, required ticker/marketCap/daily fields, returnedCount equality, and <=20 candles. Route tests passed 13/13; an assertion now guards the date-only `ORDER BY`. Both tables' live PostgreSQL unique constraints were verified, and migration V67 defines the same constraint.

This is an algebraically safe ordering simplification and a positive local full-response signal, not yet proof of OCI performance. `npm run deploy:verify` passed: production build, standalone/runtime and Chrome smoke, all 283 test files passed with 1 skipped (1,651 tests passed, 3 skipped), typecheck, documentation/API/security/cron audits. Commit `13ed6f97` deployed successfully through OCI workflow `45844724755` on 2026-11-27 KST.

### Post-deployment operating verification

Three sequential full downloads per market all returned HTTP200 and `application/gzip`, with no `Content-Encoding` header and `no-store` cache policy. Every body decompressed and parsed. KR timings were 9.97/7.69/3.20s (median7.69s), gzip1,524,637B per call, raw8,907,188B, 2,337 tickers. US timings were 41.86/59.97/43.70s (median43.70s), gzip3,542,614–3,543,019B, raw18,964,448B, 5,011 tickers. All records had ticker/marketCap/daily fields, `daily.metadata.returnedCount` matched candle count, and maximum candles was20.

Relative to the immediately preceding three-call operating sample (KR median11.01s, US52.94s), observed medians were 30.2% and17.4% lower. The gzip medians decreased only about0.02%/0.001%, so this was not a payload-size reduction. The before/after samples were small and operating load/network conditions uncontrolled; treat the faster observed completion as a positive signal consistent with the local query-plan change, not a causal estimate. Continue measuring and restore the prior order if a material repeatable regression appears.

### 2026-11-27 — 숫자 품질 필터 변환 제거 후보

공개 일봉 SQL은 `NUMERIC` 가격/거래량 5개를 문자열로 변환한 뒤 `NaN`, `Infinity`, `-Infinity`와 비교했다. 기존 양수 가격 및 비음수 거래량 조건은 `-Infinity`를 배제한다. PostgreSQL NUMERIC에서 `NaN`은 일반 숫자보다 큰 값으로 정렬되고 `Infinity`는 최댓값이므로 `< 'Infinity'::numeric`을 추가해 기존에 허용되지 않던 값이 결과에 들어오지 않게 하면서 text 변환을 제거했다. [PostgreSQL NUMERIC 공식 문서](https://www.postgresql.org/docs/16/datatype-numeric.html).

동일한 로컬 API/DB의 기준·후보 gzip 응답을 각 시장 6회 수집했다. 모든 12개 응답은 gunzip 후 원본 JSON 바이트가 기준과 일치했다. KR 2,352 ticker/8,966,992 raw bytes/1,506,865 gzip bytes, US 5,012 ticker/19,359,853 raw bytes/3,491,027 gzip bytes다. 응답 행마다 ticker, marketCap, daily 필드, `returnedCount`와 candle 개수 일치, 최대20봉을 검사했다. 대상 품질 predicate와 공개 KR/US route 테스트 15개가 통과했다. 이 반복 비교에서 candidate 전체 응답 시간 샘플을 보존하지 못해 개선률은 보고하지 않는다. 이전 기준 warmed median은 KR310ms, US720ms였다. 따라서 성능 이득은 미확정이다.

운영 배포 PostgreSQL major 버전과 로컬 `DATABASE_URL`은 확인할 수 없었다. 실제 SQL 연산은 NUMERIC 리터럴 비교이며 배포 후 양쪽 공개 API 호출이 호환 여부를 확인한다. 운영 중 예외 또는 데이터 계약 실패가 발생하면 조건 변경을 복구한다. 다음 단계는 전체 배포 검증 뒤 운영 API를 시장별 반복 호출해 HTTP/gzip/JSON/20봉 계약과 시간을 측정하는 것이다.

### 공개 일봉 numeric 필터 배포 및 운영 확인

커밋 `ccce3836`의 OCI `Deploy OCI` 실행 `45851910904`는 GitHub run 화면에서 `completed successfully`로 확인했다. 로컬 `npm run deploy:verify`는 283개 테스트 파일 통과/1개 skip, 1,651 passed/3 skipped, typecheck, 문서/API/security/cron 감사, production build, standalone HTTP 및 Chrome desktop/mobile smoke를 통과했다. 운영 health GET은 HTTP200이다.

배포 후 동일 공개 host에서 KR 전체 gzip 다운로드를 3회, US를 2회 성공적으로 완료했다. 모두 HTTP200, `application/gzip`, `Content-Encoding` 없음, `no-store`, gunzip/JSON 파싱, ticker/marketCap/daily, `returnedCount` 일치와 최대20봉을 확인했다. KR은 2,337 ticker, raw 8,907,188B, gzip 1,524,873/1,524,637/1,524,956B, 시간 21.57/22.79/6.15초(median21.57초). US는 5,011 ticker, raw 18,964,448B, gzip 3,542,699/3,542,606B, 시간 57.51/59.99초(median58.75초). 연속 US 추가 요청 중 세 건은 HTTP502로 완료되지 않았고, 20초 간격 후 재시도는 성공했다. 오류 호출은 성능 표본에 넣지 않았다.

운영 표본은 작고 API/네트워크 부하가 통제되지 않아 numeric 문자열 변환 제거의 운영 속도 효과는 입증되지 않았다. 502는 성공 측정과 별도 가용성 신호로 남긴다. SQL은 NUMERIC 상한 비교로 유지하고, 후속 운영 반복에서는 간격을 둬 502 발생률과 완료시간을 함께 본다. 테스트는 다섯 숫자 열 각각의 Infinity 상한을 검사하도록 보강했다. 보고서 변경 커밋 전 전체 `deploy:verify`를 다시 수행한다.

### 2026-11-27 — 공개 일봉 batch SQL 준비 문장 재사용

`lib/public-daily-export.ts`에서 반복 batch 쿼리를 `node-postgres`의 이름 있는 query config로 실행하도록 변경했다. 동일한 SQL은 연결별로 준비 문장을 재사용할 수 있다. 근거: [node-postgres 공식 query 문서](https://node-postgres.com/features/queries). 시장별 고정 이름은 `public-daily-export-kr-batch-v1` 및 `public-daily-export-us-batch-v1`이다. API 데이터와 압축 설정은 변경하지 않았다.

동일 로컬 DB/API에서 기존 기준선 8회와 후보 8회를 순차 측정하고 첫 cold 호출을 제외했다. KR 중앙값은 331ms에서 326ms로 1.5% 짧아졌고, US는 740ms에서 662ms로 10.5% 짧아졌다. 각 시장 후보 8개 gzip 응답의 해제 JSON은 기준 파일과 전부 바이트 단위로 동일했다. 후보 gzip 크기는 KR 1,506,865B, US 3,491,027B였으며 각 2,352/5,012 ticker, ticker/marketCap/daily 구조와 일봉 최대20개를 확인했다. 목표 테스트 15개가 통과했다. HTTP 전체 응답 반복 결과는 로컬 환경 한정이며 운영 회귀 여부는 배포 후 별도 측정한다.

`npm run deploy:verify`는 성공했다(283개 테스트 파일 통과/1 skip, 1,651 passed/3 skipped, typecheck, build, runtime/browser smoke 및 문서/API/security/cron 감사). commit `d51023e8`의 OCI run `45864690217`도 성공했고 운영 health GET은 HTTP200이었다.

배포 후 운영 GET을 시장별 3회씩 순차 측정했다. KR 응답은 21.653/11.657/3.154초(median11.657초), US는 40.101/45.557/40.711초(median40.711초)였다. 모든 호출 HTTP200, `application/gzip`, `Content-Encoding` 없음, `no-store`; gunzip/JSON 및 ticker/marketCap/daily, returnedCount, 최대20봉, gzip XFL0 검증을 통과했다. KR 2,337 ticker/raw8,907,188B/gzip1,524,637–1,525,028B, US 5,011 ticker/raw18,964,448B/gzip3,542,337–3,542,761B였다. 이전 운영 표본 중앙값(KR21.57초, US58.75초)보다 낮았지만 부하와 시간대를 통제하지 않았으므로 코드 변경만의 인과효과로 단정하지 않는다.

변경 파일: `lib/public-daily-export.ts`, `app/api/public/daily-export/kr/route.test.ts`, `DEVELOPMENT_LOG.md`, 본 보고서. 코드는 commit `d51023e8` 및 OCI run `45864690217`로 배포 완료했다. 이번 운영 측정 결과를 반영한 문서는 다음 문서 기록 커밋/배포에서 전체 검증을 거친다.

### 2026-11-27 — gzip stream write 묶음 크기 조정 후보

Node stream의 `write()` callback은 chunk가 처리된 뒤 호출된다. 기존 구현은 ticker JSON을 50개씩 묶어 매번 callback을 기다렸다. Node 공식 [Writable stream 문서](https://nodejs.org/api/stream.html#writablewritechunk-encoding-callback)에 설명된 chunk 처리 동작을 근거로, write 묶음을 DB query batch와 동일한 500개로 맞춰 callback과 join 횟수를 줄였다. API payload, gzip level, DB 동시성은 그대로다. 회귀 보호는 route 테스트의 `streams an earlier completed batch while a later concurrent batch is still pending` 사례가 각 완료 batch의 streaming을 검사한다.

같은 로컬 DB와 dev API로 기준 50개 / 후보 500개를 반복 교차 측정했다. 한 측정 블록의 첫 cold 호출을 제외한 HTTP median은 KR 343→300ms(12.5% 단축), US 730→719ms(1.5% 단축)이었다. 다른 블록에서는 US 기준 696ms, 후보 698ms로 사실상 동률이었고 KR 기준 317ms, 후보 291ms(8.2% 단축)였다. 내부 performance timing에서는 stream duration median이 KR 297.5→251.5ms(15.5% 단축), US 545→518.5ms(4.9% 단축)이었다. 다른 블록에선 US HTTP median이 791→679ms였으나 반복 블록 간 편차가 있어 그 개선률을 일반화하지 않는다. gzip bytes는 KR1,506,865B/US3,491,027B로 그대로였고, 기준 및 후보 각 6개 응답의 gunzip 원문은 완전히 일치했다. 계약은 로컬 KR2,352/US5,012 ticker, 최대20봉을 만족했다.

동일 DB batch 기준 예상 stream write 횟수는 KR 약48→5회, US 약101→11회다. 임시 joined string의 대표 최대 크기는 KR1,656,605B, US1,711,333B로, 요청당 약1.7MB의 추가 peak 문자열 메모리가 예상된다. 1,000개 묶음은 US median 745ms로 500개 후보보다 느렸고, 500개 DB batch를 넘어가면 앞선 batch의 stream 전달을 늦출 수 있어 채택하지 않았다. US gzip level1은 median 688→715ms, gzip 3,491,027→3,581,992B로 느리고 커져 기각했다. concurrency11, SQL `string_agg`, 200개 묶음은 반복 성능 이득이 500개보다 작거나 일관되지 않아 제외했다.

판정은 500개 묶음을 유지하는 것이다. KR 응답과 stream phase가 반복해서 짧아졌고 US stream phase도 짧아졌으며, payload와 gzip bytes는 동일했다. 추가 peak memory가 남은 위험이다.

`npm run deploy:verify` 전체 성공(283 test files pass/1 skip, 1,651 passed/3 skipped, typecheck, build, runtime/browser smoke, 문서/API/security/cron 감사) 뒤 commit `17f63513`, OCI run `45870683076`을 배포했다. 운영 health는 HTTP200이었다. 배포 후 공개 API를 시장별 3회 순차 호출했고 모두 HTTP200, `application/gzip`, Content-Encoding 없음, no-store, XFL0, gunzip/JSON/필드/returnedCount/max20 검증을 통과했으며 502는 없었다.

| 시장 | 운영 응답 시간 | median | gzip bytes | raw bytes | ticker 수 |
|---|---|---:|---:|---:|---:|
| KR | 13.466 / 16.289 / 5.487초 | 13.466초 | 1,524,637–1,524,957 | 8,907,188 | 2,337 |
| US | 52.013 / 40.076 / 38.445초 | 40.076초 | 3,542,655–3,543,009 | 18,964,448 | 5,011 |

직전 운영 실측 median(KR11.657초, US40.711초)과 비교해 KR은 느렸고 US는 약간 짧았다. API/network/DB 부하가 통제되지 않았으므로 이 후보의 운영 end-to-end 속도 효과는 입증하지 않는다. gzip 해제 payload 계약은 동일했고 실패/502도 발생하지 않았다. 다음에는 장시간 누적 요청의 process RSS와 동시 요청을 관찰해 요청당 약1.7MB의 추가 임시 문자열이 운영 메모리에 미치는 영향을 확인한다.
### 2026-11-27 — KR 일봉 turnover 유효성 변환 제거, 티커 선조회 후보 기각
- 목적/범위: 운영 KR gzip 일봉 API 처리 시간을 줄이기 위해 봉별 `trading_value::text` 변환/정규식 대신 기존 숫자 finite bounds를 적용했다. V180 스키마에서 KR `trading_value`는 `DOUBLE PRECISION`; US는 V92 기준 `NUMERIC`이므로 US validation SQL은 유지한다. ticker, 시총, daily JSON, gzip level과 batch 설정은 바꾸지 않았다.
- 후보 기각 근거: batch별 universe/fundamental 조인과 자격 predicate를 제거하고 request 시작 시 티커 metadata를 한 번 읽어 보내는 후보도 비교했다. baseline→candidate warmed full API 중앙값 Block A KR368→367ms, US650→722ms(+11.1%); Block B KR346.5→319ms, US735→750.5ms(+2.1%). Gunzip 원문은 같고 gzip size 불변이었으나 US가 두 블록 모두 느려져 해당 metadata 이동 후보를 기각하고 기준 SQL로 복구했다.
- 수치 조건 후보 측정: 동일 scripts/dev-server.mjs/local DB에서 기준 warmed 호출 11회와 KR 후보 12회 비교. 기준 KR 중앙값354ms, KR finite-bound 후보315.5ms(약10.9% 단축). US는 기준 validation을 그대로 둔 최종 후보 code에서 warmed 중앙값689ms, 기준693ms로 사실상 동일. KR/US 양쪽 gzip 크기는 각각1,506,865B/3,491,027B이고 대표 기준/후보 gunzip JSON 원문은 바이트 단위로 동일했다(8,966,992B/19,359,853B). payload 티커·시총·daily 구조 및 max20/returnedCount 계약을 확인했고 관련 테스트15개 통과.
- 원인/회귀 감지/위험: KR 매 캔들마다 발생하던 text formatting과 regex CPU를 제거했다. NUMERIC/DOUBLE PRECISION의 Infinity/NaN 순서는 PostgreSQL 공식 numeric/type docs에 맞춰 finite bounds를 쓴다. 테스트는 KR에서 두 numeric bounds와 text regex 부재, US에서는 기존 regex 유지, 컬럼 부재 fallback 유지 여부를 확인한다. 운영에서 HTTP 오류·gzip/JSON 차이·계약 위반이 생기면 즉시 이전 KR regex 경로로 복구한다. 로컬 효과는 반복 신호이며 운영 효과와 속도 개선률은 배포 후 반복 호출로 검증한다.
- 변경 파일: `lib/public-daily-export.ts`, `app/api/public/daily-export/kr/route.test.ts`, 운영 성능 보고서, 본 로그. 커밋 전 전체 `npm run deploy:verify`를 완료한다.

### KR turnover predicate 배포 후 운영 실측

커밋 `cc522c6a`의 OCI Deploy OCI run `45858764226`은 전체 Verify deployment, standalone 패키징, release 업로드, Activate release까지 성공했다. 활성화 뒤 운영 공개 API를 시장별 순차 3회 요청했다. 여섯 응답 모두 HTTP200/application-gzip, Content-Encoding 없음, no-store, gzip 해제/JSON 파싱 및 각 항목 ticker·marketCap·daily, returnedCount 일치, 최대20봉을 통과했다. XFL은 전부0이었다.

| 시장 | 전체 다운로드 시간 | 중앙값 | 티커 / raw bytes | gzip bytes | 유효/실패 |
|---|---|---:|---:|---:|---:|
| KR | 24.40 / 9.24 / 13.18초 | 13.18초 | 2,337 / 8,907,188B | 1,524,637 / 1,524,637 / 1,525,427B | 3/3 |
| US | 35.07 / 54.66 / 63.93초 | 54.66초 | 5,011 / 18,964,448B | 3,542,403 / 3,543,019 / 3,542,756B | 3/3 |

직전 운영 표본(KR 21.57초 중앙값, US 58.75초 중앙값)과 비교하면 관측 중앙값이 각각 약38.9%, 7.0% 짧다. 직전 표본은 KR 3회·US 2회였고 이번 역시 운영 부하와 경로 상태를 제어하지 않았으므로 인과 성능 개선률은 확정하지 않는다. 크기와 raw payload는 유지되었고 502는 이번 6회에서 재현되지 않았다. 로컬 KR warmed 중앙값은 354ms→315.5ms로 약10.9% 줄었다. 변경은 KR의 double precision turnover validation 하나에 한정하고 US regex는 보존한다. 더 많은 운영 반복과 서버 단계 timing을 모아 효과 및 502 재발 여부를 추적한다.

## 2026-11-27 — gzip level9 운영 배포 및 실측

커밋 `09120e9b`의 OCI Deploy OCI run [45879443438](https://github.com/pjtss/StockMan/actions/runs/45879443438)은 Verify deployment, standalone 패키징, 업로드, Activate release를 모두 성공했다. 운영 API를 배포 후 시장별 5회 순차 호출했다. 모든 10개 응답은 HTTP200, `application/gzip`, gzip magic 및 XFL=2를 확인했고, gzip 해제·JSON 파싱 후 top-level 배열의 모든 항목에서 `ticker.code`, `marketCap.value`, `daily.candles` 및 `daily.metadata.returnedCount` 일치를 검사했다. 최대 봉 수는 20이었다. 응답에는 `Content-Encoding`이 없었다.

| 시장 | 전체 다운로드 시간 | 중앙값 | 첫 바이트 중앙값 | gzip bytes | raw bytes | 티커 수 |
|---|---|---:|---:|---:|---:|---:|
| KR | 5.391 / 8.003 / 7.407 / 14.165 / 9.618초 | 8.003초 | 0.434초 | 1,243,447–1,244,017 | 8,907,188 | 2,337 |
| US | 42.658 / 67.703 / 42.947 / 33.761 / 47.168초 | 42.947초 | 0.683초 | 2,844,043–2,845,848 | 18,964,448 | 5,011 |

이전 level3/2 운영 기준은 KR 9.929초, US 28.148초 단일 측정이었다. 새 KR 5회 중앙값은 그 단일 기준보다 19.4% 짧고 US는 52.5% 길다. 표본 수와 운영 경로/부하가 달라 level9가 응답 완료시간을 개선했다고 결론 내릴 수 없다. 반면 gzip bytes는 기존 약 1,524,637B/3,542,002B에서 이번 약 1,244KB/2,844KB로 약 18.4%/19.7% 줄었다. 운영 다운로드 시간은 API 첫 바이트 이후 본문 수신이 지배하며 편차가 크다. 로컬 API 전체 시간은 level9에서 더 느렸으므로 CPU 비용이 낮은 속도를 요구하는 환경에서 위험으로 남는다.

판정: 운영 GET과 데이터 계약은 정상이고 wire payload는 약 18–20% 줄었으나, 속도 효과는 KR/US 일관성이 없고 원인 효과를 입증하지 못했다. 사용자의 속도 최우선 요구에 따라 운영 실측을 계속 추적하며, 반복 측정에서도 처리시간이 악화되는 시장은 더 낮은 gzip level 또는 전송 경로 개선 후보를 다음 배포에서 비교한다. 자동 회귀 감지는 응답 계약 테스트와 배포 후 시장별 반복 GET으로 유지한다. 이번 실측은 클라이언트의 실제 네트워크 경로를 사용했지만 서버/클라이언트 부하를 통제하지 못했다.

## 2026-11-27 — gzip 출력 청크 16→64KB 후보

Node.js v22 공식 zlib 문서에서 `createGzip`의 `chunkSize` 기본값은16KB이며 압축 스트림의 출력 slab 크기를 설정한다. 같은 운영 gzip 본문을 입력해 level3/9와 16/64/128KB를 조합, 시장별 5회 실행했다. level9에서 중앙 처리시간은 KR 341.99→337.24ms, US 578.16→571.89ms(16→64KB)였고 output event 중앙 개수는 KR110→53, US247→117이었다. 압축 크기는 동일했다. 128KB는 KR에서 더 빨랐지만 US level3 처리시간이 112.06→131.71ms로 악화되어 공통값에서 제외했다.

`createGzip({ level: 9, chunkSize: 64 * 1024 })` 후보를 실제 Next API 경로로 6회/시장 검증했다. 첫 compile/cold 호출을 제외한 전체 HTTP 완료시간 중앙값은 KR614ms, US1,008ms였다. 직전 16KB level9 로컬 기준 중앙값 KR629ms, US1,202ms 대비 각각 약2.4%,16.1% 짧았다. gzip 크기는 KR1,201,818B/US2,828,164B로 그대로였고 raw payload KR8,966,992B/US19,359,853B, ticker2,352/5,012, 각 필수 ticker·marketCap·daily 필드, `returnedCount`, 최대20봉 계약도 확인했다. 로컬 DB/API라 운영 속도에 일반화할 수 없고 개선폭은 특히 KR에서 작다. 64KB 출력 slab은 연결별 메모리를 기본보다48KB 늘리므로 높은 동시 요청의 메모리 영향은 운영 관찰 대상이다.

선택: 64KB 설정은 현재 level9 압축률과 gzip 파일 바이트를 유지하면서 로컬 API 속도를 양쪽에서 개선해 배포 후보로 채택한다. 전체 검증 및 OCI 배포 후 운영 GET을 시장별 반복 측정한다. 운영 실측에서 개선이 재현되지 않거나 회귀하면 16KB로 복구한다. 공식 근거: [Node.js v22 zlib Options](https://nodejs.org/download/release/latest-v22.x/docs/api/zlib.html#class-options).

### gzip 64KB 청크 OCI 배포 후 실측

커밋 `b327ab57`의 [OCI run 45884140595](https://github.com/pjtss/StockMan/actions/runs/45884140595)은 성공했고 운영 활성화가 완료됐다. 배포 후 KR·US 공개 API를 각각 5회 순차 호출했다. 10개 모두 HTTP200, `application/gzip`, Content-Encoding 없음, gzip XFL=2, gunzip/JSON 및 ticker·marketCap·daily 필드 존재, returnedCount 일치와 최대20봉을 통과했다.

| 시장 | 전체 완료 시간 | 중앙값 | 첫 바이트 중앙값 | gzip bytes 범위 | raw bytes | 티커 |
|---|---|---:|---:|---:|---:|---:|
| KR | 11.365 / 6.805 / 3.908 / 4.162 / 4.367초 | 4.367초 | 0.209초 | 1,243,447–1,244,017 | 8,907,188 | 2,337 |
| US | 51.713 / 45.181 / 44.797 / 40.143 / 42.547초 | 44.797초 | 0.400초 | 2,844,472–2,845,348 | 18,964,448 | 5,011 |

바로 이전 level9 기본 16KB chunk의 운영 5회 중앙값은 KR8.003초, US42.947초였다. 이번 표본은 KR45.4% 짧고 US4.3% 길었다. Gzip 크기는 사실상 동일하고, 변경 전후 운영 네트워크·서버 부하가 통제되지 않았으므로 KR 개선을 인과 효과로 확정하거나 US 결과로 회귀를 판정할 수 없다. 로컬 실제 API에서는 기본16KB 대비 64KB 전체 응답 median이 KR629→614ms, US1,202→1,008ms였고 gzip bytes는 같았다. 따라서 64KB를 유지하고 더 많은 배포 표본으로 양 시장 결과를 추적한다. US에서 4.08초 첫-byte outlier가 하나 있어 해당 회차의 51.713초 전체시간은 다른 네 표본과 구분해 해석한다. 운영 DB/stream 내부 timing 접근은 현재 불가능하다.

## 2026-11-27 — level9 gzip `Z_FILTERED` 전략 후보

Node.js v22 `createGzip`는 `strategy` 옵션을 지원하고 [zlib 공식 설명](https://www.zlib.net/manual.html#Advanced)은 `Z_FILTERED`가 기본 전략보다 Huffman 코딩 비중을 높이고 문자열 매칭을 줄이도록 조정한다고 정의한다. JSON export payload에 적용해도 gzip 형식과 원본 JSON 바이트는 유지됐다.

운영에서 받은 payload 원문을 대상으로 level9/chunk64KB를 유지하고 strategy만 바꿔 각 시장 7회 압축했다. 기본→`Z_FILTERED`의 CPU 중앙값은 KR342.74→330.16ms, US596.55→546.68ms였고 gzip 크기는 KR1,243,440→1,219,332B(-1.94%), US2,843,591→2,818,702B(-0.88%)였다. `HUFFMAN_ONLY`와 `RLE`는 압축이 약 5.37MB/11.57MB로 커져 제외했고 `FIXED`는 US 3.68MB로 기본보다 불리했다.

같은 로컬 API 서버/DB에서 default와 candidate를 각 6회 실행하고 첫 compile 요청을 제외했다. 기본→candidate 전체 HTTP median KR628.678→622.125ms(-1.0%), US1,022.514→988.358ms(-3.3%)였다. gzip bytes KR1,201,818→1,178,244B(-1.96%), US2,828,164→2,797,603B(-1.08%), raw bytes는 8,966,992/19,359,853B 그대로였다. 양 시장의 gzip 해제 JSON SHA-256이 baseline과 candidate에서 각각 동일했고, ticker·marketCap·daily 필드/returnedCount/max20 계약을 통과했다. 이 local signal은 작으며 운영 부하를 통제한 인과 측정은 아니다.

후보 구현은 `createGzip({ level: 9, chunkSize: 64 * 1024, strategy: Z_FILTERED })`다. 대상 route tests 13/13 통과. 전체 deploy verification 및 OCI 배포 후 동일한 공개 운영 GET을 시장별 반복 측정한다. 운영에서 이득이 재현되지 않거나 회귀하면 기본 strategy로 되돌린다. 공식 근거는 [Node.js v22 zlib options](https://nodejs.org/download/release/latest-v22.x/docs/api/zlib.html#class-options) 및 [zlib manual strategy](https://www.zlib.net/manual.html#Advanced)다.

### `Z_FILTERED` OCI 운영 결과

커밋 `28f245e0`의 [OCI run 45889015154](https://github.com/pjtss/StockMan/actions/runs/45889015154)는 성공했고 운영 활성화가 확인됐다. KR/US 공개 GET을 각각 5회 순차 호출했다. 모든 10개 응답은 HTTP200, `application/gzip`, Content-Encoding 없음, XFL=2였고 gzip 해제 및 전체 JSON의 ticker·marketCap·daily 필드 존재, `returnedCount` 일치, 최대20봉을 통과했다.

| 시장 | 전체 응답시간 | 중앙값 | first-byte 중앙값 | gzip 크기 중앙값 | raw bytes | 티커 |
|---|---|---:|---:|---:|---:|---:|
| KR | 14.950 / 10.408 / 17.750 / 13.904 / 10.114초 | 13.904초 | 0.273초 | 1,219,342B | 8,907,188 | 2,337 |
| US | 46.502 / 52.735 / 48.566 / 47.499 / 48.347초 | 48.347초 | 0.814초 | 2,820,137B | 18,964,448 | 5,011 |

기본 strategy/chunk64KB 직전 5회 운영 median은 KR4.367초/US42.947초였다. 이번 completion median은 더 길었지만 운영부하를 통제하지 않았다. 계산상 first-byte 이후 유효 다운로드 속도는 KR 약299→89KB/s, US 약67→59KB/s로 바뀌어 작은 payload 차이만으로 completion 차이를 설명할 수 없다. `Z_FILTERED`는 로컬 전체 API warmed median을 KR1.0%, US3.3% 낮추고 wire bytes를 줄였으므로 현 구현을 유지하되 운영 속도 이득은 미확정으로 기록한다.

다음 후보 측정: 실제 운영 raw payload로 level8+`Z_FILTERED`는 level9+`Z_FILTERED`보다 compressor CPU median이 KR315.44ms 대352.32ms(10.5% 단축), US546.99ms 대542.09ms(사실상 동률)였고 gzip 크기는 양쪽 약50B 증가했다. 이득이 API 전체에 나타나는지 확인하지 않았고 XFL metadata가 2→0으로 바뀌므로, 자동 계약 테스트 업데이트를 포함한 실제 endpoint 비교 후에만 선택한다.

## 2026-11-27 — gzip level8 + Z_FILTERED 속도 후보 기각

운영 배포본(level9 + `Z_FILTERED` + 64KB chunk)을 기준으로 gzip level만 8로 임시 변경해 로컬 `scripts/dev-server.mjs`/DB의 실제 KR·US 전체 API를 비교했다. 첫 요청과 route recompilation이 일부 샘플에 포함되어 단순 6회 median(KR 539.5ms/US1,006.7ms)은 참고치로만 보고, 같은 서버에서 level9/8을 번갈아 시장별 8회씩 실행한 paired 결과를 판정에 사용했다.

| 시장 | level9 median | level8 median | gzip bytes(level9/8) | raw JSON bytes | 원문 일치 |
|---|---:|---:|---:|---:|---|
| KR | 751.0ms | 776.4ms | 1,178,244 / 1,178,244 | 8,966,992 | SHA-256 동일 |
| US | 1,199.8ms | 1,190.7ms | 2,797,603 / 2,797,603 | 19,359,853 | SHA-256 동일 |

8쌍마다 응답 HTTP200, gzip 해제·JSON parse, 필수 필드·returnedCount·최대20봉을 확인했다. level8은 KR에서 3.4% 느렸고 US의 0.8% 개선은 작은 노이즈 범위라 두 시장 공통 속도 개선으로 판정하지 않는다. gzip 크기도 같아 전송 이득이 없다. RFC1952 XFL은 level9에서2, level8에서0이므로 gzip 형식/압축해제는 유지되지만 기존 XFL2 테스트 단언은 level8 후보에 호환되지 않는다.

판정은 level8 기각, 배포 없음이다. 기능 파일은 배포 HEAD 상태로 되돌렸고 `git diff --check`를 통과했다. 이 로컬 DB 측정은 OCI 운영 속도의 증거가 아니므로 기존 운영 기준(level9 + filtered + chunk64KB)을 유지한다. 더 큰 개선 기회는 API 로그의 DB query·stream timing을 분석해 실제 병목을 식별하는 것이며, 요청당 gzip 코드를 바꾸기 전에 동일 계약으로 대조 검증한다.
## 2026-11-27 — 미국 batch 500→1,000 후보 로컬 실측 및 운영 확인 대기

현재 운영 코드의 batch500은 5,012개 미국 ticker를 11개 query로 분리해 동시성10의 2 wave로 실행한다. 국내 ticker 2,352개는 기존 500 batch로 한 wave다. 미국만 1,000으로 설정하면 6개 query가 한 wave 안에서 끝나며, gzip level9·Z_FILTERED·64KB chunk와 공개 payload 계약은 유지된다.

`npm run dev`가 `.env.local`을 주입하는 같은 로컬 DB에서 전체 GET을 반복했다. Baseline은 KR/US 5회, 후보 KR500/US1000은 각6회이며 첫 compile 호출은 client median에서 제외했다.

| 시장 | 설정 전 median | KR500/US1000 후보 median | gzip bytes | raw JSON bytes | 티커 |
|---|---:|---:|---:|---:|---:|
| KR | 586.0ms | 577.4ms | 1,178,244 | 8,966,992 | 2,352 |
| US | 1,016.6ms | 989.5ms | 2,797,603 | 19,359,853 | 5,012 |

KR 변경은 없으며 1.5% 시간 차이는 노이즈 범위다. US 후보는 2.7% 단축 신호다. 앱 내부 로그 기준 US batch query wall 중앙값은 약379→312ms, query 수 11→6, wave 2→1, totalElapsed 중앙값 약927→876.5ms였다. raw JSON 및 gzip 크기는 그대로다. 모든 비교 응답 HTTP200이었고 gzip 해제, JSON parse, ticker/marketCap/daily 필드, returnedCount, 최대20봉이 확인됐다. 독립적인 이전 1,000 batch 측정에서는 US 5회 median이 949ms였으나 공정한 paired production 비교가 아니므로 방향 참고만 한다.

US 동시 query 수는 10 이하로 유지되며 이 workload에서 6개 chunk가 한 wave다. 큰 요청 parameter가 각 query의 per-query CPU/메모리를 높일 수 있으므로 운영 DB 영향은 아직 확인이 필요하다. 전체 `deploy:verify`를 통과시킨 후 OCI에 후보를 배포하고, 운영 KR/US를 각각 5회 이상 다시 다운로드해 상태 코드·계약·gzip bytes·전체시간·first byte를 기록한다. 운영 US 속도 개선이 재현되지 않거나 DB 부담/응답 지연이 증가하면 batch500으로 되돌려 재검증·재배포한다.

`app/api/public/daily-export/kr/route.test.ts`는 KR500/US1000의 입력 경계를, 미국 5,501 ticker에서 6개 query만 동시에 실행되는 점을 회귀 게이트로 검증한다 (대상 15 tests 통과). 구현과 보고서 변경 파일: `lib/public-daily-export.ts`, 해당 route test, 본 보고서, `DEVELOPMENT_LOG.md`.
### 미국 batch1,000 OCI 운영 배포 후 실측

코드 commit `43145d2e`의 [OCI Deploy run 45895497067](https://github.com/pjtss/StockMan/actions/runs/45895497067)은 Verify deployment, standalone 패키징, release upload 및 Activate release까지 성공했다. 공개 KR/US endpoint를 활성화 뒤 각각 5회 순차 다운로드했다. 전체 10회가 HTTP200, `application/gzip`, `Content-Encoding` 없음, `no-store`, gzip XFL2, gunzip 및 JSON parse를 통과했고 각 항목의 ticker·marketCap·daily, `returnedCount`, 최대20봉 계약을 확인했다.

| 시장 | 전체 완료 시간 | 중앙값 | first-body-byte median | gzip median | raw bytes | ticker |
|---|---|---:|---:|---:|---:|---:|
| KR | 22.651 / 7.363 / 4.229 / 4.193 / 7.739초 | 7.363초 | 0.201초 | 1,219,867B | 8,907,188 | 2,337 |
| US | 49.507 / 53.533 / 57.860 / 42.701 / 47.198초 | 49.507초 | 0.377초 | 2,819,277B | 18,964,448 | 5,011 |

직전 level9+`Z_FILTERED`+64KB 운영 표본 중앙값(KR13.904초/US48.347초, first body byte KR0.273초/US0.814초) 대비 US full download는 약2.4% 길었고 first body byte는 약53.7% 짧았다. 압축 bytes와 raw bytes는 같은 수준이다. 서로 다른 시점의 비통제 서버/네트워크 표본이므로 두 시간 차이를 batch 설정의 인과 효과로 보지 않는다. API 완료시간은 first byte 뒤 수신 시간이 대부분을 차지한다.

판정: 미국 1,000 batch는 DB query를 11개 두 wave에서 6개 한 wave로 줄이고 로컬 내부 DB wall timing 개선을 보였지만, 운영 full-download 이득은 아직 확인되지 않았다. 공개 JSON/gzip 계약 회귀와 오류는 없다. 현 설정을 유지하며 다음 반복 표본에서 US 전체시간과 first byte를 함께 추적한다. 개선 신호가 재현되지 않거나 운영 지연이 반복 상승하면 미국 batch500 복구 변경을 다시 전체 검증·배포한다. KR batch500은 변경하지 않았다.

## 2026-11-27 — 배치 조회의 중복 종목 마스터 조인 제거 후보

배치 조회마다 종목 마스터를 다시 조인하고 보통주/ETF/DR 자격조건을 재평가하는 작업을 제거했다. 첫 universe 조회가 적격 종목의 `market`, `code`, `name`을 이미 확정하므로 이를 각 candle batch의 JSON 입력으로 전달한다. 배치 쿼리는 그 스냅샷과 candle/fundamental 테이블만 조회한다. 국내/미국 자격조건은 첫 쿼리에 그대로 남아 fail-closed 분류 기준을 바꾸지 않으며, 응답 스키마와 gzip(level9 + `Z_FILTERED`, 64KB), batch 크기, 최대20봉은 변경하지 않았다.

동일한 로컬 API/DB에서 워밍된 요청을 비교했다. 기준 버전은 시장별 6회, 후보는 시장별 5회였고 모든 응답을 gunzip/JSON parse 및 ticker·marketCap·daily·최대20봉 계약으로 검증했다.

| 시장 | 기준 전체 GET 시간 | 후보 전체 GET 시간 | 기준/후보 중앙값 | gzip bytes | ticker |
|---|---|---|---:|---:|---:|
| KR | 588 / 591 / 622 / 634 / 649 / 661ms | 568 / 583 / 591 / 640 / 768ms | 634 / 591ms (-6.8%) | 1,178,244 | 2,352 |
| US | 1,069 / 1,100 / 1,111 / 1,162 / 1,183 / 1,248ms | 949 / 983 / 1,101 / 1,109 / 1,158ms | 1,162 / 1,101ms (-5.2%) | 2,797,603 | 5,012 |

측정 중 로컬 DB와 개발 서버 부하를 통제할 수 없고 표본 수도 작아 이 차이는 개선 신호로만 본다. 응답 gzip 크기는 변하지 않았으며 후보 실응답 2회(KR/US)는 HTTP200, 정상 gunzip 및 모든 항목의 ticker/marketCap/daily, 최대20봉을 확인했다. 후보 변경 후 실제 DB 쿼리에서 `u` alias 누락으로 첫 검증 GET이 HTTP500을 반환했다. `r.market`으로 참조를 수정한 뒤 두 시장 실응답과 대상 15개 테스트를 재검증했다. 배포 전에 전체 deploy verification을 수행하고 운영 API를 재측정한다. 운영에서 지연 증가나 잘못된 종목/이름이 발견되면 이 변경을 되돌리고 전체 검증 후 재배포한다.

`app/api/public/daily-export/kr/route.test.ts`는 적격 universe 조회에서 이름을 선택하고 해당 이름을 batch 입력으로 전달하며 batch 쿼리가 universe 테이블에 다시 조인하지 않는 계약을 검사한다. 변경 파일은 `lib/public-daily-export.ts`, 해당 테스트, 본 성능 보고서 및 `DEVELOPMENT_LOG.md`다.


### 중복 universe 조인 제거 배포 후 운영 확인

코드 commit `539361a1`의 [OCI Deploy run 45900026319](https://github.com/pjtss/StockMan/actions/runs/45900026319)는 원격 Verify deployment, standalone 패키징, release 업로드와 Activate release까지 성공했다. 활성화 후 운영 KR/US GET을 각각 5회 순차 호출했다. 10개 응답 모두 HTTP200, `application/gzip`, Content-Encoding 없음, no-store였고 gunzip, JSON parsing, ticker·marketCap·daily, returnedCount 일치, 최대20봉을 통과했다.

| 시장 | 전체 완료 시간 | 중앙값 | first-body-byte 중앙값 | gzip bytes 중앙값 | raw bytes | ticker |
|---|---|---:|---:|---:|---:|---:|
| KR | 18.849 / 12.501 / 6.807 / 4.705 / 3.845초 | 6.807초 | 0.405초 | 1,219,867B | 8,907,188 | 2,337 |
| US | 59.633 / 62.587 / 50.535 / 59.972 / 35.145초 | 59.633초 | 0.377초 | 2,819,256B | 18,964,448 | 5,011 |

직전 운영 표본(동일 batch 설정, 변경 전 코드)은 KR 중앙값7.363초/first byte0.201초, US49.507초/first byte0.377초였다. 이번 완료시간은 KR 약7.6% 짧고 US 약20.5% 길다. raw/gzip 크기는 거의 같고 US first byte 중앙값도 같다. 따라서 US 차이는 전송 구간의 흔들림과 구분되지 않으며, 운영에서 반복 join 제거에 따른 종단간 속도 이득은 확인되지 않았다. 로컬 같은 API/DB A/B는 KR634→591ms, US1,162→1,101ms의 개선 신호였으나 표본이 작고 운영에서 재현되지 않아 인과 효과로 주장하지 않는다. payload 계약 오류는 없었다.

판정: 변경은 활성 상태로 유지하되 운영 속도 효과는 미확정이다. 이후 각 운영 측정에서 TTFB와 전체 다운로드를 분리해서 계속 추적한다. DB 단계 timing이나 여러 배포에 걸친 일관된 개선이 없으면 이 변경을 되돌리는 A/B 배포를 검토한다. 이번 결과의 최종 로그는 `DEVELOPMENT_LOG.md`에 기록했다.


## 2026-11-27 — request key 입력 및 batch 정렬 후보 기각

실제 API/DB의 반복 병목을 줄일 수 있는 두 후보를 jsonb_to_recordset 기반 현재 배포본과 비교했다. 모두 KR2,352/US5,012 ticker의 전체 gzip API 응답을 받아 gunzip·JSON parse·ticker/marketCap/daily 필드·최대20봉을 확인했다. 첫 warm-up 요청은 중앙값에서 제외했고 시장별로 각7개 값을 기록했다.

### JSONB request set을 PostgreSQL 배열 unnest로 대체 — 기각

각 batch에서 JSON.stringify한 object 배열을 보내는 대신 market/code/name 배열 세 개를 파라미터로 전달했다. 대상 route test 15/15가 통과했고 gzip 크기는 기준과 동일(KR1,178,244B/US2,797,603B)이었다. 그러나 실제 local API 중앙값은 KR629→644ms(+2.4%), US1,103→1,533ms(+39.0%)로 느려졌다. SQL parameter 처리나 계획 비용 가운데 원인이 무엇인지는 분리 계측하지 않아 추정하지 않는다. 이 후보는 폐기했고 파일을 배포 HEAD로 복구했으며 운영 배포하지 않았다.

### 문자열 market/code 정렬을 WITH ORDINALITY 순서로 대체 — 기각

이미 정렬된 universe 입력의 batch별 순서를 ordinal로 전달해 텍스트 키 정렬을 줄이는 후보였다. 첫 실제 DB 요청은 WITH ORDINALITY에 column-definition-list를 직접 결합해 SQL 42601, 다음 시도는 CTE에서 ordinal을 전달하지 않아 42703으로 실패했다. ROWS FROM(...) WITH ORDINALITY와 CTE column을 바로잡은 뒤 KR/US API GET이 HTTP200 및 전체 payload 계약 검증을 통과했고 route test 15/15도 통과했다. 오류는 후보 SQL을 실제 DB에 실행하면서 발견·수정했으며 잘못된 시도는 성능 표본에서 제외했다.

| 시장 | 기존 market/code 정렬 7회 | ordinal 후보 7회 | 중앙값 변화 | gzip bytes |
|---|---|---|---:|---:|
| KR | 621 / 692 / 671 / 644 / 618 / 617 / 719ms | 671 / 728 / 624 / 842 / 681 / 843 / 739ms | 644→728ms (+13.0%) | 1,178,244, 불변 |
| US | 1,185 / 1,190 / 1,159 / 1,415 / 1,184 / 1,104 / 1,202ms | 1,334 / 1,155 / 1,223 / 1,230 / 1,267 / 1,195 / 1,173ms | 1,185→1,223ms (+3.2%) | 2,797,603, 불변 |

두 후보 모두 로컬 실제 API에서 이득이 없거나 명확한 회귀를 보여 배포하지 않았다. 현재 코드와 회귀 테스트는 배포된 market/code 정렬 및 JSONB 입력으로 복구했다. 이후 SQL 변경은 mock route test 외에 실제 DB API GET을 먼저 실행해 쿼리 문법·alias·필드 누락을 잡고, 전체 응답 중앙값이 양 시장에서 나아지는 경우에만 운영 후보로 삼는다. 이 실험 결과와 미배포 상태를 DEVELOPMENT_LOG.md에 기록했다.


## 2026-11-27 — gzip windowBits 15→14 속도 후보

Node.js v24.14.0 local API/DB에서 gzip level9, Z_FILTERED, output chunk64KB를 유지하고 deflate windowBits만 기본15에서14로 바꿨다. 공식 [Node.js v24 zlib 문서](https://nodejs.org/download/release/v24.20.0/docs/api/zlib.html#memory-usage-tuning)는 압축 메모리의 windowBits 항이 2의 거듭제곱으로 변하며 작은 window가 일반적으로 압축률을 떨어뜨릴 수 있다고 설명한다. 운영 workflow의 production runtime은 Node22이므로 동일 효과는 OCI 배포 후 검증 전까지 미확정이다.

같은 DB/Next.js API에서 순서를 바꾼 두 비교 block을 실행했다. 각 block/market/version 10회 중 첫 warm-up을 제외해 9개 전체 응답을 측정했다. 모두 HTTP200, gzip XFL2, gunzip/JSON, ticker·marketCap·daily 및 최대20봉을 통과했다. 기준과 후보의 decompress된 raw JSON은 시장별 SHA-256이 같았다.

| 비교 순서 | 시장 | 기준 windowBits15 median | 후보 windowBits14 median | 변화 | gzip bytes 기준→후보 |
|---|---|---:|---:|---:|---:|
| 기준→후보 | KR | 638ms | 450ms | -29.5% | 1,178,244→1,171,044 (-0.61%) |
| 기준→후보 | US | 1,127ms | 910ms | -19.3% | 2,797,603→2,807,759 (+0.36%) |
| 후보→기준 | KR | 609ms | 448ms | -26.4% | 1,178,244→1,171,044 (-0.61%) |
| 후보→기준 | US | 1,081ms | 926ms | -14.3% | 2,797,603→2,807,759 (+0.36%) |

candidate full API median이 양쪽 순서에서 줄고 DB query wall은 비슷했으며 gzip payload 크기 변화는 KR 감소/US +0.36%였다. local signal은 일관되나 개발 서버와 production Node 버전/하드웨어가 다르다. windowBits14를 OCI 운영 후보로 배포하고 동일 public GET을 시장별 최소5회 실행해 전체완료시간·first byte·gzip bytes·gzip 해제 계약을 확인한다. 운영에서 속도 이득이 사라지거나 US 전송 지연이 늘면 기본15로 원복하고 재검증·재배포한다. 현재 candidate 변경은 lib/public-daily-export.ts 한 파일이며 아직 커밋·배포하지 않았다.


### windowBits14 OCI 운영 배포 후 확인

코드 commit 8c220dcd의 [OCI Deploy run 45905604148](https://github.com/pjtss/StockMan/actions/runs/45905604148)은 원격 verify, standalone 패키징, release 업로드와 활성화까지 성공했다. Node22 운영 runtime에서 활성화 후 KR/US 공개 API를 각각 5회 순차 호출했다. 10회 모두 HTTP200, application/gzip, Content-Encoding 없음, no-store, XFL2이며 전체 gzip 해제와 JSON 필드·returnedCount·max20 검사를 통과했다. 원본 bytes와 ticker 수는 기존과 동일했다.

| 시장 | 전체 완료 시간 | 중앙값 | first-body-byte 중앙값 | gzip bytes 중앙값 | raw bytes | ticker |
|---|---|---:|---:|---:|---:|---:|
| KR | 22.570 / 18.050 / 6.085 / 3.847 / 3.559초 | 6.085초 | 0.242초 | 1,212,074B | 8,907,188 | 2,337 |
| US | 49.896 / 45.863 / 57.260 / 43.422 / 52.223초 | 49.896초 | 0.385초 | 2,816,126B | 18,964,448 | 5,011 |

직전 windowBits15 운영 표본 median(KR6.807초/US59.633초, first byte0.405/0.377초, gzip1,219,867/2,819,256B)과 단순 비교하면 완료시간은 KR10.6%, US16.3% 짧았고 gzip bytes는 KR0.64%, US0.11% 감소했다. US first-byte 중앙값은 사실상 동일했다. 각 표본 5회, 운영부하·전송률 비통제이므로 개선율은 관측치이지 통제된 인과 추정은 아니다. 그래도 양 시장 로컬 A/B와 운영 median이 같은 방향이고 계약 회귀가 없어 windowBits14를 유지한다. 향후 운영 표본에서 미국의 반복 지연 또는 payload 팽창이 관측되면 windowBits15 복원 A/B를 실행한다.


## 2026-11-27 — 공개 일봉 compact tuple 응답 속도 후보

### 운영 청크 계측 및 쿼리 배치 후보 기각

운영 US endpoint를 Node fetch로 1회 읽어 body 청크 시각을 기록했다. HTTP200, gzip 2,816,058B, 첫 body byte 7.319초, 완료 48.912초, 730 reader chunks였다. 첫 4,090B 이후 38.984초 동안 새 청크가 없었고 나머지가 도착했다. 이전 운영 5회 중앙값 및 다른 클라이언트 측정과 통제 비교가 아닌 한 건의 관측이라 서버 DB 대기라고 확정하지 않는다. 다만 단순 압축 CPU보다 중간 응답 정체가 1차 조사 대상임을 보여준다. OCI 로그에 접근할 수 없어 해당 요청의 서버 batchQueryWall/max와 대조하지 못했다.

대량 JSONB request set을 하나의 6,000-ticker query로 합치는 후보를 실제 local DB/API 8회 측정했다. 운영 universe 5,012개를 한 query로 만들 때 전체 응답 median은 0.956초→1.406초(+47.1%)였고 warmed batch query wall median도 0.316→0.768초로 늘어 후보를 기각했다. US concurrency 10→3은 median 0.956→1.003초(+5.0%), 1,000→2,500 batch는 0.956→1.064초(+11.3%)로 각각 느렸다. concurrency 10, batch1,000으로 배포 HEAD를 복원했다. gzip bytes는 모든 배치 후보에서 동일했다.

### self-describing tuple-v1 compact 형식 후보

동일 ticker·시가총액·metadata·봉 값을 보존하면서 봉 객체의 반복 key 문자열을 제거했다. 무인증 Next.js GET에서 `format=compact`를 선택하면 기존 top-level `ticker`, `marketCap`, `daily`를 유지한다. `daily.candles`는 `[date, open, high, low, close, volume, tradingValue, fetchedAt]` 배열이며 `daily.candleFields`가 순서를, `daily.candleEncoding="tuple-v1"`이 형식을 나타낸다. 미지정 또는 `format=full`은 기존 object 배열을 유지한다. gzip level9/windowBits14/Z_FILTERED/chunk64KB, no-store, 보통주 필터 및 최대20봉은 같다. 구현은 Next.js 공식 [Route Handler request/response API](https://nextjs.org/docs/15/app/getting-started/route-handlers-and-middleware)의 `GET(request: Request)` query 접근을 따른다.

실제 local DB/API에서 full/compact를 교차 8쌍 실행했다. 각 compact tuple을 객체로 복원한 뒤 같은 쌍의 full 응답 ticker, marketCap, daily metadata와 모든 봉을 깊은 동등성 검사했다. 모든 응답은 HTTP200, gzip 해제/JSON, ticker·시장가치, returnedCount 및 최대20봉을 통과했다.

| 시장 | ticker | 전체 완료 median full→compact | 압축 해제 JSON bytes full→compact | gzip bytes full→compact |
|---|---:|---:|---:|---:|
| KR | 2,352 | 0.450→0.340초 (-24.4%) | 8,966,992→5,181,748 (-42.2%) | 1,171,044→1,023,102 (-12.6%) |
| US | 5,012 | 0.831→0.659초 (-20.7%) | 19,359,853→11,351,119 (-41.4%) | 2,807,759→2,429,301 (-13.5%) |

US paired 측정에서는 JSON/gzip 처리 뒤 JSON parse median도 133.1→59.9ms로 감소했다. KR 첫 full 호출은 개발 서버/DB cold 영향이 있어 중앙값에서는 견고한 절사 처리를 하지 않았고 paired 중앙값은 유지했다. 기존 소비자를 깨지 않도록 `format=full` 기본값과 현 API JSON 객체 계약을 유지하고, 빠른 LLM 다운로드가 명시적으로 `?format=compact`를 사용하도록 문서와 OpenAPI에 추가했다.

### compact tuple OCI 배포 후 운영 검증

코드 commit `993b96e2`의 [OCI Deploy run 45911987498](https://github.com/pjtss/StockMan/actions/runs/45911987498)은 전체 Verify deployment, standalone 패키징, release 업로드 및 Activate release까지 성공했다. 활성화 후 운영 API full/compact를 시장별 5쌍 순차 호출했다. 20개 응답 모두 HTTP200, `application/gzip`, Content-Encoding 없음, `no-store`, XFL2, gunzip/JSON과 max20/returnedCount를 통과했다. paired 10개 모두 compact tuple을 full object candle로 복원했을 때 ticker, marketCap, daily metadata 및 전체 봉이 깊은 동등성이었다.

| 시장 | 전체 다운로드 시간 full 5회 | full median | compact 5회 | compact median | first-byte median full→compact | gzip median full→compact |
|---|---|---:|---|---:|---:|---:|
| KR (2,337 ticker) | 17.720 / 3.828 / 5.479 / 4.641 / 10.674초 | 5.479초 | 5.921 / 4.796 / 2.870 / 2.776 / 13.974초 | 4.796초 (-12.5%) | 0.202→0.194초 | 1,212,533→1,060,716B (-12.5%) |
| US (5,011 ticker) | 108.928 / 49.090 / 46.776 / 35.341 / 47.451초 | 47.451초 | 54.825 / 39.279 / 54.702 / 43.812 / 47.652초 | 47.652초 (+0.4%) | 0.634→0.377초 | 2,816,112→2,450,128B (-13.0%) |

raw JSON median은 KR 8,907,188→5,142,281B (-42.3%), US 18,964,448→11,041,367B (-41.8%)였다. US gzip/JSON parse median은 149.4→106.3ms (-28.9%)였다. compact 응답은 양 시장 모두 bytes와 first-byte median을 줄였고 KR full download median은 관측상 12.5% 짧았다. US download median은 사실상 같고 compact가 0.4% 길었다. 5쌍, 부하·전송 조건 비통제, 첫 full 108.9초 outlier가 있어 전체 완료시간 개선을 확정할 수 없다. 따라서 compact는 크기/초기응답/파싱 비용 절감 선택지로 유지하되, US 종단간 속도 개선 주장은 하지 않는다. API 기본값은 기존 호환성을 위해 full로 둔다. 다음 표본은 운영 first-to-last byte 공백과 `batchQueryWallMs`를 서버 로그에서 함께 확인할 방법이 확보되면 추가 측정한다.

### 2026-11-27 compact 응답 기본값 전환

속도를 최우선으로 두라는 사용자 지시에 따라 기본 `format`을 `full`에서 `compact`로 전환한다. 기존 운영 paired 측정에서 compact는 KR gzip median 1,212,533→1,060,716B(-12.5%), US 2,816,112→2,450,128B(-13.0%)였고 raw JSON도 각각 42.3%, 41.8% 줄었다. US 전체 다운로드 시간은 해당 5쌍 표본에서 개선되지 않았으므로 종단간 속도 향상을 단정하지 않는다. 대신 매 호출에서 내려보내는 바이트와 소비자 JSON 파싱 비용을 줄이는 것을 기본 경로에 적용한다. 전송량이 실제 병목인 경우 완료시간도 감소할 것으로 예상하지만 운영 배포 후 재검증 대상이다.

최상위 `ticker`, `marketCap`, `daily`, metadata, 데이터 값, 보통주 필터, gzip 단일 응답, 20봉 제한은 그대로다. 기본 봉 형식만 `tuple-v1`로 바뀐다. 기존 객체형 소비자는 `?format=full`을 명시해 유지할 수 있으며, 묵시적으로 full을 사용하던 기존 소비자는 URL을 수정해야 한다. 이 계약 변경은 성능 우선 지시를 반영한 명시적 호환성 비용이다. 운영 검증은 두 시장의 기본 URL이 compact tuple metadata와 gzip 형식으로 내려오는지, `?format=full`이 이전 객체형으로 남아 있는지를 각각 확인한다. 값 또는 형식 회귀가 확인되면 배포를 중단하고 기본값을 full로 복구한다.

코드 기본값과 GET query resolver, 자동화 API 회귀검사, API reference, OpenAPI를 함께 갱신했다. 변경 파일: `lib/public-daily-export.ts`, `app/api/public/daily-export/kr/route.test.ts`, `scripts/api-surface.mjs`, `public/api-reference.md`, 생성된 `public/openapi.json`, 본 보고서, `DEVELOPMENT_LOG.md`. targeted route test 17/17 통과. 이 기록 작성 시점에는 전체 배포 검증과 운영 배포 전이며, 결과를 아래에 이어 적는다.

### compact 기본값 배포 및 운영 검증

코드 commit `b07a050e`의 [OCI Deploy run 45916444721](https://github.com/pjtss/StockMan/actions/runs/45916444721)은 Verify deployment, standalone 패키징, release 업로드 및 활성화까지 성공했다. 운영에서 KR/US 기본 URL과 `?format=full`을 각 1회씩 순차 호출했다. 네 응답 모두 HTTP200, `application/gzip`, Content-Encoding 없음, no-store, gzip XFL2였고 전체 gzip 해제/JSON parse, 필수 ticker·marketCap·daily, candle 개수와 `returnedCount`, 최대20봉 검사를 통과했다. 기본 URL은 두 시장 모두 `tuple-v1`·candleFields를 반환했고 full query는 기존 객체형 봉을 반환했다.

| 시장 | 형식 | ticker | first body byte | 전체 완료 | gzip bytes | raw JSON bytes |
|---|---|---:|---:|---:|---:|---:|
| KR | compact 기본 | 2,337 | 0.281초 | 12.258초 | 1,060,716 | 5,142,281 |
| KR | full 명시 | 2,337 | 0.171초 | 15.332초 | 1,213,001 | 8,907,188 |
| US | compact 기본 | 5,011 | 1.852초 | 43.541초 | 2,450,155 | 11,041,367 |
| US | full 명시 | 5,011 | 0.397초 | 48.996초 | 2,815,676 | 18,964,448 |

이 순차 단일쌍에서 compact 완료 시간은 KR 20.0%, US 11.1% 짧았고 gzip은 KR 12.6%, US 13.0% 작았다. 다만 시장·형식별 1회이고 요청 부하/경로가 통제되지 않아 완료시간 차이를 인과 효과로 보지 않는다. 특히 첫 byte는 compact에서 더 늦었으며 이번 표본은 이에 대한 개선을 보이지 않는다. 다수 paired 운영 측정의 byte 절감과 실제 기본·호환 형식 검증은 확인했다. 이후 같은 클라이언트에서 compact 기본 GET의 반복 전체 완료시간과 first-byte를 쌓고, 기준 median으로부터 지속 회귀하면 full 기본값 복구를 재검토한다.

### 2026-11-27 production first-payload gap and first-batch experiment

The canonical production host `stockman.r-e.kr` was read from the hostname-only value of local `PUBLIC_BASE_URL`; an earlier guessed host returned 404 and was not used as evidence. Several production KR/US GETs returned HTTP200 `application/gzip`. Fully decoded responses contained 2,337 KR and 5,011 US tickers. Every item had ticker/marketCap/daily, used `tuple-v1` with eight fields, and had at most20 candles. 86 US tickers have no stored daily candles, which is a valid empty array.

Additional US downloads completed in 47.061s, 35.203s and 29.888s. The first body chunk arrived in 0.297–0.424s, but largest reader chunk gaps were 31.204s, 43.984s and 27.579s. In the detailed capture, only 17 gzip bytes/one chunk had arrived before the 27.579s gap. KR controls completed in 9.928s and 7.804s with maximum chunk gaps 8.575s and 5.272s. This is a repeated long wait before useful US payload, not a stable total-time estimate.

The deployed generator sends/flushed `[` and starts all batch queries in a wave, then awaits results in input order to preserve market/code ordering. Production universe has six 1,000-ticker batches, so the 17-byte gap aligns with waiting for the first ordered query result while the other queries run concurrently. This is a plausible first-query wait, not a confirmed database cause: OCI server logs are not accessible from the current machine (only SSH known-host files, no SSH-agent socket), and no public diagnostic API was added.

To reduce that first ordered result wait without changing response order, an isolated A/B candidate uses a 500-ticker first US batch followed by 1,000-ticker batches; KR remains 500. The same local API/DB was run in baseline → candidate → baseline order, six GETs per market/window with the first compile/warm request excluded from each median. Responses were fully gunzipped and JSON parsed; ticker count, ticker/marketCap/daily, tuple-8 shape and max20 passed in every request. Gzip sizes were unchanged: KR 1,023,102B (2,352 tickers), US 2,429,301B (5,012 tickers).

| Market | baseline window 1 payload/total median | candidate window 1 payload/total median | candidate window 2 payload/total median | baseline window 2 payload/total median |
|---|---:|---:|---:|---:|
| KR | 204 / 356ms | — | 177 / 330ms | 191 / 350ms |
| US | 416 / 718ms | 340 / 722ms | 340 / 689ms | 439 / 796ms |

Candidate first-payload time was lower in both US comparisons (340ms vs 416/439ms), while total completion was mixed (722/689ms vs baseline 718/796ms). KR was not intentionally changed; its candidate window2 was 177/330ms vs baseline windows191/350 and204/356ms, showing background/cache variance. For the actual 5,012-ticker local US universe, both baseline and candidate used six queries in one wave; the candidate shifts 500 tickers from the first query to the final query and does not increase query count. A synthetic 5,501-ticker test uses seven simultaneous queries, still under the concurrency limit10. The local evidence supports earlier first useful payload, but does not yet prove a repeatable full-download improvement or production benefit.

Decision at local stage: proceed to a controlled production trial after the full deployment verification passes; compare first useful payload and full completion in production. Existing API remains gzip-only, no-store, max20, stable item ordering and identical payload bytes. This was an experiment, not yet an accepted performance improvement.

#### Production result and rollback

Candidate commit `fff8072f` was deployed by successful [OCI run 45923977190](https://github.com/pjtss/StockMan/actions/runs/45923977190). Three sequential full, decoded and schema-validated responses per market were recorded:

| Market | First gzip byte | First JSON item | Full download | Longest body chunk gap | Gzip bytes |
|---|---:|---:|---:|---:|---:|
| KR | 1.002 / 0.103 / 0.422s | 14.148 / 4.924 / 8.932s | 18.877 / 6.665 / 10.965s | 13.144 / 4.820 / 8.510s | 1,061,170–1,061,233 |
| US candidate | 0.714 / 0.262 / 0.271s | 36.082 / 18.951 / 17.949s | 63.953 / 54.741 / 41.061s | 35.367 / 30.517 / 19.223s | 2,450,085–2,450,695 |

All six responses returned HTTP200 `application/gzip`, no `Content-Encoding`, and no-store. Full gunzip/JSON/schema checks passed: KR 2,337 tickers/5,142,281 raw bytes, US 5,011/11,041,367 raw bytes; all had ticker, marketCap, daily, tuple-v1 eight-field candles, `returnedCount` consistency, and max20. The 86 US empty-candle arrays remain valid.

Before deployment, five baseline US full-download observations were 31.586, 31.944, 47.061, 35.203 and 29.888s (median31.944s). Candidate median was54.741s (+71.4%). First useful payload arrived at17.949–36.082s; one baseline detailed sample showed it after about28.003s, so earlier first-item delivery was not consistently established either. The candidate is rejected: reducing only the first query batch improved local first-payload latency, but production total download time regressed materially and varied widely. KR, which the candidate did not change, also ranged 6.665–18.877s, confirming production load/DB/network variance.

The current worktree restores US batches to 1,000 and retains KR at500. It will be fully verified and redeployed as rollback. Do not ship another first-batch size based on local results alone. The unresolved issue is slow first-query/query-stream production behavior; safe next progress requires authorized server query timing or a production A/B that can compare full downloads. No internal diagnostic was exposed publicly.

#### Rollback deployment verification

Rollback commit `28add0cb` was activated successfully by [OCI run 45925679280](https://github.com/pjtss/StockMan/actions/runs/45925679280). Three post-rollback full downloads per market all returned HTTP200 gzip and passed the same gunzip/tuple/schema/max20 checks:

| Market | First gzip byte | First JSON item | Full download | Longest body chunk gap | Gzip bytes |
|---|---:|---:|---:|---:|---:|
| KR baseline restored | 0.276 / 0.140 / 0.196s | 8.331 / 8.728 / 5.693s | 9.555 / 10.028 / 7.319s | 8.053 / 8.587 / 5.497s | 1,060,716 / 1,060,716 / 1,060,716 |
| US batch1,000 restored | 0.203 / 0.401 / 0.269s | 49.582 / 48.715 / 41.815s | 51.655 / 50.501 / 43.822s | 49.316 / 48.313 / 41.545s | 2,450,124 / 2,449,623 / 2,449,623 |

At each US gap only17 gzip bytes had arrived. Restored US full median50.501s was 7.8% shorter than the candidate median54.741s, but still 58.1% longer than the pre-candidate five-sample baseline median31.944s. The first-item median after rollback was48.715s versus candidate18.951s, so the smaller first batch did deliver earlier data in the trial, but did not improve full-file completion. KR timing also varied while its code was unchanged. This points to material production load/DB/network variation and prevents a causal claim for either change; the batch1,000 baseline is restored because candidate overall download time did not improve.

The rollback and all six post-rollback API responses were verified. No speed code change remains deployed from the first-batch experiment. Continue to treat first query wait as a hypothesis and collect request-correlated production phase timings before another batch/concurrency adjustment.

## 2026-11-27 — 반복 운영 측정 및 gzip heartbeat 후보 기각

### 현재 운영 API 기준선

공식 운영 호스트의 기본 compact gzip GET을 KR/US 각 5회 순차 호출했다. 모든 응답은 HTTP200, `application/gzip`, Content-Encoding 없음, no-store였고 전체 body를 끝까지 읽었다. 이 갱신 측정은 gzip 해제 및 응답 schema 검사 없이 body 전송 timing만 기록했으므로, 직전 배포별 표본에서 수행한 계약 검증을 대체하지 않는다.

| 시장 | 전체 완료 시간 | 중앙값 | 첫 body byte 중앙값 | 최장 청크 공백 중앙값 | gzip bytes |
|---|---|---:|---:|---:|---:|
| KR | 19.073 / 5.976 / 5.311 / 2.735 / 2.092초 | 5.311초 | 0.173초 | 4.386초 | 1,060,716–1,061,170 |
| US | 44.957 / 32.100 / 39.935 / 30.993 / 47.490초 | 39.935초 | 0.381초 | 37.691초 | 2,449,623–2,450,128 |

미국 5회 모두 28.774–45.498초 청크 공백이 나타났다. 전체 전송은 첫 byte 후 큰 공백을 포함하고 완료까지 31–47초가 걸렸다. 11월27일 직전 rollback 표본 3회의 전체 중앙값 50.501초와 비교하면 이번 중앙값은 더 짧지만, 시장 load·DB 상태·네트워크 경로를 통제하지 않아 개선 원인을 코드에 귀속할 수 없다. 첫 gzip byte만 보면 서버가 빠르게 응답을 시작하지만 첫 useful JSON item 전후의 긴 정체는 남아 있다.

### gzip heartbeat 5초→500ms 후보 — 기각

heartbeat는 DB에서 item이 오지 않는 구간에도 compressor `flush()`를 부른다. 첫 17-byte gzip prefix 이후 주문된 첫 DB batch가 준비될 때까지 기다리는 가설적 gap을 줄일 수 있는지 확인하기 위해, 다른 코드는 그대로 두고 주기만 5,000ms에서 500ms로 임시 변경해 표준 개발 서버와 localhost PostgreSQL에서 full gzip 응답을 비교했다. 기준과 후보를 각 시장 5회씩 실행했으며 첫 compile/cold 요청은 median에서 제외했다.

| 시장 | 기준 warmed `totalElapsedMs` median | 후보 median | 기준 `streamDurationMs` median | 후보 median | gzip bytes 기준→후보 |
|---|---:|---:|---:|---:|---:|
| KR | 301.5ms | 288.5ms (-4.3%) | 295.5ms | 283ms (-4.2%) | 1,023,102→1,023,102 |
| US | 633.5ms | 621ms (-2.0%) | 512ms | 520ms (+1.6%) | 2,429,301→2,429,814–2,429,842 (+0.02%) |

모든 응답은 HTTP200, 정상 gunzip/JSON, KR 2,352·US 5,012 ticker, ticker/marketCap/daily 필드와 최대20봉 검증을 통과했다. US 전체시간은 약2% 짧아졌지만 stream은 1.6% 느려지고 gzip은 513–541B 커졌다. KR 차이도 약4%이고 client 관측 median은 KR 361→356ms, US 739→751ms로 같은 방향의 종단간 이득을 보이지 않았다. 표본과 효과 크기로는 noise를 배제할 수 없어 후보를 기각했다.

임시 heartbeat를 원래 5초로 복구했고, heartbeat 조정 자체는 최종 코드에 남지 않았다. 개발 서버를 중지하고 임시 worktree `.env.local` 복사본을 삭제했다. 타입스크립트 자동 생성 파일도 기존 상태로 복구했다. 이 결과는 timer flush가 준비되지 않은 DB row를 만들어낼 수 없다는 점과 일치한다. 긴 US 공백을 실제로 줄이려면 ordered batch 대기 자체를 개선해야 하나, 앞선 500행 첫 query 후보는 운영 전체시간을 악화해 이미 롤백됐다. 운영 query/stream correlation을 얻기 전 추가 batch/concurrency 조정은 보류한다.

재발 감지: 다음 운영 측정도 첫 gzip byte, first useful item 가능 시점, 전체 마지막 byte, 최장 chunk gap 및 gzip bytes를 함께 기록한다. server-side DB/query 단계 timing을 확보할 수 있으면 같은 요청의 로그와 대조한다. 공개 diagnostic GET이나 내부 단계 정보를 응답 header/body에 추가하지 않는다.

### JSON 출력 묶음 500→50 후보 — 기각

generator의 `pending` JSON item 묶음을 500개에서 50개로 줄이면 첫 chunk를 더 일찍 내보낼 수 있는지 localhost DB/API에서 비교했다. 기존 gzip heartbeat 5초, level9/windowBits14/Z_FILTERED/chunk64KB, SQL/batch 설정은 그대로였다. 기준500→후보50→기준500 순서로 시장별 5회씩 실행해 cold 첫 요청은 median에서 제외했다. 전 응답을 끝까지 읽고 gunzip, JSON parse, ticker/marketCap/daily, 최대20봉, ticker 수를 검사했다.

| 시장 | 기준500 warmed 전체시간 median (양쪽 기준 블록 합산) | 후보50 median | 기준500 첫 JSON item median | 후보50 median | gzip bytes |
|---|---:|---:|---:|---:|---:|
| KR | 370ms | 384ms (+3.8%) | 193ms | 173ms (-10.4%) | 1,023,102, 동일 |
| US | 720ms | 950ms (+31.9%) | 404.5ms | 473ms (+16.9%) | 2,429,301, 동일 |

후보는 US first item/전체 완료를 모두 악화했고, KR first item은 빨랐지만 전체 완료가 늘었다. 기준과 후보의 DB 및 개발 서버 부하를 완벽히 통제하지 못했으나 US의 230ms(32%) 회귀는 후보를 수용하기에 부정적 신호다. 따라서 `pending.length === EXPORT_BATCH_SIZE` 기준을 유지하며 코드 diff가 없고 운영 배포하지 않았다. 이 실험은 출력 묶음만 줄여도 운영에서 보이는 30–40초의 첫 유효 item 대기를 해결한다는 근거가 없음을 보여준다. 앞서 50→250 묶음 실험도 US 전체시간이 6.7% 증가해 기각됐으므로 작은 묶음의 반복 조정은 다음 우선 후보가 아니다.

모든 후보 응답에서 raw/gzip bytes가 변하지 않아 데이터 계약 영향은 없었다. 임시 worktree `.env.local`, 개발 서버, Next 자동 생성 타입스크립트 변경을 정리했다. 출력 묶음 변경은 배포 기준 상태로 복구했으며 전체 배포 검증이나 배포는 수행하지 않았다. 다음 진행은 운영 요청별 `batchQueryWallMs`와 `streamDurationMs`를 함께 볼 수 있는 read-only OCI journal 접근 확보 후 query 대기와 row serialization 시간을 분리하는 것이다.
### gzip memLevel8→9 후보 — US 전용 운영 trial

Node.js v22 공식 [zlib memory tuning 문서](https://nodejs.org/download/release/v22.4.0/docs/api/zlib.html#memory-usage-tuning)는 deflate 메모리를 `(1 << (windowBits + 2)) + (1 << (memLevel + 9))` bytes로 계산하고, 기본 `memLevel=8`이며 더 큰 메모리는 write당 zlib 호출을 줄여 속도에 영향을 줄 수 있다고 설명한다. 현재 `windowBits=14`에서 memLevel8은 약192KiB, 9는 약320KiB이므로 compressor당 약128KiB가 늘어난다.

localhost PostgreSQL의 실제 Next.js API에서 memLevel8 기준 블록 → memLevel9 → memLevel8 기준 블록 순으로 각 시장 5회씩 전체 GET했다. 첫 route compile 요청은 제외하고 전 응답을 gunzip·JSON parse해 ticker/marketCap/daily·max20 계약을 검사했다. 기준 블록의 평균 median과 후보를 비교한다.

| 시장 | mem8 기준 block A/B median | mem9 candidate median | mem8→9 비교 | gzip bytes mem8→9 |
|---|---:|---:|---:|---:|
| KR client 전체 | 359.5 / 387ms | 335ms | 기준 medians 평균373.25→335ms (-10.2%) | 1,023,102→1,020,880B (-0.22%) |
| US client 전체 | 727.5 / 791.5ms | 734.5ms | 기준 medians 평균759.5→734.5ms (-3.3%) | 2,429,301→2,423,328B (-0.25%) |
| KR server stream | 293.5 / 315.5ms | 282ms | 기준 medians 평균304.5→282ms (-7.4%) | 동일 payload |
| US server stream | 552.5 / 598.5ms | 530.5ms | 기준 medians 평균575.5→530.5ms (-7.8%) | 동일 payload |

추가로 시장별 5개의 동시 GET을 실행했다. KR group wall은 mem8 2.126/2.084초, mem9 2.485초로 후보가 양쪽 기준보다 느렸다. US group wall은 mem8 4.646/4.998초, mem9 4.308초로 후보가 양쪽 기준보다 빨랐다. 동시 개별 요청 median도 KR 기준 중앙값의 평균1.845초→후보2.233초(+21%), US4.156초→3.696초(-11.1%)였다. 각 동시 응답 모두 HTTP200, gzip 해제·JSON/schema/max20 통과.

전 시장 동일 설정은 부적합하므로 US에만 memLevel9을 적용하고 KR은 명시적으로 8을 유지하는 후보를 만든다. 단일 US request의 이득은 약3%이며 gzip 감소는 약0.25%라 제한적이지만, server stream과 5동시 표본이 모두 US 개선 방향을 보였다. KR 동시 회귀는 설정 분리로 피한다. 남은 위험은 production Node22/하드웨어와 local Node24 차이, 통제되지 않은 DB timing, US 호출 동시성이 더 높을 때 compressor당 128KiB 추가 사용이다. US 전용 후보의 전체 deploy verification 후 운영 KR/US 각5회와 동시 요청 검증을 수행한다. 운영 US 완료시간이 유지 baseline보다 나아지지 않거나 오류/메모리/압축 크기 회귀가 확인되면 memLevel9을 제거하고 재검증·재배포한다.

#### US gzip memLevel9 운영 trial

후보 commit `d1eebb64`는 US gzip compressor의 `memLevel`만 8에서9로 올리고 KR은8을 유지한다. 로컬 `npm run deploy:verify` 통과 후 [OCI run 45931578641](https://github.com/pjtss/StockMan/actions/runs/45931578641)이 성공해 2026-11-27 운영에 반영됐다. 운영 GET은 `https://stockman.r-e.kr/api/public/daily-export/{kr,us}` 경로에서 수행했다.

| 시장 | 관측 전체 완료 시간 | gzip bytes | 해제 JSON bytes | 종목 | 일봉 범위 | 결과 |
|---|---:|---:|---:|---:|---:|---|
| KR | 45.861 / 5.957 / 6.790초 | 1,060,716 / 1,061,160 / 1,061,170 | 5,142,281 | 2,337 | 전부20 | HTTP200, gzip JSON 정상 |
| US | 51.692 / 44.866 / 55.472초 | 2,443,448 / 2,443,448 / 2,444,040 | 11,041,367 | 5,011 | 0–20 | HTTP200, gzip JSON 정상 |

응답은 `application/gzip`, `Content-Encoding` 없음, `no-store`였다. 모든 검증 응답은 gzip 해제와 JSON parse에 성공했고 각 row에 `ticker`, `marketCap`, `daily`가 존재했다. KR 모든 종목은 daily `returnedCount=20`; US는 캐시가 없어 0개인 종목부터 최대20개까지로 상한을 지켰다. 압축 크기와 raw payload는 이전 rollback 운영값과 대체로 동일하다. 세 표본의 운영시간 분산이 커서 memLevel9의 인과적 속도 개선을 입증하지 못했다. 운영 baseline KR 중앙값 약9.555초, US 약50.501초와 비교하면 이번 표본 중앙값 KR6.790초(-28.9%), US51.692초(+2.4%)로 시장 결과가 엇갈린다. 이 때문에 이번 배포는 후보를 운영에 올린 trial 완료이지 성능 개선 확정 판정이 아니다.

원인 분리를 위해 인증된 read-only daily-cache-status API에서 최근30분 `stockman.service` journal 20줄을 조회했다. 응답은 HTTP200이며 민감정보 redaction 표시는 true였으나, journalctl이 7초 제한에서 `JOURNAL_READ_TIMEOUT`을 반환해 API 내부 `batchQueryWallMs`와 stream 시간은 얻지 못했다. 운영 전체시간이 응답의 큰 gap 구간과 함께 흔들리고 있으나 현재는 DB/query와 전송/host 부하를 나눌 증거가 없다. 로그 조회를 넓혀 반복 호출하지 않는다.

전체 검증은 OCI workflow에서 통과했고, 로컬 테스트 1,667 passed/3 skipped, 285 files passed/1 skipped, typecheck/build/runtime/Chrome smoke 및 API/security/docs/cron audits가 통과했다. 추후 회귀 감지는 동일한 gzip 계약 검증과 함께 시장별 전체시간 중앙값, first-byte, longest chunk gap, 압축 bytes를 기록한다. 다음 개선은 server-side timing을 제한 시간 안에 얻거나, 양 시장 운영 baseline을 같은 시간대에 더 많이 확보한 뒤 인과관계를 확인해 진행한다. memLevel9은 이번 배포에서 활성 상태로 두되, 후속 운영 표본에서 US median이 baseline보다 지속해서 나빠지거나 메모리 압박이 확인되면 US도8로 복귀하고 재검증·재배포한다.

#### 후속 운영 로그 조회 수정

2026-11-27에 제한된 journal 조회를 다시 수행했다. `stockman.service`는 현재 boot/최근10분/3줄 범위, 10초 timeout에서도 `JOURNAL_READ_TIMEOUT`을 반환했다. `nginx-access`는 10분/3줄 및 60분/5줄 조회 모두 가능하다고 응답했지만 항목 수가 0이었다. 원인은 검색 식별자 불일치였다. OCI nginx는 syslog tag `stockman_nginx_access`를 사용하지만 `lib/server-journal.ts`는 `stockman-nginx-access`를 조회했다. 진단 API의 검색 식별자와 회귀 테스트를 nginx 설정의 underscore tag와 일치시켰다. 이 수정은 인증된 진단에서 실제 요청 로그를 찾기 위한 운영 가시성 수정이며 gzip 응답 경로/데이터에는 영향이 없다. 전체 배포 검증 및 OCI 배포 후 60분 범위의 소량 조회로 로그를 확인한다.

식별자 수정을 포함한 [OCI run 45935527109](https://github.com/pjtss/StockMan/actions/runs/45935527109)이 성공했으나, 60분/5줄 `nginx-access` 조회는 다시 `available=true`, `count=0`이었다. 이어 upstream에서 추가된 `logsOnly=true` 경로가 [OCI run 45936209405](https://github.com/pjtss/StockMan/actions/runs/45936209405)로 성공 배포됐다. 이 경로로는 일봉 cache diagnostics SQL을 실행하지 않고 journal만 조회한다. 그럼에도 nginx access 로그는 60분/5줄에서 0건, `stockman.service`는 60분/3줄·10초 제한에서 `JOURNAL_READ_TIMEOUT`이었다. 따라서 syslog identifier mismatch는 고쳤지만 운영 journal 수집은 여전히 지연 원인을 제공하지 못한다. 로그 전체를 조회하거나 반복 요청하지 않는다.

logsOnly 검증 후 실행한 US gzip 요청 1회는 HTTP200, 39.442초, 2,443,448 gzip bytes로 완료됐고, 직전 US 3회 관측은 44.866–55.472초였다. 첫 상세 stream 측정 시도는 peer socket close로 끝났으나, 단순 재시도는 성공했다. 이 관측치는 안정된 전후 A/B 표본이 아니며 이전 US baseline 중앙값50.501초보다 한 건이 빠르다는 이유만으로 memLevel9 효과로 판단하지 않는다. `nginx-access`가 0건이라 first JSON item/chunk-gap 운영 로그와 server `batchQueryWallMs`/`streamDurationMs`를 연결할 수 없었다. 향후 분석은 공개 gzip GET의 직접 측정에 의존하며, 진단 접근 경로를 별도로 확인한 뒤 수행한다.

upstream의 reverse journal reader가 포함된 [OCI run 45937811392](https://github.com/pjtss/StockMan/actions/runs/45937811392)도 성공했다. `logsOnly=true`로 최근60분·최대5줄에서 nginx-access는 available이지만0건이었고 stockman.service는 `JOURNAL_READ_TIMEOUT`이었다(진단 요청 총34.0초, credential redaction true). `--reverse` 최적화로도 host의 service journal 읽기 timeout은 해소되지 않았고 nginx access syslog 이벤트도 수집되지 않았다. 이를 확인하는 반복 요청은 중단하고, 현재 배포 환경에서 journal 기반 원인 분리는 제한사항으로 남긴다.

upstream의 journal timeout 10→25초 변경은 [OCI run 45939504456](https://github.com/pjtss/StockMan/actions/runs/45939504456)으로 성공 배포됐다. 배포 후 `logsOnly=true` nginx-access 단일 조회(최근60분·최대5줄)는 HTTP200 JSON으로 끝났지만 43.876초가 걸리고 로그는0건이었다. nginx-access와 stockman.service 두 단위 동시 조회는 JSON 응답 대신 HTML을 반환해 구조화된 로그 자료를 얻지 못했다. 큰 timeout이 진단 요청을 길게 만들었으나 access 로그 수집과 app timing 문제를 해결하지 못했다. 이 추가 진단 조회를 중단한다.

현재 US gzip 관측에는 39.442초 요청을 더해 네 표본 39.442/44.866/51.692/55.472초의 중앙값은48.279초다. rollback baseline의 보고된 중앙값50.501초보다 4.4% 낮지만, 같은 시간대 통제 A/B가 아니며 host/service journal이 없어 DB/network 부하를 분리하지 못했다. 속도 이득 확정으로 해석하지 않는다. 이 중앙값 계산은 gzip memLevel9이 후보 상태임을 유지할지 판단할 때 추가 생산 표본과 함께 비교한다.

## 2026-11-27 — 문서 배포 완료 후 운영 gzip API 확인

보고서 갱신 commit `4c6700bd93e53c1b38071f713709c33608ce8061`의 [OCI run 45941603704](https://github.com/pjtss/StockMan/actions/runs/45941603704)는 성공했다. `Verify deployment`, standalone package, upload, activation 단계가 모두 통과했고 새 릴리스가 운영에 활성화됐다.

배포 후 각 시장의 공개 compact gzip GET을 순차 호출하고 raw gzip bytes를 직접 해제해 JSON 필드와 일봉 상한을 확인했다.

| 시장 | HTTP / 시간 | gzip / 해제 크기 | 종목 / 최대 일봉 | 계약 검증 |
|---|---:|---:|---:|---|
| KR | 200 / 9.411초 | 1,060,716 / 5,142,281 bytes | 2,337 / 20 | 오류 레코드0 |
| US | 200 / 60.114초 | 2,443,942 / 11,041,367 bytes | 5,011 / 20 | 오류 레코드0 |

양쪽 모두 `application/gzip`이었고 전체 응답을 끝까지 읽고 gzip 해제 및 JSON parse를 완료했다. 모든 종목에 `ticker`, `marketCap`, `daily`가 있고 `daily.metadata.returnedCount`는20 이하였다. US는 이전 표본보다 늦은60.114초였으므로 memLevel9의 운영 속도 개선은 여전히 입증되지 않았다. 시장 부하와 DB/network 조건을 통제하지 못했고 server journal도 이용할 수 없어 이 단일 측정으로 회귀 원인을 특정할 수 없다. 다음 성능 작업은 gzip 매개변수만 추가 조정하기보다 주문된 DB batch 대기의 원인을 계측/개선하는 데 집중하고, 전체 운영 응답 계약 검증을 반복한다.

### 스트리밍 공백과 로컬 DB batch 조사

같은 운영 경로에서 body read 간격을 기록하며 추가 GET했다. US는 첫 body byte 1.053초, 전체46.377초, 최대 chunk 공백43.045초였고 gzip2,443,976B / 해제11,041,367B / 5,011 tickers였다. KR은 첫 body byte0.532초, 전체8.527초, 최대 공백6.590초, gzip1,060,716B / 해제5,142,281B / 2,337 tickers였다. 두 건 모두 HTTP200, gzip 해제·JSON parse·ticker/marketCap/daily·최대20봉 검사를 통과했다. 별도 US 관측60.114초도 함께 보면 운영 시간 분산은 여전히 크다.

US 본문에서 긴 공백이 생기기 전 압축 stream이 시작된 뒤 JSON item이 늦게 공급된 것으로 보이므로, DB batch 대기가 원인일 가능성이 있다는 수준의 진단 신호다. chunk 간격은 서버 query timing 자체가 아니므로 네트워크/런타임 원인을 배제하지 않는다. 인증 journal은 timeout/무로그였고, 내부 `batchQueryWallMs`를 같은 요청에 연결하지 못했다.

로컬 `localhost` PostgreSQL에서 현재 US eligible 정렬의 첫 1,000 ticker를 사용해 실제 daily candle lateral lookup 부분을 `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` read-only 트랜잭션에서 실행했다. warm 실행은 planning1.966ms, execution249.426ms, shared hit73,240/read10 blocks였다. 앞선 cold 실행은 유사한 1,000-key candle query에서1,366.559ms와 shared read27,665 blocks였다. PostgreSQL 문서에 따르면 `EXPLAIN ANALYZE`는 쿼리를 실제 실행하고 `BUFFERS`는 계획 노드가 접근한 buffer 수를 표시한다([공식 문서](https://www.postgresql.org/docs/current/using-explain.html)). 이 로컬 수치는 운영 요청의 batch latency를 증명하지 않는다.

US candle table 총 크기는 로컬에서5,894MB, 기존 lookup index422MB, 기존 screener covering index1,054MB였다. Index-only scan은 필요한 값을 모두 인덱스가 제공하고 visibility 조건도 맞아야 이점을 얻는다([PostgreSQL 공식 문서](https://www.postgresql.org/docs/current/indexes-index-only-scans.html)). 추가 대형 인덱스는 저장 공간과 갱신 비용이 크고, 현 데이터만으로 운영 지연을 해결한다는 근거가 부족해 생성하지 않았다. 이번 후속 조사는 보고서/작업 로그만 수정했으며 공개 API 코드·schema는 변경하지 않았다. 다음 구현 후보는 우선 운영과 연결된 DB batch phase timing을 확보하는 것이며, 이를 얻지 못하면 로컬 query 개선을 운영 성능으로 과장하지 않는다.

이후 full exporter SQL을 다시 같은 로컬 DB의 read-only transaction에서 실행했다. 첫1,000 eligible ticker batch의 시가총액 join, daily JSON aggregation/metadata, row JSON serialization까지 포함한 `EXPLAIN ANALYZE`는 planning11.526ms, execution412.188ms, shared hit97,625/read940 blocks였으며 `instrument_fundamental_screener_latest_idx`와 `us_instrument_universe_candles_lookup_idx`를 사용했다. 로컬 쿼리 구현이 즉시 설명하는 수준의 지연은 관측하지 못했다. 운영 US 43.045초 chunk 공백을 로컬 측정치에 귀속할 수 없고, 이 상태에서는 SQL/인덱스 변경을 적용하지 않는다. 다음 유효한 구현 전제는 운영 요청과 batch duration을 결합한 phase timing을 정상적인 서버 운영 경로에서 얻는 것이다.

### 운영 journal 시간 범위 필터 누락 수정

진단 실패 원인을 코드에서 찾았다. `readJournalUnit`는 `logMinutes`에 맞춰 `since` 값을 계산하고 반환 레코드를 이후 필터링했지만, `buildJournalArgs`가 `journalctl` 호출에 `--since`를 전달하지 않았다. 실제 명령은 부팅 이후 journal에서 최근 줄 수만큼 역방향으로 찾고 난 뒤 시간 범위를 검사했으므로, 조회 제한은 데이터 출력에만 적용되고 journal 검색에는 적용되지 않았다. systemd 공식 [`journalctl --since`](https://www.freedesktop.org/software/systemd/man/latest/journalctl)는 지정 시각 이후 journal 항목부터 출력하도록 지원한다.

`buildJournalArgs`에 `--since=<ISO timestamp>`를 추가하고, unit 및 nginx access 식별자 양쪽에서 정확한 인자가 만들어지는지 회귀 테스트를 보강했다. focused test는 7/7 통과했다. 이번 수정은 gzip exporter SQL/출력은 건드리지 않으며, 다음 단계에서 full deployment verification 후 운영에 배포해 인증 `logsOnly` 조회 시간 및 exporter의 `batchQueryWallMs`·`streamDurationMs` 로그 확보 여부를 확인한다. 속도 개선 판정은 배포 후 진단 응답과 연결된 로그가 실제로 반환된 경우에만 내린다.

초기 전체 검증 한 번은 `.env.local` 전체를 verify process에 전달해 optional Google translation key 관련 테스트 2개가 실패하여 중단했다. 재검증은 임시 env 파일을 worktree에 둬 runtime smoke만 읽게 하고 test runner 환경은 분리했다. `npm run deploy:verify`가 통과해 npm audit 취약점0, 285 test files passed/1 skipped, 1,668 tests passed/3 skipped, typecheck, 문서/API/security/KIS/cron gates, Next production build, standalone HTTP/Chrome desktop·390px mobile smoke를 확인했다. OCI workflow 배포와 운영 진단 조회 결과는 완료 후 이어서 기록한다.

`--since` 수정 commit `afc80d8a2616feed2a0bceec8e717976bfcf7021`의 [OCI run 45945045767](https://github.com/pjtss/StockMan/actions/runs/45945045767)은 성공했다. 배포 후 인증된 `logsOnly=true` stockman.service 조회는 HTTP200 JSON이었지만26.505초 뒤 `JOURNAL_READ_TIMEOUT`, returnedCount0이었다. 따라서 since를 실제 명령에 넘기는 수정은 요구된 시간 범위 정확성을 회복했으나, 현재 운영 journal 지연을 해결하지는 못했고 exporter timing도 아직 얻지 못했다.

다음 진단 접근은 systemd journal에 의존하지 않고 exporter가 완료 시 이미 계산하는 phase metrics를 `globalThis`의 versioned buffer에서 최대30건 보유하고, 기존 인증 `/api/debug/daily-cache-status?market=US&exportTimingsOnly=true` 응답에서 최근 시장별10건을 읽게 하는 것이다. `globalThis` 저장소는 Next route bundle이 모듈을 별도 로드해도 같은 Node server process 안에서 공유된다. request ID로 공개 API 클라이언트 완료 시간과 server batch/query timing을 대조할 수 있다. 이 진단 경로는 DB와 journal을 조회하지 않으며 public gzip 응답에는 request ID나 추가 필드를 노출하지 않는다. 시간 filter 수정만으로 속도 향상을 주장하지 않고, 이 timing buffer 기능은 focused test 및 전체 verification 후 별도 OCI 배포와 운영 재측정을 진행한다.

route-bundle 간 공유를 위해 ring을 versioned `globalThis` store로 고정한 마지막 코드 state도 focused route/ring/journal tests 3 files/15 tests 및 전체 `npm run deploy:verify`를 통과했다. 전체 suite는286 files passed/1 skipped, 1,670 tests passed/3 skipped; npm audit 취약점0, typecheck, docs/API/auth/KIS/cron gates, production build, standalone HTTP 및 Chrome desktop/390px mobile smoke가 모두 성공했다. OCI 배포 뒤 실제 US gzip 요청과 authenticated `exportTimingsOnly=true` 호출로 timing 접근성을 검증한다.

### 운영 exporter timing과 PostgreSQL 대기 유형 진단

운영 US gzip 전체 응답은 HTTP200으로 46.003초가 걸렸다. 첫 body byte는0.850초였고 최대 chunk 공백은43.357초였다. gzip 2,443,448B를 해제한 JSON은11,041,367B, 5,011 ticker이며 일봉은 최대20개·잘못된 레코드0건이었다. 이어 인증된 timing 조회는165ms에 완료됐고 동일 request ID의 서버 측 total은45,713ms였다. universe query612ms, batch query wall43,277ms, batch query duration 합214,470ms, 최대 단일 query43,275ms, 6 queries/1 wave, 첫 gzip byte615ms, stream45,100ms였다. 클라이언트와 서버 총 시간 차이는 약290ms다.

이 요청에서 긴 지연은 batch query wall 시간 및 body 공백과 일치한다. 합산 query duration은 동시 query들의 개별 wall duration 합계이며 CPU 실행시간이 아니다. 따라서 현재 증거는 DB query 대기 구간에 지연이 있음을 좁히지만 IO·lock·CPU·서버 자원 중 원인은 확정하지 못한다.

다음 원인 판별을 위해 기존 인증 진단 API에 `exportActivityOnly=true` 경로를 추가한다. `pg_stat_activity`에서 공개 exporter가 실제 읽는 candle table(`kr_instrument_universe_candles` / `us_instrument_universe_candles`)을 참조하며 active인 SQL만 대상으로 wait event 유형/이벤트별 개수, 가장 오래된/평균 active 경과초를 집계하고 SQL 원문은 노출하지 않는다. PostgreSQL 문서상 `wait_event_type`/`wait_event`는 현재 대기 이벤트를 표시하고 `query_start`는 현재 active query 시작 시각이며, 다른 세션의 상세정보는 superuser 또는 `pg_read_all_stats` 권한이 있어야 보인다([공식 PostgreSQL 문서](https://www.postgresql.org/docs/current/monitoring-stats.html#MONITORING-PG-STAT-ACTIVITY)). 따라서 운영에서 빈 결과가 나와도 실제 대기가 없다고 바로 판단할 수 없으며 DB 역할의 통계 가시성도 검증한다. 시장 값은 기존 KR/US allowlist로 고정된 exporter table에 대응한다. 후속 운영 요청 중 이 경로를 호출해 대기 유형을 확인하고, 해당 증거가 나온 뒤에만 query concurrency/index/SQL 후보를 정한다. 검증 자동화는 route auth 및 aggregate 결과 테스트와 전체 deploy verification이며 운영 재발 감지는 동일 request ID timing과 함께 이 집계를 비교하는 절차다. 진단 API는 최대 1회의 짧은 read-only DB 집계를 더하므로 관찰 시점 자체가 바뀔 수 있고, snapshot은 호출 시점만 나타낸다.

최초 운영 호출에서 snapshot이 HTTP200/빈 배열이었다. 소스 검토 중 진단의 ILIKE 대상명이 exporter의 `EXPORT_CONFIG.candleTable`과 다르게 지정됐음을 확인했다. table name을 실제 exporter relation으로 맞추고 회귀 테스트에서 US predicate parameter를 단언한다. 이 오류는 진단 응답만 비웠고 공개 exporter/API payload에는 영향이 없다. 새 코드 배포 후 다시 exporter 요청과 겹쳐 관측한다.

table predicate correction 배포 후 동시 US gzip export는 HTTP200/64.816초, gzip2,443,976B/raw11,041,367B/5,011 ticker로 완료됐다. 동일 request timing은 total64,219ms, universe735ms, batch wall58,285ms, batch duration 합284,902ms, 최대 query58,282ms, 6 queries/1 wave였다. 그러나 7초 및 약22초 시점 activity snapshot 모두 빈 배열이었다. 추가 visibility 집계를 배포해 재확인한 결과 세션10개/active7개/query text hidden0이었다. 권한은 query text를 읽기에 충분하지만 relation filter가 매치되지 않아 PostgreSQL의 기본 `track_activity_query_size` 1,024 byte truncation 경계가 원인일 가능성이 높다. 공식 문서는 다른 세션 query text의 가시성 제한 및 기본 query size를 설명한다([PostgreSQL 공식 문서](https://www.postgresql.org/docs/current/monitoring-stats.html#MONITORING-PG-STAT-ACTIVITY)). 이를 해결하기 위해 exporter SQL 시작에 고정 market marker comment를 둬 query text가 잘리기 전에 시장을 식별하고, 진단은 그 marker만으로 활성 exporter query를 집계한다. 이 SQL 주석은 데이터/쿼리 조건을 바꾸지 않으며 export test가 marker 존재를 검증한다. 수정 배포 후 실측 전이며, 이 export는 직전 관측보다18.8초 느렸지만 동시성/DB 부하를 통제하지 않았으므로 진단 endpoint가 속도를 악화시켰다고 주장하지 않는다.


### marker 진단 배포 후 운영 query wait 및 반복 응답 실측

marker 배포 뒤 운영 `/api/debug/daily-cache-status?market=US&exportActivityOnly=true`가 실제 query를 포착했다. export 수행 중 snapshot은 visible sessions 7–9개, active sessions 4–8개, hidden query 0개였고 `IO / DataFileRead`가 대부분 snapshot에서 4–5개 query로 관측됐다. age는 요청 후10초에서38초까지 증가했다. 한 시점에는 wait_event가 null인 active query 1개와 DataFileRead 4개가 함께 보였다. PostgreSQL 공식 문서는 active query의 non-null wait event가 시스템 어딘가에서 block됐음을 뜻하고 `DataFileRead`는 relation data file read를 기다리는 상태라고 정의한다([공식 PostgreSQL wait-event 문서](https://www.postgresql.org/docs/current/monitoring-stats.html#WAIT-EVENT-IO)). 따라서 이 API 경로의 주요 지연 후보는 DB data file read이며, 이 한 sequence만으로 storage 장치 자체, buffer miss, 다른 DB load 중 무엇이 근본 원인인지는 확정하지 않는다.

같은 market의 완전한 HTTP200 gzip GET을 연속 수행해 전체 body를 gunzip 및 JSON parse했다. 첫 요청은60.821초/gzip2,443,942B/raw11,041,367B/5,011 tickers였고 서버 timing은 total60,486ms, universe3,848ms, batch wall54,519ms, batch duration sum272,289ms, max query54,518ms, first gzip byte3,873ms였다. 그 뒤 요청은45.248초/timing44,777ms/batch wall40,104ms/gzip2,443,448B, 세 번째는35.340초/timing35,057ms/batch wall33,017ms/gzip2,443,448B였다. 이후 약1분53초 idle 뒤 네 번째는43.878초/timing43,528ms/batch wall40,114ms/gzip2,443,448B였다. raw JSON은 매번11,041,367B, ticker5,011로 동일했다. 짧은 연속 호출의 감소와 idle 뒤 반등은 DB/OS page-cache warming 가능성과 일치하고 batch wall 대부분이 DataFileRead snapshot 구간과 시간상 겹쳤다. 호출 사이 DB 부하와 cache 상태는 통제하지 못해 인과 효과로 단정하지 않는다.

반복 호출 속도를 우선해 완료된 gzip 바이트를 서버 프로세스 메모리에 최대 60초 보관하는 캐시를 적용한다. 최대 4개 market/format 항목, 항목당 16MiB 및 전체 32MiB 상한을 둔다. 만료 후에는 DB에서 새 snapshot을 만든다. 내부 캐시이며 응답의 `Cache-Control: no-store`는 유지한다. 따라서 캐시 적중 시 market-cap/daily 데이터가 최대 60초 늦을 수 있다. `X-Public-Daily-Export-Cache`의 `MISS`/`HIT` 헤더와 운영 gzip 검증으로 적중 여부·응답 계약을 확인한다. 다음 최적화 후보는 cache miss 경로의 query plan/index 및 데이터 파일 읽기를 read-only로 대조하는 것이다.

### 완료 gzip 응답의 프로세스 캐시 운영 측정 (2026-11-27)

속도 우선 개선으로 시장·format별 완료 gzip 응답을 서버 프로세스 메모리에 최대60초 보관한다. 캐시는 최대4 entry, entry당16MiB, 총32MiB로 제한했다. 전체 gzip stream이 정상 완료된 경우에만 채우며, 응답 `Cache-Control: no-store`는 계속 유지한다. `X-Public-Daily-Export-Cache`는 내부 캐시 상태를 `MISS`/`HIT`으로 표시한다. 따라서 사용자 측 CDN/browser 캐시와는 별개이며 캐시 적중 응답은 최대60초 이전 snapshot일 수 있다.

OCI run [45958252394](https://github.com/pjtss/StockMan/actions/runs/45958252394)은 verify deployment, standalone packaging, upload 및 activation 모두 성공했다. 운영 health endpoint HTTP200을 확인한 뒤 공개 API GET을 순차 측정하고 gzip magic, 완전 gunzip/JSON parse, 각 row의 `ticker`/`marketCap`/`daily`, candle 최대20을 검사했다.

| 시장 | cache | 전체 응답 시간 | gzip bytes | raw JSON bytes | 종목 | 최대 일봉 | 계약 검사 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| US | MISS | 60.997초 | 2,443,942 | 11,041,367 | 5,011 | 20 | 통과 |
| US | 직후 HIT | 0.706초 | 2,443,942 | 11,041,367 | 5,011 | 20 | 통과 |
| KR | MISS | 6.731초 | 1,061,170 | 5,142,281 | 2,337 | 20 | 통과 |
| KR | 직후 HIT | 0.646초 | 1,061,170 | 5,142,281 | 2,337 | 20 | 통과 |

이번 표본에서는 cache hit이 US 약98.8%, KR 약90.4% 짧은 응답시간을 보였다. 각 시장의 MISS와 HIT payload 크기가 같고 해제된 모든 row가 계약을 통과했다. 이는 같은 운영 인스턴스의 즉시 반복 요청에 대한 실측이다. 단일 MISS/HIT pair이므로 운영 전체 부하에서의 평균효과로 일반화하지 않으며, 프로세스 메모리 cache는 여러 app instance 사이에 공유되지 않아 load balancing에 따라 hit 비율이 달라진다. MISS 경로의 DB/압축 비용은 그대로다. 60초 stale 허용과 cache memory bound는 남은 tradeoff이며, 이후에는 운영 반복 표본과 cache hit ratio를 계속 확인한다.
### 2026-11-27 운영 MISS 경로 I/O 대기 재확인

60초 process-cache TTL이 지난 뒤 US 기본 compact export를 다시 요청했다. 응답은 `MISS`, HTTP200이며 완료까지50.134초였다. 압축 크기2,443,985B, 해제 JSON11,041,367B, 5,011 ticker, 최대20봉으로 gzip·JSON/schema 검사가 통과했다. 동일 request ID `3958376b-e33b-4c16-b256-1a0312a820f4`의 서버 timing은 total49,834ms, universe582ms, 6 batch queries/1 wave, batch query wall45,451ms, 개별 query duration 합221,715ms, 최대 query45,408ms, 첫 gzip byte585ms, stream49,251ms였다. batch query wall이 전체 완료시간의 약91%다.

같은 요청 수행 중 인증된 `exportActivityOnly=true`를 약5초 간격으로 읽었다. 첫 관측은 빈 exporter list였고, 이후 33초 시점에 `IO/DataFileRead` 5개(active oldest33초), 39초에 5개(oldest39초), 44초에 1개(oldest44초)가 보였다. 약48초 관측에서는 active exporter가 없었다. PostgreSQL 공식 정의상 `DataFileRead`는 relation data file read 대기다([공식 PostgreSQL 문서](https://www.postgresql.org/docs/16/monitoring-stats.html)). 이는 exporter batch 실행 중 DB 파일 읽기 대기가 반복됐다는 증거지만, 어떤 relation/index block인지나 저장장치와 shared buffer 중 어느 지점이 근본 원인인지는 알려주지 않는다.

이번 측정은 지난 운영 trace와 같은 병목 후보를 재확인한다. 현재 `(market, code, timeframe, candle_date DESC)` lookup index는 필터/정렬/limit과 맞지만 해당 row의 `trading_value`를 포함하지 않고, 기존 covering index의 partial predicate `volume > 0`은 API가 보존하는 `volume >= 0` 범위를 완전히 포함하지 않는다. 큰 covering index 또는 zero-volume union은 저장/갱신 비용이나 전량 운영 지연이 있고, 이전 full API 시험도 회귀해 이번에는 SQL/index를 바꾸지 않았다. 과거 단일 query 동시성 축소 및 partial-index split 결과도 이 보고서의 앞선 실험에서 개선 후보로 채택되지 않았다.

다음 유효 단계는 production DB에서 대상 query의 실행계획·table/index read 통계를 안전한 인증 read-only 경로로 확보하는 것이다. 이를 얻기 전 새 대형 인덱스를 추가하거나 query/concurrency를 다시 바꾸지 않는다. 이번 조사는 공개 API 코드·응답 계약·스키마를 변경하지 않았고 운영은 GET만 수행했다.
### 인증된 운영 저장소 통계 진단 경로 추가

앞선 운영 trace에서 DB `DataFileRead` 대기를 확인했지만 어떤 인덱스/heap이 얼마나 읽혔는지는 알 수 없었다. 기존 cron-secret 보호 `/api/debug/daily-cache-status`에 `exportStorageOnly=true` 분기를 추가한다. 시장은 기존 KR/US allowlist로 고정된 candle table에만 매핑하며 쓰기 SQL은 없다. 응답은 테이블/heap/index bytes, catalog 추정 live row/page 수, all-visible 비율, 누적 heap/index block read/hit, 해당 테이블 인덱스 정의/partial predicate를 제공한다. `pg_stat_statements`가 활성화되어 있고 진단 역할에 접근 권한이 있으면 candle-table query의 calls/mean execution/shared block counters도 제공한다. SQL 원문, 요청 ticker, 사용자 데이터는 응답에서 제외한다. block counters는 DB 통계 reset 이후 누계라 한 요청 전용 수치로 오해하면 안 되며, `pg_stat_statements` 부재/권한 거부는 별도 상태로 표기한다.

회귀검사는 인증 이전에 DB query를 수행하지 않는 점, 고정 table parameter, catalog/index 조회만 수행하는 점, 응답에 SQL 원문이 없는 점, extension 통계 가용/불가 상태를 확인한다. 집중 debug route test 12/12 통과. 전체 deploy verification 및 OCI 배포/운영 조회는 이 기록 뒤에 추가한다. 이번 기능은 원인 측정을 위한 내부 read-only 진단이며 public GET/payload를 바꾸지 않는다.
### 2026-11-27 — 운영 PostgreSQL 계획 진단

운영 저장소 read-only 진단에서 US candle table은 총3,178,405,888B(약3.18GB), heap1,088,094,208B, index2,089,975,808B였고 estimated rows는2,099,748이었다. heap all-visible page는73.24%였다. KR은 총793,067,520B, heap233,021,440B, index559,955,968B, estimated rows378,779, all-visible100%였다. 이 누적 통계만으로 특정 export query가 읽은 relation/index block을 단정할 수 없다. US covering index는 약435.5MB이고 `volume > 0` predicate 및 OHLCV/fetched_at INCLUDE 구조로 `trading_value`를 포함하지 않는다. exporter valid-candle 조건은 volume=0을 허용하므로 이 index 하나가 전체 export lookup을 cover한다고 가정할 수 없다. 운영 `pg_stat_statements`는 사용할 수 없었다.

이 정보를 얻고자 기존 인증 전용 debug API에 `exportPlanOnly=true`를 추가했다. 시장 allowlist에 고정된 universe eligibility를 적용해 최대1,000 ticker의 첫 export batch key를 조회한 뒤, 해당 batch 형태의 candle LATERAL query를 `EXPLAIN (FORMAT JSON)`만으로 계획한다. 응답은 plan node·index name·estimated rows/cost만 제공하며 ticker, SQL text, candle 값을 노출하지 않는다. `ANALYZE` 없이 계획하므로 쿼리를 실제 실행하지 않는다. PostgreSQL 공식 문서가 명시하듯 `EXPLAIN`은 planner의 scan/join 계획을 표시하고 `ANALYZE`를 주면 문장을 실제 실행한다([EXPLAIN 공식 문서](https://www.postgresql.org/docs/16/sql-explain.html)). 이는 운영 실데이터의 통계 추정 계획이지 실행시간/I/O 실측이 아니며 첫 1,000 ticker에 한정된다. 결과를 실제 DB 대기 계측과 함께 해석해야 한다.

운영 배포 commit `8eb94e2f`의 [OCI run 45965561794](https://github.com/pjtss/StockMan/actions/runs/45965561794)은 verify, standalone package, upload, activation 모두 성공했고 `/api/health` HTTP200이었다. 인증 plan GET은 US 1,000 ticker/1.801초, KR 1,000 ticker/0.856초에 응답했다. US plan은 `us_instrument_universe_candles_lookup_idx`의 Index Scan, 조건 `(market, code, timeframe='D')`, `Plan Rows=3`, `Total Cost=219.01`을 선택했다. KR은 `kr_daily_weekly_derivation_idx` Index Scan, 조건 `(market,code)` (일봉 조건은 해당 partial index predicate), `Plan Rows=3`, `Total Cost=162.22`였다. 양쪽 계획 모두 해당 batch key set에 대해 function scan 100 estimated rows로 표시했다. 3 rows는 planner 통계 추정치이지 20봉 출력 상한이나 실제 반환량이 아니다. 실행시간과 buffer read는 `ANALYZE`를 사용하지 않아 측정하지 않았다.

회귀 감지: auth gate, market 고정 universe/predicate, 1,000 key bound, 20 candle limit, no-ANALYZE, parameterized key input 및 응답 ticker/SQL 비노출을 route test로 검사한다. 두 시장 모두 적합한 key lookup index를 선택하므로 지금은 인덱스 DDL이나 exporter SQL 변경 근거가 없다. 다음 단계는 같은 시점의 실제 cache MISS GET 및 query timing과 계획 추정을 대조하는 것이다. 계획 조회 완료 뒤 보고서/log 갱신 상태의 `npm run deploy:verify` 통과: audit 취약점0, 287 test files passed/1 skipped, 1,679 tests passed/3 skipped, typecheck, docs/API/security/KIS/cron gates, Next build, standalone 및 Chrome desktop/mobile smoke 모두 통과. 문서-only 후속 커밋의 재검증·배포 결과는 DEVELOPMENT_LOG에 이어 기록한다.

### 2026-11-27 — 100 ticker 제한 운영 실행 분석 진단

계획만으로는 추정 row/cost와 실제 block read를 비교할 수 없어 같은 cron-auth 전용 API에 `exportAnalyzeOnly=true`를 추가한다. 첫 100개 적격 ticker만 매개변수로 전달하고 기존 export와 같은 candle filter, 정렬, `LIMIT 20` query를 `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)`으로 실행한다. 이는 SELECT를 실제 수행하므로 read-only이지만 운영 DB buffer와 데이터 파일을 읽고 해당 제한 표본만큼 부하를 줄 수 있다. API는 개별 ticker/SQL을 반환하지 않고 PostgreSQL actual rows/loops, execution timing, shared/local/temp block 통계만 담은 plan을 반환한다. 결과는 5,011 ticker 전체 export 지연의 직접 측정치가 아니므로 실제 cache MISS의 server timing과 함께 비교해야 한다. 자동 회귀 검사는 auth, market/table allowlist, 100-ticker bound, 20-bar limit, no writes, ticker 비노출을 검증한다. 운영 요청은 직후 export timing 대조가 필요할 때만 수행한다.

인증된 운영 실행 결과 US는 100 ticker/901ms endpoint elapsed, PostgreSQL planning21.629ms/execution599.386ms였다. Root actual rows100/loops1, shared hit624 blocks/read1,077 blocks, temp0였고 `us_instrument_universe_candles_lookup_idx` Index Scan에서 ticker당 실제18 row를 읽은 뒤 sort/limit했다. KR은 100 ticker/542ms endpoint elapsed, planning19.199ms/execution292.921ms, root actual rows100, shared hit395/read570 blocks, temp0였고 `kr_daily_weekly_derivation_idx`에서 ticker당 실제20 row를 읽었다. block 수는 heap과 index 합산이므로 개별 relation의 읽기량은 특정할 수 없다. 이 bounded sample은 US query가 KR보다 더 많은 shared block read를 수행했다는 방향성 증거지만, 전체 5,011 ticker의 miss 시간을 선형 환산하거나 단일 원인을 확정하지 않는다.

진단 직후 수행한 운영 공개 export도 계약 검사를 끝까지 통과했다. US HTTP200/MISS 35.686초, gzip2,443,448B/raw11,041,367B/5,011 ticker; KR HTTP200/MISS 8.755초, gzip1,060,716B/raw5,142,281B/2,337 ticker였다. 두 응답 모두 ticker/marketCap/daily, JSON parse, gzip 해제, 일봉 최대20, invalid row0이었다. 앞선 US export가 MISS였고 후속 연속 요청도 다시 MISS로 끝나 이전 배포의 빠른 MISS→HIT pair가 매 요청에서 재현되지는 않는다. 앱 프로세스 메모리 cache는 인스턴스 사이에 공유되지 않으므로 응답 cache header는 반드시 확인해야 한다. MISS 시간 차이는 서버 부하·cache instance·DB page cache 상태가 통제되지 않아 진단 변경의 성능 효과로 해석하지 않는다.

이 배포의 bounded actual analysis와 공개 GET은 read-only였고 외부 응답 계약 변경은 없다. 측정 결과만으로 SQL/index/concurrency를 추가 변경하지 않았다. 다음 속도 작업은 동일한 cache 상태와 시점 부하를 더 잘 맞춘 반복 운영 표본, 또는 운영 측정 가능한 relation별 I/O 근거를 확보한 뒤 후보를 결정한다. 속도 성능을 최우선으로 계속 점검하되 데이터 freshness, volume=0 semantics, 운영 read 부하, index 유지 비용을 함께 검증한다.

### 2026-11-27 — gzip window 크기 축소 후보

현재 Node zlib 설정은 gzip level9, `windowBits=14`, KR/US별 `memLevel=8/9`, `Z_FILTERED`다. 공식 Node 문서는 zlib의 `windowBits`·`memLevel`이 메모리 사용량과 압축에 영향을 주고, 더 낮은 `windowBits`는 일반적으로 압축률을 떨어뜨릴 수 있다고 설명한다([Node.js v22 zlib 문서](https://nodejs.org/download/release/v22.18.0/docs/api/zlib.html)). 속도 우선으로 실제 운영 compact payload를 받아 동일 Node v24.14 런타임에서 gzip level9 설정 중 window 크기만 14→13으로 바꿔 CPU 시간을 7회 interleaved 측정했다. US `memLevel=9` 중앙값은209.41→157.07ms(-25.0%), gzip bytes2,443,441→2,460,506(+17,065B, +0.70%). KR `memLevel=8`은114.21→82.79ms(-27.6%), 1,060,709→1,064,614B(+3,905B, +0.37%). 매 결과를 gunzip하여 원본 길이를 확인했다.

압축 CPU 측정은 전체 API 완료시간을 대신할 수 없어서 `scripts/dev-server.mjs`로 실행한 현재 프로젝트 API와 localhost DB에서 baseline→candidate→baseline→candidate 순서로 시장별 6회씩 추가 측정했다. 매 요청의 `X-Public-Daily-Export-Cache`가 `MISS`였고 각 블록 첫 요청(compile/cold)은 제외했다. 기준14/후보13의 warmed 전체 응답시간 중앙값은 KR337.25→293.0ms(-13.1%), US678.0→605.0ms(-10.8%). gzip 크기는 KR1,023,102→1,027,623B(+0.44%), US2,423,328→2,432,651B(+0.38%). 두 설정에서 해제한 raw JSON SHA-256은 시장별로 동일했고 각 응답은 HTTP200, ticker·marketCap·daily 구조, 2,352/5,012 ticker, 최대20봉 및 invalid row0을 만족했다. 이 반복은 로컬 데이터베이스/API의 MISS 경로이며 운영 35초급 US 응답에 같은 절대/상대 개선이 난다고 단정하지 않는다.

이 결과에 따라 응답 gzip 단일 형식·level9·schema·일봉 상한을 유지하면서 `windowBits=13`을 후보 코드에 반영했다. 실측 크기 증가는 0.4% 미만이고 두 시장의 전체 로컬 MISS 중앙값이 모두 줄었다. 변경 파일은 `lib/public-daily-export.ts`, 이 보고서, `DEVELOPMENT_LOG.md`다. 이전에 임시로 낮춘 local response-cache TTL은 60초로 복구했고 작업 후 worktree `.env.local` 복사본을 삭제했다. 전체 deploy verification 및 OCI 배포 뒤 운영 MISS/HIT 구분, gzip/JSON/schema/max20 검사, 운영 완료시간을 추가 측정한다. 운영에서 완료시간이 반복적으로 악화하거나 데이터 계약이 깨지면 windowBits14로 복구하고 전체 검증·재배포한다.

### gzip windowBits 13 운영 결과 및 병목 해석

windowBits 후보를 포함한 commit `bdae4108`의 [OCI run 45974392765](https://github.com/pjtss/StockMan/actions/runs/45974392765)은 verify, standalone package, upload, activation 모두 성공했다. 운영 health는 HTTP200이었다. 공개 gzip GET은 모두 gzip magic·완전 gunzip·JSON parse·ticker/marketCap/daily·returnedCount·최대20봉·invalid row0 검사를 통과했다.

| 시장 | 상태 | client 완료 | server total | batch query wall | gzip / raw bytes | ticker |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| KR | MISS | 13.417초 | 13.212초 | 11.312초 | 1,064,620 / 5,142,281 | 2,337 |
| KR | MISS | 7.023초 | 6.823초 | 6.293초 | 1,064,995 / 5,142,281 | 2,337 |
| KR | HIT | 0.411초 | — | — | 1,064,995 / 5,142,281 | 2,337 |
| US | MISS | 36.092초 | 35.836초 | 31.782초 | 2,460,996 / 11,041,367 | 5,011 |
| US | HIT | 0.452초 / 0.284초 | — | — | 2,460,996 / 11,041,367 | 5,011 |
| US | MISS | 48.817초 | 48.593초 | 44.616초 | 2,460,928 / 11,041,367 | 5,011 |

US miss의 대다수 server total은 batch query wall에서 발생했다. windowBits를 줄인 gzip CPU 절감은 실제 압축 payload bench에서 약50ms 수준이며 이 데이터베이스/서버 부하 변동보다 훨씬 작다. 이전 windowBits14 운영 표본 US35.686초/KR8.755초와 단순 대조하면 windowBits13의 여러 MISS 시간이 일관되게 빨라졌다고 입증되지 않는다. 표본과 DB/page-cache 부하가 달라 인과 결론은 내리지 않는다. process cache HIT은 빠르지만 인스턴스별 캐시여서 항상 적중하지 않는다.

### gzip strategy 변경 후보: Z_FILTERED에서 Z_DEFAULT_STRATEGY

Node.js 공식 zlib API가 `strategy`를 compression-only option으로 제공하고 `Z_DEFAULT_STRATEGY`, `Z_FILTERED`를 지원함을 확인했다([Node.js v22 zlib 문서](https://nodejs.org/download/release/v22.18.0/docs/api/zlib.html)). 현재 windowBits13/level9/memLevel market 설정에서 실제 운영 compact payload를 동일 Node v24.14 런타임으로 7회 interleaved 압축했다. 결과 gzip은 전부 gunzip 후 원본 길이가 같았다.

| 시장 | 설정 | gzip median | gzip bytes |
| --- | --- | ---: | ---: |
| KR | window13 + FILTERED (현재) | 81.33ms | 1,064,614 |
| KR | window13 + DEFAULT | 78.42ms | 1,050,525 |
| KR | window14 + FILTERED | 115.78ms | 1,060,709 |
| KR | window14 + DEFAULT | 110.91ms | 1,062,427 |
| US | window13 + FILTERED (현재) | 163.31ms | 2,460,506 |
| US | window13 + DEFAULT | 157.81ms | 2,442,640 |
| US | window14 + FILTERED | 212.47ms | 2,443,441 |
| US | window14 + DEFAULT | 198.39ms | 2,443,540 |

실제 API end-to-end 교차 A/B는 `scripts/dev-server.mjs`와 localhost DB, 임시 cache TTL1ms로 baseline→candidate→baseline→candidate, 시장별 각 block 7회 수행했다. 각 block의 첫 cold/compile 요청을 제외한 12개씩의 중앙값은 KR FILTERED 299.05ms→DEFAULT 275.30ms(-7.9%), US626.70ms→592.35ms(-5.5%)였다. gzip 크기도 KR1,027,623→1,018,694B(-0.87%), US2,432,651→2,426,206B(-0.26%)로 줄었다. 모든 응답 HTTP200/MISS, raw JSON SHA-256 동일, JSON/ticker/marketCap/daily/max20/returnedCount 검증 통과, invalid row0이었다. 이 로컬 반복을 근거로 level9/windowBits13을 유지하고 strategy를 `Z_DEFAULT_STRATEGY`로 변경했다. 전체 `deploy:verify` 및 OCI 재배포 결과와 운영 MISS/HIT 실측은 아래에 기록한다.

커밋 `cd5ee744`의 [OCI 배포 run 45978843679](https://github.com/pjtss/StockMan/actions/runs/45978843679)에서 Verify deployment, standalone package, upload, Activate release가 모두 성공했다. Release activation 이후 운영 `/api/health`는 HTTP200을 반환했다. 운영 API를 Node.js https로 요청해 wire gzip bytes를 직접 수신하고 gzip magic, `gunzipSync`, JSON parse 및 payload 계약을 확인했다.

| 시장 | 상태 | client 완료 | gzip / raw bytes | ticker | 전체 candle | 종목당 최대 | invalid |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| KR | MISS | 18.196초 | 1,050,532 / 5,142,281 | 2,337 | 46,740 | 20 | 0 |
| US | MISS | 43.778초 | 2,442,647 / 11,041,367 | 5,011 | 98,500 | 20 | 0 |
| KR | HIT | 0.533초 | 1,050,532 / 5,142,281 | 2,337 | 검증 통과 | 20 | 0 |
| US | HIT | 0.373초 | 2,442,647 / 11,041,367 | 5,011 | 검증 통과 | 20 | 0 |

모든 응답은 HTTP200이며 `X-Public-Daily-Export-Cache` 상태와 gzip bytes를 비교했다. ticker code/name, marketCap, daily tuple-v1 구조, `metadata.returnedCount`, gzip magic 및 전체 압축 해제를 검증했다. gzip bytes가 시장별 MISS/HIT 간 동일했다. MISS 지연 중 DB batch query 대기와 gzip이 섞여 있어 DEFAULT 전략의 운영 전체 지연 효과를 분리할 수 없다. 로컬 반복 A/B에서 gzip CPU/크기 개선은 확인됐고 운영 단일 MISS 표본은 배포 전후의 통제된 동시 부하 실험이 아니므로 인과 효과로 보지 않는다. 후속 속도 개선은 query wall/I/O 병목을 중심으로 진단하되 payload·freshness·공식 종목 분류 계약을 유지하고, 후보별 API 실측 후 배포한다.

### 기각: US numeric turnover 문자열 정규식 대체

US V92 schema의 `trading_value`가 `NUMERIC`임을 local DB에서 확인하고, 기존 text formatting + regex 유효성 검사 대신 `-Infinity < value < Infinity` numeric bounds를 쓰는 read-only SQL 후보를 비교했다. PostgreSQL 공식 문서는 numeric이 `Infinity`, `-Infinity`, `NaN`을 허용하고 NaN을 모든 비-NaN보다 크게 정렬한다고 설명한다([PostgreSQL 16 Numeric Types](https://www.postgresql.org/docs/16/datatype-numeric.html)). 결과 raw JSON/gzip 크기는 동일했지만 한 baseline/candidate local MISS block에서 client median635.6→620.95ms(-2.3%), server total median593→591.5ms(-0.3%)로 사실상 동률이었고 PostgreSQL batch-query duration 합 median1345→1393ms(+3.6%)였다. 재현 가능한 DB 단계 개선이 없으므로 정규식 코드를 유지하고 후보는 폐기했다. 동일 쿼리 처리량·정렬·volume/NaN/Infinity 의미를 바꾸지 않았다.

### 기각: US daily covering index 후보

운영 read-only 분석에서 US export는 100 ticker당 약1,100 shared block을 읽었고 DB lookup이 MISS 지연의 주요 구간이라, `(market, code, candle_date DESC)`에 OHLCV·`trading_value`·`fetched_at`를 포함하는 index-only scan 후보를 로컬 DB에서 검토했다. 공식 PostgreSQL 문서에 따르면 index-only scan은 SELECT에 필요한 컬럼이 모두 index에 있어야 하고, heap page의 visibility-map all-visible bit가 없는 row는 결국 heap fetch가 필요하다([Index-Only Scans and Covering Indexes](https://www.postgresql.org/docs/16/indexes-index-only-scans.html)).

운영이 아닌 `localhost:5432/stockman` 로컬 DB에서만 `CREATE INDEX CONCURRENTLY`로 임시 index를 생성했다. 시험 index는 `(market, code, candle_date DESC) INCLUDE (open, high, low, close, volume, trading_value, fetched_at) WHERE timeframe='D' AND volume>=0`이며 생성에 12.6초, 크기 492,797,952B가 들었다. 제한 100 ticker 분석은 후보에서 `Index Only Scan`을 선택했지만 `Heap Fetches=1,955`(실제 처리 약2,000 candle), shared read 752/hit 1,142였다. 후보 제거 뒤 baseline `Index Scan`은 shared read 631/hit 841, execution 70.5ms였고 후보는 17.7ms였다. 두 측정은 cache/build 상태가 달라 이 execution-time 차이를 후보 개선 효과로 보지 않는다. 후보는 block read 수를 줄이지 않았고 대부분의 row에서 heap 접근을 피하지 못했다.

실제 Next API gzip `compact` MISS를 baseline 7회와 candidate 4회 교차 블록으로 내려받았다. baseline client median 714.4ms, candidate 745.9ms(+4.4%); 서버 `totalElapsedMs` median 611.5→652.5ms(+6.7%)로 후보가 느렸다. DB `batchQueryWallMs`만 302→284ms(-6.0%) 줄었지만 downstream streaming/완료시간에서 이득으로 이어지지 않았다. 전 응답의 raw JSON SHA-256은 `c19092639fa2ea307d81e32ff5e656c834eef8a6e287c21047902fa088a13905`로 같고 gzip 2,426,206B/raw 11,351,119B, 5,012 ticker/99,486 candle, 최대20봉, invalid0이었다. 이 후보는 폐기했고 임시 로컬 index를 삭제했다. 운영 DB와 migration은 변경하지 않았다.

시험 중 response-cache TTL을 측정용 1ms로 임시 설정했다가 원래 60초로 복구했고, 로컬 `scripts/dev-server.mjs`를 종료하고 임시 worktree `.env.local`을 제거했다. generated `next-env.d.ts`/`tsconfig.json`도 원래대로 복구했다. 후속 인덱스 후보는 buffer/heap fetch 감소뿐 아니라 전체 API 완료시간 반복 A/B 이득을 입증해야 한다. 이 조사에서 운영 변경 또는 배포는 없다.

### stale-while-revalidate: 만료 후 동기 MISS 제거

앞선 cache MISS는 운영 US에서 약36–49초가 걸렸고 fresh HIT은 0.3–0.5초 수준이었다. 프로세스 cache의 60초 freshness TTL이 끝난 뒤 첫 요청이 다시 DB 조회와 gzip 생성을 동기 수행하는 것이 반복 호출의 tail latency 원인이었다. Next.js 공식 문서상 Route Handler GET은 기본적으로 cache되지 않으며 현재 route는 `force-dynamic`이다([Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers), [Route Segment Config](https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config)). 이에 프레임워크의 정적 route cache가 아니라 API 모듈의 bounded process cache 안에서 stale-while-revalidate를 구현했다.

gzip snapshot은 기존대로 60초간 fresh다. 이후 추가 60초 grace에서는 이전 완성 gzip bytes를 `X-Public-Daily-Export-Cache: STALE`로 즉시 반환하면서, market+format별 한 개의 background refresh가 DB 조회·gzip 생성을 수행한다. 동시 stale 요청은 해당 refresh를 공유한다. Refresh가 성공하면 새 snapshot의 fresh TTL을 60초로 시작하며, 실패하면 기존 snapshot은 staleUntil까지 남고 `no-store` 정책은 유지한다. stale 응답의 ticker·marketCap·daily payload와 관측 시각 metadata는 이전 snapshot 그대로다. API header enum MISS/HIT/STALE 및 이 freshness 동작을 generated OpenAPI 설명에 반영했다.

로컬 `localhost` DB와 `scripts/dev-server.mjs`의 전체 US API integration에서 측정용 TTL을 5초로 잠시 설정한 뒤 원상복구했다. 순차 MISS/STALE/HIT client 완료시간은 1,749.7ms/221.1ms/165.8ms였다. Next server의 background refresh timing은 597ms였다. 모든 응답 HTTP200, gzip 2,426,206B, raw JSON 11,351,119B, 동일 SHA-256 `c19092639fa2ea307d81e32ff5e656c834eef8a6e287c21047902fa088a13905`, 5,012 ticker, 99,486 candle, 최대20봉, invalid0을 만족했다. 이는 한 번의 warm local DB sequence라 운영 지연 예상치로 일반화하지 않는다. 회귀검사는 fresh TTL/STALE grace/최종 만료와 반환 bytes 격리, 즉시 STALE 응답, single-flight background refresh, 갱신 후 HIT을 집중 route/cache tests로 확인한다.

전체 deploy verification, OCI 배포, 운영 MISS→HIT→STALE/background-refresh→HIT 확인 결과는 배포 뒤 이어 기록한다. 남은 위험은 refresh 실패 시 기존 데이터가 마지막 성공 시각으로부터 최대120초까지 제공될 수 있는 점, 각 Node process가 cache/refresh 상태를 공유하지 않는 점, background refresh가 정상 API와 같은 DB 부하를 발생시키는 점이다. 다음 운영 검증은 stale 응답 latency, refresh completion timing, 새 HIT payload 무결성을 확인하고 stale response metadata age 및 배포 후 health를 기록한다.
### 2026-11-27 — stale-while-revalidate 운영 실측

`d2a608e6`에 반영한 메모리 gzip snapshot의 fresh TTL 60초 + stale 유예 60초 동작을 OCI 운영 API에서 US compact 한 경로로 순차 확인했다. 배포 workflow [45987582754](https://github.com/pjtss/StockMan/actions/runs/45987582754)의 Verify, standalone 패키징, 업로드, release 활성화가 모두 성공했고 `/api/health`는 HTTP200이었다.

운영 요청 결과는 MISS 44.707초, HIT 0.493초, TTL 만료 후 STALE 1.349초였다. MISS 대비 HIT는 약90.9배, STALE은 약33.1배 빨랐다. STALE 요청은 이전 snapshot을 반환하면서 시장/format별 refresh를 시작했다. refresh 자체는 2026-11-27 11:17:25.201–11:17:58.333 UTC, 33.132초 걸렸고 완료 뒤 요청은 HIT로 바뀌었다. 완료 타이밍은 인증된 `exportTimingsOnly` 진단 GET에서 확인했다. 이 값들은 해당 시점의 단일 순차 표본으로, 일반적인 SLA나 인과적으로 확정된 개선 배수로 해석하지 않는다.

MISS/HIT/STALE 응답 모두 HTTP200, 단일 gzip magic `1f8b`, `Cache-Control: no-store`, 동일 raw SHA-256(`cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`), 5,011 ticker, 98,500 candles, ticker별 최대20 candles 및 초과 ticker 0건을 확인했다. gzip은 2,442,647B, 해제 JSON은 11,041,367B였다. 기존 `totalElapsedMs=44,459` 운영 exporter timing도 첫 MISS 44,707ms와 대체로 일치한다. 첫 후속 GET은 background refresh 진행 중이라 STALE을 유지했고, 진단에서 새 refresh 완료 ID를 확인한 뒤 다음 GET에서 HIT를 확인했다.

제한/위험: stale 응답 데이터는 마지막 성공 시점에서 최대 fresh 60초 + grace 60초까지 오래될 수 있다. refresh가 실패하면 grace 기간 안에는 이전 snapshot을 계속 제공하고, grace 종료 뒤 요청이 동기 MISS로 전환된다. 메모리 cache와 refresh 중복 방지는 OCI 프로세스 인스턴스 범위라 인스턴스 간 공유되지 않는다. 이번 확인은 US compact만 대상으로 했고 KR, full format, 동시 부하 및 장시간 장애 복구는 실측하지 않았다. 데이터 freshness는 payload의 기존 관측 시각 metadata로 소비자가 판단해야 한다.

재발 감지/다음 단계: 운영 smoke에서 MISS/HIT/STALE 헤더, payload hash/schema/max20, `Cache-Control`을 확인하고 stale 진입 후 새 exporter timing 완료를 확인한 다음 HIT 전환을 검사한다. refresh 실패/인스턴스 교체에서 cache가 사라지는 경우는 동기 MISS로 돌아간다. 다음 성능 개선 후보는 이번 33초 background refresh의 DB batch query wall time과 운영 동시 부하를 분리 계측하는 것이다. `X-Public-Daily-Export-Cache`가 HIT/STALE이 아닌 응답은 cache latency 개선으로 집계하지 않는다.

### 최신 20개 일봉 DB read cache — 운영 배포 검증 완료

기존 US MISS 운영 timing은 exporter 전체 44.459초였고 후속 refresh는 33.132초, 그중 batch query wall 31.620초였다. 이 구간에 인증된 `exportActivityOnly=true`를 4초 간격으로 확인한 결과 활성 exporter query 4–5개가 `IO / DataFileRead` 대기 상태로 최대38초 유지됐다. PostgreSQL 통계에서 query text 숨김은 0건이었다. 이는 CPU 압축보다 원본 candle heap/index page read가 우선 병목이라는 증거이며, export가 읽는 최근 일봉을 작은 테이블에 유지하는 후보를 검토했다.

로컬 PostgreSQL에서 원본과 동일한 유효성 predicate를 적용해 종목별 최신20개를 담은 시험 테이블을 만들었다. US는 110,430행/16,007,168B, KR은 51,036행/7,348,224B였다. 이는 production 테이블 크기가 아니며 local DB 측정값이다. API candle source만 시험 테이블로 바꾸고 매 요청을 MISS로 강제한 로컬 warmed 반복에서 US client median은 733.9→624.2ms(-14.9%), KR은 371.7→321.9ms(-13.4%)였다. 테스트 테이블의 source numeric type을 보존하지 않은 첫 후보는 payload hash가 달라져 즉시 폐기했고, source type을 보존한 최종 후보에서는 API 해제 JSON SHA-256과 gzip bytes가 시장별 baseline과 완전히 같았다. US는 2,426,206B/raw11,351,119B, KR은 1,018,694B/raw5,181,748B였다. 매 응답은 HTTP200, ticker/marketCap/daily 구조, US 5,012 및 KR 2,352 ticker, 최대20봉을 확인했다.

후보 구현은 `us_recent_daily_candles`와 `kr_recent_daily_candles`를 추가하고 migration backfill에서 원본과 같은 predicate로 ticker별 최근20봉만 저장한다. Public export batch query는 해당 좁은 테이블을 읽는다. 일봉 저장 transaction은 source upsert 직후 동일 transaction 안에서 top20 upsert 및 오래된 cache row prune를 실행한다. 따라서 API가 관측하는 cache와 source candle은 함께 commit/rollback되고 기존 payload timestamps/value를 보존한다. 로컬 migration SQL을 임시 schema에서 실행해 backfill 16.688초와 US 110,430/KR 51,036행을 검증했다. 별도 local transaction에서는 양 시장 25개 fixture를 cache에 기록한 뒤 refresh해 최신20행만 남는 것을 확인하고 rollback했다. 실제 local Next API가 새 테이블 이름으로 MISS 응답을 생성해 양 시장 raw hash까지 재확인했다.

재발 감지/남은 위험: route tests는 고정 recent-cache table, valid-candle filter와 LIMIT20을 확인하고 helper test는 market별 source/cache allowlist, bound, upsert/prune 및 parameter binding을 검사한다. OCI migration과 양 시장 운영 API MISS/HIT 및 US STALE/background refresh를 검증했다. Migration backfill production 소요시간 및 일봉 저장 호출의 추가 transaction 비용은 별도 timing으로 기록되지 않았으므로 다음 scheduled daily-cache refresh의 완료시간/오류를 관측한다. API 결과는 로컬 A/B와 production 관측 방향이 일치하지만 운영 부하/인스턴스 차이를 통제하지 않은 표본이므로 latency 비율을 SLA로 일반화하지 않는다. 운영에서 API 전체시간 개선이 반복되지 않거나 daily refresh가 유의하게 느려지면 rollback 후보로 재평가한다.

commit `f0355bda`의 OCI workflow [45994891820](https://github.com/pjtss/StockMan/actions/runs/45994891820)은 verification, standalone package, upload, activation 모두 성공했고 `/api/health`는 HTTP200이었다. 배포 직후 운영 KR compact는 MISS3.532초/HIT0.181초, US는 MISS8.956초/HIT0.808초였다. US는 추가로 MISS7.466초/HIT0.454초를 재현했다. 이전 production 관측 MISS KR18.196초, US44.707초와 비교하면 새 MISS는 각각 약80.6%/80.0% 짧았다. 이 값은 각 시점 단일/소수 운영 요청이며 네트워크·DB load·cache instance가 통제되지 않았으므로 차이는 관측치이지 보장 개선률은 아니다. US first MISS server batch-query wall은5.577초, 다음 MISS는4.897초였고 이전 stale background refresh의 wall31.620초보다 훨씬 짧았다.

응답 검증: KR gzip1,050,532B/raw5,142,281B, 2,337 ticker/46,740 candles/max20, invalid0, raw SHA-256 `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`. US gzip2,443,053B/raw11,041,367B, 5,011 ticker/98,500 candles/max20, invalid0, raw SHA-256 `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`. 모든 MISS/HIT은 HTTP200, gzip magic `1f8b`, `Cache-Control: no-store`, ticker/marketCap/daily 구조 및 metadata returnedCount 검증을 통과했다. US snapshot 만료 후 STALE 2.381초 응답을 확인했고 background refresh는 total16.588초/batch wall9.403초 완료, 후속 HIT에서 gzip2,443,064B/raw SHA 동일을 확인했다. gzip bytes가 최초 압축과 11B 달라도 raw JSON payload는 같았다. 총 API response/DB timing의 추가 연속 측정은 다음 개선 주기에서 이어간다.

### 최근 일봉 캐시 조회의 중복 유효성 검사 제거 — OCI 배포 후 실측

운영 US full-format MISS 1건에서 server `totalElapsedMs=14,620`, `universeQueryMs=1,817`, `batchQueryWallMs=9,018`, `batchQueryDurationMs=42,727`, `maxBatchQueryMs=8,926`, `streamDurationMs=12,797`였다. 이 요청 중 5개 exporter DB query가 연속 8초가량 active로 관측됐고 `pg_stat_activity.wait_event_type/wait_event`는 null이었다. 이는 DB wait를 확인하지 못한 표본이며 CPU 병목을 확정하지는 않는다. 같은 시점 full 응답은 HTTP200, gzip2,805,535B/raw18,964,448B, 5,011 ticker/98,500 candle/max20, invalid0을 통과했다.

`us_recent_daily_candles`와 `kr_recent_daily_candles`는 V184 backfill 및 `refreshRecentDailyCandleCache`의 동일한 `validDailyCandleSql` 필터로만 채우고, 두 일봉 저장 경로가 source upsert와 같은 transaction에서 갱신한다. 기존 export는 이 불변식이 이미 적용된 최근20개 테이블에 날짜·OHLC·volume 검사와 `timeframe='D'` 필터를 매번 다시 평가했다. 중복 계산을 조회에서 제거하고, 데이터 검사는 migration과 cache writer에 계속 유지하는 후보를 만들었다. route test는 조회에서 predicate가 빠졌는지, helper test는 cache write가 날짜/volume/OHLC 검증을 계속 포함하는지 각각 고정했다.

로컬 `scripts/dev-server.mjs` + localhost DB에서 응답-cache TTL을 1ms로 잠시 낮춰 양 시장의 모든 측정 요청이 MISS인지 확인했다. baseline→candidate 두 블록을 비교했고 각 응답을 gunzip·JSON parse 및 schema/returnedCount/max20/invalid 검증했다. warmed client median KR은 블록별 292→284ms(-2.7%), 302→281.5ms(-6.8%), US는 652→589ms(-9.7%), 630→586ms(-7.0%)였다. baseline/candidate raw JSON SHA와 gzip bytes는 양 시장 각 블록에서 동일했다: KR raw5,181,748B/gzip1,018,694B/SHA `59a36a554f4e310a9ae65980d5a5949f5c218d8746cbb985379c237cbc27fa77`, 2,352 ticker/46,996 candles; US raw11,383,368B/gzip2,440,279B/SHA `63fd4ab65dbaa454931067f87b342d927c19735626026410b9a48759f9644011`, 5,012 ticker/99,486 candles. 이 값은 local data/cache상태의 결과이며 운영 개선률로 일반화하지 않는다.

로컬 검증에 쓴 V184 기반 임시 테이블은 local DB에 원래 존재하지 않았음을 확인한 뒤 만들었고 측정 후 양 테이블을 삭제했다. worktree `.env.local` 복사본을 지우고 개발 서버를 종료했으며 response cache TTL/grace 60초 및 생성 설정 파일을 복구했다. 남은 위험은 cache table에 DB CHECK constraint가 없다는 점이다. 현재 저장 경로는 migration과 동일 predicate를 공유하며 helper 회귀 테스트가 이를 감시한다. 운영 반영 후 양 시장 MISS phase timing과 동일 gzip/raw hash를 확인하고, 일봉 저장 transaction 시간도 관측한다. 운영 지연이 반복 감소하지 않거나 cache 유효성/저장 비용 회귀가 생기면 predicate를 조회에 복구하고 재배포한다.

배포 전 `npm run deploy:verify` 통과: dependency audit 취약점0, OCI activation preflight, docs/API/security/KIS/cron gates, Next production build, standalone 및 Chrome desktop/mobile smoke, 288 test files passed/1 skipped, 1,685 tests passed/3 skipped, typecheck. generated route inventory와 Next 설정은 원상복구했다. commit `5eeb5d09`의 [OCI workflow 46000469951](https://github.com/pjtss/StockMan/actions/runs/46000469951)은 verify/package/upload/activate 모두 성공했고 운영 health는 HTTP200이었다.

배포 직후 compact MISS: KR client3,371ms/server total3,207ms/batch wall2,249ms, US client8,890ms/server total8,786ms/batch wall6,665ms. Full MISS: KR client4,981ms/server total4,487ms/batch wall2,603ms, US client13,017ms/server total10,122ms/batch wall5,572ms. 모두 gzip 해제·JSON 파싱·ticker/marketCap/daily/returnedCount/max20 검증을 통과했다. Compact KR은2,337 ticker/46,740 candles/raw5,142,281B/gzip1,050,532B/SHA `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`; US는5,011/98,500/raw11,041,367B/gzip2,442,647B/SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`. Full KR은2,337/46,740/raw8,907,188B/gzip1,222,921B/SHA `6ca5306267a18c2d2368a9d2dfa51487730e4e8733a016f02fda907f8113f1a6`; US는5,011/98,500/raw18,964,448B/gzip2,805,488B/SHA `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`. 네 MISS 모두 HTTP200, gzip magic `1f8b`, invalid0이다.

바로 전 코드의 compact 운영 표본과 비교하면 KR client3.532→3.371초/server total3.293→3.207초/batch wall2.513→2.249초로 짧아졌다. US compact는 client8.956→8.890초/server total8.706→8.786초/batch wall5.577→6.665초로 전체 완료시간은 사실상 같고 query wall은 길었다. 반면 US full 표본은 client9.132→13.017초/server total8.962→10.122초로 길어졌지만 batch wall6.092→5.572초로 줄었다. 시장·형식별 방향이 일치하지 않으며 운영 서버/네트워크/DB 부하를 통제하지 않았으므로 운영 end-to-end 개선은 아직 입증되지 않았다. 직후 compact HIT은 KR586/267/245ms, US463/488/457ms였고 payload hash/size는 각 MISS와 동일했다. HIT latency는 MISS 개선으로 계산하지 않는다. 로컬에서는 두 비교 블록에서 양 시장 MISS가 2.7–9.7% 짧았고 운영 응답 raw JSON/gzip 계약도 동일하므로 후보는 유지하되 다음 cache-expired/다른-instance MISS에서 phase timing을 추가 확인한다. 개선이 재현되지 않거나 이상 데이터·일봉 저장 비용 회귀가 확인되면 export predicate를 복구하고 재배포한다.

### US NUMERIC turnover 유한값 정규식 제거 후보

최근 일봉 cache 조회에는 US 약98,500봉의 trading_value::text 생성과 정규식 검사가 남아 있다. PostgreSQL NUMERIC은 Infinity, -Infinity, NaN을 지원하고 NaN은 다른 numeric보다 크게 정렬된다. 정규식 검사를 -Infinity < trading_value < Infinity로 바꿔 finite numeric 판별을 유지하는 후보를 측정했다. [PostgreSQL 16 Numeric Types](https://www.postgresql.org/docs/16/datatype-numeric.html)

localhost PostgreSQL에서 -Infinity, Infinity, NaN, 0, 음수 소수 및 지수형 finite 값 6개를 검사했을 때 기존 정규식과 경계 비교의 finite 판정이 모두 같았다. local 원본 US candle schema에는 trading_value 열이 없어 시험용 V184 recent-cache table의 해당 NUMERIC 필드는 close * volume으로 생성했다. 두 A/B 블록에서 각 API 호출이 MISS임을 response header로 확인했고, 각 block 첫 요청을 제외한 US client median은 정규식 599→경계 579ms(-3.3%), 두 번째 block은604→561ms(-7.1%)였다. 변경하지 않은 KR 대조 경로는294→286ms 및259→267ms로 방향이 달라 전체 local 편차가 있음을 보여준다.

양 시장 두 블록에서 baseline/candidate raw JSON SHA와 gzip bytes는 동일했다. KR은 2,352 ticker/46,996 candles/raw5,181,748B/gzip1,018,694B/SHA 59a36a554f4e310a9ae65980d5a5949f5c218d8746cbb985379c237cbc27fa77; US는5,012/99,486/raw11,383,368B/gzip2,428,345B/SHA b940b5bd1e6ac88d91d09e7ae367889382d83c833536c09eca57a81326459abe. 각 결과는 HTTP200, schema/returnedCount/max20/invalid0 검증을 통과했다. 이전 source-table A/B는 차이가 없었지만 이번 시험은 V184 recent-cache row 경로에서 두 번 US 속도 신호가 확인됐다. 별도 데이터 계약 변경 없이 유한값 검사를 단순화하는 코드를 적용하고 API route test는 numeric bounds와 정규식 부재를 고정했다.

첫 focused test는 측정용 response cache TTL/grace=1ms 때문에 stale-cache 테스트가 실패/timeout했다. 시험 설정이 기본 60초 cache-state 전제를 깨뜨렸고, TTL/grace60초 복구 후 route/helper 21/21 통과했다. 측정용 recent-cache tables는 원래 부재를 확인하고 local DB에 만든 뒤 삭제 검증했고, worktree .env.local 복사본·개발 서버·Next 생성 설정도 정리/복구했다. 배포 전 전체 verification을 다시 실행하고 운영 US compact MISS에서 elapsed, server batch/stream timing 및 raw SHA를 재측정한다. 운영 speed 이득이 반복되지 않거나 numeric 값 의미가 달라지면 이전 정규식으로 복구한다.

#### US NUMERIC bounds deployment and production verification (2026-11-27)

Commit `de0de2c481d5ed6efa8f52d0c124f2dbe8d16b57` was pushed to `oci`; GitHub Actions run `46004039286` completed deployment verification, standalone packaging, upload, and activation successfully. Local `npm run deploy:verify` passed: build/runtime smoke, typecheck, documentation/audits, 1,685 tests passed and 3 skipped. Generated `next-env.d.ts`, `tsconfig.json`, and route inventory changes made by verification were restored before commit.

Post-activation `/api/health` returned HTTP 200. Sequential full gzip MISS downloads returned HTTP 200 `application/gzip`: KR headers 414ms / total 3.875s / gzip 1,050,532B / raw 5,142,281B / 2,337 tickers / SHA-256 `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`; US headers 1.069s / total 14.655s / gzip 2,442,647B / raw 11,041,367B / 5,011 tickers / SHA-256 `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`. Authenticated US server timing matched the MISS request: universe query 999ms, 6 batch queries in one wave with batch wall time 11.591s, sum duration 52.983s, max single query 11.590s, first gzip byte 1.014s, stream 13.601s, total 14.600s. Follow-up response-cache HITs, including full receive/decompress/parse, completed KR in 490ms and US in 538ms. Contract validation for both HITs passed: ticker, marketCap, daily.candles, daily.metadata.returnedCount, exact eight-field candle tuples, max 20 candles, zero invalid records and zero returnedCount mismatches; KR 2,337 tickers/46,740 candles, US 5,011/98,500.

The earlier single sequential production US observation was 31.944s with 5,011 tickers and raw 11,041,367B. The new MISS took 14.655s with the same raw byte count and ticker count, but data SHA/gzip size changed, and there is only one fresh MISS in each window. This is encouraging operational evidence, not a causal or stable performance claim; query concurrency and production load vary. Preserve this candidate while gathering repeated production MISS timing. If repeated timing regresses or numeric semantics/payload diverge, revert to the text regex and redeploy. Production diagnostics were read through the existing authenticated timing endpoint; no public diagnostics route or API contract changes were introduced.

Follow-up on the same deployment: after the process response cache expired, another sequential US compact gzip request was HTTP200/MISS and completed in 7.038s (headers 1.347s), gzip 2,443,087B, raw 11,041,367B, 5,011 tickers/98,500 candles, max20, invalid0, SHA-256 `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`. Its raw hash matched the earlier post-deploy US response although compressed bytes varied, consistent with stream flush chunk boundaries. The existing authenticated in-process timing endpoint returned only the earlier 13:12:12 request timing, so the second MISS could not be correlated to that process-local metric buffer. The authenticated system journal read timed out; no external log access was available. These two widely different same-deploy completions confirm that one operating sample cannot establish the numeric predicate's causal effect. Keep both timings as separate observations and continue paired requests with server correlation where available.

### Aggregate rows per DB batch — local API candidate

The current exporter received one PostgreSQL result row for every ticker (US5,012 rows, KR2,352) and rejoined 500 strings in Node for each gzip write. Candidate SQL uses ordered `string_agg(row_to_json(payload)::text, ',')` to return one compact JSON array string per existing bounded DB batch, then streams that batch interior directly into the same gzip array. Batch limits, query concurrency, key order, candle schema, JSON values, and cache behavior are unchanged. A first `json_agg` variant was rejected: PostgreSQL inserted a space after each array separator, changing raw JSON by about one byte per ticker and increasing US warmed median 526ms→541ms. The revised `string_agg` output exactly matched baseline raw SHA and gzip bytes in both markets.

Local `scripts/dev-server.mjs` + localhost PostgreSQL V184 cache fixtures, compact MISS, six sequential requests per market per version, first request excluded from medians: US baseline median 526ms vs candidate509ms (-3.2%); KR251ms vs247ms (-1.6%). All requests returned HTTP200/MISS and passed ticker, marketCap, daily.candles, returnedCount, exact eight-field tuple, max20 and invalid0 checks. Exact raw data and gzip parity: US 5,012 tickers/99,486 candles/raw11,354,739B/gzip2,428,345B/SHA `b940b5bd1e6ac88d91d09e7ae367889382d83c833536c09eca57a81326459abe`; KR2,352/46,996/raw5,181,748B/gzip1,018,694B/SHA `59a36a554f4e310a9ae65980d5a5949f5c218d8746cbb985379c237cbc27fa77`. Full-format smoke also passed: KR2,352/46,996/max20/invalid0 and US5,012/99,486/max20/invalid0. The local US `trading_value` fixture remains close*volume because the preexisting source schema lacks that column. These results are a small local signal, not production proof.

The first focused test attempt failed only because the temporary measurement response-cache TTL/grace was still1ms, invalidating stale-cache test assumptions; restoring both to60s returned route tests to19/19 passing. Temporary local cache tables were confirmed absent before creation, dropped afterward, and rechecked absent. The local development server was stopped, copied `.env.local` removed without printing secrets, and generated TypeScript config restored. Candidate tests cover the ordered aggregate SQL and response parsing.

#### Deployment and production verification — aggregate rows per batch

`npm run deploy:verify` passed: 288 test files passed/1 skipped, 1,685 tests passed/3 skipped, typecheck/build/runtime smoke and docs/API/security/KIS/cron audits passed. Generated route inventory and TypeScript config changes were restored. Commit `e685053628f3ee55c3a5cf1de15b8d0f83e4a627` was pushed to `oci`; GitHub Actions run [46008343557](https://github.com/pjtss/StockMan/actions/runs/46008343557) completed verify, package, upload, and activate successfully.

Post-deploy health returned HTTP200. Sequential gzip MISSes: KR HTTP200 in5.789s, gzip1,050,958B/raw5,142,281B, 2,337 tickers/46,740 candles/max20/invalid0, SHA `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`; US first MISS HTTP200 client13.696s (headers1.779s), gzip2,443,488B/raw11,041,367B, 5,011/98,500/max20/invalid0, SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`. Its matched authenticated server timing was total13.397s, universe1.501s, batch wall4.692s, six queries/one wave, max query4.692s, first gzip byte1.502s, stream11.896s. A second US MISS returned HTTP200 in9.249s (headers2.559s), gzip2,443,064B/raw11,041,367B, same ticker/candle counts and raw SHA. Its matched server timing was total8.893s, universe2.190s, batch wall5.500s, six queries/one wave, max query5.494s, first gzip byte2.208s, stream6.701s. Both MISSes were followed by authenticated timing reads that matched the latest request. Response-cache HITs, with full receive/gunzip/parse and contract checks, completed KR in460ms and US in1.011s; zero invalid tuples/count mismatches, maximum20. Production raw SHA matched the prior deploy, while gzip size varied with streaming flush boundaries.

Compared with the single prior correlated US baseline (14.600s server total, batch wall11.591s, max query11.590s), both aggregate-query production runs were faster: total8.893–13.397s and batch wall4.692–5.500s. This is a positive production signal aligned with the local exact-payload A/B (-3.2% US/-1.6% KR), but it is not a controlled randomized comparison and only two candidate MISSes were observed; concurrent DB load and instance scheduling remain confounders. Keep the candidate deployed and continue production measurements. Revert if paired samples stop showing benefit, resource pressure rises, or any raw JSON/hash/schema mismatch occurs. No public API contract, authentication, migration, or response-cache semantics changed.

### Reduce gzip response-buffer copying — local API candidate

On each export stream, the current path copied every zlib output chunk into a new `Uint8Array`, copied those chunks into a completed response array, then copied that array again when the response cache stored it. The candidate retains each emitted `Buffer`, enqueues the same view, concatenates once at stream completion, and transfers ownership of that completed buffer to the private response cache. Cache reads still return isolated copies; generic cache callers still receive defensive copies by default. No gzip settings, payload, DB batching, or response headers change.

Local `scripts/dev-server.mjs` with localhost V184 recent-cache fixtures; compact MISS, eight sequential requests per market/version, first request excluded: US median client elapsed545→510ms (-6.4%), KR255→256ms (+0.4%, effectively flat). All baseline/candidate responses were HTTP200/MISS and had identical raw JSON SHA and gzip size: US raw11,354,739B/gzip2,428,345B/SHA `b940b5bd1e6ac88d91d09e7ae367889382d83c833536c09eca57a81326459abe`, 5,012 tickers/99,486 candles; KR raw5,181,748B/gzip1,018,694B/SHA `59a36a554f4e310a9ae65980d5a5949f5c218d8746cbb985379c237cbc27fa77`, 2,352/46,996. Every row passed ticker/marketCap/daily.candles/returnedCount, exact eight-field tuple, max20 and invalid0 checks. The underlying US fixture derives trading_value as close*volume because local source schema predates the column. The route and response-cache focused suites passed22/22, including cache read isolation after ownership transfer.

This is a local performance signal; server phase timings vary with database/cache state and client latency includes networking. Temporary cache tables were confirmed absent, dropped, and verified absent; dev server stopped, `.env.local` copy removed, response-cache TTL/grace restored to60s, and generated Next config restored.

#### Deployment and production verification — gzip buffer ownership

`npm run deploy:verify` passed locally and again in GitHub Actions: 288 test files passed/1 skipped, 1,686 tests passed/3 skipped, typecheck/build/runtime smoke and docs/API/security/KIS/cron audits passed. Commit `80d91c0fc40d60ba8bde59499da4ab923a1f5aad` was pushed to `oci`; GitHub Actions run [46011783061](https://github.com/pjtss/StockMan/actions/runs/46011783061) completed verification, packaging, upload, and activation successfully. Post-deploy health returned HTTP200.

Sequential compact gzip MISSes, full download/decompression/JSON parse and API contract validation: KR HTTP200 in3.320s (headers193ms), gzip1,050,532B/raw5,142,281B, 2,337 tickers/46,740 candles/max20/invalid0, SHA `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`; US HTTP200 in5.728s (headers503ms), gzip2,443,063B/raw11,041,367B, 5,011/98,500/max20/invalid0, SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`. Authenticated US timing record matched this MISS: total5.568s, universe344ms, six batch queries in one wave, batch wall3.897s, max query3.897s, first gzip byte345ms, stream5.224s. Sequential response-cache HITs passed the same schema/hash checks: KR460ms, US531ms. Hashes and gzip bytes matched MISS to HIT exactly, and raw SHA matched the previous deployment.

Production US MISS latency is lower than the previous deployed aggregation candidate's two samples (9.249s and13.696s client elapsed; latest server total8.893s), and aligns with the local US median improvement (-6.4%). KR local result was effectively flat (+0.4%) and only one current production MISS per market was sampled; networking, query cache state and instance scheduling confound the comparison. Treat this as a positive initial signal, not proof of causal speedup. Keep deployed and gather more correlated MISS samples. Revert if repeat samples regress, cache isolation differs, gzip/JSON contract or raw hash changes, or resource pressure rises. No API contract, authentication, migration, or cache-read semantics changed.

### Per-ticker candle JSON summary — local API candidate

The production MISS query currently performs one index lookup and JSON aggregation for each ticker's up-to-20 cached candle rows. A read-only local SQL A/B compared that query with a per-ticker JSON summary join using 1,000 eligible US common stocks / 19,777 recent-candle rows. Eight alternating query samples returned the exact same complete batch JSON SHA (`7654aea31887492e337f2a86faa0b9366ae323d754e93fba3f4e4ab01e025d9f`): existing lateral query median108.5ms; precomputed summary join84ms (-22.6%). This is PostgreSQL query time only, not full gzip route latency. An alternative that aggregated all 20k candles across the batch in one query was slower and was rejected. Local source lacks `trading_value`, so the disposable profiling fixture used `close*volume`, matching the established fallback.

Candidate schema V185 stores compact and full candle arrays plus latest date/update/count per market/code. The migration backfills from V184's bounded, validated recent-candle tables. Existing candle cache writes update/delete the summary in the same statement/transaction; the public API joins one summary row per ticker, no longer reading and aggregating 20 candle rows per request. The universe query also drops its per-request `pg_attribute` lookup. Raw payload field order/types and the existing gzip response/cache contract remain unchanged. The writer's local one-ticker microbenchmark was 1ms baseline versus2ms candidate median over12 alternating samples, an approximately1ms absolute update cost; this does not establish production write-path impact.

Focused route/cache tests passed21/21. The V185 migration executed against rollback-only temporary table fixtures (US1,000/KR1,000 requested ticker sets); every summary had1–20 entries and JSON array lengths matched `returned_count`, then rollback confirmed no persistent relation remained. The real writer SQL executed against a temporary US fixture and produced20 compact/full entries with matching count/date. Full `npm run deploy:verify` passed: 288 test files passed/1 skipped, 1,686 tests passed/3 skipped, typecheck/build/runtime smoke, docs/API/security/KIS/cron audits passed.

#### Deployment and production verification — per-ticker summary

Commit `1d75c96c29d51d3969296b9006bb1b67d28d87b7` was pushed to `oci`; [OCI workflow 46016784797](https://github.com/pjtss/StockMan/actions/runs/46016784797) passed verify, packaging, upload, Flyway activation, and app activation. The V185 table migration completed as part of activation. Production health returned HTTP200.

Compact gzip MISSes passed full receive, gunzip, JSON parse, ticker/marketCap/daily, eight-field tuple, returnedCount, max20 and invalid-row checks. KR completed in2.394s with gzip1,050,532B/raw5,142,281B, 2,337 tickers/46,740 candles, SHA `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`. US compact #1 completed in18.548s client; its correlated server timing was total18.491s, universe265ms, batch wall1.891s, max query1.889s, first gzip byte267ms, stream18.226s. US #2 completed in4.308s client; matching server timing was total3.338s, universe125ms, batch wall2.118s, max query2.117s, first byte130ms, stream3.212s. After cache expiry, a STALE response completed in1.463s while triggering a background refresh; the matched refresh MISS took6.414s server-side (universe940ms, batch wall3.777s, max query3.775s, first byte992ms, stream5.472s). A following HIT returned the refreshed gzip bytes in657ms. Across all these responses US had 5,011 tickers/98,500 candles, raw11,041,367B, SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`; gzip sizes varied with stream flush boundaries. Compact HITs also passed for KR467ms and US534ms.

Full-format gzip MISSes also passed object-candle shape and metadata checks: KR2.018s, gzip1,222,921B/raw8,907,188B, 2,337/46,740, SHA `6ca5306267a18c2d2368a9d2dfa51487730e4e8733a016f02fda907f8113f1a6`; US17.627s client, gzip2,805,510B/raw18,964,448B, 5,011/98,500, SHA `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`. Correlated US full timing was total17.398s, universe6.353s, batch wall6.386s, max query6.384s, first byte6.457s, stream11.041s. Every record stayed at20 candles or fewer, with zero invalid rows and count mismatches.

The US summary-query production batch wall was1.891s,2.118s,3.777s (median3.777s), versus the single immediately prior deployment sample3.897s; this is a small initial DB-phase improvement and is less than the local SQL-only improvement (-22.6%). Candidate total server times were18.491s,3.338s,6.414s (median6.414s) versus the prior deployment's single5.568s sample. The unusually long18.226s stream and full-format6.353s universe query show substantial operational variance. Since one baseline sample cannot support a controlled comparison, do not claim an end-to-end speed win yet. Keep the schema/code deployed while gathering more matched samples: local SQL and two of three compact production MISSes were faster, the data hash/schema stayed stable, and current evidence cannot distinguish host/query-load noise from a total-latency regression. Revert if additional correlated samples continue to show slower completion or if candle writes/summary consistency regress. No public API shape, gzip method, authentication, or cache headers changed.

#### Post-deploy fresh-cache MISS recheck — 2026-11-27

The active OCI release still reports healthy (`GET /api/health` HTTP200). After waiting beyond the process response cache's 60-second fresh TTL, public compact downloads returned `X-Public-Daily-Export-Cache: MISS` for both markets. End-to-end client time to full body was KR2.401s (1,050,532 gzip bytes) and US3.310s (2,442,647 gzip bytes). Both had gzip magic. These new gzip byte hashes differ from previous requests because streaming flush boundaries can vary; they are not raw JSON hashes and do not prove payload equality. This probe intentionally did not claim schema verification because it only checked response bytes/header/magic; the earlier full contract checks remain the authoritative payload validation for this release. No deployment or server-side cache reset was needed. The MISS timings are faster than earlier same-release outliers, but sample/cache/network/DB state are not controlled, so they reinforce variance rather than prove an end-to-end gain. Use the authenticated server timing correlation before attributing the improvement to any code path.

The follow-up documentation release `2f6d5af2` was activated by [OCI workflow 46020645902](https://github.com/pjtss/StockMan/actions/runs/46020645902), with remote verify, packaging, upload, and activation all successful. Post-activation `/api/health` returned HTTP200. Fresh-process compact gzip MISS downloads were fully received, gunzipped, and parsed: KR3.309s, gzip1,050,532B/raw5,142,281B, 2,337 tickers/46,740 candles; US3.807s, gzip2,442,647B/raw11,041,367B, 5,011 tickers/98,500 candles. Both responses had `application/gzip`, compact `tuple-v1` with eight fields, ticker/marketCap/daily objects, matching `returnedCount`, maximum20 candles, invalid0, and mismatch0. Raw SHA-256 matched the previously validated production payload for each market (`1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4` KR; `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228` US). This establishes output parity and successful deployment, not a causal speed improvement; compare with matched server phase timings before attributing the ~3–4 second observations.

#### Request-correlated server timing recheck — 2026-11-27

To separate origin processing from client completion, each compact GET was followed immediately by the existing cron-authenticated `exportTimingsOnly=true` diagnostics read. No credentials were logged or returned to the public caller. The completed timing record's market, request time window and gzip byte count matched the public response; downloaded bodies were gunzipped and parsed to confirm their raw payload sizes. The background refresh case was matched by its newly completed request ID and gzip byte count.

| Market / path | Public response | Client elapsed | Server total | Universe | Batch queries / waves | Batch wall / summed duration / max query | First gzip byte | Stream | gzip bytes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| US direct MISS | MISS | 15.970s | 9.933s | 1.374s | 6 / 1 | 5.918s / 29.651s / 5.917s | 1.394s | 8.554s | 2,442,647 |
| US stale-triggered background refresh | client STALE 1.364s; refresh MISS completed afterward | — | 3.967s | 0.176s | 6 / 1 | 2.306s / 8.635s / 2.305s | 0.177s | 3.791s | 2,442,647 |
| KR direct MISS | MISS | 2.545s | 2.111s | 0.288s | 5 / 1 | 1.287s / 5.281s / 1.286s | 0.290s | 1.823s | 1,050,532 |

The first US public MISS had the same gzip size and raw payload as the later matched background refresh, while its server total differed by about6.0 seconds; the client additionally took about6.0 seconds longer than the first server total. KR's client/server difference was0.434s. This shows that a single public elapsed time mixes process scheduling, streaming/network delivery and backend query work, and that US server work itself varied substantially between adjacent requests. The authenticated timing buffer is process-local; a missing match can still occur if the public route and diagnostic GET land on different app instances. Do not treat response elapsed alone as a database or gzip benchmark. Current sample does not justify a new query/concurrency/gzip change; continue collecting matched MISSes and prioritize repeated batch-wall and first-byte improvements while holding raw JSON SHA and max20 contract constant.

### Gzip level tradeoff probe — 2026-11-27

The validated production US compact raw payload (11,041,367B, SHA-256 `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`) was recompressed offline with Node.js v24.14 zlib, holding `windowBits=13`, `memLevel=9`, `Z_DEFAULT_STRATEGY`, and chunk size constant. Each output was gunzipped and compared byte-for-byte with the source. Interleaved level1/3/6/9 runs (9 rounds, first2 excluded) gave warmed gzip CPU medians63.024/72.885/124.964/150.747ms and sizes2,891,250/2,819,230/2,514,048/2,442,640B. A focused 7/8/9 run (15 rounds, first3 excluded) gave medians135.071/150.367/150.688ms and sizes2,451,303/2,443,368/2,442,640B. Level7 saves15.6ms CPU (-10.4%) but adds8,663B (+0.35%) over level9; level8 has no measurable CPU advantage over level9 and adds728B. Level1 saves87.7ms but adds448,610B (+18.4%).

The CPU benchmark alone is not the API end-to-end path. A local `scripts/dev-server.mjs` attempt with the required `.env.local` injection failed at the first route query because localhost PostgreSQL does not have production migration V185's `public_daily_export_candle_summaries` relation. No schema was added to the local database; the server was stopped, temporary `.env.local` removed, response-cache TTL/grace restored to60s, and generated Next config restored. Because the full-route local A/B could not run and the potential level7 CPU saving is only about16ms while the US server/request variance is seconds, retain level9. No gzip setting or API code changed and no candidate was deployed. Reconsider only with a valid local V185 fixture or matched production A/B showing lower full response time without meaningful transfer penalty.

### Gzip level 7 full-route candidate — 2026-11-27

To resolve the missing V185 fixture without modifying the existing 7.4GB `stockman` database, a separate empty UTF-8 scratch database was created. Only eligible universe rows, matching fundamentals, and bounded recent-candle JSON summaries were copied into it. The existing DB was used read-only. The current project dev server ran against that scratch DB with local response-cache TTL/grace temporarily set to1ms so every sample was a MISS. Compression level9 and level7 were compared in sequential blocks A9→B7→B7→A9→B7→A9→B7; each block made seven requests per market/format and excluded its first request. All bodies were fully received, gunzipped and parsed; `ticker`/`marketCap`/`daily`, compact eight-field tuples, `returnedCount`, max20, and exact per-market/format raw SHA were checked.

| Market / format | Level9 block medians | Level7 block medians | Median of blocks: 9 → 7 | Gzip bytes: 9 → 7 |
| --- | --- | --- | ---: | ---: |
| KR compact | 273 / 234 / 258ms | 214 / 234 / 229 / 258ms | 258 → 231.5ms (-10.3%) | 1,018,694 → 1,035,781 (+1.68%) |
| KR full | 291 / 277 / 293ms | 282 / 270 / 267 / 273ms | 291 → 271.5ms (-6.7%) | 1,170,899 → 1,197,995 (+2.32%) |
| US compact | 477 / 476 / 461ms | 448 / 465 / 451 / 429ms | 476 → 449.5ms (-5.6%) | 2,426,206 → 2,446,080 (+0.82%) |
| US full | 572 / 573 / 572ms | 567 / 537 / 555 / 543ms | 572 → 549ms (-4.0%) | 2,761,069 → 2,775,337 (+0.52%) |

Level9 and level7 raw SHA were identical for every route: KR compact `59a36a554f4e310a9ae65980d5a5949f5c218d8746cbb985379c237cbc27fa77`, KR full `3b7ca8f0dc01898dedfc31eca1207dbcdcb9a81aae721ac752bd5bee016b5aef`, US compact `c19092639fa2ea307d81e32ff5e656c834eef8a6e287c21047902fa088a13905`, US full `ff3e8fab0e4ecb085dbd2de353a6f7f7f8777f503e86cd22c7219b1cb407a60b`. Scratch counts were KR2,352 tickers/46,996 candles and US5,012/99,486; the local KR source does not expose `trading_value`, so that disposable fixture used the existing `close*volume` fallback. These are local API end-to-end results, not production guarantees. Cleanup dropped the scratch database, stopped the dev server, removed its temporary `.env.local`, restored cache TTL/grace to60s, and restored generated Next config.

The repeated local MISS result supports trying level7 because speed is the priority and gzip growth stayed below2.4%. Before deployment the active production level9 compact baseline was measured with the existing authenticated timing diagnostics: KR client3.156s/server2.849s, gzip1,050,532B, 2,337 tickers/46,740 candles; US client3.968s/server3.768s, gzip2,442,647B, 5,011/98,500. Both were gzip-decoded and passed the compact tuple, count and max20 checks; raw SHA matched the validated production hashes. Change only the gzip level from9 to7, deploy, then compare fresh production MISS completion, server phases, bytes and raw SHA. Roll back to9 if production end-to-end speed regresses materially or payload parity fails.

### Gzip level 7 production deployment — 2026-11-27

Commit `815f46c3` deployed successfully in [OCI workflow 46031835121](https://github.com/pjtss/StockMan/actions/runs/46031835121). The complete deployment gate, standalone package, release upload and server activation passed. The public KR and US compact APIs each returned HTTP200 with `x-public-daily-export-cache: MISS`; the raw gzip bytes were saved with `curl`, gunzipped, parsed and checked for ticker, market cap, compact tuple-v1, returned counts, max20 and invalid rows. Each market payload SHA exactly matched the level9 baseline.

| Market | Level9 baseline client / server | Level7 production MISS 1 client / server | Level7 production MISS 2 client / server | Gzip bytes 9 → 7 (sample 2) | Payload SHA / contract |
| --- | ---: | ---: | ---: | ---: | --- |
| KR | 3.156s / 2.849s | 2.979s / 2.569s (-5.6% client, -9.8% server) | 4.209s / 3.717s (+33.4% / +30.5%) | 1,050,532 → 1,051,479 (+0.09%) | exact SHA parity; 2,337 tickers, 46,740 candles, max20, invalid0 |
| US | 3.968s / 3.768s | 8.040s / 7.795s (+102.5% client, +106.9% server) | 3.271s / 2.947s (-17.6% / -21.8%) | 2,442,647 → 2,451,310 (+0.35%) | exact SHA parity; 5,011 tickers, 98,500 candles, max20, invalid0 |

Correlated phases for MISS1 were KR universe294ms, batch wall1.870s, first gzip byte297ms, stream2.274s; US universe592ms, batch wall3.181s, first gzip byte598ms, stream7.203s. A second pair of MISSes after the documentation deployment restarted the server: KR client4.209s/server3.717s with universe1.205s, batch wall1.691s, first byte1.285s, stream2.512s; US client3.271s/server2.947s with universe543ms, batch wall1.573s, first byte545ms, stream2.403s. Thus the earlier US slow result did not repeat, and the second US sample was faster than its level9 baseline; KR's second request was slower alongside a 1.205s universe query. Subsequent STALE/HIT requests are excluded from MISS comparison; their bodies also passed gzip/JSON/SHA and max20 checks. These are still two candidate MISSes against one older baseline sample under uncontrolled server load, so do not claim a causal production speedup. Keep level7 provisionally because the repeated local full-route A/B favored it, both markets preserved exact payload SHA, compressed-size growth stayed below0.4%, and the slower US result did not repeat. Continue collecting matched MISS timings; if KR/US regressions persist under comparable query phases, restore level9 and deploy it. API shape, market selection, authentication and daily-candle limit did not change.

### Eliminate response-cache HIT body copies — candidate

The cached gzip bytes are immutable after insertion. Before this candidate, every HIT/STALE lookup copied the full byte array and the `Response` byte-body path copied it again. With production-sized compressed payloads downloaded from the live API (KR1,051,479B; US2,451,310B), an interleaved in-process microbenchmark drained100 responses per block across10 blocks: `source.slice()` + `new Response(bytes)` medians were KR58.434ms and US174.492ms; `new Response(source)` was KR59.700ms/172.717ms; a `ReadableStream` that enqueues the same immutable cache buffer was KR0.477ms/US0.434ms. This isolates body construction and in-process consumption, not network throughput or a full Next route, so use it only as a candidate signal.

The cache getter retains its default defensive-copy behavior for all callers and adds an explicit `copyBytes:false` option used only by the public exporter. The HIT/STALE API response now enqueues the borrowed immutable buffer as a single stream chunk, avoiding cache-read and Response-body copies. This uses Next.js Route Handler's Web `Request`/`Response` streaming model and Node.js's stable global `ReadableStream` implementation ([Next.js Route Handlers](https://nextjs.org/docs/15/app/getting-started/route-handlers-and-middleware), [Node.js globals](https://nodejs.org/api/globals.html)). Focused route/cache tests passed23/23, including cache read isolation and stale/HIT payload parity. Next verify full build/tests, deploy, and measure actual production HIT full-body times for both markets; require HTTP200, same raw payload SHA, gzip parse, max20, and valid schema. If production time or buffer integrity regresses, restore the copied Response path and redeploy. No MISS compression, SQL, cache TTL, headers, or API shape changed.

#### Deployment and production HIT check — 2026-11-28

Commit `2c2d7aed` deployed successfully in [OCI workflow 46038607290](https://github.com/pjtss/StockMan/actions/runs/46038607290). The full remote verify, standalone package, upload and activation passed. Immediately after activation, each compact API was requested until a MISS warmed the cache and then returned HIT. Warm request times were KR3.665s / US4.409s; first HIT times were KR0.707s / US0.604s. Eight additional full-body HIT requests per market all returned HTTP200 and passed gzip decode, JSON/schema, ticker/marketCap/daily, exact eight-field tuple, returnedCount, max20, invalid0 and raw SHA checks. The repeated HIT median/range was KR0.658s (0.442–1.118s) and US0.634s (0.551–1.199s). Gzip bytes and raw payloads remained KR1,051,479B / 5,142,281B / SHA `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`; US2,451,310B / 11,041,367B / SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`.

The prior copied-response deployment had opportunistic HIT samples (KR n=4 median0.446s, US n=5 median1.079s); the new release is faster in that small US comparison but slower in KR. These are sequential, unpaired samples with network and instance variance, so they do not establish a causal full-response latency gain. Keep the candidate as a CPU/copy reduction only: the production-sized in-process benchmark reduced body construction/drain work from58.4ms→0.48ms per100 KR responses and174.5ms→0.43ms per100 US responses. Continue collecting comparable HIT response times; revert if production server/CPU throughput or payload correctness regresses. Next focus on reducing MISS first-byte and DB batch wall time, which dominate the remaining multi-second path.

### 운영 US full MISS DB activity sample — 2026-11-28

실제 공개 `format=full` API 요청 1회를 cache MISS로 실행하고, 실행 중 인증된 `exportActivityOnly=true` 진단을 약250ms 간격으로 표본화했다. HTTP200, gzip 해제/JSON 파싱, ticker 5,011개, candle 98,500개, 최대20개, invalid0을 확인했다. Raw JSON은18,964,448B이며 이전 검증과 같은 SHA-256 `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`; gzip은2,854,541B였다.

이 요청의 client 완료시간은19.317s, server total은18.689s였다. 종목 universe 조회6.398s, 6개 병렬 candle summary batch의 벽시간8.492s 및 누적 query duration41.896s(최대 query8.491s), first gzip byte6.700s, streaming12.111s였다. 활동 샘플은 총22회였고, 관측 시점 일부에서 exporter 쿼리 4–5개가 wait event 없이 active였으며 한 번 `IO / DataFileRead` 1개가 관측됐다. 따라서 이 한 요청만으로 persistent storage I/O가 주 병목이라고 단정할 수 없고, 실제 SQL 실행 CPU/부하 또는 인스턴스 자원 경합 여부도 이 데이터만으로 분리되지 않는다. `pg_stat_activity`는 순간 활동을 보여주며 `EXPLAIN ANALYZE`는 실제 쿼리를 실행하고 계측 오버헤드를 추가하므로, 이 운영 경로에서 부하를 더하는 실행계획 분석은 수행하지 않았다. PostgreSQL 공식 문서는 [활동/대기 모니터링](https://www.postgresql.org/docs/current/monitoring-stats.html) 및 [EXPLAIN 버퍼/실행시간](https://www.postgresql.org/docs/current/using-explain.html)을 설명한다.

판정: 새 인덱스·batch 크기·동시성 후보는 추가하지 않았다. V185 per-ticker candle summary join은 이미 활성화돼 있고, 직전 local read-only A/B에서 JSONB 요청 키를 `unnest`로 바꾼 방식은 US query median을 약2.8%(약1.4ms) 줄이는 대신 KR을 약0.5% 악화시켜 전체 개선 후보로 기각됐다. 기존 대조의 변동폭과 오늘 샘플의 batch wall8.492s가 커서 이번 한 번의 표본은 최적화 적용 기준을 만족하지 않는다. 후속 후보는 동일 format/응답 SHA와 phase correlation을 유지한 다회 운영 MISS에서 반복적으로 batch wall 또는 universe query를 줄이는 SQL/실행계획 차이가 발견될 때 평가한다. 이번 조사에서 production code, database schema/data, 배포는 변경하지 않았다.

### US 종목 universe ADR/ADS 사전 게이트 — 로컬 read-only 후보

US 종목 universe 6,321행에 대한 실제 기존 쿼리는 `english_name`과 `name` 양쪽에 매번 대소문자 무시 경계 정규식을 평가했다. ADR/ADS/예탁주식 표현이 없는 대다수 행에는 정확 정규식 검사가 불필요하다. 기존 정규식을 최종 판정으로 그대로 유지하되 `lower(name) ~ '(adr|ads|deposit)'`인 경우에만 CASE branch 안에서 평가하는 게이트를 gzip export의 US universe 쿼리에 추가했다. 각 기존 제외 표현은 이 ASCII 키워드 중 하나를 반드시 포함하므로 게이트가 false negative를 만들지 않는다. 다른 API가 공유하는 기존 분류 SQL은 변경하지 않았다. CASE가 불필요한 branch를 평가하지 않는다는 점과 `!~*`의 대소문자 무시 의미는 [PostgreSQL conditional expressions](https://www.postgresql.org/docs/current/functions-conditional.html) 및 [pattern matching](https://www.postgresql.org/docs/current/functions-matching.html)을 기준으로 했다.

로컬 DB의 `BEGIN READ ONLY`에서 기존 predicate와 게이트 predicate를 모든 US 마스터 행에 대조해 판정 불일치0건을 확인했다. eligible output은 양쪽 모두5,012행이며 정렬된 `(market,code,name)` 전체 JSON의 SHA-256이 동일하게 `593a6cf0250168081384e0f3fb0e9f3855b119bf86b3a65d6ec104591b2ffcdc`였다. 별도 descriptor fixture에서도 ADR, ADS, American Depositary/Depository Shares/Receipts, 경계문자, 보통주명 및 유사 부분문자열의 판정이 모두 기존과 같았다.

같은 연결·정확한 universe SELECT·warm local buffer에서 12회씩 번갈아 `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`를 실행했다. 첫2회는 워밍업으로 제외했다. 기존 predicate median은89.74ms, 후보는14.23ms로 query executor 구간이84.1% 줄었다(후보/기존0.159배). 양쪽 모두 shared-buffer read0이었던 sample이다. 이는 로컬 PostgreSQL query-only 결과이며 운영 end-to-end 향상을 증명하지 않는다. 대상 gzip export route test는 US query에서 fast gate와 기존 정규식 branch가 함께 쓰이는지 검사한다.

코드 commit `543bdf47`은 [OCI workflow 46044078463](https://github.com/pjtss/StockMan/actions/runs/46044078463)에서 원격 전체검증, standalone package, upload 및 activation까지 성공했다. 운영 공개 API 사후 검증은 다음과 같다.

| Market / event | HTTP/cache | Client full body | Server total | Universe / batch wall / first gzip byte | gzip / raw bytes | Raw SHA / contract |
| --- | --- | ---: | ---: | --- | --- | --- |
| KR compact MISS | 200 / MISS | 3.202s | 2.955s | 269 / 1,986 / 272ms | 1,051,479 / 5,142,281 | `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`; 2,337 tickers / 46,740 candles / max20 / invalid0 |
| US compact MISS after activation | 200 / MISS | 9.011s | 7.656s | 754 / 3,803 / 760ms | 2,451,796 / 11,041,367 | `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`; 5,011 / 98,500 / max20 / invalid0 |
| US stale response + background refresh | 200 / STALE | 1.270s | refresh 3.076s | 158 / 2,119 / 167ms (refresh) | stale body 2,451,796; refreshed 2,451,310 / raw11,041,367 | same US raw SHA; stale body max20 / invalid0 |
| US compact cold-process MISS | 200 / MISS | 18.470s | 16.906s | 5,990 / 6,923 / 6,182ms | 2,451,722 / 11,041,367 | same US raw SHA; 5,011 / max20 / invalid0 |
| US compact HIT after MISS | 200 / HIT | 0.691s | — | — | 2,451,722 / 11,041,367 | same US raw SHA; 5,011 / max20 / invalid0 |

US candidate 운영 universe phase는 세 MISS/refresh 표본에서754ms,158ms,5,990ms였고 중앙값754ms/범위158–5,990ms다. 직전 배포의 단일 compact 표본은897ms였지만 표본 수와 인스턴스/DB 상태가 통제되지 않아 운영에서의 인과적 universe-query 개선이나 전체 API 완료시간 개선을 주장하지 않는다. 오히려 5,990ms cold-process 표본은 인스턴스/DB 지연 변동이 계속 크다는 점을 보여준다. 로컬에서는 exact predicate A/B가 반복적으로84.1% 빨랐고 운영 응답 데이터·티커 수·SHA·gzip contract가 그대로여서 변경은 유지하되, 다음 운영 비교에서 동일 process/phase가 반복적으로 나빠지거나 payload 판정이 달라지면 기존 predicate로 되돌린다. 다음 후보는 이 API의 query/per-process 상관관계를 여러 fresh MISS에서 더 모으고, 대형 US batch 실행구간과 stream duration을 별도로 줄일 근거가 있을 때만 적용한다.

### gzip windowBits 13→12 — 운영 payload stream replay 후보

2026-11-28에 실제 운영 compact API gzip을 받아 raw payload SHA를 검증한 뒤 동일 Node.js v24.14.0에서 기존 exporter write pattern으로 재압축했다: level7, `memLevel` KR8/US9, `Z_DEFAULT_STRATEGY`, chunkSize64KiB, 처음 `[` write/flush, KR500·US1,000 ticker 크기의 raw JSON item group, 마지막 `]`. 각 후보 출력은 gunzip해 production raw buffer와 바이트 단위로 같음을 확인했다. 이는 정확한 운영 payload와 exporter의 gzip 입력 묶음을 사용한 압축 스트림 replay이지, Next.js/DB 전체 API A/B는 아니다.

US는 windowBits13/12 총12회씩 interleave 후 첫2회 제외 시 중앙값161.204/142.271ms(-11.7%)였고 gzip 크기는2,451,310→2,454,714B(+3,404B,+0.14%)였다. raw payload는11,041,367B, SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`로 동일했다. KR은 각14회 중 첫2회 제외 중앙값84.904/72.270ms(-14.9%), gzip1,051,479→1,043,357B(-8,122B,-0.77%); raw5,142,281B, SHA `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4` 동일했다.

두 시장에서 압축 CPU가 줄고 bytes도 0.14% 안에서 유지/감소해 `windowBits=12` 후보를 채택했다. 공식 Node.js v22 문서는 windowBits 감소가 일반적으로 압축률을 낮출 수 있고 level이 속도에 가장 큰 영향을 준다고 설명한다([zlib memory/performance tuning](https://nodejs.org/download/release/v22.18.0/docs/api/zlib.html#memory-usage-tuning)). 운영 API 전체 완료시간에 미치는 영향은 이 압축 replay만으로 확정하지 않는다. 배포 후 KR/US fresh compact MISS와 해당 server timings를 확인하고 gzip 해제·JSON/schema·max20·raw SHA를 검사한다. 운영 단계에서 반복적인 전체 지연/크기 회귀가 나타나면13으로 복귀한다. 구현·focused/full verification·OCI 배포 결과와 실제 API 측정값은 뒤에 이어 기록한다.

#### 배포 및 운영 API 사후검증 — 2026-11-28

Commit `a5000d93f63ae1a3aa2f93b247b2af3df0c0b2e1`을 `oci`에 배포했다. [OCI workflow 46049641432](https://github.com/pjtss/StockMan/actions/runs/46049641432)는 전체 `npm run deploy:verify`, standalone 패키징, release 업로드 및 activation 성공으로 완료됐다.

활성화 후 무인증 public compact gzip GET을 순차 실행해 전체 본문을 수신하고 gunzip/JSON 파싱 후 schema·봉 상한·원문 SHA를 확인했다. 두 요청은 response cache HIT이라 여기의 client elapsed는 캐시된 본문 다운로드 시간이다.

| Market | HTTP/cache | Client full body | gzip / raw bytes | Tickers / candles | max candles | Raw SHA-256 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| KR compact | 200 / HIT | 471ms | 1,043,357 / 5,142,281 | 2,337 / 46,740 | 20 | `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4` |
| US compact | 200 / HIT | 307ms | 2,454,714 / 11,041,367 | 5,011 / 98,500 | 20 | `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228` |

Both returned `application/gzip`; every row retained ticker, marketCap and daily data; `tuple-v1` candles had eight fields and no ticker exceeded20 candles. Raw payload hashes exactly match the validated preceding release. The endpoint's authenticated diagnostic buffer showed a recent KR MISS timing (total13.202s, universe3.416s, batch wall7.388s, first gzip byte3.503s, stream9.785s) and US timing (total3.355s, universe624ms, batch wall1.975s, first byte639ms, stream2.730s) with matching market and gzip length. Those records cannot be request-correlated to the public HIT GET by request ID, so they are not paired here as its generation duration and do not establish an end-to-end speed change. Production full-route speed remains unproven; next comparison should use a fresh compact MISS and an immediately matching diagnostic `requestId`/gzip-byte record per market.

After the documentation release activated, a new process produced fresh compact MISSes for KR and US. Each public response was followed immediately by the cron-authenticated timing diagnostics; market, gzip bytes and request timestamps matched the MISS records. Both payloads were gunzipped/parsed and retained the raw hashes, schema, tuple count and max20 contract above.

| Market | HTTP/cache | Client full body | Server total | Universe / batch wall | First gzip byte / stream | gzip bytes |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| KR compact | 200 / MISS | 2.705s | 2.479s | 351ms / 1.675s | 358ms / 2.127s | 1,043,357 |
| US compact | 200 / MISS | 4.259s | 3.988s | 1.020s / 2.236s | 1.021s / 2.968s | 2,454,714 |

The 226ms KR and 271ms US client/server differences include proxy/network delivery and measurement boundaries. This single post-release sample per market is a successful production verification and a useful correlated baseline; it is not enough to attribute end-to-end speed change to `windowBits=12`. Keep gathering fresh MISSes and compare correlated phase medians against the preceding release before another route/query candidate is accepted.

### Market universe process cache — 5 minute speed candidate

The compact gzip API response cache lives for60s and is keyed by market plus format, while the eligible ticker/name list is identical for `compact` and `full`. Before this candidate, each response-cache MISS executed the same ordered common-stock universe SELECT before starting gzip or candle batch queries. Two fresh post-deployment compact MISSes per market were correlated with authenticated timing records by request time and exact gzip bytes:

| Market | Client full body | Server total | Universe query | Batch wall | First gzip byte | Stream | gzip bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| KR sample A | 2.705s | 2.479s | 351ms | 1.675s | 358ms | 2.127s | 1,043,357 |
| KR sample B | 5.910s | 1.929s | 180ms | 1.198s | 223ms | 1.746s | 1,043,357 |
| US sample A | 4.259s | 3.988s | 1.020s | 2.236s | 1.021s | 2.968s | 2,454,714 |
| US sample B | 4.736s | 3.485s | 775ms | 2.008s | 777ms | 2.709s | 2,454,714 |

Each response had HTTP200/MISS, valid gzip and compact tuple-v1 JSON, ticker/marketCap/daily, eight candle fields, max20, and stable market raw SHA. The two-sample universe-query median was KR265.5ms and US897.5ms; each request's overall server/stream time also varied substantially. A successful 5-minute process cache can skip that SELECT for subsequent misses, including a different output format, and single-flight simultaneous loads by market. It retains only non-empty successful master results; an empty result or database error remains uncached and the API stays fail-closed.

The candidate caches only the verified ordered `(market, code, name)` universe per market for at most300s. Candle summaries and market-cap snapshots continue to be read from PostgreSQL on every response MISS. A stock enable/product/name change may therefore take up to five minutes to appear in the export. This is bounded staleness, aligned with the existing five-minute stored-scope cache in `lib/us-top-rising-universe.ts`; it is the main correctness risk. Authenticated request timing now includes `universeCacheStatus` (`MISS`, `HIT`, `COALESCED`) so a production check can verify the SELECT is skipped without exposing details in the public API.

Focused route/cache tests passed24/24 after updating stale-refresh expectations to assert that a valid universe cache reuses the keys while still querying current candle/fundamental summaries. Full `npm run deploy:verify` passed (289 test files passed/1 skipped, 1,691 tests passed/3 skipped; typecheck, docs/API/security/KIS/cron audits, production build, standalone and Chrome smoke). Commit `2b7dc396` deployed through [OCI workflow 46056119927](https://github.com/pjtss/StockMan/actions/runs/46056119927), whose verify, package, upload and activation steps all succeeded.

#### Post-deploy same-format MISS verification — 2026-11-28

After activation, sequential compact and full requests were issued per market. The first compact MISS loaded the universe (`MISS`); the next full-format MISS for the same market had `universeCacheStatus=HIT` and `universeQueryMs=0`. After waiting beyond the response cache's120s fresh+stale window but less than the universe cache's300s TTL, compact was requested again. Both were new compact response-cache `MISS`es, but the eligible universe was reused (`HIT`, query0ms), confirming the cache survives across response formats and response-cache expiry.

| Market / same format | First compact MISS: client / server | Universe / batch wall | First byte / stream | Repeat compact MISS: client / server | Universe / batch wall | First byte / stream | gzip bytes / raw SHA unchanged |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| KR | 4.173s / 3.203s | 205ms / 1.914s | 215ms / 2.996s | 1.776s / 1.443s | 0ms / 1.013s | 1ms / 1.443s | 1,043,357 / `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4` |
| US | 3.264s / 3.028s | 115ms / 2.188s | 116ms / 2.914s | 4.055s / 3.967s | 0ms / 1.647s | 2ms / 3.967s | 2,454,714 / `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228` |

KR's same-format client/server times were 57%/55% lower on the cached-universe MISS. US batch wall was25% lower, but server total was31% higher because the stream interval was longer; client time was24% higher. This pair does not prove a cross-market end-to-end gain and shows continued runtime/network variation. The unambiguous optimization result is that the repeated MISS skipped the master-universe SQL entirely on both markets (205ms KR/115ms US in the immediate baseline pair), while current candle and market-cap summary queries still ran. At the same process, full-format MISSes also reported universe HIT/0ms: KR server1.906s and US2.911s. Every response returned HTTP200/application-gzip; compact raw hashes remained exact; counts were KR2,337/46,740 and US5,011/98,500, with max20, all compact tuples of length8 and full-format candle objects valid. No stable total API speed claim is made from these small sequential samples.

Retain the five-minute cache provisionally because it eliminates a repeated eligible-master read without changing the public payload and the downstream candle/fundamental reads still run. Remaining risk is the bounded five-minute propagation delay for active/product/name changes. Existing focused cache tests enforce the 300s expiry, empty/error fail-closed behavior and single-flight; continue production timing samples and remove the cache if propagation expectations or repeated end-to-end results contradict this tradeoff.

### 2026-11-28 — Follow-up compact MISS phase measurements and gzip tuning rejection

Two further production read-only observations were correlated with the authenticated process timing buffer. KR compact MISS returned HTTP200/application-gzip in1.378s client time (329ms headers), gzip1,043,357B/raw5,142,281B, 2,337 tickers/46,740 candles/max20 and the unchanged raw SHA above. Its matched server record was1.053s total, universe176ms, five batch queries/one wave, batch wall482ms, first gzip byte178ms and stream876ms. US compact returned a stale cached response in1.438s while its process-local background refresh completed: server2.910s, universe347ms, six batch queries/one wave, batch wall1.647s, first gzip byte348ms and stream2.563s. The gzip body was2,454,714B/raw11,041,367B, 5,011 tickers/98,500 candles/max20, raw SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`. Because the public US response was `STALE`, its 1.438s is not the refresh duration; the authenticated timing record describes the background regeneration. The activity samples were short and captured no non-null PostgreSQL wait event.

A US full-format public MISS with active-query sampling returned HTTP200/application-gzip: client6.654s, headers1.126s, gzip3,274,845B/raw18,964,448B, 5,011 tickers/98,500 candles/max20, raw SHA `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`. The correlated server timing was6.152s total, universe825ms, six queries in one wave, batch wall3.806s, summed query duration17.686s, max query3.806s, first gzip byte834ms and stream5.326s. During four activity samples, five active exporter queries had null wait events; no I/O wait was seen in that interval. This is one request and does not establish whether PostgreSQL CPU, instance scheduling or other load dominates. It does show that the batch query phase remains a relevant MISS target, while compression itself is only a small part of the observed wall time.

#### Compact row-serialization SQL candidate — rejected

On a disposable UTF-8 PostgreSQL scratch database populated from the current compact gzip payloads, six interleaved warm samples per market compared the current `row_to_json(payload)::text` batch projection with `json_build_object('ticker', payload.ticker, 'marketCap', payload."marketCap", 'daily', payload.daily)::text`. Parsed JSON values and field order matched. However, the candidate was slower in the warmed query-only median: KR82.1→102.2ms (+24.5%), US108.5→110.4ms (+1.8%). The candidate also changes whitespace and increases raw output about0.36%; static gzip size changed by only a few hundred bytes in either direction. Reconstructed baseline raw hashes were not byte-identical to the source API payload after the scratch database round trip, so this is a local query-phase screen rather than exact production-route A/B. The scratch database was dropped. Do not replace the current serializer based on this result.

A second variant manually concatenated the three `json` fragments with the same root-key punctuation as `row_to_json`, avoiding the whitespace change. With raw-preserving source inserts, the baseline and candidate generated byte-identical full compact bodies and matched the source production raw SHA for both markets. Eight interleaved query samples after two warmups were still slower for manual concatenation: KR80.6→87.9ms (+9.1%), US127.6→140.9ms (+10.3%). This stronger parity check confirms that a faster-looking outer JSON constructor is not a useful query optimization here; retain `row_to_json`.

#### Gzip level and strategy replay — keep level7/default strategy

Exact production compact raw bodies were replayed through the exporter batch write pattern on Node.js v24.14.0 with `windowBits=12`, the current market `memLevel`, and 64KiB chunks. Each gzip was decompressed and compared byte-for-byte to the production raw input. Node's official zlib options list `Z_DEFAULT_STRATEGY`, `Z_RLE`, `Z_HUFFMAN_ONLY`, `Z_FIXED` and `Z_FILTERED` as supported strategies ([Node.js v22.18 zlib documentation](https://nodejs.org/download/release/v22.18.0/docs/api/zlib.html#class-options)).

| Strategy / level | KR CPU median vs current | KR gzip bytes vs current | US CPU median vs current | US gzip bytes vs current |
| --- | ---: | ---: | ---: | ---: |
| `Z_RLE`, level7 | -33.0% | +183.72% | -28.3% | +163.19% |
| `Z_HUFFMAN_ONLY`, level7 | -38.5% | +183.78% | -36.9% | +163.09% |
| `Z_FIXED`, level7 | -1.5% | +42.02% | +0.2% | +41.48% |
| `Z_FILTERED`, level7 | +10.9% | +2.52% | +4.0% | +1.57% |
| default, level5 | -11.7% | +2.07% | -7.9% | +1.96% |
| default, level6 | -2.9% | +1.91% | -2.2% | +1.89% |
| default, level7 (current) | baseline | baseline | baseline | baseline |

Levels1/3 reduced compression CPU by31.6–44.1% but increased gzip sizes16.7–21.1%; levels8/9 took longer while saving at most0.12% in bytes. Level5 is the closest speed candidate, but its compression CPU saving is only about9–12ms per compact payload in this replay, while it adds roughly21KB KR /48KB US to transfer. The production compact server time is measured in seconds and cache HITs avoid compression entirely, so no reliable end-to-end win is established. The strategy/level candidate was not applied; gzip remains a single gzip stream at level7 with the default strategy. These are stream replay results, not production API A/B. A future compression change requires a repeated production MISS comparison showing lower total response time, not only faster compressor CPU.

No production code, schema, data, or deployment changed during these follow-up measurements. The existing response contract and gzip level7/default strategy remain active.

#### 2026-11-28 production response-cache HIT measurements

Read-only GETs to the official production host were measured with a fresh `HttpClient` process. Sequential samples were HTTP200 and used the endpoint's `x-public-daily-export-cache` response header. Initial `Invoke-WebRequest` samples showed KR `MISS` 8.547s followed by `HIT` 0.906/1.131s, and US `MISS` 5.374s followed by `HIT` 0.687/0.690s; the high first-request values are not treated as a controlled baseline because they may include cold connection/client setup. A separate `HttpClient` request per market then returned a verified `HIT` and downloaded the complete gzip body in KR0.449s and US0.318s. These are single observations, not latency percentiles.

Both verified gzip bodies decompressed and parsed as JSON. KR was1,043,769 compressed bytes/5,142,281 raw bytes with2,337 tickers; US was2,454,714/11,041,367 bytes with5,011 tickers. Every entry had `ticker`, `marketCap`, and `daily`; the maximum candle count was20 on both. This confirms that a warm process-local response cache can serve the existing API contract in under half a second in these two network samples. It does not establish multi-instance cache hit rate, a production p95, or MISS improvement. The request-by-request response-generation objective remains governed by cache MISS results; no code or deployment change is justified by these HIT measurements alone.

#### 2026-11-28 response-cache TTL speed candidate

Two request-correlated US production MISS observations were collected. A full-format MISS completed in14.477s client time /13.737s server time (5,011 tickers, gzip3,274,946B/raw18,964,448B, max20). Its matching timing record showed a cold eligible-universe read1,323ms, six batch queries in one wave, batch wall7,979ms (summed query duration39,024ms), first gzip byte1,339ms and stream12,414ms. A compact MISS completed in3.015s client /2.303s server (gzip2,454,714B/raw11,041,367B), with eligible-universe cache HIT/0ms, six batch queries in one wave, batch wall1,177ms (summed duration5,168ms), first gzip byte1ms and stream2,303ms. Both decompressed and parsed, had5,011 tickers, all required fields, and maximum20 candles. The response-cache state was MISS for both; the timing records matched the requests by start-time window and exact gzip bytes. These are two unpaired observations and do not establish a format effect or a repeatable MISS latency distribution.

Earlier complete-body production cache HIT samples were0.318s US and0.449s KR; an earlier repeated eight-sample run had HIT medians0.658s KR and0.634s US. Since a MISS can cost multiple seconds while a warm HIT only transfers the existing gzip body, the response cache fresh TTL was changed from60s to300s. The existing60s stale grace remains, bounding cached response age to six minutes while background refresh runs. The public schema, gzip format, ticker set and candle limit do not change. This deliberately trades up to five minutes of freshness (six minutes during stale grace) for fewer regeneration requests. Existing `marketCap` and daily metadata timestamps remain in each entry so consumers can inspect source age. The response-cache unit test now enforces the five-minute fresh interval and one-minute stale grace. After deployment, verify a gzip `HIT` more than60s after insertion but before300s, then re-check gzip/schema/max20. Revert to60s if this bounded freshness window is unacceptable or if hit-rate/total response measurements fail to improve.

#### TTL change deployment and production verification — 2026-11-28

Commit `87eeaccd` was pushed to `oci` and deployed successfully by [OCI workflow 46066575552](https://github.com/pjtss/StockMan/actions/runs/46066575552); remote verify, standalone packaging, upload and activation all completed successfully. Local `npm run deploy:verify` also passed (289 test files passed/1 skipped;1,691 tests passed/3 skipped; dependency/API/KIS/cron audits, build, typecheck, standalone HTTP and Chrome desktop/mobile smoke). The worktree's local Next server started through `scripts/dev-server.mjs`, but the configured localhost PostgreSQL database lacks `public_daily_export_candle_summaries`, so that local endpoint returned HTTP500/42P01. No local or production DB schema/data was changed; the server and temporary `.env.local` copy were removed. The production API provided the execution evidence below.

After release activation, public KR and US compact GETs returned HTTP200/`application/gzip`. Both responses were fully downloaded, decompressed and parsed, with `ticker`, `marketCap`, `daily`, and maximum20 candles per ticker. A later sequential pair was measured, then another pair was requested65 seconds later—past the previous60-second fresh TTL but inside the new300-second window. All four returned `HIT`:

| Market | First verified HIT | HIT 65s later | gzip / raw bytes | Tickers | Max candles |
| --- | ---: | ---: | ---: | ---: | ---: |
| KR compact | 0.904s | 0.487s | 1,043,357 / 5,142,281 | 2,337 | 20 |
| US compact | 0.641s | 0.417s | 2,454,714 / 11,041,367 | 5,011 | 20 |

This proves the deployed process can serve the verified gzip snapshots as `HIT` more than60 seconds apart with the existing data contract. It does not establish a multi-instance hit ratio, p95, or a causal reduction in MISS generation time. The intended benefit is fewer MISS regenerations for repeat requests within five minutes; actual hit-rate impact must be assessed from future production request mix. A fresh entry can remain usable through the additional60-second stale grace while background refresh runs.

The report commit `b80167e3` itself triggered a second release through [OCI workflow 46068494826](https://github.com/pjtss/StockMan/actions/runs/46068494826), and remote verify, packaging, upload and activation all succeeded. This was the same application code; activation restarted the process and reset its in-memory cache. Post-activation health was HTTP200. The first KR/US requests were MISS and the immediate follow-ups were HIT; a second pair65 seconds later again returned HIT:

| Market | First MISS | Immediate HIT | HIT 65s later | gzip / raw bytes | Tickers / max candles |
| --- | ---: | ---: | ---: | ---: | ---: |
| KR compact | 2.315s | 0.387s | 0.586s | 1,043,357 / 5,142,281 | 2,337 / 20 |
| US compact | 3.765s | 0.590s | 0.604s | 2,454,714 / 11,041,367 | 5,011 / 20 |

All six responses were HTTP200/application-gzip; bodies decompressed and parsed with `ticker`, `marketCap`, `daily`, and max20. The gzip/raw sizes and ticker counts matched the preceding release. The second release is not an independent TTL code change, but it provides a repeat production check after a fresh process restart. These short samples do not show real-world hit ratio or p95.

### Concurrent US full-format cold MISS query coalescing candidate — 2026-11-28

After the docs-triggered release reset the in-process response cache, two concurrent US `format=full` GETs both arrived as response-cache MISSes. Both responses completed successfully in an overall client wall time of11.149s. Their timing records matched the request start window and exact gzip sizes:

| Request | Server total | Universe status / time | Batch calls / waves | Batch wall / summed duration | First gzip byte / stream | gzip / raw bytes |
| --- | ---: | --- | --- | --- | --- | ---: |
| A | 10.740s | MISS / 2.034s | 6 / 1 | 5.912s / 28.081s | 2.118s / 8.703s | 3,274,760 / 18,964,448 |
| B | 10.431s | COALESCED / 2.022s | 6 / 1 | 5.180s / 29.290s | 2.124s / 8.409s | 3,274,929 / 18,964,448 |

Both were HTTP200, fully gunzipped/parsed, 5,011 tickers with `ticker`/`marketCap`/`daily`, max20. The universe lookup already used single-flight (`MISS`/`COALESCED`), but each response then ran its own six identical candle/fundamental batch queries: twelve physical queries across the pair. This sample shows concurrent query duplication and contention; it is one unpaired pair and does not establish that duplication alone caused the10-second latency.

Commit `9f039be7` deployed successfully in [OCI workflow 46071874326](https://github.com/pjtss/StockMan/actions/runs/46071874326), including remote verify, standalone packaging, upload and activation. Local `npm run deploy:verify` passed: production build, 1,695 tests passed/3 skipped, typecheck, documentation/security/data audits, and standalone HTTP/Chrome smoke. The focused query-flight/route/timing tests passed25/25.

The production retest immediately after activation sent two concurrent US full-format GETs. Both were HTTP200 gzip response-cache MISSes with 5,011 tickers, 18,964,448 raw bytes, 3,275,009 gzip bytes, and identical raw SHA-256 `51D9A4AD05FB2FDC1D57FDF832C0D6EB852F3B72E9B451FE83EB5D599FBEB619`. Request headers and independent gzip decompression passed. Authenticated in-process diagnostics matched both requests by start time and gzip byte count:

| Request | Server total | Universe status / time | Logical batch calls / coalesced joins / waves | Batch wall / summed observed duration / max batch | First gzip byte / stream | gzip bytes |
| --- | ---: | --- | --- | --- | --- | ---: |
| A | 9.075s | MISS / 0.548s | 6 / 6 / 1 | 4.111s / 17.643s / 4.110s | 0.582s / 8.526s | 3,275,009 |
| B | 8.656s | COALESCED / 0.538s | 6 / 0 / 1 | 4.126s / 17.752s / 4.124s | 0.557s / 8.118s | 3,275,009 |

The six follower joins mean the pair issued six physical batch queries rather than the baseline twelve. The process-local database query was shared while each response still generated its own gzip stream. Overall concurrent client wall was9.376s versus11.149s in the single prior baseline pair (about15.9% lower); server totals were9.075/8.656s versus10.740/10.431s. Batch wall measurements also fell from5.912/5.180s to4.111/4.126s. These are one unpaired before/after sample per deployment, not a controlled load test or p95; they support continuing with the change but do not establish general performance guarantees.

A follow-up response-cache HIT was independently gunzipped and parsed: HTTP200, 5,011 tickers, every row contained `ticker`/`marketCap`/`daily`, no invalid rows, and candle counts ranged0–20. Both cold MISS responses had identical raw payload SHA and the same gzip bytes. The process-local limitation remains: requests routed to separate Node processes do not share active queries. This release validates the concurrent-query coalescing improvement in the active production process.

### Fresh-cache-expiry MISS samples and first-payload timing review — 2026-11-28

After docs commit `f9175193` activated the same application code in [OCI workflow 46073405265](https://github.com/pjtss/StockMan/actions/runs/46073405265), public compact exports were re-requested after process activation and cache expiry. Every response was HTTP200/application-gzip, fully decompressed and parsed; ticker/marketCap/daily were present, the ticker count and raw SHA matched prior production validation, and no candle count exceeded20:

| Time (UTC) / market | Cache | Client full body | Server total | Universe | Batch wall / max batch | First gzip byte / stream | gzip / raw bytes | Tickers / candle range |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 22:03:30 US compact | MISS | 5.887s | 5.590s | 1.003s | 3.368s / 3.368s | 1.012s / 4.582s | 2,454,714 / 11,041,367 | 5,011 / 0–20 |
| 22:08:40 KR compact | MISS | 2.184s | 1.825s | 0.143s | 1.293s / 1.292s | 0.149s / 1.681s | 1,043,357 / 5,142,281 | 2,337 / 20–20 |
| 22:10:04 US compact | MISS | 3.216s | 2.953s | 0.427s | 1.808s / 1.807s | 0.428s / 2.526s | 2,454,714 / 11,041,367 | 5,011 / 0–20 |

Authenticated timing diagnostics matched the three MISSes by request start window and gzip byte count. US raw SHA-256 was `CEC0B31FA79190E38B539A81BA68AB1CDD57D517099FEA2157A25EE0A70EE228`; KR was `1341542869A38A0731A0330E728AE45A337851129C9F3D5E9046B81517C229F4`. The two US MISSes in one deployment differed materially (server total5.590s vs2.953s, batch wall3.368s vs1.808s); one sample per exact conditions and uncontrolled DB/host load do not support a query or compression setting change. Server batch wall remains a substantial phase, but no new query-plan evidence justifies changing the established batch size.

The candidate added `timeToFirstTickerWriteMs` immediately before the first non-empty ticker batch is passed to zlib, while retaining the existing gzip-byte metric for compatibility. Commit `e0574b5f` deployed in [OCI workflow 46075815490](https://github.com/pjtss/StockMan/actions/runs/46075815490); local full deployment verification passed with 1,695 tests passed/3 skipped, build, typecheck, docs/security/data audits and standalone HTTP/Chrome smoke. After activation, sequential KR/US compact MISS requests were matched to authenticated diagnostics by request start and gzip bytes:

| Market | Client / server total | Universe | Batch queries / wall | First gzip prefix | First ticker write | Stream | gzip / raw bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| KR compact MISS | 2.993 / 2.718s | 0.331s | 5 / 1.781s | 0.334s | 1.608s | 2.386s | 1,043,357 / 5,142,281 |
| US compact MISS | 3.888 / 3.776s | 0.860s | 6 / 2.109s | 0.879s | 2.778s | 2.915s | 2,454,714 / 11,041,367 |

Both bodies gunzipped and parsed with ticker/marketCap/daily; KR had2,337 tickers and20 candles each, US5,011 tickers and0–20 candles, invalid rows0, and the existing market raw SHA values were unchanged. The first ticker write occurred1.274s after the gzip prefix for KR and1.899s after for US. Thus `timeToFirstGzipByteMs` had been early streaming-prefix time, not first ticker-data time. `timeToFirstTickerWriteMs` identifies when the server begins feeding ticker JSON into zlib; it does not measure when a client receives/decompresses that ticker.

For these two samples, first ticker writes followed universe and partial batch completion, while each stream continued to overlap remaining work. Server total minus first ticker write was about1.110s KR/0.998s US. This phase split points to universe and batch latency before first useful data as the next area to investigate; it does not identify a specific SQL plan issue. Batch size/compression changes remain unsupported by this small sample. This instrumentation is not itself a speedup, and no API payload, gzip method, freshness, or database behavior changed.

### US full MISS active PostgreSQL snapshot — 2026-11-28

A separate public US full-format cold response-cache MISS was sampled with the existing authenticated `exportActivityOnly=true` endpoint while the HTTP body was in progress. The request returned HTTP200/application-gzip in3.505s client /3.233s server, with universe cache HIT/3ms, six batch queries in one wave, batch wall1.918s (summed observed duration8.001s, max1.917s), gzip prefix5ms and first ticker write1.815s. The 3,274,760-byte gzip decompressed to18,964,448 bytes; raw SHA-256 remained `51D9A4AD05FB2FDC1D57FDF832C0D6EB852F3B72E9B451FE83EB5D599FBEB619`. It had5,011 tickers, ticker/marketCap/daily fields, max20 and invalid0.

Six activity snapshots were collected during body receipt. One snapshot saw five active exporter SQL queries (six total visible active sessions); the other five saw no active exporter query. No sampled active exporter had a non-null PostgreSQL wait event. The sampling interval is short and diagnostic request latency/phase alignment can miss transient waits. These observations cannot distinguish PostgreSQL CPU execution, host scheduling or unsampled I/O and do not justify changing query plans, batch size or concurrency. They confirm only that the first ticker write followed the ~1.9s batch phase under this request, while the cache avoided the universe SELECT. No database, application code, or deployment changed for this observation.

### Repeated production full-format MISS — 2026-11-28

After the `cd890e9c` deployment, a fresh US full-format request was measured against the production API. It returned HTTP200 with `x-public-daily-export-cache: MISS`; full body receipt took3.900s client-side. Authenticated timing diagnostics matched the request by request ID and reported3.174s server total, eligible-universe cache HIT/0ms, six batch queries in one wave, batch wall1.946s (summed query duration6.915s, max1.945s), first gzip byte2ms, first ticker write1.452s and stream3.174s. The response was3,274,760 gzip bytes and18,964,448 decompressed bytes. JSON validation passed for5,011 tickers, all required `ticker`/`marketCap`/`daily` fields, max20 candles, invalid rows0, and the established full raw SHA-256 `51D9A4AD05FB2FDC1D57FDF832C0D6EB852F3B72E9B451FE83EB5D599FBEB619`.

This is consistent with the earlier3.505s client /3.233s server full MISS and confirms the earlier full payload bytes. A compact MISS from the same deployment process had server4.116s, but its cache state and DB phase differed (universe MISS/791ms and batch wall2.514ms); the single unpaired comparison does not establish a format-specific or code-related speedup. A subsequent compact response-cache HIT downloaded and validated in about1.08s client-side. Current code already avoids recompressing on fresh response-cache hits. No production implementation change is justified by these measurements; next speed work should target a repeatedly measured MISS phase or repeated concurrent-load bottleneck, while preserving gzip-only and the public data contract.
### Client transfer versus server processing separation — 2026-11-28

The prior US compact response measured by PowerShell at13.688s client total versus3.639s server total was investigated using curl phase timings and a decompression-aware client. Three consecutive US compact response-cache HITs with curl completed in0.650s,0.603s and0.763s (2,454,714 gzip bytes; reported download rate3.22–4.07MB/s). This did not reproduce the13.688s client observation. A US full MISS completed in4.886s with curl, close to the matched server timing4.608s; curl's first-byte TTFB was0.197s because the gzip stream intentionally flushes its prefix before ticker rows are ready. The associated server timing showed first ticker write at2.628s, six batch queries with2.621s batch wall, gzip3,274,760B and server total4.608s. Therefore TTFB here is not time-to-first-useful-ticker, and the full MISS total includes concurrent DB work and stream delivery, so its `speed_download` is not an isolated network rate.

A fresh KR compact MISS was consumed as `ResponseHeadersRead`, decompressed incrementally and parsed. Headers arrived at385ms; the first `{"ticker"` JSON object was observed at1,120ms client elapsed; full body completed at1,552ms. The matched server record reported first gzip byte112ms, first ticker write641ms, batch wall652ms across five queries, server total1,076ms, and gzip1,043,357B. It contained2,337 tickers, required fields on every row, max20 candles, invalid0, and the established raw SHA-256 `1341542869A38A0731A0330E728AE45A337851129C9F3D5E9046B81517C229F4`. A following KR compact HIT took0.448s via curl.

Conclusion: the large US client/server gap was not repeatable in curl; current evidence points to a client/request-path outlier, not a persistent API transfer defect. The API still lacks a production measurement of client-observed first ticker across many clients; server `timeToFirstTickerWriteMs` is only when data is handed to zlib. No code, compression or proxy setting changed because the anomaly did not reproduce and measured warm transfers were fast. Continue evaluating repeated server MISS phases and concurrent load for an actionable speed improvement.
### US first-batch sizing to reduce time to first ticker — 2026-11-28

The latest production US compact MISS timing had first ticker write2,418ms after request start (universe MISS716ms, six batch queries/one wave, batch wall2,291ms, total3,639ms). A US full MISS on the same deployment had first ticker write2,628ms and six-query batch wall2,621ms. The export generator waits for ordered batch results, so the first 1,000-key batch gates the first non-empty ticker write even while later queries run concurrently.

A targeted change now uses250 keys for only the first US batch and keeps subsequent US batches at1,000; KR remains unchanged at500. At the production universe size of5,011 US tickers, this remains six queries in one wave (`250 + 1,000 + 1,000 + 1,000 + 1,000 + 761`), preserves the existing key order and payload schema, and should let a smaller first query complete earlier while other batches continue. For larger universes, the additional small first batch may increase total query count by one relative to pure 1,000-key chunking; query-wave concurrency remains10. This trades no additional query at today's observed universe size, though the actual production latency effect remains to be measured after deployment.

The focused route suite passes22/22, including an added controlled-delay test: for2,501 US tickers the batch order is `[250,1000,1000,251]`; later batches are delayed700ms; the first ticker write stays below500ms; the final JSON still has2,501 rows and retains the first/last ticker order. Local synthetic latency proves the scheduling property, not production speed. Full `npm run deploy:verify` passed: Next.js build, standalone HTTP/Chrome smoke, typecheck, docs/security audits and Vitest (1,696 passed/3 skipped). OCI deployment and production compact/full MISS measurements remain required before claiming an improvement. Raw body SHA, gzip size, server total, first ticker write, batch wall, query count and client first-JSON time will be compared; rollback the first-batch setting if repeated operational samples show slower total response or no useful first-data improvement.
### gzip level 5–9 CPU/size replay — 2026-11-28

To test whether reducing compression level would improve cold export latency, production gzip responses were fetched for KR/US and full/compact. Their gzip bodies were decompressed and their exact raw bytes were replayed through Node.js v24.14.0 `createGzip` with the production `windowBits=12`, 64KiB input chunks, default strategy, and market-specific `memLevel` (US9/KR8). Levels4–9 were run in interleaved order for eight rounds for KR/US compact and full KR; US full levels5–7 were run for five rounds. Every source payload was fully gunzipped and parsed; the raw SHA values matched the established production payloads. This measures local compression only, not DB time, ticker-by-ticker writes/backpressure, OCI CPU, or client transfer.

| Market / format | level5 median / gzip | level6 median / gzip | level7 median / gzip |
|---|---:|---:|---:|
| KR compact | 60.50ms / 1,064,945B | 64.67ms / 1,063,290B | 64.20ms / 1,043,350B |
| US compact | 115.56ms / 2,502,903B | 120.11ms / 2,501,195B | 121.41ms / 2,454,707B |
| KR full | 63.17ms / 1,372,448B | 79.51ms / 1,364,438B | 88.56ms / 1,358,159B |
| US full | 155.77ms / 3,324,899B | 172.41ms / 3,316,123B | 186.06ms / 3,274,753B |

Levels5/6 reduce compressor CPU for full responses, most clearly US full (level5 was16.3% faster than7), but increase gzip bytes. Compact US level6 saves only1.1% CPU while adding46,488B; compact KR level6 was marginally slower than7. Level5 adds roughly1.5–2.1% bytes across the four cases. Since measured fresh-cache HITs are typically0.45–1.1s and cold MISS server time is dominated by universe/batch/stream phases of seconds, these local CPU savings do not establish a total API speedup; extra transfer can erase the savings on compact responses. Keep the deployed level7 setting. No code/config change or deployment was made. Revisit only with matched OCI fresh-MISS timings demonstrating that compression CPU is a repeatable bottleneck and client completion improves after accounting for the larger body. Node zlib option behavior is documented in the [official Node.js zlib API](https://nodejs.org/download/release/v24.14.0/docs/api/zlib.html).

### gzip memLevel exact-stream replay and current warm-cache check — 2026-11-28

The previous memLevel sweep used 64KiB raw-input writes and did not mirror the exporter's per-batch write/backpressure pattern. To close that gap, the exact decompressed production JSON bytes were split at top-level item boundaries and replayed with the current ordered batch sizes (KR500; US250 first, then1,000), including the opening `[` write and zlib flush. Each output was gunzipped and byte-compared with its source. Node.js v24.14.0, level7, windowBits12, 64KiB chunks, six interleaved rounds:

| Market / format | current memLevel | current median | adjacent candidate | candidate median | gzip size delta |
|---|---:|---:|---:|---:|---:|
| KR compact | 8 | 98.82ms | 7 / 9 | 105.43 / 103.64ms | +3,509 / -1,919B |
| US compact | 9 | 215.32ms | 8 | 217.42ms | +5,026B |
| KR full | 8 | 158.22ms | 7 / 9 | 157.67 / 158.66ms | +5,257 / -2,874B |
| US full | 9 | 334.47ms | 8 | 337.42ms | +6,686B |

No alternate memory level produced a repeatable speed benefit in the exact batch-stream replay. KR full differences are within this small sample's noise; US8 was about1% slower. Keep market memLevel 8/9. These are local Node v24 compression replay times; they exclude database, server load and client transfer. The API candidate requires an end-to-end production MISS win before changing compression settings.

A read-only production check returned `STALE` for both compact responses (KR 984/987ms, US 1,177/1,137ms) and then `HIT` on the next pair (KR522ms, US652ms). Each response gunzipped and parsed; ticker counts were2,337/5,011, invalid rows0, max20, and raw SHA values remained KR `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4` and US `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`. The current KR refresh timing record showed1.711s total, universe MISS224ms, five-batch wall1.117s, first ticker write893ms and stream1.487s. No settings changed and no deployment was made.

Local Next.js GETs were also attempted through `scripts/dev-server.mjs` on a separate port. Both markets returned the route's HTTP503; the local timing ring was empty, so local API/DB comparisons were unavailable. The server was stopped and the temporary worktree `.env.local` copy and `node_modules` junction were removed. This environment mismatch does not change the production result above.

### zlib threadpool concurrency and fresh-cache stale response verification — 2026-11-28

A production US compact cold MISS had previously completed in19.628s client /19.339s server: eligible universe673ms, six batch queries/one wave with4.769s wall, first ticker write1.045s, stream18.666s, gzip2,456,051B. The unchanged raw body SHA was `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228` (5,011 tickers, max20, invalid0). This is a material outlier relative to the next request-correlated refresh and remains unexplained; it is not evidence by itself that gzip or PostgreSQL was the cause.

To test whether Node's default four-thread libuv pool was limiting gzip throughput during overlapping exports, exact US production full/compact JSON bytes were replayed with the exporter's item grouping and zlib write/flush pattern. Node.js v24.14.0, level7/windowBits12/memLevel9, 64KiB output chunks, three rounds per concurrency level:

| Format | Concurrent gzip streams | pool4 wall median | pool8 wall median |
|---|---:|---:|---:|
| compact | 1 | 174.3ms | 173.9ms |
| compact | 2 | 217.1ms | 212.5ms |
| compact | 4 | 329.2ms | 338.7ms |
| full | 1 | 270.4ms | 263.7ms |
| full | 2 | 335.9ms | 337.5ms |
| full | 4 | 546.1ms | 539.4ms |

There is no repeatable throughput win at concurrency1–4; differences are small and mixed, so do not set `UV_THREADPOOL_SIZE=8`. This is local CPU evidence and does not reproduce unrelated threadpool consumers on OCI. Node documents that asynchronous zlib work uses the shared internal libuv pool ([zlib API](https://nodejs.org/download/release/v24.14.0/docs/api/zlib.html), [CLI threadpool setting](https://nodejs.org/download/release/v24.14.0/docs/api/cli.html#uv_threadpool_sizesize)).

A later cache-expiry check intentionally omitted activity polling while the US compact stale-while-revalidate refresh ran. The public stale gzip response arrived in1.189s total (343.5ms headers, 873.1ms body); it decompressed and parsed with5,011 tickers, max20, invalid0, and the same raw SHA. The matched background refresh completed in4.987s server time, with universe query301ms, six-batch wall2.511s, first ticker write2.119s, stream4.686s. An immediate follow-up HIT took1.920s client-side. These few timings vary and are not percentiles. In a separate earlier run, frequent 0.5-second `exportActivityOnly` polling overlapped a stale response and took9.459s; those diagnostic requests themselves became slow, so that observation is excluded as a clean baseline. The currently available timing data does not explain the19.339s MISS outlier.

No compression, query, cache or deployment change resulted. The full batch SQL joins an indexed summary table; previous batch-size and all-at-once query trials are recorded above and did not show an end-to-end win. Next diagnosis should correlate a repeated long MISS with server CPU/event-loop pressure and query activity without high-frequency DB polling, then change only the phase that is shown to dominate. Local route A/B remains unavailable because the local DB returned HTTP503 for both markets.

### Process CPU deltas for cold-export diagnosis — 2026-11-28

The production timing samples include cases where one MISS took19.3s while a later refresh took about5s, but they did not show how much CPU the Next.js process consumed during each interval. Cold-export timing now records `processCpuUserMs` and `processCpuSystemMs` from `process.cpuUsage(startValue)`, both in the existing authenticated in-process timing buffer and its structured server log. This distinguishes a CPU-heavy interval from long wall time with comparatively little process CPU, which would direct the next investigation toward I/O, scheduling, or another wait source.

These are **process-wide CPU deltas**, not CPU attribution to one request. Overlapping application requests can contribute to the same interval, and the metrics do not identify PostgreSQL CPU on the separate DB host. The public gzip response body, headers, data selection, cache, and compression behavior are unchanged. The Node.js v22 production runtime documents the previous-value delta and microsecond units in the [official `process.cpuUsage()` API](https://nodejs.org/download/release/v22.18.0/docs/api/process.html#processcpuusagepreviousvalue).

The route regression test checks that both CPU fields are present on a completed MISS timing/log. Full local deploy verification passed: all1,696 tests (3 skipped), typecheck, build, standalone HTTP/Chrome smoke, docs/API/security/cron gates. Compare `(processCpuUserMs + processCpuSystemMs)` with `totalElapsedMs`, `batchQueryWallMs`, and `streamDurationMs`; interpret overlaps separately and do not call high elapsed/low process CPU a DB wait without matching activity evidence.

### OCI deployment and request-correlated CPU sample — 2026-11-28

Commit `bc4f4bf6` deployed successfully in OCI workflow run `46090650766`. Immediately afterward, the public US compact GET returned HTTP200 with cache state `MISS`. The client received the full gzip body in5.003s (headers1.039s, first body byte1.044s). Gzip was2,454,714B; gunzip produced11,041,367B with the established raw SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`. All5,011 items had ticker, marketCap and daily fields; returned candle counts matched; invalid items0 and max candles20.

The authenticated timing endpoint returned the matching record by exact gzip size and ticker count: server total4,660ms, universe query654ms, batch query wall3,088ms, first ticker write1,861ms, stream3,993ms, process user CPU1,800ms and system CPU205ms. Process CPU summed to2,005ms (43% of wall interval). The stream overlaps query work; phase durations must not be added. This sample does not show a CPU-saturated process over the whole request, but one measurement is not enough to rule out CPU contention or explain the earlier19.3s outlier. CPU counters are process-wide and may include concurrent requests. No DB wait-event sample was taken during this request, so the remaining elapsed time is not attributed to PostgreSQL.

This commit adds diagnostic visibility and does not itself claim a speed improvement. Keep the current gzip settings and query scheduling until multiple matched production MISS samples identify a repeatable dominant phase. The local route/build/test verification preceded the commit; the commit was pushed and deployed successfully, and the production response plus timing record passed the checks above.

An independent US full-format MISS on the same deployed release completed in4.446s client-side (headers152ms, first body byte153ms). The gzip body was3,274,760B and decompressed to18,964,448B with raw SHA `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`; 5,011 items passed the ticker/marketCap/daily, candle-count and max20 checks. Its timing record matched by gzip bytes and ticker count: server total4,237ms, universe query0ms (universe cache hit), batch query wall2,820ms, first ticker write724ms, stream4,236ms, process user/system CPU3,857/380ms. The measured process CPU nearly equals wall time for this interval, while the compact MISS sample was43%. Because `process.cpuUsage()` is process-wide and may include other requests, and the compact/full records were not concurrent-load controlled, this suggests format- or load-dependent CPU pressure but cannot establish per-request compression as the cause. It does not justify a gzip-level change by itself; Node replay measurements found only hundreds of milliseconds of compression work on these bodies. Additional matched cold MISS samples and lower-noise host CPU/event-loop evidence are needed before changing the full-format serialization or compressor path.

A later compact MISS returned in10.560s client-side (headers5.253s) and was followed by a HIT whose full gzip body matched the MISS gzip size2,455,151B and decompressed SHA. The payload was11,041,367B, 5,011 tickers, invalid0, returned-count mismatch0 and max20 candles. Matching timing: server9,808ms, universe query4,491ms (`universeCacheStatus=MISS`), batch query wall3,505ms, first ticker write5,996ms, stream5,315ms, process user/system CPU4,996/616ms (5,612ms total,57% of wall). This is materially slower than the earlier compact MISS with universe654ms and batch wall3,088ms. With only these observations, universe-query variance, DB/network waiting and concurrent app CPU remain possible; phases overlap and process CPU is not request-specific. Do not select a query or compression change from this sample alone. A read of the authenticated server journal timed out after30s and was stopped to avoid adding more production diagnostic load.

At the next compact cache-expiry window, the public GET returned `STALE` in1.254s and its gzip body passed the same raw SHA, ticker, field and max20 checks. The matched background refresh timing completed in2,720ms: universe query52ms (`universeCacheStatus=MISS`), batch wall2,099ms, first ticker write832ms, stream2,668ms, process user/system CPU2,548/179ms, gzip2,454,714B, 5,011 tickers. A following public `HIT` took625ms. This confirms that cold universe lookup varied from52ms to4,491ms and batch wall from2,099ms to3,505ms over the observed runs. The CPU delta can be close to or exceed wall time and remains process-wide, so it cannot isolate one request or prove the gzip stream is the bottleneck.

The four request-correlated samples with batch diagnostics each ran six batches in one wave, with no coalesced query. Maximum batch query time was2.099–3.503s and matched the full wave wall time; summed query duration was9.241–18.149s across six parallel queries. The maximum query therefore gates the first wave, although these application durations include waiting for results and do not isolate PostgreSQL execution from DB network transfer. A separate read-only table diagnostics request reported `pg_stat_statements` unavailable, so there is no production cumulative execution/buffer evidence for the SQL. Existing local experiments rejected concurrency10→3 and larger batch2,500; the DB pool is shared and has max10 connections.

### US format-specific batch deployment candidate and operating result

Based on recurring one-wave batch wall, US batch size changed from1,000 to800 while retaining the 250-row first batch and max concurrency10. With5,011 tickers this issues seven batches (`250 + 5×800 + 761`) in one wave, at peak seven DB connections; the later result groups are20% smaller, with one more concurrent DB query than before.

Commit `f19a0268` was deployed successfully by OCI workflow `46094270601`. Before push, focused route tests passed22/22; `npm run deploy:verify` passed1,696 tests (3 skipped), typecheck, build, standalone HTTP/Chrome smoke, dependency and docs/API/security/cron gates. The first full-verification attempt exposed an incomplete worktree `node_modules/next` (missing `cpu-profile.js`); `npm ci --no-audit --no-fund` restored lockfile dependencies, after which standalone startup and full verification passed.

The post-deploy operating samples passed the same gzip and payload contract: compact gzip2,454,714B/raw11,041,367B, raw SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`; full gzip3,274,760B/raw18,964,448B, raw SHA `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`. Every body had5,011 tickers, invalid0, returned-count mismatch0 and max20 candles.

| Format / request | Client or refresh time | Universe | Batch count / waves | Batch wall / max | First ticker | Stream / server total |
|---|---:|---:|---:|---:|---:|---:|
| Compact MISS | 6.549s client | 1.811s | 7 / 1 | 3.312s / 3.310s | 3.127s | 4.513s / 6.325s |
| Compact STALE refresh | 0.627s stale GET | 0.721s | 7 / 1 | 2.703s / 2.703s | 1.905s | 3.393s / 4.116s |
| Compact STALE refresh | 0.631s stale GET | 0.525s | 7 / 1 | 2.573s / 2.572s | 1.511s | 3.359s / 3.896s |
| Compact STALE refresh | 1.934s stale GET | 1.816s | 7 / 1 | 3.304s / 3.303s | 2.330s | 4.776s / 6.606s |
| Full MISS | 3.829s client | 0ms (universe HIT) | 7 / 1 | 2.365s / 2.363s | 0.456s | 3.664s / 3.664s |
| Full MISS | 3.436s client | 0ms (universe HIT) | 7 / 1 | 1.865s / 1.865s | 0.456s | 3.269s / 3.270s |

A following compact cache HIT completed in565ms client-side. Across the four compact candidate timings, median refresh/server time is5.2205s and median batch wall is3.0035s. Compared with the three preceding 1,000-row compact samples (4.660s server and3.088s batch wall), this is about12% slower overall while batch wall improved only2.7%. The candidate compact cold MISS and later refresh also show substantial universe-query variation. Therefore800 is not an end-to-end speed improvement for the default compact format; the next candidate restores compact to1,000 while retaining800 only for full.

The two full 800-row MISS observations have median server time3.467s and batch wall2.115s, versus the single 1,000-row baseline sample4.237s and2.820s (about18% and25% lower). This is favorable but unpaired evidence with only one baseline sample. The candidate uses full800 and compact1,000, keeps first batch250, concurrency10 and payload contract unchanged. Focused route tests pass23/23; full deploy verification, commit `85dd8e04`, OCI activation and post-deploy contract checks are complete. Treat the full-format setting as provisional and gather repeated MISS samples before attributing causality.

#### Format-specific batch deployment verification — 2026-11-28

Commit `85dd8e04` was activated successfully by [OCI Deploy run 46097179779](https://github.com/pjtss/StockMan/actions/runs/46097179779). The first post-deploy compact/full calls returned cache HIT (so their client elapsed values are not cold-MISS comparisons). Their authenticated timing records were matched by format, gzip bytes and ticker count and were created during cache refresh:

| Format | Public client GET | Matched refresh server timing | Universe | Batch queries / waves | Batch wall / max | Gzip / raw bytes |
|---|---:|---:|---:|---:|---:|---:|
| Compact (1,000 rows) | 649ms, HIT | 3.952s | 116ms, MISS | 6 / 1 | 3.110s / 3.109s | 2,454,714 / 11,041,367 |
| Full (800 rows) | 1.432s, HIT | 5.168s | 0ms, HIT | 7 / 1 | 2.474s / 2.473s | 3,274,767 / 18,964,448 |

Both decompressed raw SHA-256 values match the established payloads: compact `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`; full `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`. Each response contained5,011 tickers, all ticker/marketCap/daily fields, zero returnedCount mismatch, and at most20 candles. No payload or gzip configuration changed. A first diagnostic attempt used a nonexistent timing URL and returned HTML; it was discarded. The correct protected read-only path is `/api/debug/daily-cache-status?market=US&exportTimingsOnly=true`, and it returned matching timing records.

This confirms the format-specific batch counts and response contract after deployment, but the public calls were cache HIT and the refresh timing is from the preceding refresh. The observations are not sufficient for a fresh-MISS latency comparison. Continue collecting matched production MISS timings before claiming a speed improvement for full800; compact remains at1,000 based on its prior candidate end-to-end regression.
#### Post-split fresh MISS and stale-refresh observations — 2026-11-28

The format-specific build (compact1,000/full800) deployed as commit `85dd8e04` in [OCI run 46097179779](https://github.com/pjtss/StockMan/actions/runs/46097179779). First post-deploy bodies were HITs, but their matched refresh timings confirmed compact6 batches and full7 batches, each one wave. Server totals were3.952s compact and5.168s full; batch walls3.110s and2.474s. gzip/raw bytes were2,454,714/11,041,367 compact and3,274,767/18,964,448 full.

Four later fresh-MISS pairs were request-correlated through authenticated process timing. Every body gunzipped/parsed with established raw SHA-256 (compact `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`, full `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`), 5,011 tickers, required ticker/marketCap/daily fields, max20 candles and zero returnedCount mismatches.

| Fresh MISS pair (UTC) | Compact server / batch wall | Full server / batch wall | Universe status (compact/full) |
|---|---:|---:|---|
| 02:31 | 4.025 / 2.757s | 5.120 / 2.526s | MISS / HIT |
| 02:43 | 2.621 / 1.701s | 2.752 / 1.575s | MISS / HIT |
| 02:55 | 4.684 / 3.168s | 3.834 / 2.753s | MISS / HIT |
| 03:02 | 4.071 / 2.457s | 5.689 / 3.483s | MISS / HIT |
| 03:08 | 7.696 / 3.080s | 7.788 / 3.099s | MISS / HIT |

Across five split-config fresh MISS pairs, compact medians are4.071s server/2.757s batch wall versus the earlier three-sample1,000-row baseline4.660s/3.088s. This is a favorable but unpaired direction. Full800 medians are5.120s/2.753s versus a single earlier1,000-row baseline4.237s/2.820s: DB batch wall is slightly lower, but total server time is higher. Neither comparison controls host load, so these are not causal estimates or evidence of an overall full-format speedup.

Two stale-refresh pairs were much slower: one compact/full refresh was9.963s/6.478s server with5.771s/4.177s batch walls; a near-simultaneous pair started02:49:23Z/02:49:25Z and took11.788s/10.253s, batch walls5.028s/5.007s. The latter had universe MISS2.837s/COALESCED800ms and process CPU deltas8.980s/9.090s. Thirteen combined batch query promises may compete for the process's default ten PostgreSQL pool connections, but no contemporaneous DB wait measurement proves queueing. Process CPU deltas overlap and are process-wide. A single-export concurrency reduction was slower in prior local measurements.

Keep compact1,000/full800, first batch250 and concurrency10. No repeatable bottleneck justifies another runtime edit yet. Continue low-frequency matched measurements; any shared admission/queue candidate must improve combined completion and tail latency without reducing DB pool availability. No runtime change or deployment resulted from these observations.


The fifth fresh-MISS pair was called sequentially, not concurrently. Compact took8.212s client/7.696s server (universe MISS1.512s, six batches/one wave, batch wall3.080s/max3.079s, first ticker2.408s, stream6.101s, CPU delta4.424s, gzip2,455,151B); full took8.173s client/7.788s server (universe HIT, seven batches/one wave, batch wall3.099s/max3.016s, first ticker589ms, stream7.788s, CPU delta5.979s, gzip3,274,983B). Both responses retained the validated raw SHA and 5,011-ticker/field/max20/returnedCount contract. This sequential high-latency pair shows that overlapping compact/full refreshes alone cannot explain the slow intervals. Without host-level or contemporaneous DB wait attribution, leave runtime settings unchanged and continue measuring before selecting another optimization.

### First US batch 250→100 candidate — 2026-11-28

Baseline: US compact MISS5.540s client/5.203s server (universe1.297s, batch wall3.288s, first ticker2.096s); full MISS3.473s/3.396s (universe HIT, batch wall2.214s, first ticker504ms). Both returned5,011 tickers/max20; compact raw SHA remained `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`. A following compact HIT was624ms.

Candidate: reduce only the ordered first US batch250→100. Full may add one query while remaining one wave. Focused tests pass23/23. Full verification passed (290 files,1,699 tests; build, typecheck, standalone HTTP/Chrome, docs and security gates), and commit `ce8cd3ae` activated successfully in [OCI run 46109842436](https://github.com/pjtss/StockMan/actions/runs/46109842436). Post-deploy health was200. Public compact/full bodies returned HIT while matched process timing recorded the background refresh:

| Format | Client/cache | Server total | Universe | Batch count/wave, wall | First ticker | Gzip/raw bytes |
|---|---:|---:|---:|---:|---:|---:|
| Compact | 473ms / HIT | 4.739s | MISS834ms | 6 / 1,3.106s | 1.354s | 2,454,714 / 11,041,367 |
| Full | 1.183s / HIT | 4.143s | HIT0ms | 8 / 1,2.910s | 210ms | 3,274,760 / 18,964,448 |

Both raw SHA values matched established production payloads (compact `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`; full `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`), with5,011 tickers, fields intact and max20 candles. Compared with the immediately preceding compact baseline, all recorded server phases were lower; full's first ticker was58% earlier than the preceding504ms baseline, but full total and batch wall were22%/31% higher. These are unpaired samples; cache HIT client time is not refresh time. Keep the candidate provisionally while collecting repeated matched refresh timings. Compare client/server total, first ticker, batch wall/count and payload integrity; revert to250 and redeploy if full end-to-end regression repeats without enough user-visible early-data benefit. The3.482s process CPU delta above is process-wide, not gzip-only.

At the five-minute expiry, compact/full returned `STALE` in721/1,027ms. Both decompressed to the established raw SHA,5,011 tickers and max20 candles. Three following GETs per format were all HIT: compact1,378/611/512ms and full1,356/750/555ms; raw SHA stayed unchanged. gzip lengths varied by streaming chunk boundaries. The authenticated timing GET returned HTTP200 but did not expose the new refresh records during ten retries. Public GET and diagnostics can reach different processes; the timing ring and response cache are process-local, so the refresh could not be correlated in this sequence. HIT/STALE client timings are not fresh-MISS server timings. Retain the current candidate only provisionally; repeat an observable fresh-MISS or same-process matched refresh before claiming full end-to-end improvement.

### Format-specific first batch refinement — 2026-11-28

The100-key experiment raised full from7 to8 batch queries at5,011 tickers. Its matched refresh was4.143s total/2.910s batch wall versus the preceding250-key sample3.396s/2.214s; first ticker improved504→210ms. Samples are unpaired, but the extra query is a predictable cost. Compact retained6 queries and measured4.739s total/3.106s batch wall/1.354s first ticker versus the250 baseline5.203s/3.288s/2.096s. Refine configuration to compact first batch100, full250. Focused route suite passed23/23. Full `npm run deploy:verify` passed and commit `aeea3a22` activated in [OCI run 46111643579](https://github.com/pjtss/StockMan/actions/runs/46111643579). Post-deploy health was200; sequential public GETs returned fresh MISS and matched timing diagnostics:

| Format | Client / server | Universe | Batch count/wall | First ticker | Gzip / raw bytes |
|---|---:|---:|---:|---:|---:|
| Compact | 4.747 / 4.626s | MISS64ms | 6 / 3.617s | 917ms | 2,454,714 / 11,041,367 |
| Full | 5.535 / 5.434s | HIT0ms | 7 / 3.162s | 286ms | 3,274,912 / 18,964,448 |

Both formats retained established raw SHA (compact `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`, full `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`),5,011 tickers and max20 candles. Current compact first ticker was56% earlier than the250 baseline2,096ms; server total was11% lower, but universe lookup fell1.297s→64ms while batch wall rose3.288→3.617s. The compact total delta therefore cannot be attributed to first-batch size. Full is back to7 queries; current first ticker286ms, but batch wall3.162s/server5.434s exceeded the prior unpaired250 sample2.214s/3.396s. Keep compact100 provisionally for earlier useful data, with total speed still unproven; full250 avoids the known extra query. All comparisons are unpaired and host/load timing varies. Repeat a matched fresh-MISS/refresh before claiming an end-to-end speed gain. Process-local cache/timing routing remains a sampling limitation.

At the next five-minute expiry, both formats returned `STALE` (compact1,478ms; full1,602ms), with established raw SHA,5,011 tickers and max20 candles. Five authenticated timing reads did not expose the background refresh records. This reiterates the process-local observability limitation; stale client duration is not refresh time and no end-to-end inference follows.


### Pool contention diagnostics — 2026-11-28

Prior timing could not separate pool acquisition from query/network time. The diagnostic samples node-postgres counters around existing universe/batch queries and logs process-wide peak total/waiting plus minimum idle. These are edge snapshots, not queue durations. No SQL, timer, pool size, query schedule or response changes. See the [official node-postgres pool API](https://node-postgres.com/apis/pool).

Commit `1a53ea4f` deployed successfully in [OCI run 46102562368](https://github.com/pjtss/StockMan/actions/runs/46102562368).

| Sequential MISS | Client / server | Batch wall | Pool total / idle / waiting peaks | Process CPU |
|---|---:|---:|---:|---:|
| Compact, sample1 | 5.511 / 3.831s | 2.589s | 6 / 1 / 6 | 2.232s |
| Full, sample1 | 9.156 / 8.940s | 3.317s | 7 / 0 / 0 | 7.530s |
| Compact, sample2 | 5.307 / 4.870s | 2.875s | 6 / 0 / 6 | 2.140s |
| Full, sample2 | 3.540 / 3.367s | 1.368s | 7 / 1 / 7 | 3.196s |
| Compact, 03:43Z | client n/a / 9.590s | 3.018s | 8 / 0 / 6 | n/a |
| Full, 03:43Z | client n/a / 4.094s | 2.501s | 9 / 1 / 7 | n/a |
| Compact, 03:55Z | 8.814 / 8.102s | 2.889s | 7 / 0 / 6 | n/a |
| Full, 03:55Z | 2.925 / 2.689s | 1.468s | 7 / 1 / 7 | n/a |

All four passed HTTP200, gzip/SHA, ticker, fields, max20 and count checks. No tuning.

03:43Z/03:55Z payloads matched established raw SHA; each had5,011 tickers, required fields, max20 and count consistency. Sequential samples show universe lookup variability; pool counters are edge snapshots only. No runtime change.

After [OCI deployment run 46106668484](https://github.com/pjtss/StockMan/actions/runs/46106668484), one authenticated compact summary `EXPLAIN ANALYZE` over100 keys used the summary primary key and fundamentals latest index, actual1 row/key, planning1.291ms/execution5.906ms, shared hit555/read0/temp0. PostgreSQL [EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html) execution excludes client transfer; this warm100-key sample does not represent a full1,000-key batch or DB→app transfer. No query/index change follows.
After the later public GETs were classified STALE (client683ms compact/1,728ms full), their background refresh timing records completed at04:01:40Z/04:01:47Z: compact server3.204s (universe MISS635ms, batch1.877s), full5.464s (universe HIT, batch2.654s). gzip/raw SHA,5,011 tickers, fields,max20 and count checks passed. The stale GET duration is not refresh duration; instance-local cache routing remains a source of variance.

### Eligible universe TTL 5→10 minutes — 2026-11-28

A request-correlated operating pair after deployment returned compact MISS in10.487s client/10.304s server: universe MISS3.290s, six batch queries/one wave, batch wall4.989s, first ticker3.975s. The following full MISS completed in3.045s/2.971s with universe HIT/0ms, seven batches/one wave, batch wall1.868s, first ticker70ms. Both were HTTP200 with5,011 tickers, max20 and established raw SHA (compact `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`, full `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`). This sequential pair shows a cold eligible-universe SELECT can cost3.29s, but batch sizes/formats differ so it does not isolate total latency savings.

The response gzip cache expires after5 minutes while the eligible-universe list now remains cached for10 minutes. Therefore a stale response refresh around minute5 can reuse the verified `(market, code, name)` list while still querying current candle and market-cap summaries. Tradeoff: an active/common-stock/name change can take up to10 minutes to affect export eligibility.

Commit `af74dc9c` was activated successfully by [OCI deployment run 46114633467](https://github.com/pjtss/StockMan/actions/runs/46114633467). Full `npm run deploy:verify` passed before push (290 files passed/1 skipped,1,699 tests passed/3 skipped, typecheck/docs/security checks, Next build and standalone HTTP/Chrome smoke). Production health returned200. A KR compact cold MISS at06:07:36Z returned HTTP200 in5.487s, gzip1,043,357B/raw5,142,281B, raw SHA `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`,2,337 tickers, required fields and max20 candles. Its matched authenticated timing showed universe MISS1,100ms, five batches/one wave, batch wall2,696ms, first ticker3,700ms, server total4,807ms.

After the five-minute response-cache expiry, a KR compact GET returned STALE in798ms with identical gzip size/raw SHA, ticker count and candle contract. The matched refresh timing at06:12:57Z showed universe HIT/0ms, five batches/one wave, batch wall980ms, first ticker995ms, server total1,358ms. This sequential pair is consistent with avoiding the 1.1s eligible-universe query; batch wall also varied substantially, so it does not isolate the entire observed latency reduction to the TTL change. Repeat under comparable load before claiming a general end-to-end speedup. The contract and selective refresh behavior passed in production. Keep the10-minute TTL provisionally; roll back to5 minutes if common-stock eligibility freshness requirements demand quicker propagation or repeated matched timings fail to show the skip.

US also crossed its five-minute response-cache expiry during this observation. The compact GET returned STALE in3.584s; its matched refresh at06:13:47Z showed universe HIT/0ms, six batches/one wave, batch wall2,282ms, first ticker261ms and server total4,042ms. The preceding cold MISS at06:07:56Z had universe MISS1,607ms, same six batches/one wave, batch wall2,291ms, first ticker2,003ms and total4,617ms. Both payloads had the established raw SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`,5,011 tickers, gzip2,454,714B/raw11,041,367B and max20 candles. This confirms the universe lookup was skipped for US too; total refresh time improved by0.575s while batch wall was nearly unchanged, but process CPU/load differed and the samples are unpaired. Treat this as a second confirmation of cache behavior, not a stable latency guarantee.

### Cold-start eligible-universe warmup candidate — 2026-11-28

After the successful documentation release at06:44Z, the first observed US compact MISS at06:45:08Z took24.005s server/29.702s client. Its raw payload was the established11,041,367B SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`, with5,011 tickers and max20 candles. The matched phase timing was universe MISS11,711ms, batch wall6,619ms over six queries/one wave, first gzip byte11,801ms, stream12,287ms and process CPU user+system4,396ms. Pool observations were total6, idle minimum1, waiting peak6. This was a single high-latency cold-start sample; query duration includes pool acquisition and DB execution and does not identify which wait dominated.

Candidate: at production Node server initialization, start asynchronous eligible-universe warmup for KR then US in sequence. The first public export can share the in-flight warmup or reuse the 10-minute process cache; the warmup is not awaited by Next startup and its failure leaves the existing request path to retry. It runs one market scan at a time to avoid competing warm queries. No API payload, freshness, SQL predicate, or gzip settings change. Regression test verifies a warmed first export reports universe HIT/0ms and only issues the summary batch query. Next.js documents the `register` server-initialization lifecycle and runtime-specific dynamic import in its [official instrumentation guide](https://nextjs.org/docs/pages/guides/instrumentation).

Risk: each production process restart now performs up to two additional universe reads even if no export is requested, and an export arriving before a scan completes can still wait on the shared in-flight query. Roll back if startup/readiness is delayed, DB pressure rises, or early export timing fails to report HIT/COALESCED with equivalent payload SHA/count/max20. Post-deploy verification must read startup warm logs and compare the first fresh compact requests for both markets; do not attribute total response improvement to warmup from a single cold sample.

### JSON whitespace reduction candidate — 2026-11-28

Re-serializing the validated production JSON through `JSON.stringify(JSON.parse(raw))` preserved parsed JSON values in a local deep-equality check while removing whitespace. For KR compact, raw bytes changed5,142,281→4,665,533 (-476,748 / -9.27%) and an offline level4 gzip replay changed1,113,428→1,053,140B (-60,288 / -5.41%). US compact changed11,041,367→10,032,797 raw (-1,008,570 / -9.13%) and2,644,260→2,465,246 gzip (-179,014 / -6.77%). Full KR changed8,907,188→7,712,981 raw (-13.41%) and1,372,455→1,224,235 gzip (-10.80%); full US changed18,964,448→16,445,021 raw (-13.29%) and3,324,906→2,853,203 gzip (-14.19%). These are size/recompression estimates, not a route performance result: parsing and re-stringifying in Node would add work, and SQL JSONB output formatting, CPU cost, numeric representation, and DB-to-Node transfer remain unmeasured. Existing `json_build_object` plus `row_to_json` also preserves the current key order and exact raw SHA, so replacing it without a production SQL A/B would alter bytes and carry compatibility risk. Do not deploy the Node parse/stringify path. Next candidate must benchmark an equivalent SQL-side compact serializer against current query using full representative batches, confirm semantic JSON equality and ticker order, and then compare request-correlated MISS completion and gzip bytes before retaining it.

### Compact level/strategy and whitespace-scanner follow-up — 2026-11-28

The authenticated production timing ring contained matching compact MISS records at10:50Z. KR: total2,523ms, batch query wall2,268ms, first ticker2,286ms, stream2,522ms, process CPU user+system511ms, gzip1,113,428B. US: total3,452ms, batch wall2,234ms, first ticker282ms, stream3,452ms, process CPU user+system2,540ms, gzip2,643,817B. Process CPU is process-wide and can include overlapping work; query and stream durations overlap and must not be summed. Subsequent public compact GETs were cache HIT: KR474ms and US572ms full-client time. They returned HTTP200/application-gzip, raw SHA unchanged, 2,337/5,011 tickers, missing required fields0, returnedCount mismatches0, max20.

To test cheaper compression for fresh MISSes, exact production compact bodies were replayed through `createGzip` with the deployed windowBits12, market memLevel, chunkSize64KiB, default strategy and ordered ticker write/backpressure pattern. Batch boundaries were KR `[500,500,500,500,337]` and US `[100,1000,1000,1000,1000,911]`. Nineteen interleaved rounds were run per market/level; first three excluded. Every output gunzipped byte-identically to its source.

| Market | Level | Median compression time | Gzip bytes | Change vs level4 gzip |
|---|---:|---:|---:|---:|
| KR compact | 2 | 42.66ms | 1,223,362 | +9.88% |
| KR compact | 3 | 43.70ms | 1,217,530 | +9.35% |
| KR compact | 4 | 48.07ms | 1,113,428 | baseline |
| US compact | 2 | 95.75ms | 2,948,024 | +11.51% |
| US compact | 3 | 96.37ms | 2,924,524 | +10.62% |
| US compact | 4 | 105.52ms | 2,643,817 | baseline |

The lower levels save only4.37–5.41ms in KR and9.15–9.77ms in US while adding104–304KB. At the previously observed3.2MB/s client transfer rate, the additional bytes correspond to roughly33–95ms, so level2/3 are rejected for client completion speed. This is a scenario estimate using an earlier HIT transfer sample, not a matched operating throughput guarantee.

With level4 fixed, a second exact-stream strategy replay ran15 interleaved rounds per market and discarded the first three. Results were default/filtered/fixed/Huffman-only/RLE: KR medians47.66/57.04/48.20/42.63/46.45ms and sizes1,113,428/1,109,084/1,565,005/2,960,885/2,960,208B; US medians102.92/122.30/105.29/89.04/97.60ms and sizes2,643,817/2,602,231/3,701,504/6,458,135/6,460,558B. Huffman-only's10–14% CPU improvement costs about1.85MB KR and3.81MB US; fixed and RLE also grow substantially without a useful speed/size balance. Keep `Z_DEFAULT_STRATEGY`.

A byte-wise JSON whitespace scanner was also replayed with `gzipSync` against the same raw bodies. It preserved parsed JSON and string contents, but scanner-plus-gzip median was KR43.01ms vs35.11ms baseline and US96.26ms vs81.54ms; compact output reduced gzip5.4%/6.8%. `JSON.parse`+`JSON.stringify`+gzip was slower still at68.83/181.84ms. The scanner and parse/stringify paths are rejected because their measured CPU exceeds the compression saving. These synchronous microbenchmarks are a screening comparison, not request-path operating timings.

No runtime setting changes from these candidate tests. The source comment describing default strategy as smaller than filtered was too broad for the latest compact replay: default was faster, while filtered was0.4–1.6% smaller. The comment is corrected to reflect the measured tradeoff. Node's official [zlib documentation](https://nodejs.org/download/release/v22.23.5/docs/api/zlib.html#memory-usage-tuning) notes that lower levels trade compression efficiency for speed; the replay provides the payload-specific measurements.

Commit `6bac324e` passed the full local deploy verifier and activated successfully in OCI run [46138163724](https://github.com/pjtss/StockMan/actions/runs/46138163724). Post-activation KR/US compact public GETs were both fresh MISS and returned HTTP200/application-gzip. KR completed in2.866s with gzip1,113,428B/raw5,142,281B and SHA `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`; it contained2,337 tickers. US completed in2.881s with gzip2,643,817B/raw11,041,367B and SHA `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`; it contained5,011 tickers. Both had required fields present, returnedCount mismatches0 and max20 candles. This confirms the comment/report deployment and unchanged API contract, not an optimization effect: compression settings did not change and each market has one post-restart sample. Health and the report route returned HTTP200; the report content type was `text/markdown; charset=UTF-8`.

### Post-document-release runtime observation — 2026-11-28

After run [46116090229](https://github.com/pjtss/StockMan/actions/runs/46116090229), health returned200; brief export probes included an unexplained HTML404, followed by eight valid KR HITs. No runtime change followed.
### KR compact first batch 400 candidate — 2026-11-28

Baseline KR compact MISS:2,337 tickers, 5 queries/one wave, batch wall977ms, first ticker980ms, server total1,367ms, gzip1,113,428B/raw5,142,281B. Test candidate: set only KR compact first batch500→400; later batches remain500, preserving five queries for2,337 tickers. Route test used1,200 tickers and checked batch sizes plus query count. Local full deploy verifier passed (290 test files,1,701 tests; build, typecheck, audits, standalone HTTP/Chrome smoke). OCI candidate run [46145203771](https://github.com/pjtss/StockMan/actions/runs/46145203771) activated successfully.

Candidate first MISS KR client/server13,133/12,606ms, batch wall9,771ms, first ticker8,394ms, gzip1,113,872B. Concurrent US MISS was also slow:6,678/6,509ms client/server and5,404ms batch wall. At expiry, KR background refresh was2,548ms total,1,658ms batch wall,1,872ms first ticker; US was4,333ms total,1,890ms batch wall,2,210ms first ticker. Since baseline was faster and both markets showed wide variation, the candidate established no speed gain; attribution is inconclusive. Rejected and restored KR first batch500. Payload SHA/count/fields/returnedCount/max20 were unchanged in both markets. Stale-response client time is not refresh time.

Restoration run [46147267602](https://github.com/pjtss/StockMan/actions/runs/46147267602) completed Verify/Package/Upload/Activate; health returned200. Fresh compact MISS: KR client/server3,865/3,809ms, batch2,890ms, first ticker2,198ms, gzip1,113,428B; US4,077/3,902ms, batch2,535ms, first ticker501ms, gzip2,643,817B. Raw bytes/SHA remained KR5,142,281B/`1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`, US11,041,367B/`cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`; tickers2,337/5,011, missing required fields0, returnedCount mismatches0,max20. This confirms the restored runtime and API contract, not a batch-size speed effect; DB timings were still variable.

### Production DB wait sample — 2026-11-28

US refresh `b15fb7f5` (13:49Z): 5,011 tickers/6 queries; batch wall2,004ms, query sum8,920ms, pool acquire499ms, server3,702ms, first ticker1,005ms. Three of12 snapshots showed DataFileRead across three sessions; KR also had one sample. These observations confirm but do not quantify I/O wait or its share. Previously rejected query consolidation/concurrency reductions are not repeated; runtime unchanged.

After run [46153484184](https://github.com/pjtss/StockMan/actions/runs/46153484184), KR/US MISS→HIT client ms were2,263→213 and3,266→367; matched MISS server/batch/first-ticker ms were KR1,963/1,749/1,465 and US3,144/2,419/316. Seven same-process HITs/market had keep-alive medians189/359ms. Raw SHA, gzip lengths1,113,428/2,643,817B, ticker2,337/5,011 and max20 remained. Client times include transfer. OpenAPI's stale60-second TTL claim is corrected to source's8-minute fresh +60-second stale grace, process-local/no-store. Runtime unchanged.

After run 46156216468, compact MISS timing: KR client/server2,675/2,330ms, batch wall2,023ms, query sum8,272ms, pool acquire154ms/max45, wait peak0, first ticker1,722ms; US3,070/3,001ms,2,287ms/10,325ms, acquire95ms/max80, wait peak5, first ticker292ms. Payload SHA/count/max20 unchanged. Pool acquisition was smaller than query completion; this pair does not justify a concurrency change.

### 2026-11-29 — cache HIT Content-Length 후보 거부

배포된 cache HIT에 gzip buffer의 `byteLength`를 `Content-Length`로 추가했으나 운영 응답에서 해당 헤더가 나타나지 않고 `Transfer-Encoding: chunked`가 유지됐다. 이는 런타임/전송 계층이 stream Response의 길이 헤더를 최종 wire response에 적용하지 않는다는 관측이며, 따라서 프레이밍 변경 후보는 효과가 없어 롤백한다. 단위 테스트에서 생성한 Response 헤더만 확인한 것이 실제 서버 전송 계약을 보장하지 못한 것이 근본 원인이다.

운영 run `46158948516`(commit `29dde3da`)는 Verify, standalone package, upload, Activate 모두 성공했다. 활성화 후 동일 keep-alive socket으로 compact HIT 7회씩 측정: KR median338.6ms(개별 592.3/433.9/338.6/274.1/344.1/337.5/265.4ms), US median688.5ms(710.2/765.6/667.5/694.5/651.0/625.1/688.5ms). 비교 기준 직전 release는 KR189ms, US359ms였으나 다른 시점/부하라 회귀 인과로 해석하지 않는다. 추가 세 표본은 KR median219.7ms, US468.3ms였으며 여전히 `Content-Length` 없음/chunked였다. gzip 해제 payload는 안정된 raw SHA(KR `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`, US `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`), ticker2,337/5,011, 잘못된 항목0, max20이었다.

후속 방지: stream Response의 단위 헤더 assertion만으로 전송 개선을 승인하지 않는다. 후보마다 배포 후 wire header와 완전한 body 수신시간을 확인하며, target header 미반영 또는 반복 HIT 개선 부재 시 유지하지 않는다. 문서 추가로 보고서가 catalog byte limit에 근접해 360,000→370,000으로 조정하고 API 문서 catalog를 다시 생성한다. 이번 롤백은 commit `6f712d62`로 기록했고 OCI run `46160255021`의 Verify, Package, Upload, Activate가 모두 성공했다.

전체 `npm run deploy:verify`는 성공했다(290 test files passed/1 skipped,1,701 tests passed/3 skipped, typecheck, documentation/API/security/cron audits, production build, standalone HTTP and Chrome smoke). 변경 보고서 크기는362,750B로370,000B catalog 제한 아래다. commit `6f712d62`와 OCI run `46160255021`의 Verify/Package/Upload/Activate가 성공했다. 운영 공개 report GET은 HTTP200, `text/markdown; charset=UTF-8`로 새 실측 기록을 제공했다. 배포 후 KR/US compact GET은 각각 HTTP200/MISS 이후 HIT를 반환했으며, 확인한 HIT는 195.1/393.5ms, gzip1,113,428/2,643,817B, raw SHA와 ticker2,337/5,011,max20이 기존 값과 일치했다. 두 응답 모두 `Content-Length` 없이 `Transfer-Encoding: chunked`여서 헤더 후보 롤백이 운영 wire response에 적용됐음을 확인했다. 이 단일 pair는 latency 비교 기준이 아니다.
### 2026-11-29 — batch JSON string allocation candidate

The gzip writer previously removed the batch array brackets with `slice(1, -1)` and prefixed later batches by creating a comma-prefixed batch string, copying/concatenating each large JSON string before writing it. The SQL now returns only ordered comma-separated item JSON (without redundant outer brackets); the stream writes `[` once, each inter-batch comma as a one-byte write, each batch string unchanged, then `]`. This preserves the single gzip member, market/code order, response schema, and max20 data. Named prepared-query names advance v2→v3 because SQL text changed.

A production compact payload replay on Node v24.14.0 used the current batch boundaries (KR [500,500,500,500,337], US [100,1000,1000,1000,1000,911]), the deployed gzip options, and30 interleaved rounds per method; first2 rounds were discarded. Compared with combined comma+batch string writes, separate delimiter/body writes reduced median replay time from45.55→41.54ms in KR (-4.01ms/-8.8%) and104.86→99.24ms in US (-5.62ms/-5.4%). Both forms decompressed to the exact production raw SHA and produced identical gzip lengths (1,113,428B KR; 2,643,817B US). This is a local compressor-input microbenchmark only; it does not measure SQL result transfer or end-to-end API improvement. The Node [Writable stream documentation](https://nodejs.org/api/stream.html#writablewritechunk-encoding-callback) supports writing string chunks and callbacks; no nonstandard API is used.

Focused route tests passed25/25. Full `npm run deploy:verify` also passed (290 test files/1 skipped,1,701 tests/3 skipped, typecheck, docs/API/security/cron audits, production build, standalone HTTP/Chrome smoke). Commit `d5120395` activated successfully in OCI run [46164080369](https://github.com/pjtss/StockMan/actions/runs/46164080369).

Immediately before/after operational compact MISS samples, complete body and correlated server timing were:

| Market | Client ms before→candidate | Server total ms before→candidate | Batch wall ms before→candidate | First ticker ms before→candidate |
|---|---:|---:|---:|---:|
| KR | 3,079.1→2,496.9 (-18.9%) | 2,467→2,181 (-11.6%) | 1,886→1,972 (+4.6%) | 1,880→1,702 (-9.5%) |
| US | 3,870.4→3,215.7 (-16.9%) | 3,794→3,070 (-19.1%) | 2,787→2,155 (-22.7%) | 410→176 (-57.1%) |

The comparison is one unpaired sample/market across process releases, so concurrent DB load, pool use and instance scheduling are uncontrolled; the observed changes are not causal speed estimates. KR batch wall was slower despite lower total, confirming variation. Candidate payloads stayed identical: raw SHA KR `1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4`, US `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`; gzip1,113,428/2,643,817B, ticker2,337/5,011, invalid0, max20. Keep provisionally because local replay and both candidate production end-to-end samples were favorable; collect repeated matched MISS timings before attributing the gain, and revert if the signal does not recur.

### 2026-11-29 — cache-only stale gzip refresh

The stale background refresh previously enqueued gzip chunks into a Response body and then allocated an unused contiguous `arrayBuffer()`, while the same chunks were already retained and concatenated once to fill the gzip cache. In the deployed change, this internal refresh skips Response enqueue and drains the empty stream reader; public responses and gzip-cache assembly are unchanged. Local replay of production gzip in64KiB chunks (28 interleaved rounds) measured arrayBuffer vs reader drain medians KR compact0.527/0.056ms, KR full0.670/0.048ms, US compact1.199/0.032ms, US full1.415/0.049ms. This isolates body consumption only, not API latency.

Commit `1bfa2f68` deployed successfully in OCI run [46211858475](https://github.com/pjtss/StockMan/actions/runs/46211858475) (activation completed01:41:35Z). After cache TTL expiry, concurrent public GETs returned HTTP200/`application/gzip`/`STALE`; complete client times KR compact/full1,075/1,047ms, US compact/full4,132/5,371ms. Gzip sizes were1,113,428/1,525,040/2,643,817/3,666,463B, with2,337/2,337/5,011/5,011 tickers. Each decompressed and parsed; every item had ticker, marketCap and daily, max20 candles, and matching returnedCount.

Authenticated timing records confirmed all four serial background refreshes completed: KR compact/full1,002/2,767ms; US compact/full3,374/5,902ms. The refreshed US full cache was3,666,579B; subsequent HITs for all four formats returned the completed caches and retained established raw SHA values where previously recorded (US compact `cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228`, US full `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`). HIT download times were KR compact/full578/641ms and US compact/full853/4,574ms; the US full outlier shows client transfer variance. The timing records also showed pool acquire8/373/154/927ms respectively and process CPU1,013/1,545/2,787/5,013ms; concurrent background generation is serialized but pool wait remains load-dependent. This single production run verifies refresh completion and unchanged response contract, not a causal API speedup. The document catalog cap was raised390,000→400,000B so this existing full history remains published.

### Follow-up production sample: US full DB result transfer — 2026-11-29

At02:29:13Z one US full stale GET returned HTTP200/`application/gzip`/`STALE`; headers arrived237ms after request start and the3,666,463B body completed in1,324ms. Gunzip/JSON validation passed for the established raw SHA `51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619`,5,011 tickers, all ticker/marketCap/daily values, zero invalid records and max20 candles.

The same-window background refresh completed at02:29:18Z: server5,759ms, universe608ms, seven batches, batch wall3,909ms/max3,907ms, aggregate query completion22,980ms, pool acquisition658ms and process CPU2,529ms. First ticker write was2,246ms. The seven SQL strings contained18,897,046 UTF-16 code units (maximum batch3,091,284); gzip cache bytes remained3,666,463. One activity snapshot was requested about0.3s after response headers but found no query matching the exporter marker; the timing ring later confirmed the refresh, so the snapshot does not identify active DB wait.

A single authenticated `exportSummaryAnalyzeBatchOnly` read-only plan for1,000 US full keys reported planning0.443ms/execution142.82ms, shared hits5,815, shared reads0, temp I/O0 and estimated100 vs actual1,000 requested rows. PostgreSQL explains that `EXPLAIN ANALYZE` discards query output and therefore omits network transmission ([official documentation](https://www.postgresql.org/docs/current/sql-explain.html)). The143ms plan execution versus the matched 800-row API batch wall near3.9s suggests result serialization/transfer/driver delivery is a candidate bottleneck, but is not a controlled comparison: plan key count differs and it does not measure output transmission. No database wait or network cause is proven.

A local read-only serializer A/B was attempted using the project `.env.local` precedence, but its configured PostgreSQL endpoint `localhost:5432` refused connections before any query ran. No runtime candidate was changed. Next SQL/transport work needs a reachable isolated database or a bounded production diagnostic that measures actual output serialization and transfer separately; retain the current compact default and public payload contract meanwhile.

### gzip 출력 chunkSize 비교 — 2026-11-29

`createGzip`의 `chunkSize`를 현재64KiB에서128/256/512KiB로 바꾸는 후보를 운영 compact payload에서 재생했다. Node v24.14.0, level4/windowBits12/market별 memLevel/default strategy, 같은 ticker batch 경계와 write callback/backpressure 순서를 사용했다. source gzip을 해제한 JSON을 파싱 후 다시 직렬화해 의미상 JSON 동등성은 매 회 확인했지만, 재직렬화는 PostgreSQL 원문 공백을 제거하므로 replay gzip 길이는 운영 기준 길이와 직접 비교하지 않았다.

첫 interleaved replay(각 chunk 크기24회 측정, warmup3회 제외)의 중앙 compression 시간은 KR64/128/256/512KiB에서79.15/77.39/75.40/74.56ms, US에서180.60/177.65/174.13/174.73ms였다. 두 번째 pair replay(28회 측정, warmup3회 제외)에서는64→256KiB가 KR74.88→76.40ms(+2.0%), US180.47→176.78ms(-2.05%)로 갈렸다. 변경은 gzip bytes/hash를 바꾸지 않았으나 KR/US 공통 개선이 재현되지 않아 배포 후보로 채택하지 않는다. 첫 replay의 빠른 값만 근거로 chunk 크기를 올리면 안 된다는 점이 원인이다.

추가로 운영 API compact HIT를 시장별10회 다운로드했다. 모두 HTTP200/HIT이고 gzip 크기는 기준과 같았다. client 완료 중앙값은 KR256.5ms, US493.9ms였지만 범위는 KR189.1–1,088.5ms, US382.9–628.5ms로 넓어 이 표본만으로 서버 코드의 미세한 차이를 판별할 수 없다. 64KiB gzip chunk들을 단일/분할 Node HTTP 응답으로 보내는 loopback 38회 비교 중앙값은 KR2.52/2.89ms, US4.98/6.18ms였다. 이는 캐시 HIT의 단일 buffer 전송을 유지할 근거이며, 작은 loopback 차이를 운영 latency로 일반화하지 않는다.

Node 공식 [zlib 문서](https://nodejs.org/api/zlib.html#memory-usage-tuning)는 `chunkSize`가 내부 output slab 크기에 영향을 주고, 큰 메모리 사용 설정이 호출 수를 줄여 속도에 영향을 줄 수 있다고 설명한다. 위 payload별 반복은 그 설명을 실제 운영 API 성능 개선으로 확인하지 못했으므로 런타임 코드는 그대로 둔다. 다음 후보도 두 시장 모두에서 반복 가능한 MISS 완료시간 또는 gzip 처리 개선이 확인될 때만 배포한다.

### Cache HIT 응답 바디 어댑터 비교 — 2026-11-29

캐시 HIT에서 단일 gzip `Buffer`를 한 항목 Web stream으로 감싸는 코드를 `Response(buffer)`로 대체하는 후보를 운영 compact 본문으로 40회 비교했다(시장별 warmup2회 제외, 같은 Node 프로세스에서 완전 소비). 기존 adapter/direct Buffer 중앙값은 KR0.66/1.22ms, US1.85/3.55ms였고 매 출력은 동일했다. direct 방식이 느려 유지하지 않는다. 이는 Web adapter microbenchmark이며 OCI 전송 개선을 뜻하지 않는다.

동일 작업의 fresh compact MISS는 KR client/server2,324/2,100ms, batch1,677ms·5 queries, gzip1,113,428B/raw5,142,281B; US4,429/4,303ms, batch3,594ms·6 queries, gzip2,643,817B/raw11,041,367B였다. ticker2,337/5,011, 필수 필드, max20, raw SHA 계약은 정상(invalid0). full MISS client는 KR1,792ms/1,525,040B, US2,653ms/3,666,463B였다. 시장별 단일 순차 표본이라 속도 순위나 원인 귀속 근거는 아니다.

100-key analyze는 KR38.489ms/US5.598ms였지만 실제 batch를 대표하지 않았다. 1,000-key 진단에서 JSONB query plan은 100행을 예상하고 실제1,000행을 읽었다. planning/execution은 KR4.622/709.279ms(shared hit5,003/read489), US0.526/604.483ms(hit5,240/read365), temp I/O0. PostgreSQL 공식 문서처럼 `EXPLAIN ANALYZE`는 SELECT 실행을 재지만 결과 전송은 측정하지 않는다([문서](https://www.postgresql.org/docs/current/sql-explain.html)); 따라서 위 값은 DB 구간으로만 해석한다.

같은 1,000키를 JSONB와 typed arrays로 cache-warm interleaved 5회 실행했다. median은 KR56.339/105.436ms, US87.068/109.518ms(JSONB/arrays). Arrays plan은 summary9,057행 Seq Scan+Hash Join을 택했고 JSONB는 summary PK index scan1,000회였다(shared read/temp0). Arrays가 느려 API 입력 변경은 기각했다.

Arrays+상관 LATERAL lookup은 같은 PK index scan1,000회를 유지했다. 2회 interleaved 실행의 warm median은 첫 pair KR JSONB62.996/LATERAL70.142ms, US93.044/94.817ms였고, 재측정은 KR95.197/48.732ms, US91.458/93.375ms로 갈렸다. KR 방향이 재현되지 않고 US 개선도 없어 query rewrite를 채택하지 않는다. 진단은 cron 인증·최대1,000키·ticker 비노출 단위검사로 제한하며 production export SQL/API는 바꾸지 않았다.

### 2026-11-29 US universe query 분석

full MISS timing KR: total6.131/universe1.048/batch wall2.935초; US:18.100/8.174/8.290초, pool acquire3.470초(max722ms, peak9/idle0/wait6). Client 완료6.783/18.814초. cron-auth `exportUniverseAnalyzeOnly`는 ticker 비노출. run46177741349 plan: KR Seq Scan+Sort2,337행/297ms/read5; US5,011행/571ms/read0; temp0. 이 계획은 US8초 query를 설명하지 못해 pool/원격 대기 원인은 미확정.

compact cold MISS KR2.881초/1,113,428B, US3.150초/2,643,817B; HIT 중앙201/415ms. activation은 timer 전에 localhost GET을 drain한다. run46179741349 후 첫 GET MISS는 archive helper 누락이 원인이었다. workflow copy와 preflight gate를 추가했다.

run46181173815 후 **첫 외부 GET부터 HIT**: KR HTTP200/headers614ms/전체1.082초/2,337 ticker/46,740봉/1,113,428B; US200/161ms/682ms/5,011 ticker/98,500봉/2,643,822B. gunzip JSON의 ticker·marketCap·daily, count, max20 통과. 다른 시점 측정이라 MISS 대비 인과비교는 아니며 release 후 HIT 동작을 확인했다.

### 2026-11-29 — stale refresh DB pool 직렬화 후보

00:32:33Z 동시 stale 4건은0.28초 내 시작, 8.22–8.89초 완료. Pool waiting peak12–15, US full acquire32.37초(max5.48초). Process-wide 신호라 다른 DB 작업 영향을 배제하지 못한다. 후보는 stale 즉시 응답을 유지하고 background refresh만 직렬화한다. 집중 회귀26/26 통과. refresh가13분 age 상한에 접근하거나 pool pressure가 줄지 않으면 원복한다.

OCI run [46207999805](https://github.com/pjtss/StockMan/actions/runs/46207999805) 전체 성공, activation00:53:56Z. 만료 후 동시 공개 GET 네 건은 HTTP200/`STALE`; 헤더230–615ms, 본문1,538–5,099ms였다. gzip/JSON 계약, 2,337/5,011 ticker, 필수 필드·max20·returnedCount·raw SHA가 모두 통과했다. 네 refresh는 직렬이며 pool acquire 합계2.315초/max322ms, waiting peak0–5였다(직전 동시 표본51.244초/max5.476초/peak12–15). 단일 비통제 전후 표본으로 전체 latency의 인과 개선을 단정하지 않는다.
### PostgreSQL JSON 결과 Buffer 직접 입력 후보 조사 — 2026-11-29

속도 개선 후보로 현재 `pg` 드라이버가 `items_json` DataRow를 문자열로 UTF-8 디코드한 뒤 gzip 입력으로 넘기는 경로를 조사했다. 공개 운영 API의 KR/US compact/full gzip을 read-only로 받아 raw payload를 복원하고, 운영 batch 크기(각각 KR500, US compact 100/1000, US full 250/800)대로 분할해 현재 gzip level/windowBits/memLevel/chunkSize/초기 flush 경계를 동일하게 재생했다. 한 경로는 Buffer batch를 UTF-8 문자열로 변환해 쓰고 다른 경로는 원 Buffer를 바로 썼다. 각 조합 14 interleaved rounds 중 처음 2회는 제외했다.

| 조합 | 문자열 decode/write 중앙값 | Buffer 직접 입력 중앙값 | replay 차이 | gzip bytes |
|---|---:|---:|---:|---:|
| KR compact | 46.77ms | 37.29ms | -20.3% | 1,113,428 |
| KR full | 72.20ms | 50.99ms | -29.4% | 1,525,040 |
| US compact | 102.57ms | 83.58ms | -18.5% | 2,643,817 |
| US full | 162.54ms | 126.43ms | -22.2% | 3,666,463 |

모든 조합에서 두 경로의 gzip 바이트가 같았고, gunzip 출력도 운영 raw payload와 바이트 단위로 같았다. 운영 `pg@8.20.0` 설치 코드에서 DataRow parser는 JSON 필드를 UTF-8 문자열로 만든다. `binary: true`는 parser 단계 변환을 피하지 않으며 Result 단계에서 문자열로부터 Buffer를 다시 만든다. 따라서 binary query 결과 설정만으로는 후보 효과를 얻지 못한다. [node-postgres parser](https://github.com/brianc/node-postgres/blob/master/packages/pg-protocol/src/parser.ts), [node-postgres connection](https://github.com/brianc/node-postgres/blob/master/packages/pg/lib/connection.js), [node-postgres result](https://github.com/brianc/node-postgres/blob/master/packages/pg/lib/result.js).


### Cache 상태별 공개 GET 연속 실측 — 2026-11-29

운영 공개 API 네 경로를 같은 Node 프로세스에서 각각 순차 6회 완전히 읽었다. 매 응답의 gzip 해제·JSON parse·SHA-256·ticker 및 필수 필드·metadata count·20봉 상한을 확인했다. `STALE` 다음 응답은 같은 원문 SHA를 유지했고, 이후 `HIT`로 전환됐다.

| 경로 | Cache 상태 순서 | STALE ms | HIT ms | gzip bytes / rows |
|---|---|---|---|---|
| KR compact | STALE×3 → HIT×3 | 581.1, 1,146.7, 657.3 | 311.4, 167.2, 251.0 | 1,113,428 / 2,337 |
| KR full | STALE×3 → HIT×3 | 1,518.6, 2,414.2, 756.2 | 554.4, 726.6, 450.4 | 1,525,040 / 2,337 |
| US compact | STALE×3 → HIT×3 | 441.3, 964.6, 1,477.9 | 750.5, 437.8, 426.3 | 2,643,817 / 5,011 |
| US full | STALE×2 → HIT×4 | 991.9, 1,631.2 | 866.7, 675.7, 570.6, 587.9 | 3,666,463 / 5,011 |

해당 순차 표본의 HIT 중앙값은 KR compact251.0ms, KR full554.4ms, US compact437.8ms, US full631.8ms였다. STALE는 서로 다른 시점의 비통제 표본이라 HIT보다 느린 원인을 cache 상태나 refresh 부하로 귀속할 수 없다. stale 응답이 원래 DB/gzip 생성 없이 기존 buffer를 보내는 경로라는 점도 고려해야 한다. 이 결과는 warm-cache 운용과 응답 계약만 확인하며 timer 주기 변경이나 응답 latency 개선을 증명하지 않는다. 현재 11분 timer 주기를 유지하고, 추가 반복 표본에서 refresh 중 다른 API/내보내기 지연이 연결되어 관측될 때만 refresh scheduling을 다시 비교한다. 런타임 변경·commit/push/deploy 없음.
### Cache HIT 헤더와 본문 수신 분리 — 2026-11-29

앞선 stale 표본 직후 운영 네 경로를 각각 순차 8회 완전히 수신했다. 모든 응답은 HTTP200, `application/gzip`, `HIT`였고 압축 길이는 기존 값과 일정했다. 전체 body를 소비하기 전 헤더 시각과 이후 body 소비 완료 시각을 분리 기록했다.

| 경로 | TTFB 중앙값 | 헤더 후 body 중앙값 | 전체 중앙값 | gzip bytes |
|---|---:|---:|---:|---:|
| KR compact | 53.0ms | 262.1ms | 329.5ms | 1,113,428 |
| KR full | 50.0ms | 175.8ms | 231.1ms | 1,525,040 |
| US compact | 50.1ms | 380.6ms | 431.2ms | 2,643,817 |
| US full | 95.0ms | 1,153.6ms | 1,402.6ms | 3,666,463 |

HIT 응답에서는 대체로 헤더 이후 body 수신이 완료시간의 대부분을 차지했다. 이는 해당 Node client/현재 네트워크 관측에서 gzip 크기와 전송 대역폭이 의미 있다는 근거지만 서버 압축이나 OCI 네트워크가 원인이라고 단독 확정하지 않는다. 특히 US full은 8회 중 상위 지연 1.6–3.9초가 포함되어 편차가 크다. Node v22 공식 문서는 높은 gzip `level`이 압축률을 개선하는 대신 더 오래 걸릴 수 있다고 설명한다([zlib tuning](https://nodejs.org/download/release/latest-jod/docs/api/zlib.html#memory-usage-tuning)).

### US full gzip level4→5 운영 trial — 2026-11-29

운영 KR/US full gzip을 해제한 exact raw bytes와 production batch write/flush 패턴을 유지해 Node v24.14.0에서 levels1–6을 14회 interleaved replay하고 첫 2회는 제외했다. 매 출력은 gunzip 후 source raw와 바이트 동일했다.

| 시장 | Level | 압축 중앙값 | gzip bytes | Level4 대비 bytes | Level4 대비 압축 시간 |
|---|---:|---:|---:|---:|---:|
| KR full | 4 | 53.46ms | 1,525,040 | baseline | baseline |
| KR full | 5 | 65.10ms | 1,372,455 | -152,585 (-10.0%) | +11.64ms (+21.8%) |
| US full | 4 | 130.51ms | 3,666,463 | baseline | baseline |
| US full | 5 | 156.92ms | 3,324,906 | -341,557 (-9.3%) | +26.41ms (+20.2%) |

같은 작업 직후의 HIT wire 측정으로 계산한 body throughput은 KR full 약8.68MB/s, US full 약3.18MB/s였다. US full의341,557B 절감은 이 throughput을 적용하면 약107ms 전송 단축 잠재치이며, replay 압축 추가시간26ms보다 크다. 계산은 전송·압축 overlap과 환경 변동을 무시하므로 성능 보장이 아니다. KR은 전송 잠재 절감 약18ms와 추가 압축 약12ms 차이만 남아 개선 신호가 작다. 이를 바탕으로 compact/KR 설정은 유지하고 US full만 level5 후보로 운영 trial한다. Node 공식 문서도 level별 속도/압축률 tradeoff를 설명한다([Node.js v22 zlib](https://nodejs.org/download/release/latest-jod/docs/api/zlib.html#memory-usage-tuning)).

코드 변경은 `lib/public-daily-export.ts`의 내부 level 선택에 한정해 US full=5, 나머지=4로 했다. gzip 형식, API fields, ticker universe, 최대20봉, response headers는 유지한다. level map focused tests31/31과 전체 `npm run deploy:verify`가 통과했다(291 files passed/1 skipped,1,726 tests passed/3 skipped, typecheck, production build, standalone HTTP 및 Chrome smoke 포함). 운영 배포에서 level5 gzip 크기와 raw SHA/JSON contract를 확인했다. HIT 본문 중앙값은 내려갔지만 네트워크 throughput도 변해 지연 개선의 인과는 확정하지 않는다. 반복된 전체 요청에서 level5의 이득이 사라지거나 cold MISS 전체 시간이 늘면 level4 복구를 검토한다.
### US full level5 배포 및 운영 API 검증 — 2026-11-29

Commit `2fd1d842`의 OCI run [46245004568](https://github.com/pjtss/StockMan/actions/runs/46245004568)은 Verify, Package, SSH, Upload, Activate가 성공했다(활성화09:05:07Z). 직후 공개 API는 네 경로 모두 HTTP200/HIT 및 gzip 해제·JSON contract를 통과했다.

| 경로 | gzip / raw bytes | ticker / candle / max | client median |
|---|---:|---:|---:|
| KR compact (3) | 1,113,428 / 5,142,281 | 2,337 / 46,740 / 20 | 827.5ms |
| KR full (3) | 1,525,040 / 8,907,188 | 2,337 / 46,740 / 20 | 350.2ms |
| US compact (3) | 2,643,817 / 11,041,367 | 5,011 / 98,500 / 20 | 467.9ms |
| US full (10) | 3,324,998 / 18,964,448 | 5,011 / 98,500 / 20 | 492.8ms |

각 원문 SHA는 기존 baseline과 같고 required fields/count 검증 오류0이었다. US full은 level4의3,666,463B보다341,465B(9.31%) 작아 실제 배포가 level5 결과를 반환함을 확인했다. 추가10회는 모두 HIT, TTFB 중앙50.2ms, body443.3ms, client 범위408.3–672.4ms였다. 이전 8회 HIT 중앙1,402.6ms보다 낮지만 throughput이3.18→7.50MB/s로 달라 65% 차이를 코드 효과로 귀속하지 않는다. 현 throughput 기준 본문 전송 절감 추정45.5ms는 local replay의 압축 추가시간26.4ms보다 크다. MISS 전체 완료시간과 OCI 압축 CPU는 아직 matched 측정하지 않아 지연 개선은 잠정이다.


### 문서 배포 후 운영 gzip API 재검증 — 2026-11-29

문서 커밋 OCI run [46246610837](https://github.com/pjtss/StockMan/actions/runs/46246610837)은 Verify, Package, Upload, Activate가 모두 성공했다. 활성화 뒤 운영 public GET 네 경로를 순차 재호출해 gzip 전체를 해제하고 JSON 구조·SHA와 계약을 확인했다.

| 경로 | HTTP | gzip / raw bytes | ticker / candle / 최대 일봉 | 전체 ms |
|---|---:|---:|---:|---:|
| KR compact | 200 | 1,113,428 / 5,142,281 | 2,337 / 46,740 / 20 | 469.2 |
| KR full | 200 | 1,525,040 / 8,907,188 | 2,337 / 46,740 / 20 | 476.1 |
| US compact | 200 | 2,643,817 / 11,041,367 | 5,011 / 98,500 / 20 | 324.9 |
| US full | 200 | 3,324,906 / 18,964,448 | 5,011 / 98,500 / 20 | 480.2 |

모든 응답은 application/gzip; baseline SHA는 순서대로 1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4, 6ca5306267a18c2d2368a9d2dfa51487730e4e8733a016f02fda907f8113f1a6, cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228, 51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619와 일치했다. 필수 필드 누락 및 returnedCount 불일치 모두0. 단회 측정이므로 앞선 반복 HIT 표본의 median을 대체하지 않고 추세·인과 판단에는 쓰지 않는다.

### 전 형식 gzip level4→5 운영 속도 후보 — 2026-11-29

사용자 응답시간을 우선해 운영 raw gzip 네 경로를 exact ticker batch/write/initial flush 경계로 재생했다. Node v24.14.0, windowBits12, production memLevel/chunkSize/default strategy를 고정하고 level4/5 순서를 번갈아24 paired rounds 실행(각 회차에서 양쪽 gzip을 gunzip하고 raw SHA 동일 확인)했다. 별도로 운영 공개 API의 최근 HIT 응답을 순차 완전히 소비해 body throughput을 측정했다.

| 경로 | level4→5 gzip bytes | 추가 압축 중앙값 (24 pair) | HIT body 속도 표본 | 전송 절감 추정 |
|---|---:|---:|---:|---:|
| KR compact | 1,113,428→1,064,952 (-48,476; -4.4%) | +18.30ms | 8 HIT, 중앙 7.70MiB/s | 약6.0ms |
| KR full | 1,525,040→1,372,455 (-152,585; -10.0%) | +9.46ms | 12 HIT, 중앙 4.67MiB/s | 약31.1ms |
| US compact | 2,643,817→2,502,909 (-140,908; -5.3%) | +25.42ms | 8 HIT, 중앙 7.07MiB/s | 약19.0ms |
| US full | 3,666,463→3,324,906 (-341,557; -9.3%) | +21.58ms | 12 HIT, 중앙 5.49MiB/s | 약59.4ms |

운영 wire sample은 KR compact/full body 중앙 137.9/311.6ms, US compact/full 357.6/594.8ms였다. compact는 각12회 중 앞의4회가 STALE였고 뒤의8 HIT만 throughput 산출에 사용했다. full은12회 모두 HIT였다. 표의 전송 절감은 gzip 바이트 차이를 이 비통제 HIT throughput 중앙값으로 나눈 추정이며 MISS/refresh end-to-end A/B가 아니다.

일반 HIT는 기존 gzip cache의 immutable bytes를 재사용하고 압축기를 다시 실행하지 않는다. 따라서 반복 호출의 사용자 측은 작은 body로 이득을 얻고, 추가 압축 CPU는 cache miss/background refresh에서 발생한다. 전 형식의 level5 출력은 raw JSON의 gzip 해제 bytes가 운영 baseline과 같았다. 예상 이득/위험의 균형을 운영 trial로 검증하기 위해 gzip level map을 네 조합 모두5로 변경한다. gzip 형식, payload/schema, ticker universe, 시가총액, 일봉20개 상한 및 헤더는 유지한다. cold MISS/refresh 전체 시간이 의미 있게 늘거나 cache warm 기한을 위협하면 해당 조합을 level4로 복귀한다.

### 네 형식 level5 배포 후 운영 검증 — 2026-11-29

Commit c34fa6e2의 OCI run [46249764736](https://github.com/pjtss/StockMan/actions/runs/46249764736)은 전체 Verify, standalone package, upload, Activate가 성공했다. 활성화 후 공개 API 네 경로 모두 HTTP200/HIT/application-gzip이었다. 한 번씩 받은 뒤 반복 완전수신 8회를 추가했고 각 응답 gzip을 해제해 기준 SHA 및 JSON contract를 확인했다.

| 경로 | level4 기준 → 운영 level5 gzip bytes | raw bytes | ticker / candles / max20 | 8 HIT TTFB/body/전체 중앙값 |
|---|---:|---:|---:|---:|
| KR compact | 1,113,428 → 1,064,952 (-48,476; -4.35%) | 5,142,281 | 2,337 / 46,740 / 20 | 56.6 / 242.9 / 319.7ms |
| KR full | 1,525,040 → 1,372,455 (-152,585; -10.01%) | 8,907,188 | 2,337 / 46,740 / 20 | 58.2 / 164.9 / 222.3ms |
| US compact | 2,643,817 → 2,502,909 (-140,908; -5.33%) | 11,041,367 | 5,011 / 98,500 / 20 | 53.7 / 391.9 / 451.2ms |
| US full | 3,666,463 → 3,324,912 (-341,551; -9.32%) | 18,964,448 | 5,011 / 98,500 / 20 | 51.5 / 459.1 / 509.8ms |

원문 SHA는 compact/full 순으로 KR 1341542869a38a0731a0330e728ae45a337851129c9f3d5e9046b81517c229f4 / 6ca5306267a18c2d2368a9d2dfa51487730e4e8733a016f02fda907f8113f1a6, US cec0b31fa79190e38b539a81ba68ab1cdd57d517099fea2157a25ee0a70ee228 / 51d9a4ad05fb2fdc1d57fdf832c0d6eb852f3b72e9b451fe83eb5d599fbeb619로 기존과 일치했다. 필수 ticker/marketCap/daily 누락0, returnedCount 불일치0, max daily20이었다. US full 운영 gzip은 timed heartbeat flush에 따라 exact replay 예상보다6B 차이가 있었지만 raw SHA는 같았다.

8회 HIT 전체 중앙값은 종전 표본보다 일부 경로는 낮고 일부는 높았다. 요청 시점, network 처리량, 기존 표본의 cache 상태가 통제되지 않아 API latency 인과효과를 주장하지 않는다. 확정된 운영 효과는 네 출력 gzip 크기의 감소와 payload byte parity다. cache fill/refresh의 추가 compressor CPU는 로컬 replay 중앙 9.46–25.42ms였으며 OCI MISS 전체시간 및 process CPU 변화는 아직 직접 측정하지 않았다. 이 설정은 trial로 유지하고 후속 repeated MISS/refresh에서 user completion이나 warm timer에 부정적 신호가 반복될 때 해당 level을 조정한다.

### gzip level6·7 후보 재측정 — 2026-11-29

level5 배포 뒤 같은 운영 raw payload를 production ticker batch/write/flush 경계로 replay했다. Node v24.14.0, windowBits12, 운영 memLevel/chunkSize/default strategy를 고정하고 level5/6/7 순서를 교차한24회 비교(첫4회 warm-up 제외, 유효20회)에서 매 출력의 gunzip SHA가 raw 기준과 일치했다.

| 경로 | level5 ms / bytes | level6 ms / bytes (추가시간 / 절감) | level7 ms / bytes (추가시간 / 절감) |
|---|---:|---:|---:|
| KR compact | 64.72 / 1,064,952 | 69.59 / 1,063,296 (+4.87ms / 1,656B) | 71.23 / 1,043,357 (+6.50ms / 21,595B) |
| KR full | 81.30 / 1,372,455 | 96.08 / 1,364,445 (+14.78ms / 8,010B) | 106.33 / 1,358,166 (+25.03ms / 14,289B) |
| US compact | 137.62 / 2,502,909 | 144.43 / 2,501,202 (+6.81ms / 1,707B) | 145.74 / 2,454,714 (+8.12ms / 48,195B) |
| US full | 181.05 / 3,324,906 | 203.95 / 3,316,130 (+22.90ms / 8,776B) | 216.32 / 3,274,760 (+35.26ms / 50,146B) |

운영 HIT body 속도 표본으로 환산한 level5→7 전송 절감 추정은 KR compact/full 약2.7/2.9ms, US compact/full 약6.5/8.7ms다. 별도 throughput 표본을 이용한 추정치이며 pair 실측이나 end-to-end A/B가 아니다. level6은 최대8.8KB만 줄이면서 압축에5–23ms가 더 들고, level7도 전 경로에서 압축시간 증가가 예상 body 전송 절감보다 크다. 따라서 gzip level은 네 경로 모두5로 유지한다. 다음 후보는 공개 응답의 첫 byte/user completion 또는 반복 cold MISS 총시간에서 개선이 직접 관찰될 때만 고려한다.

이번 측정 기록 배포의 OCI run [46252561854](https://github.com/pjtss/StockMan/actions/runs/46252561854)은 Verify·Package·Upload·Activate 모두 성공했다. 운영 문서 catalog 검색과 원문을 다시 읽어 새 level6·7 표가 제공되는 것을 확인했다(HTTP200, 427,288B). 네 공개 gzip API도 HTTP200/HIT/application-gzip으로 응답했고 gzip 해제, JSON parse, ticker/marketCap/daily.candles 구조 및 max20 검증이 통과했다. gzip bytes는 KR compact/full 1,064,952/1,372,455, US compact/full 2,502,909/3,324,906; raw bytes는 5,142,281/8,907,188/11,041,367/18,964,448다. raw SHA는 이전 운영 기준선과 모두 같고 구조 오류는0이다. 이는 문서 전용 배포 검증이며 latency 개선을 주장하지 않는다.

### gzip 출력 chunkSize 32KiB 후보 — 2026-11-29

현재 `createGzip` 출력 chunkSize64KiB를32KiB로 낮추면 stream completion이 빨라지는지 운영 gzip raw payload로 비교했다. Node v24.14.0에서 level5, windowBits12, 시장별 memLevel, default strategy, ticker batch/write/초기 flush 경계를 고정하고 각 경로24 pair를 교차 측정했다(처음4회 제외, 유효20 pair). 각 생산 gzip을 해제해 원본 byte/SHA와 같은지 확인했다. Node 공식 문서는 chunkSize가 내부 zlib 출력 slab 크기라고 설명하지만, 크기 변경이 애플리케이션 전체 속도를 개선한다고 보장하지 않는다([zlib 문서](https://nodejs.org/api/zlib.html#memory-usage-tuning)).

| 경로 | 32KiB median | 64KiB median | 32KiB−64KiB | 각 출력 gzip bytes |
|---|---:|---:|---:|---:|
| KR compact | 78.87ms | 74.67ms | +4.20ms | 1,064,952 |
| KR full | 99.07ms | 97.22ms | +1.84ms | 1,372,455 |
| US compact | 148.90ms | 147.75ms | +1.15ms | 2,502,909 |
| US full | 198.19ms | 198.04ms | +0.15ms | 3,324,906 |

32KiB는 네 경로 모두 더 빠르지 않았고, gzip 크기도 달라지지 않았다. 실시간 API에서 받은 US gzip 크기는 재생산 gzip보다 compact5B, full218B 컸지만, 두 방식 모두 gunzip raw SHA와 JSON 데이터는 운영 기준과 같았다. 이 소수 byte 차이는 cache 생성 중 5초 heartbeat flush 발생 여부 영향일 수 있으며(인과 확인은 안 됨), chunkSize 차이로 계산하지 않는다. 후보를 기각하고 현재64KiB를 유지한다. 코드·route/API 변경과 배포는 없다.

### Nginx→Next.js daily-export upstream keepalive 후보 — 2026-11-29

프로젝트의 Nginx 설정은 Next.js에 직접 `proxy_pass http://127.0.0.1:3000`하고, 일반 경로에는 WebSocket용 `Connection: upgrade`를 설정한다. daily-export 경로에 upstream connection pool은 없었다. Nginx 공식 문서는 HTTP upstream keepalive를 쓰려면 upstream 그룹에 `keepalive`를 설정하고 HTTP/1.1을 사용하며 `Connection` header를 비워야 한다고 설명한다([upstream keepalive](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#keepalive), [proxy_set_header](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_set_header)). 프로젝트가 운영하는 Node HTTP 서버의 기본 keepalive idle timeout은5초이므로 Node.js 공식 문서를 기준으로 Nginx idle pool은4초로 제한한다([Node.js `server.keepAliveTimeout`](https://nodejs.org/api/http.html#serverkeepalivetimeout)).

기준선은 동일한 Node HTTPS agent(`keepAlive=true`)로 운영 네 경로를 각각 순차 8회 완전히 수신했다. 모두 HTTP/1.1, `Transfer-Encoding: chunked`, `Content-Length` 없음이었다. gzip 해제/JSON parse, ticker·marketCap·daily.candles, returnedCount, 최대20봉을 확인했고 오류는0이었다.

| 경로 | cache 상태 | TTFB 중앙값 | body 중앙값 | 전체 중앙값 | gzip bytes |
|---|---|---:|---:|---:|---:|
| KR compact | HIT×8 | 76.5ms | 262.4ms | 338.9ms | 1,064,952 |
| KR full | STALE×2, HIT×6 | 56.6ms | 340.9ms | 397.5ms | 1,372,455 |
| US compact | STALE×3, HIT×5 | 51.2ms | 542.2ms | 590.7ms | 2,502,909–2,502,914 |
| US full | STALE×3, HIT×5 | 54.0ms | 611.5ms | 669.4ms | 3,324,906–3,325,124 |

후보는 `deploy/oci/nginx-stockman.conf`에 daily-export 전용 upstream group(`keepalive 8`, `keepalive_timeout 4s`)을 잠정 추가하고 해당 location에서 `Connection` header를 제거했다. Commit `d17e2766`의 OCI run [46255942447](https://github.com/pjtss/StockMan/actions/runs/46255942447)은 Verify·Package·Upload·Activate에 성공했고 activation의 `nginx -t`/reload가 완료됐다. 배포 후 동일 Node HTTPS keep-alive client와 경로 순서로 8회 연속 측정했다. 네 응답은 모두 HIT였고 gzip/schema/SHA/max20 검증은 통과했지만 전 경로의 사용자 완료시간 개선은 없었다.

| 경로 | 기준 TTFB/body/전체 (상태) | 후보 TTFB/body/전체 (HIT×8) | 전체 차이 | 판단 |
|---|---:|---:|---:|---|
| KR compact | 76.5 / 262.4 / 338.9ms (HIT×8) | 65.1 / 258.3 / 308.7ms | -30.2ms | 유리 신호 |
| KR full | 56.6 / 340.9 / 397.5ms (HIT×6, STALE×2) | 71.0 / 329.6 / 419.2ms | +21.7ms | 불리 |
| US compact | 51.2 / 542.2 / 590.7ms (HIT×5, STALE×3) | 54.5 / 630.0 / 699.4ms | +108.7ms | 불리 |
| US full | 54.0 / 611.5 / 669.4ms (HIT×5, STALE×3) | 61.5 / 756.5 / 818.0ms | +148.6ms | 불리 |

전후 표본은 시점·cache state가 완전히 일치하지 않고, 후보 후 US body 시간이 크게 늘어 network throughput 변동을 배제할 수 없다. KR compact 단일 경로의 유리한 차이를 upstream connection reuse의 인과효과로 해석하지 않는다. 세 경로에서 완료시간 개선이 재현되지 않아 Nginx keepalive 설정과 이에 대한 audit을 롤백한다. public API code, gzip bytes, schema, no-store 및 WebSocket 경로는 변경하지 않는다. 롤백 OCI 배포와 운영 응답 확인 결과는 뒤이어 기록한다.

Rollback commit `e3bb6a8a`의 OCI run [46257148962](https://github.com/pjtss/StockMan/actions/runs/46257148962)은 Verify·Package·Upload·Activate 성공으로 끝났다. activation이 저장소의 기존 Nginx 설정을 재설치하고 `nginx -t` 및 reload를 완료했다. 배포 후 KR/US compact/full 각 1회 public GET은 HTTP200/HIT/`application/gzip`, HTTP/1.1 chunked, Content-Length 없음으로 응답했다. gzip decode/JSON parse, ticker·marketCap·daily.candles, returnedCount와 max20 검사는 전부 통과했고 오류는0이었다. gzip/raw bytes는 KR compact 1,064,952/5,142,281, KR full 1,372,455/8,907,188, US compact 2,502,909/11,041,367, US full 3,324,906/18,964,448이며 raw SHA 네 값은 기존 기준선과 같다. 이 확인은 복구 설정의 배포 및 API 계약 검증이지 지연 개선 주장은 아니다.

### 2026-11-29 — rollback 후 공개 API 3회씩 재측정

보고서 배포 뒤 KR/US compact/full을 3회씩 순차 완전 수신했다. 각 gzip을 해제하고 JSON을 파싱해 최상위 배열, ticker·marketCap·daily, compact 8요소 tuple/full candle object 모양, returnedCount, 최대20봉을 검사했다. HTTP200/HIT, HTTP/1.1 chunked, Content-Length 없음이었고 모든 12개 응답의 계약 오류는0, raw SHA는 기준선과 일치했다.

| 경로 | gzip / raw bytes | 다운로드 전체 중앙값 (범위) | gunzip+parse 중앙값 | ticker / 최대 봉 |
|---|---:|---:|---:|---:|
| KR compact | 1,064,952 / 5,142,281 | 207.9ms (194.7–715.6) | 45.9ms | 2,337 / 20 |
| US compact | 2,503,338 / 11,041,367 | 528.3ms (405.0–543.3) | 93.0ms | 5,011 / 20 |
| KR full | 1,372,455 / 8,907,188 | 306.2ms (223.0–976.4) | 55.3ms | 2,337 / 20 |
| US full | 3,324,906 / 18,964,448 | 360.1ms (346.0–472.6) | 129.1ms | 5,011 / 20 |

중앙값은 표본 3개의 중앙값으로, 유효한 처리량/성능 보장값이 아니다. 첫 요청과 일부 응답에 큰 지연 편차가 있었고 전송·호스트 부하를 통제하지 못했다. gzip 출력은 같은 raw JSON을 유지했으며 현재 compact 기본 형식이 full보다 전송량이 작다. 이 측정만으로 API 코드, gzip, 캐시 또는 Nginx 변경을 하지 않는다. 다음 후보는 반복 matched MISS 또는 사용자 완료시간에서 개선이 재현될 때만 시험한다.

### JSON 공백 제거의 in-place Buffer 후보 — 2026-11-29

앞선 string-slice 공백 스캐너는 Node 실행 구간이 길어 기각했다. 이번 후보는 PostgreSQL batch JSON 문자열을 UTF-8 Buffer 하나로 만들고, 따옴표 안의 모든 바이트는 보존하며 따옴표 밖 ASCII JSON 공백(`space`, tab, CR, LF)만 같은 Buffer 안에서 앞으로 덮어쓴다. SQL, 티커 순서, JSON 값·키 순서, public fields, gzip level5, windowBits12, market memLevel, chunk64KiB 및 flush/write 경계는 바꾸지 않는다. gzip 해제 뒤 JSON 구조는 동일하고 raw bytes/SHA는 공백 제거로 달라지는 것이 의도된 결과다.

운영 gzip을 해제한 정확한 raw body의 top-level item ranges를 기존 production batch 크기로 나누고, 현재 `createGzip` stream과 동일하게 opening `[` flush, delimiter writes, batch 순서를 재생했다. Node v24.14.0, level5/windowBits12, KR memLevel8/US9, chunk64KiB에서 기준/후보를 15회 교차 실행해 첫3회를 제외한12 pair 중앙값을 비교했다. 모든 후보를 gunzip 후 JSON parse하여 전체 값·배열·ticker 순서·최대20봉·returnedCount equality를 확인했다.

| 경로 | 기준 → 후보 gzip bytes | stream 기준 → Buffer 변환+gzip 중앙값 | 변환 처리 중앙값 | 최근 운영 body 중앙값에서 추정 전송 절감 |
|---|---:|---:|---:|---:|
| KR compact | 1,064,952 → 1,027,399 (-37,553) | 60.17 → 54.11ms (-6.06ms) | 13.75ms | 5.08ms |
| US compact | 2,502,909 → 2,383,390 (-119,519) | 122.52 → 117.20ms (-5.32ms) | 25.28ms | 19.30ms |
| KR full | 1,372,455 → 1,224,240 (-148,215) | 72.23 → 76.81ms (+4.58ms) | 18.02ms | 23.03ms |
| US full | 3,324,906 → 2,853,209 (-471,697) | 192.52 → 169.29ms (-23.23ms) | 40.28ms | 44.11ms |

전송 시간은 직전 3회 HIT에서 관측한 각 경로의 body 중앙값(144.2/404.1/213.3/310.9ms)으로 bytes 차이를 환산한 추정치이지 같은 요청의 전후 실측이 아니다. 그 추정과 stream replay를 합치면 네 경로에서 완료시간 순이득 가능성이 있으며 가장 작은 예상 여유도 약11ms다. 앞서 측정한 HTTP 처리량과 다른 네트워크 환경에서는 효과가 다를 수 있다. 재현 방지 회귀검사는 문자열 안 UTF-8/공백/escape 보존과 whitespace-free 결과를 확인한다.

### in-place 공백 제거 배포 후 운영 실측 — 2026-11-29

Commit `9b34e3c2`의 OCI run [46262189186](https://github.com/pjtss/StockMan/actions/runs/46262189186)은 Verify·Package·Upload·Activate 성공. 운영 KR/US compact/full 각 8회(총32회) GET에서 모두 HTTP200/HIT/`application/gzip`; gzip 해제·JSON parse, ticker·marketCap·daily, candle 형식, returnedCount, 최대20봉 검증 오류0이었다. 경로당 ticker 2,337/5,011, 일봉 46,740/98,500개다.

| 경로 | 기준→운영 gzip bytes | raw bytes | 전체 완료 median (8회) |
|---|---:|---:|---:|
| KR compact | 1,064,952→1,027,399 (−3.5%) | 4,665,533 | 182.98ms |
| US compact | 2,502,909→2,383,390 (−4.8%) | 10,032,797 | 435.51ms |
| KR full | 1,372,455→1,224,240 (−10.8%) | 7,712,981 | 205.77ms |
| US full | 3,324,906→2,853,213 (−14.2%) | 16,445,021 | 403.72ms |

기준 gzip은 이전 운영 3회 측정으로, 이번 요청과 부하·연결이 matched되지 않아 완료시간의 인과 비교는 불가하다. 전송/호스트 편차가 큰 관측이며 full 결과에는 기준 306.2/360.1ms 대비 KR 단축, US 지연도 보인다. 확정 이득은 gzip bytes 감소와 계약 유효성이다. 같은 조건 matched 속도 검증이 계속 필요하다.

### 공개 gzip cache timer 9분 주기 운영 실측 — 2026-11-30

운영 compact-v2 cache가 만료된 뒤의 cold `MISS` sample(KR client4,453.7ms/server4,110ms, US6,015.2ms/5,696ms)을 확인한 후 systemd warm timer를 첫 회 `OnActiveSec=9min`, 반복 `OnUnitInactiveSec=9min`으로 조정했다. timer 실행 원인은 journal 접근이 timeout/빈 결과여서 미확정이다. timer 의미와 freshness margin은 본 보고서의 2026-11-29 baseline 및 compact-v2 세부 보고에 연결한다.

배포 commit `9881deb3`, OCI run [46331220656](https://github.com/pjtss/StockMan/actions/runs/46331220656)은 Verify/Package/Upload/Activate 성공, activation 완료01:00:57 UTC였다. 인증 read-only timing ring은 timer 1회차 KR compact-v2 01:10:09–01:10:13 UTC/server3,987ms, US01:10:16–01:10:19/server2,676ms, 두 번째 회차 KR01:19:15–01:19:18/server3,479ms, US01:19:21–01:19:24/server2,879ms를 기록했다. 첫 trigger는 activation 후 약9분12초, 반복 KR 시작 간격은9분05초였다. 두 회 모두 universe cache HIT 및 ticker 수2,337/5,011이었다.

두 번째 회차 후 공개 GET은 KR HTTP200/HIT, gzip1,022,186B, raw4,394,176B, client431.3ms, SHA `e9246efbaf66be07ab2e7098f2134c8bd693827f375b5c5b9f38a4847111ba6d`; US HTTP200/HIT, gzip2,374,861B, raw9,448,928B, client587.6ms, SHA `29363ff54e07fc89476245733956d109900110949c8c7cd27e3defd902f4ed46`였다. 두 응답 모두 application/gzip, Content-Encoding 없음, gunzip/JSON 성공, 필수 ticker/marketCap/daily 누락0, returnedCount 불일치0, 최대20봉을 통과했다.

HIT는 시장별 n=1이며 network/API load를 통제하지 않았다. 따라서 timer 첫·반복 실행과 cache HIT 및 데이터 계약은 검증했으나 latency 개선률은 주장하지 않는다. 기존 cold MISS의 큰 완료 대기 가능성을 줄이는 설계가 운영 timer에서 두 회 동작한 사실을 확인했다. 남은 위험은 프로세스 재시작, timer 실패, DB/pool 지연이 stale grace를 넘는 경우의 MISS 재발이다. 다음 개선 측정은 timer와 warm GET 실패 신호, cache MISS 비율 및 동조건 반복 API 완료시간을 함께 기록한다.

### 기본 compact-v2 gzip level5→7 속도 재평가 — 2026-11-30

Node.js v24.14.0 공식 문서는 zlib compression level이 속도/압축률 tradeoff이며 높은 level은 더 작은 gzip을 만들지만 압축 시간이 길어진다고 설명하고, 동일 압축 결과를 cache해 중복 작업을 피할 것을 권고한다([Node.js zlib 공식 문서](https://nodejs.org/download/release/v24.14.0/docs/api/zlib.html#threadpool-usage-and-performance-considerations), [memory usage tuning](https://nodejs.org/download/release/v24.14.0/docs/api/zlib.html#for-zlib-based-streams)). 앞선 level7 전 형식 trial은 level7 압축비용을 각 일반 요청의 대기시간처럼 transfer 절감치와 비교해 보류했다. 이번에는 기본 compact-v2의 cache HIT 경로와 refresh 비용을 분리해 재평가했다. production gzip GET은 HIT에서 immutable gzip bytes를 재사용하므로 compression은 매 사용자 요청마다 실행되지 않고 cache fill/background refresh에만 실행된다.

현재 운영 KR/US compact-v2 HIT body를 각6회 수신했고 body throughput의 4번째 정렬 표본은 KR3.23MiB/s, US6.44MiB/s였다(짝수 6개에서 상위 median 사용). 각 payload raw bytes를 보존한 채 현재 production batch 경계(KR 500×4+337, US 100+1,000×4+911)로 split하고, Node zlib의 현재 windowBits12, market memLevel, chunkSize64KiB, default strategy 및 opening-bracket flush를 유지한 level5/7 interleaved replay를 각20쌍 수행했다. 모든 output gzip을 해제해 input raw bytes와 byte equality를 확인했다.

| market | level5→7 gzip bytes | 감소율 | 추가 압축 시간 중앙값 | 현 HIT 처리량으로 추정한 본문 전송 절감 |
|---|---:|---:|---:|---:|
| KR compact-v2 | 1,022,186→998,085 (−24,101B) | 2.36% | +2.30ms | 약7.1ms |
| US compact-v2 | 2,374,861→2,315,477 (−59,384B) | 2.50% | +10.99ms | 약8.8ms |

압축 추가 시간은 cache refresh 시 한 번 발생하고, gzip body 절감은 이후 각 HIT에서 반복된다. 따라서 기본 compact-v2에만 level7을 trial 적용하고 compact/full은 level5를 유지한다. 이 결과는 HIT body transfer를 줄일 근거이지 운영 API end-to-end latency A/B가 아니다. 운영 refresh 압축으로 인한 CPU 경쟁, cold MISS 지연, 실제 API latency는 배포 후 검증해야 하며 raw JSON bytes/schema와 ticker/candle 값은 반드시 기존 SHA/계약을 유지해야 한다. 변경 API는 gzip 한 가지, ticker/marketCap/daily 계약과 최대20봉을 유지한다.

### compact-v2 level7 배포 후 운영 API 실측 — 2026-11-30

commit `5419d2f2`의 OCI run [46337979032](https://github.com/pjtss/StockMan/actions/runs/46337979032)은 Verify·Package·Upload·Activate 모두 성공했으며 activation은02:06:29 UTC에 완료됐다. deployment warm timing에서 KR compact-v2는 gzip998,085B, raw4,394,176B, 2,337 ticker를, US는2,315,477B, raw9,448,928B, 5,011 ticker를 기록했다. 첫 timer refresh도 동작해 KR02:15:24 UTC/total3,832ms, US02:15:31/3,390ms에 level7 snapshot을 다시 생성했고 gzip bytes가 유지됐다.

첫 activation 후8회와 timer refresh 후4회씩 공개 API를 GET했다. 각12개 모두 HTTP200/HIT/application-gzip, Content-Encoding 없음, 각 시장 내 gzip bytes 및 SHA 일관, gunzip/JSON 성공이었다. KR은998,085B/SHA `e9246efbaf66be07ab2e7098f2134c8bd693827f375b5c5b9f38a4847111ba6d`, US는2,315,477B/SHA `29363ff54e07fc89476245733956d109900110949c8c7cd27e3defd902f4ed46`였다. raw body는 기존 level5와 동일한 KR4,394,176B·US9,448,928B; 필수 ticker/marketCap/daily 누락0, `returnedCount` 불일치0, 최대20봉이었다. timer 뒤 별도4회 body median은 KR200.4ms, US231.9ms였다.

별도 시간대의 level5 pre-deploy HIT 6회 body median은 KR345.1ms·US359.0ms였고 level7 배포 후12회는 KR141.7ms·US262.0ms였다. level7 표본의 관측 body 시간이 낮지만 전후 matched A/B가 아니고 network throughput/연결 상태가 달랐다. 특히 관측 단축은 level7의 gzip byte 감소 2.36%/2.50%가 예측하는 body 절감 약7–9ms보다 훨씬 커 전체 차이를 level7의 인과 개선으로 귀속하지 않는다. 확정된 성능 이득은 default compact-v2 payload의 gzip bytes 감소와 동일 raw data parity다. 반복 HIT의 실제 latency 효과 및 배경 압축 CPU 영향은 장기간 더 관찰한다.

level8/9 후보는 운영 raw payload의 exact-byte replay에서 추가 압축률이 약0.06%에 그치고 생성시간을 늘려 채택하지 않았다. 표본·break-even 추정 및 zlib 런타임 차이는 [compact-v2 후속 보고서](/manuals/operations/public-daily-export-compact-v2-performance.md#gzip-level89-후보-기각--2026-11-30)에 기록했다.

compact-v2 HIT Nginx buffering trial은 동시 요청 묶음 p50이 11.7% 짧아졌지만 순차 p50이 KR 19%, US 23% 악화되어 롤백했다. rollback OCI run [46423587310](https://github.com/pjtss/StockMan/actions/runs/46423587310)이 통과했고, 사후 운영 6회 모두 gzip/JSON/schema/max20 parity가 성공했다. 시장별 상세 결과 및 지연시간 한계는 [buffering trial/rollback 보고서](/manuals/operations/public-daily-export-compact-v2-performance.md#compact-v2-hit-nginx-buffering-후보-롤백--2026-11-30)에 기록한다. 다음 속도 후보는 기존 gzip cache와 API 데이터 계약을 보존하며 fresh generation의 실제 병목을 같은 운영 조건에서 계측하는 항목으로 선정한다.

롤백 후 공개 API 기준선을 다시 측정했다. 순차 compact-v2 HIT p50은 KR 260.8ms(TTFB56.4/body199.0), US487.8ms(TTFB50.6/body441.0)였다. 응답 body 수신이 순차 완료시간의 큰 구간이며, gzip bytes·raw hashes·schema·최대20봉 계약은 그대로였다. 단, 이전 기준선과 측정 시점이 달라 속도 차이를 인과 효과로 보지 않는다. 동시/상세 구간 값은 [운영 재기준화 절](/manuals/operations/public-daily-export-compact-v2-performance.md#buffering-롤백-후-운영-hit-전송-기준선-재측정--2026-11-30)을 참조한다.

운영 default compact-v2 HIT를 KR/US 교차순서 각12회 재측정했다(첫2회 제외 n=10). 전부 HTTP200/HIT/gzip과 schema/max20 검사 정상, raw SHA는 기존과 같았다. TTFB p50은 KR52.7ms/US55.2ms, 전체 completion p50은343.3/650.3ms였다. 과거 측정과 시간·부하가 matched되지 않아 속도 차이를 원인 효과로 주장하지 않으며, [최신 운영 기준선](/manuals/operations/public-daily-export-compact-v2-performance.md#최신-운영-hit-기준-재측정--2026-11-30)에 바이트·hash·p90·검증 방법을 기록했다.
