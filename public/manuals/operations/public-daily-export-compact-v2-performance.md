# 공개 일봉 gzip API 속도 개선 후속 실측 — 2026-11-30

## compact-v4 운영 HIT 교차 측정 및 gzip level2 시험 배포·복구 — 2026-12-02

새로운 consumer가 압축 전송량과 JSON 파싱 작업을 줄일 수 있는지 확인하기 위해 운영 KR/US의 기본 `compact-v2`와 `format=compact-v4`를 동일 Node.js keep-alive client에서 번갈아 각각 12회 GET했다. 첫2회는 warm-up으로 제외해 각 시장·format n=10을 계산했다. 모든 호출은 HTTP200, `HIT`, `application/gzip`이었고 gzip 해제/JSON parsing, v2 object 또는 v4 chunk 정렬, ticker·marketCap·daily 필드, candle tuple/column 길이, 종목별 최대20봉이 통과했다. 각 조합의 반복 raw SHA와 gzip 크기는 일정했다.

| 시장 | 포맷 | TTFB p50 | 전체 완료 p50/p90 | gzip/raw bytes | ticker 수 |
|---|---|---:|---:|---:|---:|
| KR | compact-v2 | 48.57ms | 218.29/563.86ms | 998,326 / 4,392,533 | 2,336 |
| KR | compact-v4 | 49.36ms | 188.13/477.59ms | 831,719 / 3,935,245 | 2,336 |
| US | compact-v2 | 52.47ms | 432.14/891.23ms | 2,314,780 / 9,437,203 | 5,011 |
| US | compact-v4 | 47.65ms | 354.46/641.19ms | 1,942,937 / 8,457,716 | 5,011 |

이 run에서 v4는 v2보다 gzip bytes가 KR166,607B(16.7%), US371,843B(16.1%) 작았다. 완료 p50 차이는 KR30.16ms, US77.68ms, p90 차이는 KR86.27ms, US250.03ms로 v4가 짧았다. TTFB는 거의 같고 client/network 시간은 통제되지 않았으므로 모든 차이를 서버 코드의 인과적 효과로 해석하지 않는다. 다만 API 응답을 직접 비교한 같은 run의 표본에서는 작은 v4 body가 p50 및 p90 전체 완료와 함께 개선됐다. 공개 API의 기존 기본값 `compact-v2`는 하위 호환성을 위해 바꾸지 않는다. 신규 속도 우선 소비자는 명시적으로 `?format=compact-v4`를 지정할 수 있다.

같은 운영 v4 gzip 원문을 byte-exact하게 chunk 경계로 분리하고 level2와 현재 level4를 운영 prefix, 첫 flush, chunk/comma write 순서, KR windowBits11/memLevel8, US windowBits12/memLevel9, 64KiB, default strategy로 14회 interleave했다. 첫4회를 제외한 n=10에서 gzip 해제 원문은 모든 결과가 source와 byte-identical이었다. level4 replay의 gzip 길이는 운영 gzip과 정확히 같았다.

| 시장 | level | stream p50/p90 | gzip bytes |
|---|---:|---:|---:|
| KR | 2 | 44.45/46.40ms | 857,981 |
| KR | 4 | 56.27/59.35ms | 831,719 |
| US | 2 | 107.28/114.31ms | 2,025,332 |
| US | 4 | 127.82/134.13ms | 1,942,937 |

level2는 이 재생에서 압축 stream p50이 KR11.82ms, US20.54ms 빨랐지만 gzip은 각각26,262B(3.2%), 82,395B(4.2%) 커졌다. cache HIT은 gzip을 재압축하지 않으므로 이 추가 bytes가 반복 전송에 적용되고, MISS는 압축 CPU와 전송이 겹친다. 따라서 stream replay만으로 전체 API 속도 승자를 판정할 수 없다. JSON parse/stringify로 재생 원문을 구성한 첫 경로는 큰 정수의 lexical representation을 바꿔 exact raw parity에 실패해 버렸다. gzip 해제 원문에서 각 top-level chunk의 원래 byte span을 tokenizer로 잘라 source byte parity가 성립하는 방식으로 재실행했으며, 이 유효 표본만 사용한다. 속도 최우선 후보로 opt-in `compact-v4`의 level2를 배포해 warm MISS 및 반복 HIT의 운영 완료시간/크기를 비교한다. 기존 기본 compact-v2, 다른 포맷, gzip format, response cache, schema/max20 계약은 바꾸지 않는다. 운영 완료시간에서 일관된 개선이 나타나지 않거나 tail이 악화되면 level4로 복구하고 재배포한다.

Level2 trial commit `b1511f44`의 OCI workflow [46787775552](https://github.com/pjtss/StockMan/actions/runs/46787775552)는 Verify·Package·Upload·Activate 모두 성공했다. activation의 KR/US v4 gzip은 857,981/2,024,067B였고 `/api/health`는 HTTP200, 배포 manual readback도 HTTP200 및 최신 section 포함으로 확인했다. 두 번째 교차 client run은 format/시장별 12회, warm-up2 제외 n=10이었다. 모든 응답이 HTTP200/HIT/application-gzip/Content-Encoding 없음이었고 gzip decode, ticker/marketCap/daily 필드, v2 tuple 또는 v4 chunk 정렬·candle columns·max20, 동일 raw SHA가 통과했다.

| 시장 | 포맷 | TTFB p50/p90 | 완료 p50/p90 | gzip bytes |
|---|---|---:|---:|---:|
| KR | compact-v2 | 55.17/84.23ms | 384.69/518.34ms | 998,268 |
| KR | compact-v4 level2 | 86.89/124.91ms | 452.19/637.40ms | 857,981 |
| US | compact-v2 | 74.87/262.14ms | 819.40/1,168.88ms | 2,314,797 |
| US | compact-v4 level2 | 69.46/107.36ms | 694.92/1,104.94ms | 2,024,067 |

같은 client run에서 KR v4는 v2 대비 완료 p50 67.50ms/p90 119.07ms 느렸고, US v4는 p50 124.48ms/p90 63.94ms 빨랐다. pre-deploy 교차표본은 양 시장에서 v4가 앞섰지만 당시 총 latency가 post-deploy보다 상당히 짧았다. 시간·서버부하·네트워크 편차가 커 level2의 개선 인과효과는 확인되지 않았고, 양 시장 공통 HIT 완료 개선도 재현되지 않았다. 반면 activation 및 이후 모든 HIT에서 v4 gzip은 기존 level4 bytes보다 KR26,262B(3.16%), US81,130B(4.18%) 커졌다. Cache HIT에서는 zlib 압축을 다시 하지 않으므로 level2는 이 추가 bytes를 모든 사용자 요청에 반복 전송하고, MISS/정기 warm에서만 stream generation CPU를 낮춘다. 이 운영 시험은 기대한 전체 속도 향상을 증명하지 못해 runtime을 level4로 복구한다.

복구 commit/OCI run, 최종 operating v4 gzip bytes와 schema/max20, API health 결과는 같은 section 아래 `level2 복구 결과`로 추가 기록한다. 기본 v2 및 다른 format과 계약은 그대로 둔다.

### level2 복구 결과

복구 commit `1a96a8df`의 OCI workflow [46791084086](https://github.com/pjtss/StockMan/actions/runs/46791084086)는 Verify·Package·Upload·Activate 모두 성공했다. commit 전 `npm run deploy:verify`도 dependency/docs/API/security/KIS/cron gates, Next.js production build, standalone HTTP·Chrome desktop/mobile smoke, Vitest 298 files(1,749 passed, 3 skipped), typecheck를 통과했다.

운영 `/api/health`는 HTTP200/status=ok를 반환했다. level4 복구 후 KR/US v4를 시장별12회 GET해 앞2회 warm-up을 제외한 n=10을 측정했다. 모든 응답은 HTTP200/HIT/application-gzip, `Content-Encoding` 없음이었다. gzip decode/JSON, ticker·marketCap·daily, v4 chunk 정렬, candle column 8개(빈 봉 허용), 종목별 최대20봉, ticker/candle counts가 모두 통과했다. level4 압축 bytes와 raw SHA는 trial 전 기준선과 정확히 같았다.

| 시장 | 표본 | TTFB p50 | 전체 완료 p50/p90 | gzip/raw bytes | ticker/candle 수 | raw SHA-256 |
|---|---:|---:|---:|---:|---:|---|
| KR | 10 | 47.41ms | 225.89/359.52ms | 831,719 / 3,935,245 | 2,336 / 46,720 | `c34c6a9017f95679b2200d563e9a24c44a7c35f23e96c207b86077a924896e90` |
| US | 10 | 50.82ms | 361.89/617.04ms | 1,942,937 / 8,457,716 | 5,011 / 98,500 | `70eac745b3f63e89cf5274191a43828950d866b8f90f74c77cd871731226921f` |

이 run의 health diagnostics `responseTimeMs`는1,969ms였다. 서버/DB 부하가 높았을 수 있고 이전 실행과 client 환경도 다르므로 완료 latency를 pre-level2 기준선과 인과 비교하지 않는다. 복구의 직접 검증 근거는 level4 gzip 길이/raw hash 재현과 API 계약 무결성이다. Trial 중 확인한 level2의 양 시장 공통 HIT 속도 이득 부재 및 모든 HIT에 반복되는 더 큰 gzip body에 따라 compact-v4는 level4로 복구 완료했다. 다음 후보는 level 변경 반복이 아니라 protected natural MISS stage에서 반복 관측되는 query wall/first ticker/pool 대기 병목으로 제한한다.

## 한국 compact-v4 첫 배치 축소 배포 실측 — 2026-12-02

한국 `compact-v4` DB batch를 `[500,500,500,500,336]`에서 `[200,534,534,534,534]`로 바꾼 commit `289482f8`의 OCI workflow [46763657374](https://github.com/pjtss/StockMan/actions/runs/46763657374)가 성공했다. 로컬 `npm run deploy:verify`에서 production build, standalone HTTP/desktop/mobile smoke, 문서·API·보안·cron 검사, 테스트 298 files (1,743 passed, 3 skipped), typecheck를 통과했다.

배포 후 무인증 KR `compact-v4` GET 12회는 모두 HTTP200, `application/gzip`, `Content-Encoding` 없음, cache HIT였다. gzip 해제/JSON 검사에서 ticker 2,336개, 46,720 candle, ticker·marketCap·daily 구조, 8개 candle 열, 종목별 최대20봉을 확인했다. gzip은 806,253B였으며 12회 동일 SHA였다. 단일 클라이언트 완료시간 p50 162ms (범위 127–525ms)로, 이전 상이한 시점의 HIT와 matched 비교가 아니므로 지연 개선의 인과 근거로 쓰지 않는다.

동일 배포의 fresh-generation timing ring은 KR `compact-v4` 단일 관측에서 전체 1,210ms, 첫 ticker write 200ms, 5개 batch query wall 400ms, 개별 query 완료 `[196,297,384,392,400]ms`, gzip 806,253B를 기록했다. 직전 로그의 단일 관측은 전체 4,300ms/첫 데이터 2,790ms/SQL wall 2,290ms였다. 표본이 각각 한 건이고 운영 부하/DB 상태가 통제되지 않아 차이를 새 batch 정책의 효과로 단정하지 않는다. 반복 fresh MISS와 동시성 조건을 맞춘 후속 측정이 필요하다.

운영과 같은 gzip stream replay 24회(앞 8회 제외)는 `[500,500,500,500,336]` 대비 `[200,534,534,534,534]`에서 압축 stream p50이 51.64→52.39ms(+0.75ms), p90 61.42→59.89ms(−1.53ms), gzip 806,723→806,245B(−478B)였다. 전체 압축 완료 중앙값은 개선되지 않았으므로 이번 변경은 작은 첫 query가 만드는 stream 첫 데이터 지연을 낮출 수 있다는 제한된 관측에 근거한다. DB transfer probe는 v4 직접 A/B가 아닌 compact-v2 summary SELECT proxy다.

재발 감지는 KR v4 route test에서 2,336 ticker 순서, 5개 batch, 최대20봉을 검사하고 운영 배포 확인에서 gzip schema/parity와 first-data/total timing을 기록하는 방식으로 유지한다. 다음 개선은 운영 fresh MISS 반복 측정으로 query-first-write 지연과 전체 생성시간을 같은 조건에서 비교한다. 보고서와 공개 매뉴얼 갱신은 다음 문서 배포에 포함한다.

## compact-v4 gzip level 4 배포 및 1차 운영 결과 — 반복 확인 중 — 2026-12-02

최근 운영 gzip 원문을 그대로 해제하고 실제 v4 `chunks` 객체 경계, API prefix/suffix, 초기 zlib flush 및 별도 comma/chunk write를 복원해 level7 baseline과 level4 후보를 replay했다. Node.js v24.14.0의 현재 production windowBits(KR11/US12), memLevel(KR8/US9), 64KiB chunk와 `Z_DEFAULT_STRATEGY`를 유지하고 조합별 24회 interleave, 앞4회 제외 n=20을 측정했다. 모든 결과는 gzip 해제 후 source raw bytes와 일치했다.

| 시장 | level7 stream p50/p90 | level4 stream p50/p90 | gzip level7→4 | 해제 본문 parity |
|---|---:|---:|---:|---|
| KR | 43.41 / 46.34ms | 35.30 / 38.33ms | 806,253→831,719B (+25,466B, 3.16%) | 통과 |
| US | 95.38 / 98.94ms | 78.13 / 80.97ms | 1,878,199→1,942,937B (+64,738B, 3.45%) | 통과 |

이번 replay는 이전 동기/부분 stream 후보보다 실제 운영 v4 payload와 batch 경계를 더 정확히 반영하지만 DB query, 운영 Node scheduling, client/network completion은 포함하지 않는다. 사용자의 속도 우선 지시에 따라 opt-in `compact-v4`만 level4로 설정하고 기존 기본 compact-v2/v3 및 full/compact 설정은 유지했다.

Commit `9031b04a`의 OCI workflow [46774244030](https://github.com/pjtss/StockMan/actions/runs/46774244030)이 Verify·Package·Upload·Activate 성공했다. 전체 `npm run deploy:verify`는 dependency/docs/API/security/KIS/cron gates, production build, standalone HTTP·Chrome desktop/mobile smoke, 298 test files (1,749 passed, 3 skipped), typecheck를 통과했다. 운영 KR/US `compact-v4` GET은 HTTP200/HIT/application-gzip 및 gzip 해제/JSON/schema/max20 검증을 통과했고 ticker/candle은 각각 2,336/46,720과 5,011/98,500이었다. 배포 후 gzip은 KR831,719B, US1,942,937B였다.

배포 warm generation 직후 timing은 KR total1,267ms/batch wall313ms/pool acquire9ms/minify120ms/gzip callback1,033ms/first ticker263ms, US total3,796ms/wall2,102ms/acquire197ms/minify411ms/callback1,905ms/first ticker1,010ms였다. 이는 시장별 단일 activation 표본이다. 앞서 level7로 기록한 한 generation KR1,015ms/US1,695ms보다 이 sample은 느렸지만 DB query/pool stage와 운영 부하가 다르므로 원인으로 gzip level을 지목하지 않는다.

첫 자연 warm generation(level4)은 KR total906ms, batch wall477ms, acquire7ms, minify94ms, gzip callback505ms, first ticker398ms였고, US total1,506ms, wall1,084ms, acquire17ms, minify137ms, callback694ms, first ticker203ms였다. 직전 level7 single sample보다 각각109ms/189ms 짧아 stream replay와 같은 방향이지만, 이전 한 건뿐이라 속도 향상으로 확정하지 않는다. 뒤이은 natural generation은 DB 경합이 컸다: KR total6,422ms/5,099ms batch wall/2,054ms acquire, US total4,201ms/3,082ms wall/1,049ms acquire. 다음 KR sample도 total4,708ms, batch wall4,002ms, acquire 누계12,983ms였다. 같은 시간대 read-only activity query는 DB visible sessions11, active2, exporter query0을 보였다. 이 표본은 gzip 비교에서 제외한다.

배포 뒤 cache HIT 각 시장 n=10(첫2회 warmup 제외)에서 KR body p50/p90 157.27/224.65ms, 전체 208.80/275.31ms였고 US body363.80/400.05ms, 전체411.39/446.65ms였다. 직전 level7 시점 sample KR body180.56ms/전체248.72ms, US368.13ms/435.65ms보다 낮지만 연결·시간·네트워크가 matched되지 않았으므로 level 변경 효과로 돌리지 않는다. 각 포맷의 raw hash와 schema/max20은 통과했다.

판정: level4는 replay에서 두 시장 모두 gzip stream p50 약18% 개선했으며 첫 자연 generation도 기존 single sample보다 짧았다. 실제 운영 종단 지연 인과 비교와 안정적 server generation 개선은 아직 증명되지 않았다. speed-first 후보로 level4를 유지하면서 다음 low-contention natural cycle들을 계속 모은다. 반복 가능한 수준에서 fresh total/first-data가 악화되거나 API completion의 matched A/B가 크기 증가를 상쇄하지 못함을 보이면 level7 rollback을 full verification→deploy→production verification으로 수행한다.

## 운영 compact-v2/v4 소비 시간 최신 교차 기준선 — 2026-12-02

OCI 문서 배포 후 공개 KR/US API를 동일 Node.js fetch keep-alive client로 시장·포맷 순서를 교대로 바꾸며 12회씩 요청했다. 처음 2회를 제외해 조합별 n=10을 계산했다. 각 응답은 HTTP200, cache HIT, `application/gzip`이었고, 압축 해제·JSON parse 후 ticker, marketCap, daily, 8 candle columns 및 최대20봉을 검사했다. 각 조합 내 raw gzip 해제 본문의 SHA-256은 10개 표본에서 같았다. 측정 구간에서 v2/v4 모두 새 시세 반영에 따른 byte 변동은 없었다.

| 시장 | 포맷 | TTFB p50/p90 | body 수신 p50/p90 | 전체 완료 p50/p90 | gunzip p50 | JSON parse p50 | gzip / raw bytes |
|---|---|---:|---:|---:|---:|---:|---:|
| KR | compact-v2 | 57.48 / 92.05ms | 164.17 / 301.04ms | 235.72 / 386.70ms | 12.29ms | 16.33ms | 998,264 / 4,392,533 |
| KR | compact-v4 | 66.65 / 117.47ms | 180.56 / 208.99ms | 248.72 / 319.50ms | 11.06ms | 11.12ms | 806,253 / 3,935,245 |
| US | compact-v2 | 55.70 / 197.06ms | 411.85 / 642.81ms | 548.08 / 692.71ms | 30.45ms | 45.85ms | 2,314,780 / 9,437,203 |
| US | compact-v4 | 67.52 / 80.76ms | 368.13 / 426.30ms | 435.65 / 541.53ms | 24.44ms | 37.39ms | 1,878,199 / 8,457,716 |

v4 gzip 절감은 KR 192,011B(19.2%), US 436,581B(18.9%)였다. gunzip+JSON parse p50 합은 KR 28.62→22.18ms, US 76.30→61.83ms로 줄었다. 전체 client completion은 KR에서 12.99ms 증가했고 US에서112.43ms 감소했다. v4 TTFB는 양 시장에서 9–12ms 높았고 KR p50은 v2보다 느렸다. 크기·parse 이득만으로 end-to-end 개선을 보장하지 않으며, single client의 서로 다른 연결·시점 variation이 남는다. 이 결과로 기본 format은 바꾸지 않고 `compact-v4` opt-in을 유지한다.

같은 시각의 protected read-only process timing ring에서 기존 자연 fresh generation 1건/시장도 확인했다. KR v4는 total1,015ms, universe HIT, first ticker117ms, batch wall519ms, SQL query sum1,950ms, pool acquire9ms, minify133ms, gzip write callback 누계873ms, process CPU user/system720/63ms, gzip806,253B였다. US는 total1,695ms, first ticker196ms, batch wall720ms, SQL sum3,311ms, acquire19ms, minify378ms, gzip callback1,001ms, CPU1,051/75ms, gzip1,878,199B였다. 양쪽 모두 표본 하나이며 query/stream 단계가 중첩되고 CPU는 process-wide 차분이라 값을 단순 합산하거나 원인으로 단정하지 않는다. 다만 관측에서 pool 대기는 작고 query·압축 pipeline 및 CPU 사용이 나타나 pool 설정 조정은 다음 후보에서 제외한다.

새 runtime 후보는 이 측정에서 채택하지 않았다. 후보 채택 조건은 동일 조건 반복 MISS timing에서 안정적인 total/first-data 개선이 확인되고, 운영 gzip raw parity·크기·max20·공개 계약이 보존되는 것이다. 측정기 첫 실행은 compact-v2가 최상위 array이고 v4의 빈 봉 row는 0열일 수 있는 스키마를 잘못 가정해 중단됐다. 소비자 가정에 맞게 validator를 수정한 뒤 완료된 전 표본을 통과시켰으며 이는 운영 API 오류가 아니었다. 변경은 성능 보고서와 개발 로그에 한정하고, 후속 측정 전에 다른 운영 설정을 바꾸지 않는다.

## 저장형 compact-v4 공백 수정 배포 후 결과 — 2026-12-01

저장형 `compact_candle_columns`을 읽는 v4 경로에서 공통 batch whitespace minifier를 다시 적용한 commit `8efb6e9a`가 OCI workflow [46591196833](https://github.com/pjtss/StockMan/actions/runs/46591196833)에서 Verify·Package·Upload·Activate 모두 성공했다. 운영 공개 API `compact-v3`/`compact-v4`를 다시 GET해 gzip 해제 후 v4 candle columns를 v3 tuple로 복원하여 전체 envelope를 비교했다. KR/US 모두 deep equality, HTTP200, cache HIT, 8개 candle field, ticker 순서, 일봉 metadata, `returnedCount`, 종목별 최대20봉이 통과했다. 비교 스크립트의 첫 US 결과는 `chunks` envelope를 복원하지 않은 잘못된 비교였고, 올바른 chunk-aware 비교에서는 차이가 없었다.

배포 후 activation이 남긴 fresh gzip-cache MISS의 timing ring을 read-only로 확인했다. 표본은 시장/format별 단일 요청이고 v3 다음 v4 순차 실행이라 부하 통제·반복 표본이 아니다. 같은 코드 프로세스 안의 query wall·minify·gzip 측정이며 네트워크 HIT 측정이 아니다.

| 시장 | 포맷 | SQL wall | SQL 수행시간 합 | JSON minify | gzip write callback 합 | API 생성 완료 | gzip bytes |
|---|---|---:|---:|---:|---:|---:|---:|
| KR | compact-v3 | 896ms | 3,001ms | 232ms | 810ms | 1,606ms | 958,539 |
| KR | compact-v4 | 580ms | 1,981ms | 213ms | 799ms | 1,184ms | 818,355 |
| US | compact-v3 | 2,203ms | 8,237ms | 789ms | 2,221ms | 3,807ms | 2,163,289 |
| US | compact-v4 | 1,410ms | 5,120ms | 680ms | 2,205ms | 3,716ms | 1,878,199 |

이 단일 sample에서 v4 생성 완료시간은 KR 422ms(26.3%), US 91ms(2.4%) 짧았고 gzip은 각각 140,184B(14.6%), 285,090B(13.2%) 작았다. v4 저장 컬럼으로 바꾸기 전 운영 v4 1차 결과는 minifier 우회 때문에 raw JSON이 불필요하게 컸으므로 최종 개선 효과는 직전 v4 구현과 직접 비교하지 않는다. US 생성시간 차이는 작고 표본도 하나라 반복 운영 MISS에서 재현되는지 확인이 필요하다.

다음 후보로 Node byte scanner 대신 `JSON.parse`+`JSON.stringify` minification을 운영 US compact-v4 raw payload 크기로 replay했다. PostgreSQL JSON text와 같이 쉼표·콜론 뒤에만 공백이 있고 JSON string 안은 보존하는 입력에서 기존 byte scanner p50/p90은 batch당 4.83/5.08ms, parse/stringify는 12.69/13.38ms였으며 출력 바이트 parity는 통과했지만 더 느려 기각했다. 함수 호출 시 실제 운영에서 관측된 batch별 비용은 부하 영향으로 분산이 컸다. 재발 방지/다음 개선은 반복 MISS fresh generation으로 먼저 안정적 baseline을 모으고, JSON transform이 더 빠르다는 독립 replay와 전체 schema/hash/max20 검증을 통과하는 후보만 배포하는 것이다.

### 최신 activation MISS stage와 v4 gzip level 재평가 — 2026-12-01

문서 배포 run [46598248330](https://github.com/pjtss/StockMan/actions/runs/46598248330)의 activation warm이 남긴 timing ring에서 동일 순차 warm의 v3/v4 한 건씩을 다시 읽었다. 이 표본은 반복 부하 시험이 아니며 stage 시간 합은 wall 시간에 더해지지 않는다.

| 시장 | 포맷 | SQL wall | SQL 수행시간 합 | JSON minify | gzip write callback 합 | 생성 완료 | gzip bytes |
|---|---|---:|---:|---:|---:|---:|---:|
| KR | compact-v3 | 765ms | 2,465ms | 207ms | 1,026ms | 1,395ms | 958,539 |
| KR | compact-v4 | 502ms | 1,903ms | 275ms | 898ms | 1,291ms | 818,355 |
| US | compact-v3 | 1,713ms | 6,920ms | 482ms | 2,221ms | 3,303ms | 2,163,289 |
| US | compact-v4 | 1,611ms | 6,397ms | 783ms | 1,681ms | 2,698ms | 1,878,199 |

이 순차 sample에서 v4 생성 완료시간은 v3보다 KR104ms(7.5%), US605ms(18.3%) 짧았다. 이에 앞선 run의 sample과 방향은 같지만 운영 부하를 통제하지 않았고 각각 format 한 건이어서 성능 보장치로 일반화하지 않는다. stage 수치는 쿼리/gzip 비용이 경쟁과 비동기 겹침을 받음을 보여주는 운영 기준선이다.

gzip level7과 level3을 최신 공개 compact-v4 raw gzip payload로 stream replay했다. 실제 gzip 해제 원문을 chunk 경계마다 보존했고 각 출력에서 gzip 해제 원문 byte parity를 확인했다. Node.js v24.14.0, windowBits12, market memLevel8/9, chunk64KiB, default strategy, production과 같은 opening flush 및 batch write 구조를 고정해 교차 48회 실행, 앞8회 제외 n=20/level/market으로 비교했다.

| 시장 | level | 압축 stream wall p50/p90 | gzip p50 bytes | level7 대비 크기 |
|---|---:|---:|---:|---:|
| KR | 3 | 30.88 / 37.87ms | 869,382 | +51,027B (+6.2%) |
| KR | 7 | 46.44 / 52.31ms | 818,355 | 기준 |
| US | 3 | 85.41 / 89.61ms | 2,016,755 | +138,556B (+7.4%) |
| US | 7 | 116.54 / 119.52ms | 1,878,199 | 기준 |

level3 replay는 compression stage를 KR15.56ms/US31.13ms 줄였지만 모든 cache HIT의 전송 body를 더 키운다. 직전 운영 HIT 표본의 body 속도를 단순 적용하면 증가분은 대략 KR8ms/US21ms 전송 추가에 해당한다(동일 network 재시험이 아닌 근사치). HIT가 대부분인 이 API에서는 반복 전송 증가가 한 번의 주기적 warm/MISS generation 절감보다 사용자 요청 전체에 더 자주 적용되므로 level7을 유지한다. runtime gzip 설정은 변경하지 않았다. 향후 정책 재검토는 운영 MISS와 HIT를 같은 시점/경로에서 반복해 전체 응답 completion까지 함께 개선하는 후보만 대상으로 한다.

## compact-v4 candidate local replay — 2026-12-01

역사적 초기 오류 기록: 첫 v4 배포에서는 `CROSS JOIN LATERAL (...) alias ON TRUE` 구문 때문에 activation warm이 실패했다. PostgreSQL의 `CROSS JOIN` 문법은 join condition을 받지 않으므로 `ON TRUE`를 제거한 commit `ef5459e9`로 수정했고, 해당 OCI 배포 및 뒤이은 운영 A/B는 아래 기록에 남겼다([PostgreSQL 공식 table expressions 문서](https://www.postgresql.org/docs/current/queries-table-expressions.html)). 이 오류 경로는 현재 코드/운영에서 해결된 상태다.

운영 compact-v3 응답에서 종목별 일봉 tuple을 8개 정렬 candle 필드 배열로 변환하는 compact-v4 후보를 replay했다. ticker와 marketCap batch 배열은 유지하고, daily 각 행을 `[candleColumns, latestCandleDate, dataUpdatedAt, returnedCount]`로 표현한다. 각 `candleColumns` 안에서 동일 index는 동일 candle이다. 후보를 기존 compact-v3 의미로 복원한 값은 KR/US 모두 전체 deep equality가 성립했고, candle 필드 수 8 및 최대20개 제약을 확인했다.

Node.js 24.14.0에서 34회 interleave, warm-up6회, n=28로 JSON parse를 측정했다. Gzip은 `zlib.gzipSync` level7/windowBits12, 시장별 memLevel, chunk64KiB replay다. gzipSync stream flush 차이가 있으므로 candidate gzip bytes는 예측치이며 production exact size가 아니다.

| 시장 | 운영 v3 gzip/raw | v4 replay gzip/raw | gzip 감소(운영 v3 대비) | raw 감소 | JSON.parse p50 v3→v4 | p90 v3→v4 |
|---|---:|---:|---:|---:|---:|---:|
| KR | 958,346 / 3,991,246B | 818,373 / 3,935,212B | 139,973B | 56,034B | 9.90→8.67ms (−12.42%) | 21.99→22.89ms (+4.09%) |
| US | 2,163,289 / 8,575,865B | 1,878,509 / 8,459,670B | 284,780B | 116,195B | 40.10→27.80ms (−30.67%) | 73.16→38.87ms (−46.87%) |

이 측정은 운영 v3 gzip source와 로컬 gzip replay output을 비교한 사전 후보 평가다. API 생산 JSON stringify/DB query/gzip stream 및 네트워크 왕복 완료 시간은 포함하지 않으며 production bytes 개선으로 단정하지 않는다. v4를 opt-in으로 구현하고 배포한 뒤 동일 운영 API A/B로 gzip/raw bytes, parse, full completion을 검증한다. default는 compact-v2로 유지한다.

## compact-v4 OCI 배포 후 운영 API A/B — 2026-12-01

SQL 문법 오류를 `ef5459e9`에서 수정한 OCI 배포 run [46576677793](https://github.com/pjtss/StockMan/actions/runs/46576677793)이 전체 Verify·Package·Upload·Activate 성공으로 완료됐다. Activation에서 두 v4 gzip cache warm도 끝까지 성공했다(KR818,294B, US1,878,488B). PostgreSQL 운영 쿼리 결과로 생성된 실제 v4 파일을 gunzip/parse하고 compact-v2 형식으로 복원해 ticker, 시가총액, daily metadata와 모든 candle tuple을 전수 비교했다. 두 시장 모두 전체 deep equality, 8필드 candle, 최대20개, `returnedCount` parity가 일치했다.

동일 HTTPS HTTP/1.1 keep-alive connection, `Accept-Encoding: identity`로 시장별 `compact-v2`와 `compact-v4`를 12회 교차 요청했다. 각 시장에서 두 format 순서를 매 라운드 교대로 바꿨고 format별 처음2회를 제외한 n=10을 요약했다. 48건 모두 HTTP200, `application/gzip`, HTTP `Content-Encoding` 없음, API gzip cache `HIT`였다. Cache가 생성된 배포 직후 고정 gzip bytes에서 재사용된 HIT 결과라 server-side SQL/gzip 생성 시간은 포함하지 않는다.

| 시장 | 포맷 | gzip/raw bytes | ticker/candle | TTFB p50/p90 | body p50/p90 | gunzip p50 | JSON.parse p50/p90 | 전체 p50/p90 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| KR | compact-v2 | 998,052 / 4,392,521 | 2,336 / 46,720 | 51.58 / 86.12ms | 149.60 / 210.71ms | 13.38ms | 13.07 / 14.04ms | 196.48 / 301.38ms |
| KR | compact-v4 | 818,294 / 3,935,233 | 2,336 / 46,720 | 48.44 / 86.45ms | 124.81 / 190.22ms | 14.52ms | 10.11 / 11.54ms | 175.71 / 252.27ms |
| US | compact-v2 | 2,314,780 / 9,437,203 | 5,011 / 98,500 | 49.80 / 57.90ms | 398.26 / 625.90ms | 34.87ms | 46.40 / 87.90ms | 445.96 / 677.80ms |
| US | compact-v4 | 1,878,488 / 8,459,694 | 5,011 / 98,500 | 50.04 / 89.93ms | 287.29 / 438.60ms | 25.39ms | 33.52 / 39.94ms | 332.28 / 540.67ms |

v4 gzip body는 KR179,758B(18.01%), US436,292B(18.85%) 감소했다. 해제 JSON은 KR457,288B(10.41%), US977,509B(10.36%) 줄었다. JSON.parse p50은 KR22.65%, US27.76% 감소했다. 요청 시작부터 전체 body 완료까지의 p50은 KR20.77ms(10.57%), US113.68ms(25.49%) 단축했고 p90은 KR49.11ms(16.29%), US137.13ms(20.23%) 단축했다. client body p50은 KR24.79ms, US110.97ms 짧았다. TTFB p50은 사실상 비슷하지만 US p90은 v4가 32.03ms 길어 흔들림을 보였으며 전체 완료시간 표본의 원인이 네트워크/서버 중 무엇인지는 분리하지 않았다.

이는 단일 client·단일 운영 구간의 HIT n=10/조합으로 population percentile이나 독립적인 부하 시험은 아니다. 두 순서와 시장을 interleave했지만 시간에 따른 server/network variation을 제거하지 못한다. 그럼에도 양 시장에서 gzip bytes, parse p50, body p50 및 전체 completion p50/p90가 모두 감소했고 전체 데이터 동등성이 검증되어 v4를 opt-in 성능 포맷으로 유지한다. 기존 공개 API 기본 응답 계약과 기존 소비자 호환성을 위해 default compact-v2는 바꾸지 않았다. API consumers는 `?format=compact-v4`를 명시해야 한다. 다음 성능 조사는 fresh MISS의 SQL/query/gzip stage와 반복 자연 warm cycle의 CPU/DB 부담을 따로 측정한다.

### compact-v4 fresh generation 내부 계측과 빠른 SQL 후보 — 2026-12-01

마지막 운영 프로세스 activation cache warm이 남긴 `getRecentPublicDailyExportTimings`를 read-only `exportTimingsOnly` 진단 응답으로 확인했다. 여기서 `universeCacheStatus=HIT`은 종목 universe 메모리 캐시 hit이고, 아래 응답은 각각 새 gzip cache를 생성한 API cache MISS다. warm 호출은 sequential이므로 이 표본은 통제 실험이 아니라 실제 생성 경로를 찾는 진단 근거다. `batchQueryWallMs`는 parallel wave wall time이며 `batchQueryDurationMs`는 개별 SQL 수행시간의 합이다.

| 시장/format | batch 수 | batch SQL wall | SQL 시간 합 | JSON minify | gzip write callback 합 | API 생성 완료 | gzip bytes |
|---|---:|---:|---:|---:|---:|---:|---:|
| KR compact-v2 | 5 | 1,785ms | 7,294ms | 226ms | 688ms | 2,501ms | 998,048 |
| KR compact-v3 | 5 | 306ms | 1,198ms | 194ms | 1,083ms | 1,402ms | 958,346 |
| KR compact-v4 | 5 | 1,395ms | 5,586ms | 200ms | 588ms | 2,007ms | 818,287 |
| US compact-v2 | 6 | 2,395ms | 10,726ms | 404ms | 1,300ms | 3,690ms | 2,314,780 |
| US compact-v3 | 6 | 894ms | 3,274ms | 295ms | 1,105ms | 1,904ms | 2,163,289 |
| US compact-v4 | 6 | 6,495ms | 29,047ms | 523ms | 3,110ms | 7,995ms | 1,879,133 |

V4 소비자 응답 크기는 가장 작지만 fresh generation에서는 특히 US가 v2보다4.3초, 빠른 v3 SQL 경로보다6.1초 느렸다. 첫 구현이 SQL에서 각 candle tuple array를 여덟 번 `json_array_elements`/`json_agg`해 열 배열을 만들면서 DB 작업을 크게 늘린 것이 원인이다. 이를 확인하려고 운영 v3 batch 응답을 local Node.js로 parse하고 tuples를 column으로 transpose한 뒤 JSON.stringify/gzipSync로 replay했다. 34회 interleave, 앞6회 제외 n=28에서 v4 batch를 구성하는 parse+transpose p50/p90은 KR13.43/79.44ms, US60.16/277.14ms; stringify는 KR17.33/22.96ms, US50.87/88.80ms였다. 전체 raw output은 운영 v4 대비3B 차이(KR)/동일(US)였고, decode한 chunks의 전체 JSON 값은 양쪽 운영 v4 payload와 deep equality였다. gzipSync replay의 KR819,264B/US1,878,510B는 production stream의 exact size가 아니지만 운영 v4 크기와 각각977B/623B 차이다.

새 구현은 v4 응답 contract를 유지하고 DB에서는 더 빠른 v3 batch JSON을 가져와 Node에서 한 batch씩 v4 candle columns로 변환한다. `JSON.stringify` 결과는 이미 compact이므로 v4 batch에서 별도 whitespace minifier도 생략한다. OCI workflow [46581951606](https://github.com/pjtss/StockMan/actions/runs/46581951606)은 Verify·Package·Upload·Activate 전체 성공으로 완료됐다. 운영 `exportTimingsOnly` ring의 activation warm generation은 KR v4 SQL wall601ms, transform713ms, minify8ms, gzip write callback1,596ms, total2,089ms, gzip818,278B였고 US는 각각2,216ms, 2,227ms, 88ms, 2,886ms, 4,293ms, 1,878,488B였다. 같은 배포에서 v3는 KR total1,188ms/958,346B, US3,594ms/2,163,289B였다. 이전 v4 SQL 경로의 KR2,007ms/US7,995ms보다 KR은82ms 느려졌고 US는3,702ms(46.3%) 빨라졌다. 따라서 SQL 쿼리는 확실히 줄었지만 v4는 v3보다 cold generation KR901ms, US699ms 느리며, US Node transform은2,227ms로 새 병목이다. 이 포맷은 이전 v4 대비 개선됐으나 fresh API generation 속도 최선은 아니다.\n\n배포 후 공개 API를 v3/v4 각 시장에서 GET해 gzip을 해제하고 ticker·marketCap·daily metadata·전체 candle을 복원 비교했다. 네 응답 모두 HTTP200/cache HIT/application-gzip이며 v4 전체 의미값이 v3와 동일했고 최대 봉수20, ticker KR2,336/US5,011, candle KR46,720/US98,500이었다. 응답 gzip은 KR958,346→818,278B(140,068B,14.62% 감소), US2,163,289→1,878,488B(284,801B,13.16% 감소)였고 raw JSON은 KR3,991,246→3,935,236B(56,010B,1.40%), US8,575,865→8,459,694B(116,171B,1.35%) 감소했다.\n\n이 activation warm들은 순차 format 작업이라 DB/CPU 상태가 같지 않고 각 조합 1회뿐이다. timing ring은 서버 생성시간을 기록하며 API cache HIT latency와 분리한다. API cache HIT은 DB 생성 단계를 건너뛰므로 위 client payload 이득이 gzip MISS server generation 속도를 보장하지 않는다. 로컬에서 v3 payload를 12회 변환해 현재 push 방식과 사전 할당 배열 방식의 p50을 비교했을 때 KR26.61→25.63ms, US86.96→84.43ms였고 결과 payload는 동일했다. 약 1~3% 로컬 개선은 운영 713/2,227ms transform을 설명하지 못해 구현하지 않는다. 다음 개선은 Node CPU의 batch parse/transpose/stringify를 운영 환경에서 더 효율적으로 줄이는 후보를 먼저 재현하고, gzip decode/parity와 MISS timing이 확인된 경우에만 배포한다.

## compact-v3 OCI 배포 후 운영 API A/B — 2026-12-01

Commit `3f0f7a24` 배포 workflow [46566146770](https://github.com/pjtss/StockMan/actions/runs/46566146770)이 Verify, Package, Upload, Activate 모두 성공했다. 같은 HTTPS HTTP/1.1 keep-alive 연결에서 `compact-v2`/`compact-v3`를 시장별 12회 교차 호출하고 format별 첫2회를 제외해 각각 n=10을 계산했다. 모든 응답은 HTTP200, `application/gzip`, `Content-Encoding` 없음, `X-Public-Daily-Export-Cache: HIT`였다.

V3 envelope의 fields/alignment, 세 배열 길이 일치, ticker 순서, marketCap/daily metadata와 candle 8 tuple을 확인했다. V3를 기존 v2 row 객체로 복원한 전체 값이 compact-v2와 `deepStrictEqual`로 양 시장 모두 일치했다. 모든 종목이 최대20봉이고 `returnedCount`가 봉 수와 같았다.

| 시장 | 포맷 | gzip/raw bytes | 티커/캔들 | TTFB p50/p90 | body p50/p90 | gunzip p50 | JSON.parse p50 | 전체 p50/p90 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| KR | compact-v2 | 998,048 / 4,392,521 | 2,336 / 46,720 | 48.85 / 53.52ms | 156.46 / 171.64ms | 19.10ms | 20.32ms | 193.77 / 213.62ms |
| KR | compact-v3 | 958,346 / 3,991,246 | 2,336 / 46,720 | 47.66 / 60.90ms | 159.33 / 175.48ms | 15.31ms | 15.35ms | 193.69 / 205.76ms |
| US | compact-v2 | 2,314,780 / 9,437,203 | 5,011 / 98,500 | 49.15 / 50.85ms | 286.10 / 328.51ms | 43.48ms | 74.88ms | 413.65 / 551.61ms |
| US | compact-v3 | 2,163,289 / 8,575,865 | 5,011 / 98,500 | 47.98 / 49.96ms | 280.53 / 307.18ms | 44.10ms | 47.02ms | 376.66 / 407.97ms |

압축 payload는 KR 39,702B(3.98%), US 151,491B(6.54%) 감소했고 raw JSON은 각각9.14%, 9.13% 감소했다. JSON.parse p50은 KR24.46%, US37.21% 감소했다. end-to-end 전체 p50은 KR193.77→193.69ms로 사실상 동일(−0.04%)했고 p90은 3.68% 개선됐다. US 전체 p50/p90은 8.94%/26.04% 개선됐다. 따라서 이 단일 client 표본에서 KR median 완료가 빨라졌다고 주장하지 않으며, US의 반복 n=10 결과와 두 시장 parse/용량 감소를 후보 개선 근거로 기록한다.

기존 compact-v2 gzip/raw SHA는 운영 기준선과 같았다(KR `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd`, US `39f0000a8054c903161248249d1e43dbbe68140a621083d26f0a9523da2be7c1`). V3는 wire representation이 달라 raw SHA도 다르지만, 해석 후 v2와의 전체 값 동등성을 검증했다. 모든 샘플이 warm cache HIT라 이 측정은 server-side gzip generation/CPU 비용을 말해주지 않는다. 9분 warm timer에 generation 두 건이 추가되는 운영 부담은 다음 natural cycle에서 별도 관찰해야 한다. 기존 API 호환성을 위해 v3는 계속 opt-in이며 default compact-v2는 유지한다.

### compact-v3 gzip level 5/6/7 local replay — level 7 유지

운영 compact-v3 gzip에서 복원한 KR raw 3,991,246B와 US raw 8,575,865B를 Node.js `zlib.gzipSync`로 level5/6/7 interleave 25회 재생하고 앞5회를 제외해 각 n=20을 비교했다. `windowBits=12`, KR `memLevel=8`/US `memLevel=9`, chunk64KiB 설정을 사용했으며 각 output은 gunzip해 raw byte 길이를 확인했다. gzipSync와 운영 stream의 flush 차이 때문에 output 절대 bytes는 운영 응답 크기로 보지 않고 같은 replay 안의 level 간 차이만 비교한다.

| 시장 | level | replay gzip bytes | level7 대비 | 압축 처리 p50/p90 |
|---|---:|---:|---:|---:|
| KR | 5 | 984,768 | +26,317B (+2.75%) | 76.85 / 102.83ms |
| KR | 6 | 982,214 | +23,763B (+2.48%) | 80.25 / 99.89ms |
| KR | 7 | 958,451 | 기준 | 85.20 / 99.91ms |
| US | 5 | 2,219,491 | +56,021B (+2.59%) | 169.19 / 212.45ms |
| US | 6 | 2,217,087 | +53,617B (+2.48%) | 192.44 / 217.27ms |
| US | 7 | 2,163,470 | 기준 | 198.26 / 217.43ms |

낮은 level은 이 로컬 replay에서 압축 처리 p50을 줄였지만 다운로드 gzip이 더 커졌다. 운영 일반 호출은 gzip cache HIT를 읽으므로 server-side 압축 작업 절감이 사용자 HIT 완료시간을 줄이지 않는다. 따라서 속도 이득을 확정하지 못한 채 client payload와 cache byte를 늘리지 않도록 level7을 유지했다. 이 replay는 운영 server CPU/압축시간 측정이 아니다.

### compact-v3 batch-columnar candidate local replay — 2026-12-01

동일한 API 의미를 더 빠르게 소비할 수 있는 표현을 찾기 위해 운영 compact-v2 gzip의 raw JSON을 가져와 exact source 값으로 compact-v3 후보를 재구성했다. Node.js v24.14.0에서 운영 batch 경계 KR 500×4+336, US100+1,000×4+911마다 `ticker`, `marketCap`, `daily` 각각의 value tuple 배열을 담는 columnar chunk를 만들었다. 응답 header의 `fields`가 tuple 열 이름과 순서를 설명하고, 같은 chunk/index의 세 배열이 같은 종목이다. `daily` 배열의 candle은 기존 8-field tuple을 유지했다. 후보를 decode해 기존 object-per-ticker로 되돌린 결과 전체 JSON 값, ticker 순서와 모든 candle/metadata의 deep equality가 양 시장에서 일치했다.

Baseline raw와 compact-v3 parse를 34-round interleave, 첫6회 제외 n=28로 비교했다. Candidate gzip은 Node.js zlib `gzipSync` level7/windowBits12, 시장별 memLevel, chunk64KiB로 만들었다([Node.js v24.14.0 zlib API](https://nodejs.org/download/release/v24.14.0/docs/api/zlib.html#zlibgzipbuffer-options-callback)). 운영 source gzip bytes와 local stream output은 flush boundary 때문에 KR7B/US7B 다르게 재현됐으므로 표의 byte 절감은 운영 source gzip 크기와 local candidate output을 비교한 보수적 값이며, production gzip exact size로 간주하지 않는다.

| 시장 | 운영 compact-v2 gzip → v3 replay | gzip 감소 | JSON.parse p50 v2 → v3 | p90 v2 → v3 |
|---|---:|---:|---:|---:|
| KR | 998,048 → 958,442B | 39,606B (3.97%) | 23.75 → 19.46ms (−18.1%) | 51.40 → 37.36ms (−27.3%) |
| US | 2,314,780 → 2,163,470B | 151,310B (6.54%) | 159.98 → 114.35ms (−28.5%) | 215.21 → 177.31ms (−17.6%) |

값은 local Windows Node JSON.parse와 zlib replay이며 운영 client completion, 사용자 LLM runtime, OCI query/write/CPU는 포함하지 않는다. Raw API schema 자체를 기본값에서 교체하지 않고 opt-in `?format=compact-v3`로 추가한다. v2/compact/full 기본·기존 format은 그대로 두고 v3는 same-index-aligned batch chunks, 8-candle tuple과 metadata를 fields로 명시한다. 이를 client가 기존 데이터로 lossless 복원하는 회귀 테스트를 둔다. 추가 format을 stale 전에 유지하려고 OCI process cache cap은 6→8 entries, activation/timer warm targets는 시장별 v3를 포함해 총 8개가 된다. 따라서 매 9분 refresh 작업이 기존보다 두 generation(약33%) 증가하므로 운영 stage timing·warm cycle 완료·public gzip HIT end-to-end를 배포 후 확인하고, 순차 completion p50/p90이나 DB timer 부담이 악화되면 warm target/format을 재조정한다. 사용자에게 실제 개선이 확인되기 전까지 compact-v3를 기본값으로 바꾸지 않는다.

### 운영 gzip HIT 기준선 재측정 및 TLS HTTP/2 협상 확인 — 2026-12-01

공개 운영 API를 동일 HTTP/1.1 keep-alive Node client로 KR/US 순차 교차 12회씩 호출했다. 첫2회/market은 warm-up으로 제외해 n=10/market을 계산했다. 각 gzip body를 모두 읽고 gunzip/JSON parse 후 top-level rows의 `ticker`, `marketCap`, `daily.candles`, candle tuple 길이8, 종목별 최대20봉을 확인했다.

| market | status/cache | TTFB p50/p90 | completion p50/p90 | gzip/raw bytes | ticker/candles | raw SHA-256 |
|---|---|---:|---:|---:|---:|---|
| KR | 200/HIT | 48.32/84.16ms | 390.02/546.30ms | 998,048 / 4,392,521 | 2,336 / 46,720 | `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd` |
| US | 200/HIT | 56.19/64.11ms | 870.20/1,055.30ms | 2,314,780 / 9,437,203 | 5,011 / 98,500 | `39f0000a8054c903161248249d1e43dbbe68140a621083d26f0a9523da2be7c1` |

모든 응답은 `application/gzip`, `Content-Encoding` 없음, HTTP/1.1 chunked였고 schema/tuple/max20 위반은0이다. 과거 기준선보다 completion p50은 이번 표본에서 길지만 TTFB는 약48–56ms이고, 이 단일 클라이언트 run은 측정 시점별 egress/network 또는 외부 load를 통제하지 않는다. 따라서 차이를 API code나 운영 CPU/Nginx 탓으로 귀속하지 않는다. HTTP/2도 Node TLS ALPN `h2` 시도로 확인했지만 endpoint가 `no application protocol` TLS alert를 반환해 연결이 성립하지 않았다. 현재 public ingress에 HTTP/2를 강제하는 변경은 근거가 없고 해당 전송 후보를 적용하지 않았다. runtime/API/DB/Nginx 설정은 바뀌지 않았으며 배포도 없다.

### Gzip level 8/9 운영 payload replay 후보 기각 — 2026-12-01

속도 개선 가능성을 확인하려고 운영 default API에서 읽은 KR/US raw gzip payload를 로컬 Node.js zlib로 재생했다. raw JSON을 재직렬화하지 않고 top-level item bytes를 나눠 현재 운영 batch 경계(KR 500×4+336, US 100+1,000×4+911)를 재구성했다. level7/8/9를 interleave 14회 실행하고 각 조건 첫4회를 제외해 n=10을 계산했다. `windowBits=12`, 시장별 현재 `memLevel`(KR8/US9), `chunkSize=64KiB`, default strategy, 기존 opening/flush/comma/write/final stream 동작을 유지했다. 각 결과 gunzip SHA-256과 raw byte 길이가 운영 input과 일치했다. 재생 gzip의 source 대비 1–2 byte 차이는 stream flush boundary 차이로 raw data parity에는 영향이 없다.

| 시장 | level | gzip bytes | level7 대비 절감 | 압축 p50/p90 |
|---|---:|---:|---:|---:|
| KR | 7 | 998,047 | 기준 | 97.63 / 110.17ms |
| KR | 8 | 997,833 | 214B (0.021%) | 104.04 / 118.77ms |
| KR | 9 | 997,832 | 215B (0.022%) | 104.41 / 122.33ms |
| US | 7 | 2,314,778 | 기준 | 724.90 / 858.96ms |
| US | 8 | 2,313,364 | 1,414B (0.061%) | 683.91 / 1,180.02ms |
| US | 9 | 2,313,364 | 1,414B (0.061%) | 689.07 / 907.28ms |

후보는 gzip을 몇십~1,400 byte 더 줄이는 데 그쳤고 US p90 편차도 컸다. 압축 level을 높이면 크기가 줄 수 있지만 실행시간을 늘릴 수 있다는 Node.js 공식 zlib 문서의 설명과도 부합한다([zlib options](https://nodejs.org/api/zlib.html#class-options)). 기존 운영 HIT 완료시간이 KR/US 수백 ms인 조건에서 이 전송량 차이는 실사용 개선을 뒷받침하지 못하므로 production gzip level7을 유지한다. 이건 운영 서버의 압축시간 비교가 아니라 운영 raw bytes를 로컬에서 replay한 결과이며, 운영 CPU·동시성·network 영향을 측정하지 않았다. 재생 요약의 SHA는 KR `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd`, US `39f0000a8054c903161248249d1e43dbbe68140a621083d26f0a9523da2be7c1`이다.

운영 authenticated read-only timing에서 compact-v2/compact/full은 해당 activation 뒤 각각 1회씩만 관측했다. DB query elapsed는 batch 내부 중첩 누계이므로 total과 더하지 않으며, 한 cycle의 값으로 compact-v2가 느리거나 특정 DB stage가 원인이라고 판정하지 않는다. 다음 generation 개선은 format별 여러 natural cycle이 같은 방향의 stage 변화와 함께 반복될 때만 후보화한다. runtime/API/DB/Nginx 설정은 변경하지 않았고 배포도 없었다.

## Nginx upstream keepalive 후보 원복 배포 사후검증 — 2026-12-01

원복 commit `9e23820c`가 `oci`와 검증 브랜치에 push됐고 OCI workflow [46546616594](https://github.com/pjtss/StockMan/actions/runs/46546616594)이 Verify, standalone package, upload, activate 전체 성공으로 완료됐다. 원격 activation 로그에서 PostgreSQL schema V185가 up-to-date, 각 시장 compact-v2/compact/full warm 성공, `nginx -t` syntax/test 성공, Discord command registration을 확인했다. `server_name "_"` conflict warning은 이전 baseline activation에도 기록된 기존 경고다. 운영 health GET은 HTTP200/`status: ok`였다. public API는 HTTP200, `application/gzip`, Content-Encoding 없음으로 응답했고 아래 검증을 통과했다.

| 시장 | gzip/raw bytes | ticker/candles | 종목별 최대 봉 | gzip·schema 위반 | 완료시간 p50/p90, n=10 |
|---|---:|---:|---:|---:|---:|
| KR | 998,048 / 4,392,521 | 2,336 / 46,720 | 20 | 0 | 164 / 380ms |
| US | 2,314,780 / 9,437,203 | 5,011 / 98,500 | 20 | 0 | 352 / 441ms |

검사는 gzip 해제, 최상위 array, `ticker`·`marketCap`·`daily`, 8-field candle tuple, ticker별 최대20봉과 전체 row/candle 수를 확인했다. 완료시간은 운영 단일 client에서 각 market GET 10회를 순차 측정한 end-to-end 값이다. TTFB는 KR336,50,45,46,45,44,46,52,52,49ms, US45,46,47,47,48,46,47,45,45,47ms였다. 첫 KR 요청 및 tail variance가 있어 이 수치는 client 측정 표본이며 후보 원복에 따른 속도 인과 효과로 해석하지 않는다. 응답 bytes는 baseline payload와 일치한다. 운영 API 계약 검증과 workflow activation은 모두 성공했지만 latency 측정은 후보 원복의 인과 속도 효과를 입증하지 않는다.

<!-- catalog-description: compact-v2의 LLM token 감소 후보, 구현·전체 검증·OCI 배포와 운영 API parity/속도 실측을 기록합니다. -->

## 범위

LLM이 압축을 풀고 JSON을 읽을 때 ticker마다 반복되는 tuple 설명을 제거하는 `compact-v2`를 기본값으로 제공하고 기존 self-describing tuple은 `format=compact`, 객체형 봉은 `format=full`로 유지한다. 응답의 ticker, 시가총액, daily metadata와 8개 candle tuple 값·순서, 보통주 필터 및 종목당 최대 20봉은 같다. 기본 query URL의 serialization contract가 바뀌므로 이전 default schema를 기대하는 호출자는 `format=compact`를 지정하면 된다.

## 후보 평가

공식 운영 host `stockman.r-e.kr`에서 KR/US compact gzip을 각각 HTTP200/HIT로 읽었다. 원본 raw payload는 ticker 2,337/5,011개와 46,740/98,500개 candles를 포함한다. Node v24.14.0에서 `daily.candleEncoding`과 `daily.candleFields`만 제거해 payload를 만들고 기존 level5/windowBits12/market memLevel/chunk64KiB로 재압축했다. Payload raw SHA/기존 fields/candle values를 보존하는지와 tuple 크기 8을 확인했다.

| Market | Tickers | Gzip compact | Gzip compact-v2 | Raw bytes 감소 | o200k_base token 감소 | JSON.parse median 감소 |
|---|---:|---:|---:|---:|---:|---:|
| KR | 2,337 | 1,027,399B | 1,022,636B (−0.46%) | 271,092B (−5.81%) | 77,121 | 0.58ms |
| US | 5,011 | 2,383,390B | 2,372,248B (−0.47%) | 581,276B (−5.79%) | 165,363 | 1.30ms |

Token counts use `js-tiktoken` 1.0.21 with `o200k_base` and are estimates for that encoding, not a guarantee for other LLM tokenizers. Node JSON.parse used 90 alternating measured parses after 10 warm-up rounds and explicit GC before each timed parse; medians compare only raw JSON parsing, not download or a full LLM request. The direct transfer savings are small; the practical value for this consumer is removing repeated schema tokens while preserving all requested market data.

## 최초 운영 배포 사후검증 및 수정

[OCI workflow 46273947890](https://github.com/pjtss/StockMan/actions/runs/46273947890)은 Verify·Package·Upload·Activate 모두 성공했다. 2026-11-29 운영에서 순차 GET한 첫 배포 사후검증 결과는 다음과 같다. 시간은 호출한 클라이언트의 TTFB/전체 body 완료 시간이며 한 차례 표본이다.

| Market / format | Cache | TTFB | 완료 | gzip / raw bytes | Candle 확인 |
|---|---|---:|---:|---:|---|
| KR default | HIT | 1,259ms | 1,934ms | 1,224,240 / 7,712,981 | 객체 (실패) |
| KR compact | MISS | 453ms | 4,590ms | 1,027,399 / 4,665,533 | tuple-v1 8칸 |
| KR full | HIT | 265ms | 751ms | 1,224,240 / 7,712,981 | 객체 |
| US default | HIT | 60ms | 939ms | 2,853,610 / 16,445,021 | 객체 (실패) |
| US compact | MISS | 67ms | 2,915ms | 2,383,390 / 10,032,797 | tuple-v1 8칸 |
| US full | HIT | 104ms | 1,213ms | 2,853,209 / 16,445,021 | 객체 |

모든 응답은 HTTP200, `application/gzip`, `Content-Encoding` 없음, ticker KR2,337/US5,011, 최대20봉이었다. 그러나 default/v2가 compact tuple을 반환하지 않았고 gzip 크기가 full과 같아 기본 API 변경 조건을 충족하지 못했다. 이유는 `lib/public-daily-export.ts`에서 `format === "compact"`일 때만 `compact_candles`를 선택한 SQL 조건이었다. `compact-v2`의 배치와 query 이름은 compact였으나 실제 candle SQL 컬럼은 `full_candles`였다. compact는 테스트/운영에서 tuple-v1을 반환했다. Default와 full의 캐시 HIT는 이 잘못된 본문이 warm된 결과다.

이를 `format === "full" ? "full_candles" : "compact_candles"`로 고쳤고 기본 형식 route test가 생성 SQL에 `d.compact_candles`가 있는지 검사하도록 했다. 집중 테스트 34/34 통과. 수정 후 전체 `npm run deploy:verify`도 통과했다: 292 test files passed/1 skipped, 1,733 tests passed/3 skipped, typecheck, Next production build, docs/API/security/cron audits, standalone HTTP와 Chrome desktop/mobile smoke 성공. 생성된 `docs/api/route-inventory.json`, `next-env.d.ts`, `tsconfig.json`은 verify 산출물이어서 변경분을 복원했다. 수정은 commit `58b7055d`로 배포됐다. [OCI workflow 46276637621](https://github.com/pjtss/StockMan/actions/runs/46276637621)은 Verify·Package·Upload·Activate에 모두 성공했고, 운영 실측과 최종 parity 검증은 아래에 기록한다.

## 수정 후 운영 API 실측 — 2026-11-30

수정 commit `58b7055d` 배포 후 공식 운영 host에서 default, explicit `format=compact-v2`, `format=compact`, `format=full`을 시장별 읽기 전용 GET으로 확인했다. 모든 응답이 HTTP200, `application/gzip`, `Content-Encoding` 없음이었다. 두 시장의 default/v2 candle은 전부 8칸 tuple이고 compact는 `tuple-v1` 및 필드 설명을 포함하며 full은 8개 필드를 가진 객체 candle이다. KR2,337 / US5,011 ticker 각각의 `ticker`, `marketCap`, `daily`, `returnedCount`, 최대20봉을 확인했다. 전체 tuple 값/순서를 full 객체의 date/open/high/low/close/volume/tradingValue/fetchedAt과 대조했고 일치했다. Default와 explicit v2의 gunzip JSON 및 gzip SHA가 시장별 일치했다.

| Market | Format | gzip bytes | Raw JSON bytes | ticker | max candles | Parity/구조 |
|---|---|---:|---:|---:|---:|---|
| KR | default compact-v2 | 1,022,643 | 4,394,441 | 2,337 | 20 | 8-value tuple |
| KR | explicit compact-v2 | 1,022,643 | 4,394,441 | 2,337 | 20 | default와 SHA 동일 |
| KR | compact | 1,027,399 | 4,665,533 | 2,337 | 20 | self-describing tuple-v1 |
| KR | full | 1,224,240 | 7,712,981 | 2,337 | 20 | 객체 봉, tuple 값 parity |
| US | default compact-v2 | 2,372,255 | 9,451,521 | 5,011 | 20 | 8-value tuple |
| US | explicit compact-v2 | 2,372,255 | 9,451,521 | 5,011 | 20 | default와 SHA 동일 |
| US | compact | 2,383,390 | 10,032,797 | 5,011 | 20 | self-describing tuple-v1 |
| US | full | 2,853,209 | 16,445,021 | 5,011 | 20 | 객체 봉, tuple 값 parity |

Compact 대비 기본 v2의 실제 운영 gzip 감소는 KR4,756B(0.463%), US11,135B(0.467%)다. 압축 해제 JSON은 KR271,092B(5.81%), US581,276B(5.79%) 작다. 5회씩 교차 순서를 바꿔 각 시장·format별 gzip HIT 요청을 측정했다. 순서 `(default,compact,full)`은 매 회 회전했다. 클라이언트 TTFB/전체 완료 중앙값은 다음과 같다.

| Market | Format | n | TTFB median | 전체 body 완료 median |
|---|---|---:|---:|---:|
| KR | default compact-v2 | 5 | 53.5ms | 260.3ms |
| KR | compact | 5 | 60.8ms | 281.5ms |
| KR | full | 5 | 50.8ms | 272.7ms |
| US | default compact-v2 | 5 | 57.4ms | 482.3ms |
| US | compact | 5 | 55.2ms | 475.4ms |
| US | full | 5 | 55.8ms | 471.1ms |

HIT 완료시간은 시장과 형식 사이에서 뚜렷하고 일관된 순위를 보이지 않는다. 요청 경로별 네트워크·TLS·외부 traffic 및 측정 noise를 통제하지 않았으므로 이를 v2의 latency 개선 효과라고 주장하지 않는다. 확인 가능한 이득은 응답 gzip/raw 크기 및 JSON.parse 전 입력 byte 감소이며, 5회 측정은 2026-11-30의 운영 표본이지 p95/지속 부하 테스트가 아니다.

수정 전 activation log에서 KR/US `compact` warm은 `terminated`였고 PostgreSQL SQLSTATE는 출력되지 않았다. 코드/실행 방식 조사에서 compact와 compact-v2가 named prepared statement/query-flight 이름을 공유하면서 서로 다른 SQL을 사용한 충돌 원인을 찾았다. compact만 schema JSON 필드를 추가하고 있었으며 node-postgres는 named statement를 connection별로 cache한다([공식 query 문서](https://node-postgres.com/features/queries#prepared-statements)). `lib/public-daily-export.ts`에서 query name을 format마다 분리하고 route tests가 full/compact/compact-v2 이름을 각각 검사하도록 수정했다. commit `6fabb449` 배포 [OCI workflow 46280681147](https://github.com/pjtss/StockMan/actions/runs/46280681147)의 Verify·Package·Upload·Activate가 성공했다. activation log에 KR/US compact-v2·compact·full warm 6건이 모두 `warm completed`로 기록됐다. 이후 운영 public GET 8건(default, explicit compact-v2, compact, full × KR/US)이 모두 HTTP200, application/gzip, Content-Encoding 없음, cache HIT였다. 각 응답을 gunzip/JSON parse했고 ticker·marketCap·daily, returnedCount, 최대20봉 및 tuple↔full object candle 값 parity를 확인했다. warm별 gzip bytes는 KR1,022,643/1,027,399/1,224,615B, US2,372,255/2,383,390/2,853,614B (순서 compact-v2/compact/full). default와 explicit v2의 raw SHA는 KR `0eb707a679b98c721d2df57e7eab6388a814f1f943f4850407decf235b1103d8`, US `e6a76861a2b94170ca340bf34766aa19bc6910679ff064c0bb1587042f95c29b`로 동일했다. 따라서 named-statement/query-flight 이름 충돌 경로가 수정됐고 예열 증상은 운영 재배포에서 재현되지 않았다. 최초 server-side SQLSTATE는 기록되지 않아 과거 그 두 실패의 세부 예외 문구는 미확인으로 남긴다. activation 결과는 best-effort이므로 추후 warm 실패 시 release는 유지되며 warning을 남긴다.

## Implementation and delivery

코드는 `compact-v2`를 기본값으로 하고 명시적 `format=compact`와 `format=full`의 기존 응답 형식을 유지한다. v2는 compact 배치 크기/동시성 및 gzip 설정을 공유한다. 프로세스 캐시는 여섯 시장/형식 응답을 지원하고 OCI activation/warm timer는 KR·US 세 형식을 순차 예열한다. 첫 compact-v2 배포에서 compact 예열의 `terminated` 경고가 관찰됐으나, 후속 query 이름 분리 뒤 수정 배포 로그에서 여섯 예열이 모두 완료됐고 운영 8개 GET은 HIT 및 parity 검증을 통과했다. 자세한 근거는 아래 후속 절에 기록한다.

## 기본 compact-v2 gzip 속도 후보 재측정 — 2026-11-30

운영 default API(`/api/public/daily-export/{kr,us}`)를 읽기 전용 GET으로 각각 내려받고 원문 gzip을 해제했다. HTTP200이었고 2,337/5,011 ticker, 각 ticker의 `ticker`·`marketCap`·`daily` 필드 및 최대20봉을 확인했다. 원문 raw JSON 크기는 `Buffer.byteLength` 기준 KR4,394,441B/US9,451,521B이며 SHA-256은 앞서 확정한 default v2 기준과 일치했다. 최초 보고서 초안의 KR4,374,085/US9,384,127은 JavaScript 문자열 `.length`(UTF-16 code unit 수)여서 UTF-8 byte 수보다 작게 기록된 측정 도구 오류였고, 배포 후 byte 길이 대조에서 발견해 교정했다. gzip bytes와 raw SHA에는 영향이 없다. 운영 gzip은 KR1,022,643B/US2,372,259B였다. 뒤의 US replay level5 출력은2,372,255B로 4B 차이가 있는데, API의 5초 heartbeat flush 경계에 따른 차이일 수 있으며 원문 SHA는 같았다.

운영 raw JSON을 기존 export batch/write 경계로 나눠 Node.js `createGzip` level1–5를 각15회 교차 실행하고 처음3회 warm-up을 제외한12회 중앙값을 비교했다. `windowBits=12`, KR/US `memLevel=8/9`, `chunkSize=64KiB`, 기본 전략, opening `[` 뒤 flush, batch별 write 및 마지막 `]`를 고정했다. 매 출력은 gunzip 후 source raw JSON 전체 byte와 SHA가 일치했다. Node 공식 문서는 gzip level을 압축 속도와 압축률의 trade-off로 설명한다([zlib API](https://nodejs.org/api/zlib.html#threadpool-usage-and-performance-considerations)).

| 시장 | level | 압축 완료 중앙값 | process CPU 중앙값 | gzip bytes |
|---|---:|---:|---:|---:|
| KR | 1 | 92.71ms | 95ms | 1,132,572 |
| KR | 2 | 96.51ms | 109ms | 1,120,909 |
| KR | 3 | 94.35ms | 125ms | 1,118,944 |
| KR | 4 | 103.41ms | 110ms | 1,048,479 |
| KR | 5 (운영) | 117.97ms | 140ms | 1,022,643 |
| US | 1 | 200.11ms | 218ms | 2,679,295 |
| US | 2 | 202.66ms | 234ms | 2,650,811 |
| US | 3 | 206.89ms | 250ms | 2,645,117 |
| US | 4 | 224.00ms | 265ms | 2,453,291 |
| US | 5 (운영) | 260.21ms | 297ms | 2,372,255 |

level1은 level5보다 replay 압축 시간이 KR25.26ms/US60.10ms 짧았지만 gzip 본문은 각각109,929B(10.74%)/307,040B(12.94%) 커졌다. 운영 성능 기록의 HIT 전체 다운로드 중앙값은 KR260.3ms/US482.3ms였다. 이 값과 현재 gzip 크기로 계산한 처리량에 추가 bytes를 대입하면 level1 본문 증가분은 약28ms/62ms다. 서로 다른 요청을 결합한 추정이며 matched A/B가 아니다.

판정: level map을 바꾸지 않았다. 일반 HIT는 cache된 gzip bytes를 그대로 보내므로 낮은 level의 압축 CPU 절감이 없고, 더 큰 본문만 전송한다. MISS/background refresh에서는 level1 압축이 더 빨랐지만 전체 사용자 완료시간에서 추가 wire bytes를 상쇄하는지 운영 matched MISS로 확인하지 못했다. 따라서 level1–3은 API 속도 개선으로 채택하지 않았고 기본 level5를 유지한다. 인증 운영 timing snapshot(2026-11-29 16:36 UTC)에서 compact-v2 생성 `totalElapsedMs`는 KR3,019ms/US5,281ms, `batchQueryWallMs`는2,081/2,787ms였다. 이는 병목이 압축 level 하나에 한정되지 않음을 보여주는 단일 표본이다. CPU delta는 process-wide이므로 개별 요청의 gzip CPU로 해석하지 않는다. 다음 최적화는 반복 matched MISS 또는 운영 단계 계측에서 DB batch/query wall이나 사용자 완료시간이 개선되는 후보로 한정한다.

초기 commit `3d7bf748`의 workflow [46273947890](https://github.com/pjtss/StockMan/actions/runs/46273947890)은 배포 단계까지 성공했지만, 사후 schema 검사에서 compact-v2 기본 응답이 full object candle을 반환하는 문제를 발견했다. 수정 commit `58b7055d`는 `npm run deploy:verify` 통과 뒤 branch/`oci`에 push됐고 [OCI workflow 46276637621](https://github.com/pjtss/StockMan/actions/runs/46276637621) Verify·Package·Upload·Activate 모두 성공했다. 수정 후 운영 GET의 gzip decode, schema, 20봉 상한, default/v2 hash 및 tuple/full 값 parity가 통과했다. 후속 [query-name 수정 commit `6fabb449`](https://github.com/pjtss/StockMan/commit/6fabb4497a25080d2ceb32004a0756ef3b26a2d4)도 전체 배포 검증과 [OCI workflow 46280681147](https://github.com/pjtss/StockMan/actions/runs/46280681147)을 통과해 예열 6건 및 운영 HIT/parity를 확인했다. 상세 실패와 운영 실측은 위 표와 DEVELOPMENT_LOG에 기록했다. 향후 성능 개선은 gzip 크기 이득 외에 일관된 API latency 향상을 cold MISS 구간별 운영 계측으로 찾아가는 것이다.

### prepared statement format 이름 분리 후속

format별 SQL이 달라질 수 있으므로 준비문 이름 및 query-flight coalescing 키를 형식마다 고유하게 한다. 수정은 `public-daily-export-{market}-{format}-batch-v4` 이름을 사용하며 full/compact/compact-v2 회귀 검증을 추가했다. route test 34/34 통과. 전체 `npm run deploy:verify` 성공(292 test files passed/1 skipped, 1,733 tests passed/3 skipped, typecheck, production build, docs/API/security/cron audit, standalone HTTP 및 Chrome desktop/mobile smoke). OCI run [46280681147](https://github.com/pjtss/StockMan/actions/runs/46280681147)이 Verify·Package·Upload·Activate에 성공했고 compact-v2/compact/full 예열 6건과 public API HIT/schema/parity 검증을 모두 완료했다.

### 운영 DB batch SQL 성능 후보 — 2026-11-30

운영 서버의 기존 cron 인증 read-only `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)` 경로에서 현재 eligible universe 첫 1,000 ticker batch에 대해 입력(JSONB recordset / typed arrays)과 summary 조회(join / correlated LATERAL)를 5회 interleaved 비교했다. PostgreSQL executor median은 JSONB+join95.97ms, JSONB+LATERAL90.96ms, arrays+join104.73ms, arrays+LATERAL59.58ms였다. 최저 후보는 JSONB+join 대비37.9% 낮았고 모든 변형에서 temp I/O 및 shared buffer read는0이었다. 이 측정은 DB executor뿐이며 DB→Node 전송, node-postgres decode, gzip stream/API 완료시간을 포함하지 않는다. 기존 로컬 arrays-only 5회는 느렸고 LATERAL pair의 이득도 재현되지 않아 과거 production query 변경은 보류한 바 있다. 이번 production DB 결과에 따라 실제 route에서 재검증하기 위해 SQL을 변경했다.

`lib/public-daily-export.ts`는 요청 키를 세 개의 `text[]` parameter로 보내고 `unnest`로 복원하며, `(market, code)` primary-key 조건을 가진 correlated LATERAL summary lookup을 사용한다. prepared statement 이름은 `batch-v5`로 갱신했다. 시장/티커 정렬, 응답 JSON, candle format, gzip/cache 계약 및 최대20봉은 유지한다. consolidated route tests는 typed-array parameter, SQL, output/schema 및 batching을 확인한다. 수정 후 focused route test 34/34 통과했다.

`npm run deploy:verify` 전체 게이트가 통과했다(292 test files passed/1 skipped, 1,733 tests passed/3 skipped, build/typecheck/docs/API/security/cron audits 및 standalone HTTP/Chrome desktop/mobile smoke). OCI 배포 및 운영 API parity/MISS latency 확인은 아직 진행 전이다. 배포 사후 검사에서는 KR/US compact-v2 gzip decode, raw SHA, UTF-8 byte length, ticker·marketCap·daily, candle tuple 길이8, `returnedCount`, max20을 확인하고 fresh MISS timing의 batch wall/query execution/gzip total을 이전 운영 표본과 비교해야 한다. Production executor 단독 수치를 전체 API의37.9% 향상으로 주장하지 않는다. batch wall이나 전체 MISS가 개선되지 않거나 regression이면 이 후보를 원복한다.
#### OCI 배포 사후검증 및 SQL 후보 기각 — 2026-11-30

Commit `807f882c`의 OCI workflow [46292969062](https://github.com/pjtss/StockMan/actions/runs/46292969062)은 Verify·Package·Upload·Activate 모두 성공했다. 운영 default API를 각6회 읽었다. KR/US 전부 HTTP200, cache HIT, gzip decode, ticker·marketCap·daily, tuple8, `returnedCount`, max20 검사를 통과했고 round 간 raw SHA도 일정했다. KR2,337 ticker/46,740 candles/raw4,394,441B/gzip1,022,643B/SHA `0eb707a679b98c721d2df57e7eab6388a814f1f943f4850407decf235b1103d8`; US5,011/98,500/9,451,521B/2,372,255B/SHA `e6a76861a2b94170ca340bf34766aa19bc6910679ff064c0bb1587042f95c29b`. default 응답 데이터 hash와 크기는 이전 배포와 동일하다.

6회 HIT 완료시간 중앙값은 KR282.1ms(기존 별도 HIT 관측260.3ms), US495.6ms(기존482.3ms)였다. 서로 다른 기간/요청의 비 matched 표본이므로 변화율로 해석하지 않는다. 이후 캐시가 STALE인 GET은 KR1,207.9ms, US1,894.8ms로 기존 gzip snapshot을 반환했고 background refresh가 시작됐다. 새 query 구현의 해당 fresh timing은 처음 KR total/batch wall 2,331/1,691ms, US3,394/2,118ms; 두 번째 KR3,250/2,492ms, US2,513/1,628ms였다. 현 후보 두 표본 평균은 KR2,790.5/2,091.5ms, US2,953.5/1,873ms이며 이전 single snapshot은 각각2,798/1,789ms, 2,827/1,607ms였다. 새 pool acquisition 누계가 KR199→651ms, US249→216ms로 높고 시장별 시간 방향이 달랐다. 따라서 SQL 변경이 원인이라고 단정할 수 없으며 batch wall이나 end-to-end API의 일관된 속도 이득이 입증되지 않았다. 운영 executor-only 이득만으로 채택하지 않고 original JSONB+ordinary summary join 경로로 되돌린다.

`807f882c` 후보는 배포 검증과 API contract/hash는 통과했으나 최종 speed target은 미입증이다. 원복 후 전체 `npm run deploy:verify`가 통과했다(292 test files passed/1 skipped, 1,733 tests passed/3 skipped, build/typecheck/docs/API/security/cron audits와 standalone HTTP/Chrome desktop/mobile smoke). 원복 결과를 branch/oci에 push하고 workflow와 운영 endpoint parity를 재확인해야 한다. 향후 query 후보는 같은 운영 구간의 matched 반복 또는 독립 경계 계측에서 pool acquisition/DB transfer 영향을 분리해 전체 batch wall과 API 완료시간이 개선되는 경우에만 채택한다.
최종 원복 commit `3fa8db44`의 OCI workflow [46295663631](https://github.com/pjtss/StockMan/actions/runs/46295663631)도 Verify·Package·Upload·Activate에 성공했다. 운영 final GET은 KR/US HTTP200/HIT, gzip decode 및 데이터 계약 오류0을 확인했다. KR 2,337 ticker, gzip1,022,643B/raw4,394,441B, SHA `0eb707a679b98c721d2df57e7eab6388a814f1f943f4850407decf235b1103d8`; US5,011 ticker, gzip2,372,890B/raw9,451,521B, SHA `e6a76861a2b94170ca340bf34766aa19bc6910679ff064c0bb1587042f95c29b`; 양 시장 candle 최대20 및 tuple 8필드, returnedCount parity 정상. US gzip 크기는 같은 원문 SHA임에도 이전 관측과 달라져 stream 측정 경계가 달라진 한 표본으로만 기록하며 byte 변동 원인을 추정하지 않는다. 마지막 단일 HIT 완료시간은 KR512.7ms/US899.4ms다. activation 직후 generation timing 표본은 KR3,002ms(batch wall1,998ms), US13,288ms(batch wall10,510ms)로 변동 폭이 커 baseline 비교에 쓰지 않는다. 기준 SQL이 복구된 운영 API 계약은 확인했지만 API 속도 우위가 새로 입증된 것은 아니다.

### 2026-11-30 — 공개 API HIT 재측정 및 JSON 축소 후보 기각

운영 기본 compact-v2 API를 Windows Node HTTPS client의 HTTP/1.1 keep-alive로 시장별 5회 교차 순서로 완전히 수신했다. 전 응답 HTTP200/HIT/application-gzip이며 gunzip/JSON parse 후 필수 `ticker`·`marketCap`·`daily`, `returnedCount`, 최대20봉과 raw SHA를 확인했다. 중앙값: KR TTFB51.0ms/body172.6ms/전체228.9ms, gzip1,022,643B/raw4,394,441B; US TTFB48.7ms/body442.9ms/전체491.7ms, gzip2,372,558B/raw9,451,521B. 완료시간 범위는 KR221.0–550.4ms, US474.6–1,157.0ms로 네트워크 noise가 보여 앞선 시점과 개선률을 비교하지 않는다. raw SHA는 KR `0eb707a679b98c721d2df57e7eab6388a814f1f943f4850407decf235b1103d8`, US `e6a76861a2b94170ca340bf34766aa19bc6910679ff064c0bb1587042f95c29b`다.

JSON whitespace byte scanner의 대체 후보를 Node v24.14.0에서 screen했다. 입력은 운영 API raw JSON에 따옴표 밖 comma/colon 뒤 공백을 넣어 PostgreSQL JSON text 구성을 근사했으며, 직접 SQL 결과는 사용하지 못했다. 콜백 정규식 18회 interleaved replay(워밍업3 제외)는 기존 scan 대비 KR32.68→181.72ms, US71.19→475.82ms로 느렸다. 콜백 없는 정규식 5회 평균도 KR29.10→65.66ms, US72.55→141.00ms였다. 양 후보는 결과 bytes가 운영 raw와 일치했지만 속도상 기각한다. `Buffer.indexOf` 기반 후보는 30초 안에 완료되지 않아 수치를 만들지 않고 중단했다. Node의 [`Buffer.indexOf` 공식 문서](https://nodejs.org/download/release/v24.14.0/docs/api/buffer.html#bufindexofvalue-byteoffset-encoding)는 기능 계약만 설명하며 성능상 우위를 보장하지 않는다.

TLS HTTP/2 실험은 서버가 ALPN `no application protocol` alert를 반환해 비교할 수 없었다. 프로젝트 `.env.local`의 PostgreSQL `localhost:5432` 연결도 `ECONNREFUSED`였고 PostgreSQL 서비스/Docker 엔진은 동작하지 않았다. stale 공개 GET이 시작한 fresh refresh timing은 KR total2,369ms/batch wall1,676ms/query duration7,336ms/pool acquire552ms, US12,657ms/3,032ms/12,572ms/113ms였다. US 단일 표본에서 stream11,638ms와 query batch wall3,032ms의 차이를 설명할 batch-output stage 자료가 없어, 기존 cron-auth timing buffer에 batch JSON minify, gzip input write callback, flush callback과 output chunk count 계측을 추가했다. API gzip bytes·headers, SQL, 공개 필드와 cache 정책은 변경하지 않았다. 집중 테스트35/35 및 전체 `npm run deploy:verify`(292개 테스트 파일/1,733개 통과, 1 skip/3 skip, typecheck/build/docs/API/security/cron, standalone HTTP/Chrome smoke) 통과. commit `42374648`을 branch와 `oci`에 순차 push했고 OCI workflow [46302358151](https://github.com/pjtss/StockMan/actions/runs/46302358151)의 Verify·Package·Upload·Activate가 성공했다. 배포 후 health 및 KR/US public API의 HTTP200/HIT/gzip, gunzip/schema/returnedCount/max20/tuple8/raw SHA 검증 오류0을 확인했다. 새 계측 stage 수치와 후보 replay 결과는 아래 2026-11-30 후속 절에 기록한다.

### 계측 배포 후 운영 실측 및 gzip write 후보 재평가 — 2026-11-30

계측 활성화 중 생성된 timing은 양 시장 모두 universe cache HIT인 각 1회 표본이므로 baseline 대비 인과 개선으로 해석하지 않는다. KR: total/stream4,099/4,098ms, batch wall2,087ms, query duration7,739ms, pool acquire14ms, minify552ms, gzip write callback2,147ms, flush1ms, output chunks23, process CPU user/system2,123/249ms, gzip1,022,643B. US: total/stream4,102/4,102ms, batch wall2,099ms, query duration9,659ms, pool acquire215ms, minify510ms, gzip write callback2,010ms, flush92ms, output chunks45, CPU2,071/225ms, gzip2,372,255B. process CPU는 process-wide delta다. raw SHA는 KR `0eb707a679b98c721d2df57e7eab6388a814f1f943f4850407decf235b1103d8`, US `e6a76861a2b94170ca340bf34766aa19bc6910679ff064c0bb1587042f95c29b`로 기존 payload와 일치했다.

Node v24.14.0 production-raw replay에서 minifier 생략은 gzip 본문을 KR42,025B/US127,701B 늘렸고 예상 전체 처리도 KR28.3ms/US38.9ms 불리해 기각했다. cache-only refresh 초기 flush 생략은 15회 interleaved에서 KR108.34→108.51ms, US233.67→231.84ms로 일관된 이득이 없고 gzip 차이는 7B에 그쳐 기각했다. 둘 다 gunzip 원문 parity는 통과했지만 direct PostgreSQL 문자열과 운영 사용자 완료시간을 재현하지 않는다.

판정 및 다음 단계: 계측 변경은 gzip/API contract를 바꾸지 않았고 health/API parity를 유지했다. stage 누적치는 DB producer wait, zlib 처리, Node stream backpressure를 아직 분리하지 못한다. 다음 후보는 운영 MISS/HIT와 universe HIT/MISS를 분리한 반복 표본에서 이 간격을 좁힌 뒤 동일 raw/batch의 gzip write pipeline A/B로 선별한다. 사용자 완료시간에 반복 이득이 나타날 때만 코드 변경 및 배포한다.

### 제한된 minify/gzip 겹침 후보 — 2026-11-30

운영 compact-v2 gzip을 내려받아 gunzip 후 ticker 순서를 보존하며 KR batch `[500,500,500,500,337]`, US `[100,1000,1000,1000,1000,911]`로 나눴다. 각 ticker의 JSON 문자열 바깥 쉼표·콜론 뒤에 PostgreSQL JSON text와 유사한 공백을 삽입한 뒤 현재 byte scanner, gzip level5, windowBits12, memLevel KR8/US9, 64KiB chunk 및 초기 flush로 replay했다. 최종 gunzip bytes와 SHA, gzip 크기가 source와 일치하는지 확인했다. 직접 PostgreSQL 결과 문자열은 쓸 수 없어 DB 출력의 근사 입력이다.

20회 교차 측정(3회 warm-up 제외)에서 batch write callback을 매번 기다리는 기준의 minify+gzip 중앙값은 KR137.85ms, US269.70ms였다. 다음 batch를 먼저 minify하고 이전 write callback 하나만 기다리는 제한된 overlap은 KR121.45ms(16.40ms, 11.9% 단축), US262.37ms(7.33ms, 2.7% 단축)였다. 한꺼번에 전체 batch를 큐에 넣는 방식은 KR130.18ms/US262.44ms로 제한된 overlap보다 느리거나 차이가 없었다. 모든 변형에서 gzip 크기는 KR1,022,643B, US2,372,255B로 동일했다. 이는 순수 Node replay라 운영 API 완료시간 향상을 보장하지 않으며, production timing callback 지연은 네트워크 backpressure도 포함할 수 있다.

제한된 overlap은 메모리 사용을 다음 한 batch로 제한하므로 전체 queue보다 운영에 유리한 후보로 선택했다. `lib/public-daily-export.ts`에서 직전 gzip batch callback 하나만 pending 상태로 유지하고, 다음 DB 결과가 도착하면 먼저 JSON 공백을 제거한 뒤 이전 callback을 기다리도록 구현했다. 순서, gzip payload, cache-only output, public API shape는 유지한다. route 검증 34/34와 전체 `npm run deploy:verify`가 통과했다(292 test files passed/1 skipped, 1,733 tests passed/3 skipped, typecheck, production build, docs/API/security/cron audits 및 standalone HTTP/Chrome desktop/mobile smoke). commit `883388e0`을 branch와 `oci`에 push했고 OCI workflow [46306017771](https://github.com/pjtss/StockMan/actions/runs/46306017771)의 Verify·Package·Upload·Activate가 성공했다.

배포 후 운영 KR/US API는 각각 HTTP200/HIT/application-gzip, gzip decode 및 schema/returnedCount/tuple8/max20 검사를 통과했다. 원문 크기와 SHA는 KR4,394,441B/`0eb707a679b98c721d2df57e7eab6388a814f1f943f4850407decf235b1103d8`, US9,451,521B/`e6a76861a2b94170ca340bf34766aa19bc6910679ff064c0bb1587042f95c29b`; gzip은1,022,643B/2,372,255B이며 ticker2,337/5,011, candle 최대20, 불일치0이다.

새 코드 활성화 중 compact-v2 timing은 양 시장 universe HIT 각 1회다. 기존 activation timing 대비 total/batch wall/minify/gzip write callback은 KR4,099/2,087/552/2,147ms에서2,903/2,010/390/1,088ms, US4,102/2,099/510/2,010ms에서2,706/1,814/314/1,227ms였다. query duration은 KR7,739→8,303ms, US9,659→8,531ms였고 pool acquisition은 KR14→11ms, US215→23ms였다. 활성화 시간과 DB 부하가 다른 각각 n=1이므로 이 변화는 pipeline의 인과 효과로 확정하지 않는다. gzip과 raw SHA가 같은 상태에서 신규 코드의 timing 한 표본이 replay에서 예상한 개선 방향과 일치한다는 관측으로만 기록한다.

운영 API HIT 전체 수신은 각 6회로 중앙값 KR433.1ms(151.6–776.6ms), US512.1ms(328.5–1,030.4ms)였다. 모두 HTTP200/HIT이며 gzip bytes 고정. 범위가 넓고 앞선 5회 표본과 요청 시점·측정 세션이 달라 latency 개선률을 주장하지 않는다. HIT는 이미 만들어진 gzip bytes를 보내므로 이번 minify/write 변경의 직접 경로가 아니다.

판정: 제한된 overlap은 20회 local replay에서 두 시장 모두 gzip 바이트 변경 없이 더 빨랐고, 운영 activation 표본도 개선 방향과 일치해 현 구현을 유지한다. 운영 원문 SQL 입력과 matched MISS 반복 표본이 아직 없어 속도 향상 확정이 아니라 배포 후보의 초기 긍정 신호로 분류한다. 다음에는 동일 프로세스/시장 상태의 fresh refresh를 더 모아 total, batch wall, minify, gzip callback 및 client stale/HIT 완료시간을 분리한다. 반복 이득이 사라지거나 regression이면 원복 후 동일한 검증·배포를 수행한다.

### 다음 batch 입력 파서 운영 A/B 준비 — 2026-11-30

배포 workflow가 만든 cache 이후 8분 경과에 운영 default compact-v2를 stale GET했다. stale gzip 응답은 KR1,316ms/US1,816ms에 수신됐고 양쪽 모두 HTTP200, 기존 gzip snapshot을 반환하며 백그라운드 refresh를 시작했다. 프로세스 내 refresh queue가 두 시장 작업을 직렬화했다. timing ring의 fresh-generation 표본(KR/US universe HIT)은 total2,128/4,385ms, batch query wall1,543/2,622ms, 누적 query duration6,555/12,086ms, pool acquire489/119ms, JSON minify150/407ms, gzip write callback757/2,490ms였다. gzip bytes는1,022,643/2,372,255B로 유지됐으며 hash 및 schema 기준은 이전과 같다. 시장별 n=1, 시점·DB 부하와 서버 작업이 통제되지 않아 이전 release와 속도를 비교해 원인 효과를 주장하지 않는다.

다음 입력 후보는 현재 `jsonb_to_recordset($1::jsonb)` 대신 `json_to_recordset($1::json)`로 batch key 배열을 typed row로 푸는 방식이다. PostgreSQL 공식 문서는 두 함수 모두 JSON 배열 object를 명시한 recordset으로 확장한다고 설명한다([JSON processing functions](https://www.postgresql.org/docs/current/functions-json.htm)). JSONB 변환 단계를 줄여 query completion이 빨라질 수 있다는 가설만 있으며, planner/executor·driver transfer 결과는 운영에서 측정해야 한다. 인증된 `exportSummaryTransferProbe`에 read-only `probeInput=json` 옵션을 추가했다. 집중 debug route test 30/30, 전체 `npm run deploy:verify`(292 test files passed/1 skipped, 1,734 tests passed/3 skipped, build/typecheck/docs/API/security/cron 및 standalone HTTP/Chrome desktop/mobile smoke), OCI workflow [46311653856](https://github.com/pjtss/StockMan/actions/runs/46311653856) Verify·Package·Upload·Activate 및 운영 health HTTP200이 통과했다. 운영 API에서 KR500/US100/US1000 각 8개 matched 순서 교차 쌍(입력당 8회)을 실행해 production compact-v2 키/요약 조회를 aggregate-first와 rows-first로 검증했다. 공개 exporter SQL은 아직 변경하지 않았다.

#### JSON/JSONB 운영 입력 비교 결과 — 2026-11-30

총 48개 read-only probe request(3개 batch 크기 × 8 matched pair × 입력 두 종류)를 직렬 실행했다. 각 응답에서 aggregate 및 row query를 모두 수행했고, 입력별 실행 순서는 pair마다 교차했다. 요청마다 ticker count, row count, aggregate/rows UTF-16 길이, output equivalence를 확인했으며 모든 응답 HTTP200, `outputEquivalent=true`였다. 비교 출력 크기는 KR500 1,021,270 UTF-16 code units, US100 187,224, US1000 2,007,977로 입력 종류 간 동일했다.

운영 exporter가 사용하는 `string_agg` aggregate query의 8회 중앙값은 다음과 같다. paired sum은 각 probe의 aggregate+rows 두 query 완료시간을 더한 값으로, public API 완료시간이나 실제 exporter batch pipeline latency가 아니다.

| 운영 batch | Aggregate JSONB → JSON | 변화 | Rows JSONB → JSON | 변화 | Pair query 합계 JSONB → JSON |
| --- | ---: | ---: | ---: | ---: | ---: |
| KR 500 | 98.54 → 142.18 ms | +44.3% 느림 | 94.18 → 99.13 ms | +5.3% 느림 | 182.71 → 221.97 ms |
| US 100 | 17.39 → 9.93 ms | -43.0% | 10.56 → 7.32 ms | -30.7% | 78.70 → 17.43 ms |
| US 1,000 | 155.54 → 157.93 ms | +1.5% 느림 | 121.81 → 115.79 ms | -4.9% | 281.75 → 287.00 ms |

각 pair의 aggregate query 비교에서 JSON 입력은 KR 2/8, US100 4/8, US1000 4/8회만 빨랐다. 8회 내에서도 6–305ms(KR), 6–92ms(US100), 108–565ms(US1000)로 시간이 크게 흔들려 중앙값 차이의 일관성을 뒷받침하지 못한다. 단일 probe는 실제 exporter의 named prepared statement 재사용, 다중 batch 동시 실행, gzip streaming을 포함하지 않는다. 따라서 `json_to_recordset` 후보는 속도 개선으로 채택하지 않고 public exporter는 기존 `jsonb_to_recordset`을 유지한다. 운영 public API의 압축 bytes, raw SHA, 필드, 최대 20봉, gzip/cache contract 변경은 없다. 후속 개선은 실제 exporter concurrency와 MISS end-to-end를 보존한 A/B가 두 시장에서 반복 속도 향상을 보일 때만 배포한다.

### 2026-11-30 — 운영 HIT 다운로드·클라이언트 decode 단계 측정

최종 운영 revision의 public default compact-v2 GET을 KR/US 각각 3회 interleaved 직렬 호출했다. 6개 응답 모두 HTTP200/HIT였고 gzip signature, gunzip, JSON parse, ticker/marketCap/daily, `returnedCount`, 최대20봉 검사가 통과했다. raw SHA는 기존 기준과 같았다. 이 표본은 cache HIT만 다루며 DB refresh/MISS 시간으로 해석하지 않는다.

| 시장 | n | header 완료 p50 | gzip body 수신 p50 | gunzip p50 | JSON parse p50 | 전체 p50 (범위) | gzip/raw bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| KR | 3 | 67.35ms | 246.97ms | 25.82ms | 28.54ms | 356.37ms (287.55–636.19) | 1,022,643 / 4,394,441B |
| US | 3 | 60.46ms | 278.40ms | 63.30ms | 150.03ms | 529.86ms (512.06–751.57) | 2,372,490 / 9,451,521B |

각 단계 중앙값은 요청별 중앙값을 따로 계산했으므로 합이 전체 p50과 일치하지 않는다. HTTP/1.1 keep-alive 원시 응답은 `Transfer-Encoding: chunked`, `Content-Length` 없음, gzip 파일을 나타내는 `Content-Type: application/gzip`이었다. chunk framing이 실제 완료시간에 미친 효과는 분리 계측하지 않았고, 이 헤더 관찰만으로 Content-Length 변경을 개선이라고 판단하지 않는다. gzip size가 같은 HIT 세션 안에서는 고정됐으며, 다른 refresh stream에서 같은 raw SHA라도 flush 경계 때문에 몇 바이트 차이가 난 기록이 있다.

이 측정에서는 body 수신이 두 시장 모두 전체 처리에서 큰 구간이고 US JSON parse도 약150ms였다. HIT body는 이미 압축돼 있어 gzip CPU 최적화는 그 요청에서 실행되지 않는다. 기존 level6/7 replay의 추가 압축시간이 bytes 감소분의 전송 추정 이득을 넘는 결과와 함께 보면 현 gzip level5는 유지한다. 다음 API 속도 개선은 실제 fresh MISS에서 `poolAcquire`, 첫 batch 완료, batch wall, stream 완료를 동일한 요청 timing으로 분리해 반복 측정한다. HIT의 network 수신 및 외부 LLM JSON parse 시간은 이 Next.js 서버에서 직접 줄일 수 있는 구간으로 보지 않는다.

### Fresh MISS 진단 자료 접근 확인 — 2026-11-30

가장 큰 서버 생성 지연을 줄일 후보를 고르기 위해 인증된 운영 timing 진단 경로의 접근 조건과 로컬 설정 여부를 확인했다. 진단 API는 `CRON_SECRET` 인증을 적용하며 이 작업 worktree에는 프로세스 환경변수와 `.env.local` 모두 해당 값이 없다. 이전 운영 기록의 단일 timing snapshot은 MISS 개선 비교에 충분한 matched 표본이 아니다. 인증을 우회하거나 API cache를 무효화해 운영 부하를 만들지 않았다.

판정: 이번 조사에서는 새 운영 MISS 표본을 얻지 못해 runtime 변경·배포를 하지 않는다. 공개 HIT path에는 매회 추가 복사/압축이 없고, 로컬 DB는 연결 불가 상태였던 기존 검사 결과도 있어 로컬 synthetic MISS를 production 속도 근거로 쓰지 않는다. 다음 개선은 기존 보호된 진단 API가 제공하는 sanitized KR/US `exportTimingsOnly` 표본을 여러 refresh에 걸쳐 모아 batch query wall, minify, gzip write 및 total을 비교한 뒤 사용자 완료시간을 반복 개선하는 API 코드 후보만 적용한다.

추가로 OCI 활성화 workflow 세 건의 공개 로그를 read-only로 대조했다. 각 배포에서 모든 format이 `cacheStatus=MISS`로 실제 생성됐고 운영 gzip bytes도 기록됐다. 순차 warmer가 앞 호출 응답 전체를 drain한 다음 다음 요청으로 넘어가므로 완료 로그 시각 차이는 해당 다음 warm의 전체 fetch/transfer 경과시간 근사치다(앱 내부 stage timing은 아님). KR compact-v2 완료 뒤 KR compact/full, US compact-v2/compact/full의 구간은 workflow `46325374197`에서2.10/3.51/7.09/6.10/5.39초, `46337979032`에서4.01/3.51/4.31/4.08/4.93초, `46430555170`에서8.29/6.70/13.62/5.60/4.18초였다. 서로 다른 배포 시각이므로 matched 실험은 아니며, 특히 US compact-v2 4.31–13.62초의 넓은 변동은 transient DB/host/network 영향과 query shape 어느 쪽으로도 구분할 수 없다. 공개 로그로 확인한 대표 gzip 크기는 KR/US compact-v2 각각998,085/2,315,477B(run `46337979032`) 및997,483/2,312,496B(run `46430555170`)였다.

이 증거로 기존 진단 접근 기록을 보완한다. API 전체 생성/수신에 수초가 걸리는 실제 production MISS가 존재하지만 stage별 같은 요청의 timing이 없으므로 이를 gzip level, SQL 또는 serializer 한 곳에 귀속하지 않는다. 다음 후보는 동일한 API/market/format 및 비슷한 DB 상태에서 보호된 `exportTimingsOnly`의 stage 자료를 확보해 느린 warm 원인을 나눌 수 있을 때만 선정한다. 이번에도 runtime 변경·배포는 없다.

### 2026-11-30 — fresh refresh와 DB pool/query 분리 재측정

다음 stale 주기에서 public KR/US GET을 순차 실행했다. 두 응답 모두 HTTP200/STALE/application-gzip이며 저장된 기존 body를 그대로 수신했다(KR gzip1,022,643B/655ms, US2,372,255B/1,101ms). 각 요청이 background refresh를 시작했고 cron-authenticated timing ring에서 대응하는 fresh generation 완료를 확인했다. KR total1,611ms, universe cache MISS236ms, batch wall836ms, 누적 batch query duration3,735ms, max query836ms, pool acquire 합계374ms/최대124ms, pool waiting peak4, 첫 ticker907ms, minify43ms, gzip write callback 합계688ms. US total2,437ms, universe MISS286ms, batch wall1,371ms, 누적 query duration5,624ms, max query1,370ms, pool acquire 합계91ms/최대75ms, pool waiting peak5, 첫 ticker379ms, minify363ms, gzip callback1,088ms. Output gzip size는 이전 기준과 동일했다. 각 시장 n=1이며 외부 부하, 다른 DB 작업 및 process CPU 공유 때문에 이전 실행과 latency를 직접 비교해 개선률로 주장하지 않는다.

DB→Node transfer 가설을 다시 확인하기 위해 US100/US1000 각 6회에서 production `EXPLAIN ANALYZE`와 기존 aggregate/rows transfer probe를 interleave했다. 모든 입력에서 ticker count, UTF-16 길이(100:187,224, 1,000:2,007,977), aggregate/rows JSON 동등성이 유지됐다. US1000 executor p50 204.35ms, aggregate pool query completion p50 221.92ms, 쌍별 차이 p50 22.04ms였으며 query 최대404.11ms. US100은 executor/query p50 5.06/7.37ms, 쌍별 차이3.04ms였다. probe pair 간 row result 쪽은 최대500.73ms까지 흔들렸으나 실제 public exporter는 aggregate 경로를 쓰므로 이를 aggregate 지연으로 대체 해석하지 않는다. 샘플은 named prepared statement, 실제 batch 동시 fan-out, gzip 완료시간을 재현하지 않는다.

동일 fresh timing에서 KR5개, US6개 batch는 이미 각각 한 번의 concurrent wave로 실행됐고, pool 대기 peak는 있었지만 DB→Node 결과전달의 반복적인 큰 추가 지연은 확인되지 않았다. batch concurrency를 더 늘리면 query wall이나 pool 경쟁이 악화될 수 있고, 낮추면 직렬화로 completion이 늘 수 있어 현재 결과만으로 변경 방향을 정할 수 없다. COPY/streaming 또는 concurrency 변경은 채택하지 않았으며 공개 exporter/API, DB schema/data, gzip 설정 및 응답 계약을 수정하지 않았다. 다음 선택 기준은 같은 운영 refresh 상태에서 여러 fresh generation의 batch wall·pool acquisition·first ticker·전체 completion이 같은 방향으로 반복 개선되는 후보가 있을 때만 작은 변경으로 검증하고, 실제 속도 개선이면 전체 검증 후 배포 및 운영 parity를 확인하는 것이다.

### KR compact 첫 데이터 지연 후보 — 2026-11-30

요청 순서를 교차해 production `exportSummaryTransferProbe`로 KR compact-v2의 첫 batch 후보100건과 기존500건, 이후 batch 후보560건을 각각8회 조회했다. aggregate query completion 중앙값은100건6.67ms(6.25–17.91), 500건59.81ms(29.56–207.78), 560건61.36ms(35.26–281.23)였다. 560건은 기존500건보다 중앙값 약2.6% 느렸지만 출력은 input size별로 반복 동등했고 별도 rows-query probe의 분산도 컸다. 이 probe는 named prepared statement와 동시 production batch, gzip output을 포함하지 않아 completion 개선 예상치는 아니다.

이 값을 근거로 KR compact/compact-v2의 첫 batch를100으로 낮추고 후속 batch를560으로 조정했다. 현재 production KR universe2,337개에서는 `[100,560,560,560,557]`으로 query 5개 및 한 wave를 유지한다. 첫 batch 결과가 생성되는 즉시 순서대로 stream에 쓰는 기존 동작을 활용해 첫 ticker 도착을 앞당기는 것이 목표다. API payload 필드와 순서, gzip level/헤더/cache, 종목 필터, 20봉 상한은 변경하지 않는다. 전체 user completion과 fresh refresh timing은 배포 후 운영에서 확인하기 전까지 개선으로 확정하지 않는다.

배포 전 집중 route 테스트34/34 및 `npm run deploy:verify`가 통과했다(292 test files passed/1 skipped, 1,734 tests passed/3 skipped; OCI activation preflight, typecheck, production build, docs/API/security/cron audits, standalone HTTP 및 Chrome desktop/mobile smoke). 운영 배포 및 stale→fresh 계측, gzip decode/schema/raw SHA/max20 결과는 다음 절에 사후 기록한다.

#### KR batch 후보 배포 후 운영 검증 및 철회

Commit `7f497c09` OCI workflow [46318489178](https://github.com/pjtss/StockMan/actions/runs/46318489178)은 Verify·Package·Upload·Activate 성공으로 끝났다. 운영 default compact-v2 GET 각5회는 전부 HTTP200/HIT이며 gzip decode, JSON parse, `ticker`·`marketCap`·`daily`, returnedCount/candle count, tuple8 및 max20 검사 오류가 없었다. KR는2,337 ticker, gzip/raw1,022,643/4,394,441B, raw SHA `0eb707a679b98c721d2df57e7eab6388a814f1f943f4850407decf235b1103d8`; US는5,011 ticker,2,372,255/9,451,521B, SHA `e6a76861a2b94170ca340bf34766aa19bc6910679ff064c0bb1587042f95c29b`로 기존 output과 같았다. HIT 전체수신 p50는 KR407.67ms/US634.87ms였으나 이 구간은 batch 설정 변경의 실행경로가 아니며 이전과 matched network 표본도 아니므로 이 변경의 속도 지표로 사용하지 않는다.

배포 직후 및 다음 stale refresh에서 default compact-v2 fresh generation 기록은 KR total2,403/2,300ms, batch wall1,601/1,998ms, first ticker321/369ms였다. 직전 기존 batch 설정의 운영 fresh 표본은 KR total1,611/1,665ms, batch wall836/1,380ms, first ticker907/1,386ms였다. 새 설정에서 first ticker는 더 일찍 나왔지만 전체 fresh generation 완료와 batch wall은 반복 개선을 보이지 않고 더 느린 값이었다. 표본은 운영시각·cache/universe 상태·동시 DB load가 완전히 matched된 A/B가 아니므로 batch size의 인과 효과나 개선율로 단정하지 않는다. 다만 API를 호출하는 consumer는 압축 파일 전체를 수신·해제해야 사용할 수 있고 first partial ticker만 빨라진 것으로 전체 속도 향상이 성립하지 않는다.

판정: 최초 100 ticker 분리는 early stream signal만 보이고 전체 API fresh completion을 개선한다는 증거가 없었다. 속도 최우선 기준을 충족하지 않아 KR compact/compact-v2의100+560 경계를 철회하고 기존500 ticker batch로 복구한다. 응답 bytes/hash/schema는 그대로이며 rollback도 전체 검증·배포 후 public API 및 timing을 재확인한다. 운영 gzip HITS에서는 server batch 설정이 실행되지 않으므로 HIT latency 변화는 이번 후보의 영향으로 귀속하지 않는다.

#### 500건 batch 복구 배포 후 최종 운영 확인

복구 commit `84b8aa66`의 OCI workflow [46320685983](https://github.com/pjtss/StockMan/actions/runs/46320685983)이 Verify·Package·Upload·Activate 모두 성공했다. rollback release 후 default compact-v2 API를 각 시장5회 interleave GET했다. 10건 전부 HTTP200/HIT/application-gzip, gzip decode와 JSON parse, ticker/marketCap/daily, returnedCount와 candle 개수, tuple 길이8, max20을 확인해 오류가 없었다. raw SHA는 기존과 같은 KR `0eb707a679b98c721d2df57e7eab6388a814f1f943f4850407decf235b1103d8`, US `e6a76861a2b94170ca340bf34766aa19bc6910679ff064c0bb1587042f95c29b`; raw bytes4,394,441/9,451,521, gzip bytes1,022,643/2,372,891이었다. HTTP client completion p50는 KR194.91ms/US370.25ms였으나 candidate release의 별도 시간대 HIT p50와 matched가 아니므로 batch 변경 효과로 해석하지 않는다.

rollback activation의 in-process default compact-v2 fresh warm timing은 KR total3,715ms, first ticker1,798ms, batch wall2,502ms, pool waiting peak4; US total11,411ms, first ticker1,006ms, batch wall7,690ms, pool waiting peak5였다. API bytes/schema는 정상이며 KR/US의 activation 시각과 DB/pool load가 달라 직접 전후 latency 비교값으로 사용하지 않는다. 이는 restored current baseline의 현재 운영 계측이고, 이전 candidate 대비 matched A/B로 rollback 속도 개선을 입증하는 수치는 아니다. batch 경계는 기존500으로 복구된 상태다.

최종 판정: 이 iteration은 KR early-first-batch 후보가 전체 consumer completion을 개선하지 못해 채택되지 않았고, 기준 설정으로 복구·운영 배포했다. 단기 안전 확인은 성공했으며 성능 향상률을 주장하지 않는다. 후속 후보는 실제 full payload completion을 기준으로, 동일 상태의 반복 표본에서 개선이 입증될 때만 반영한다.

### 운영 timer 9분 주기 배포·반복 실측 — 2026-11-30

timer 변경 commit `9881deb3`의 OCI run [46331220656](https://github.com/pjtss/StockMan/actions/runs/46331220656)이 Verify, Package, Upload, Activate 모두 성공했다. activation 완료는01:00:57 UTC였다. 운영 timing ring은 첫 compact-v2 warm을 KR01:10:09–01:10:13 UTC/server total3,987ms/gzip1,022,186B, US01:10:16–01:10:19 UTC/2,676ms/2,374,861B로 기록했다. 두 번째 warm은 KR01:19:15–01:19:18 UTC/3,479ms, US01:19:21–01:19:24 UTC/2,879ms였다. 첫-둘째 KR 시작 시각 간격은9분05초로 `OnUnitInactiveSec=9min`에 randomized delay·accuracy를 더한 허용 상한 안이다. 첫 timer trigger는 activation 완료 후 약9분12초에 시작했다.

timer 회차 직후 각 시장의 공개 default compact-v2는 두 번 모두 HTTP200/HIT/application-gzip, Content-Encoding 없음이었다. 최종 측정은 KR client431.3ms, gzip1,022,186B/raw4,394,176B, 2,337 ticker, SHA `e9246efbaf66be07ab2e7098f2134c8bd693827f375b5c5b9f38a4847111ba6d`; US client587.6ms, gzip2,374,861B/raw9,448,928B, 5,011 ticker, SHA `29363ff54e07fc89476245733956d109900110949c8c7cd27e3defd902f4ed46`였다. 두 payload 모두 gunzip/JSON parse 성공, 필수 ticker/marketCap/daily 누락0, `returnedCount` 불일치0, 최대20봉이었다.

각 시장 n=1 HIT 관측이고 timer 전후 paired timing이 아니다. 그러므로 이 배포에서 확인된 결과는 새 timer의 첫 실행 및 반복 실행, 공개 gzip cache HIT 유지와 payload parity다. 응답 지연이 timer 변경으로 개선됐다는 인과 주장은 하지 않는다. timer warm 자체도 첫 회 KR3,987ms/US2,676ms, 둘째 회 KR3,479ms/US2,879ms였으며 DB 부하가 달라 직접 성능 비교는 불가하다. timer 연속 실패, 앱 재시작 및 stale grace를 초과하는 pool 지연은 cold MISS 위험으로 남는다.

### 2026-11-30 — gzip 응답 cache timer 주기 조정

운영 `exportTimingsOnly` 관측에서 activation 시점의 초기 compact-v2 generation 이후 10분 이상 새 timing이 기록되지 않았다. 당시 공개 KR/US compact-v2 요청은 모두 `MISS`였고 서버 전체 시간은 각각4,110ms와5,696ms, gzip 크기는1,022,186B와2,372,580B였다. 원본 데이터 계약은 유효했지만 요청자가 gzip 생성 완료까지 기다리는 cold path였다. systemd journal 접근은 timeout/빈 결과여서 timer 미실행 원인을 확정할 수 없다. 이는 timer schedule과 캐시 freshness 사이의 운영 실패 신호로 기록한다.

OCI warm timer를 첫 회차 `OnActiveSec=9min`, 반복 `OnUnitInactiveSec=9min`으로 변경하고 최대 randomized delay30초 및 accuracy15초를 유지한다. 기존 8분 fresh TTL과 5분 stale grace를 유지한다. 최대9분45초 주기는 13분 cache entry eviction 경계보다3분15초 앞서며 stale 전환 이후 최대1분45초 내 `STALE` refresh를 유도한다. 일반 이용자에게 `MISS`가 아닌 즉시 gzip snapshot을 반환하면서 background generation을 시작하는 것을 의도한다. idle 상태의 DB query 및 gzip 빈도는 기존 11분보다 약22% 증가하는 tradeoff다. systemd 기준 의미는 [공식 timer 문서](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)의 `OnActiveSec` 및 `OnUnitInactiveSec` 정의에 따른다.

응답 JSON/gzip bytes, ticker/시가총액/최대20봉, cache TTL, 공개 GET 및 no-store 계약은 바꾸지 않았다. `scripts/check-oci-cron.mjs`에 9분 timer와 13분 freshness margin 회귀 검사를 반영한다. 배포 뒤 활성화 시각을 기준으로 첫 timer generation timing이 새로 기록되는지, 이후 expiry 경계에서 `STALE`/`HIT`가 유지되고 `MISS`가 줄어드는지, gzip decode와 기존 schema/hash가 유지되는지 확인한다. 아직 배포 전이므로 성능 개선 수치는 주장하지 않는다.

### 운영 HTTP/1.1 gzip HITS의 chunk framing 감소 후보 — 2026-11-30

현행 운영 API는 gzip snapshot 길이를 알고 있는데도 HTTP/1.1 `Transfer-Encoding: chunked`, `Content-Length` 없음으로 보냈다. 운영 raw TLS capture에서 시장별8회 완전 수신해 gzip body를 chunk protocol로 직접 해석했다. KR gzip1,022,643B에 framing byte p50 2,040.5B(257 frames), US gzip2,372,255B에 framing p50 4,709.5B(591.5 frames)였다. 각각 transfer body의 약0.20%다. 새 연결/네트워크 속도 편차가 큰 raw capture의 end-to-end p50는 KR449.38ms/US687.12ms이며 baseline 참고치일 뿐 matched latency control이 아니다.

후보 revision `7b3dff23`에서 cache HIT/STALE 응답에 gzip byte 길이를 명시하고 OCI workflow [46323527008](https://github.com/pjtss/StockMan/actions/runs/46323527008)가 Verify·Package·Upload·Activate 모두 성공했다. 그러나 production KR/US GET은 모두 HTTP200/HIT인데도 `Content-Length`가 없고 `Transfer-Encoding: chunked`로 남았다. Next.js 15.5.29 Node Route Handler의 [`send-response.ts`](https://github.com/vercel/next.js/blob/v15.5.29/packages/next/src/server/send-response.ts)는 `content-length`, `content-encoding`, `transfer-encoding`을 `FORBIDDEN_HEADERS`에서 전달 전에 제외한다. 이 필터가 후보 헤더를 제거한 것으로 판정한다. 따라서 framing 바이트와 요청 완료시간을 개선하지 못했으며 변경은 채택하지 않고 제거했다. Next.js 버전을 낮추거나 framework/runtime 전달 계층을 우회하는 것은 이 미세 최적화의 범위와 이득에 비례하지 않아 진행하지 않는다.

운영 API 두 시장은 HTTP200과 gzip signature를 반환했다. 측정 body는 KR1,022,186B/SHA `acfefef1762018e38353ddb81ee330ea9ff9525991887ea9d04dd251161be7f4`, US2,372,259B/SHA `202cc0fb9777e90b0ed2c138040a158b73bdd8ecc829ec81edd9917b0d7231a7`였다. 값은 refresh 시점의 새 cache snapshot이라 기존 baseline bytes/hash와 다를 수 있다. 이 시도는 정상 body parity·schema와 헤더 제거 사실을 확인했을 뿐 성능 개선으로 기록하지 않는다. 후속 후보는 실제 요청 path의 completion을 개선할 수 있고 Next.js forwarding layer에 의해 무효화되지 않는 변경만 고려한다.

### 복구판 배포 후 운영 API 재검증 — 2026-11-30

복구판 및 보고서 revision `30c2e2a1`의 OCI workflow [46325374197](https://github.com/pjtss/StockMan/actions/runs/46325374197)이 전체 검증·패키징·업로드·활성화에 성공했다. 배포 후 시장별 default compact-v2를 1회 GET했고 둘 다 HTTP200/HIT/application-gzip이었다. KR 수신 1,022,186B, SHA `acfefef1762018e38353ddb81ee330ea9ff9525991887ea9d04dd251161be7f4`, 응답 519ms; US 수신 2,372,589B, SHA `48f9ccc2580ebbfaf4e087a2ddbe5eb6423c7b80795b5ef578fd17a0b3921aba`, 응답 782ms. 각 n=1이며 network timing 개선 주장을 위한 표본으로 쓰지 않는다. 두 body 전체를 gunzip/JSON parse해 KR2,337개·US5,011개 레코드의 ticker, marketCap, daily 필드, returnedCount 일치, 20봉 이하 및 candle tuple 길이8을 모두 확인했고 위반 레코드는 0개였다. wire 헤더는 두 시장 모두 `Content-Length` 없음과 `Transfer-Encoding: chunked`로 후보 기각 판정과 일치한다. 보고서 URL은 HTTP200이며 framework 필터 및 기각 revision 기록을 포함한다.

### 기본 compact-v2 gzip level7 속도 후보 재평가 — 2026-11-30

운영 cache timer는 기본 compact-v2를 9분마다 background refresh하며, 다음 HIT는 압축을 다시 하지 않고 생성된 immutable gzip bytes를 재사용한다. 앞선 level7 평가는 추가 압축 시간과 예상 전송 절감을 동기 사용자 지연처럼 비교했지만 cache 구조에서는 생성비용은 refresh 시에만 들고 bytes 절감은 이후 각 HIT에서 반복된다. Node.js v24.14.0 공식 zlib 문서는 높은 level이 compression은 더 좋고 작업 시간은 길어지며 반복 작업은 cache하라고 설명한다([zlib performance](https://nodejs.org/download/release/v24.14.0/docs/api/zlib.html#threadpool-usage-and-performance-considerations), [zlib-based stream tuning](https://nodejs.org/download/release/v24.14.0/docs/api/zlib.html#for-zlib-based-streams)).

현재 운영 compact-v2 gzip을 각 시장6회 수신해 body throughput의 4번째 정렬 표본(짝수 6개에서 상위 median)은 KR3.23MiB/s·US6.44MiB/s였다. 정확한 운영 raw bytes와 batch 경계로 재생한 Node v24.14.0 interleaved 20-pair level5/7 benchmark에서 KR gzip은1,022,186B→998,085B(−24,101B, −2.36%), compression median59.70→62.00ms(+2.30ms)였고 US는2,374,861B→2,315,477B(−59,384B, −2.50%), median132.07→143.06ms(+10.99ms)였다. 예상 HIT 본문 전송 절감은 KR 약7.1ms, US 약8.8ms다. 모든 출력 gzip을 gunzip해 운영 raw bytes와 byte equality를 확인했다.

KR/US default `compact-v2`만 gzip level7로 설정하고 legacy compact/full은5로 유지한다. gzip format, payload, ticker order, cache policy와 최대20봉은 불변이다. 목표는 repeated HIT transfer를 줄이는 것이며, 실제 API end-to-end 개선 여부는 운영 배포 뒤 반복 측정으로 확인한다. refresh CPU와 restart 후 cold MISS에는 compression 추가 시간이 남는다. raw SHA/schema parity 실패 또는 반복 refresh pressure/사용자 완료시간 악화 시 compact-v2만 level5로 복구한다.

### gzip level7 운영 배포 및 HIT parity — 2026-11-30

commit `5419d2f2`의 OCI workflow [46337979032](https://github.com/pjtss/StockMan/actions/runs/46337979032)이 Verify·Package·Upload·Activate 성공으로 끝났다. activation warm KR/US compact-v2 gzip은998,085B/2,315,477B였고, 배포 timer의 다음 refresh도 KR02:15:24 UTC 및 US02:15:31 UTC에 실행돼 3,832/3,390ms generation timing과 같은 gzip byte count를 기록했다.

각 시장 공개 API를 activation 뒤8회, timer refresh 뒤4회 호출해 총12회 검증했다. 모두 HTTP200/HIT/application-gzip; gzip body는 KR998,085B/raw4,394,176B/SHA `e9246efbaf66be07ab2e7098f2134c8bd693827f375b5c5b9f38a4847111ba6d`, US2,315,477B/raw9,448,928B/SHA `29363ff54e07fc89476245733956d109900110949c8c7cd27e3defd902f4ed46`였다. JSON ticker/marketCap/daily fields, 2,337/5,011 ticker count, returnedCount equality 및 daily max20 검증 오류0이다. level5 기준 raw SHA와 일치해 데이터 계약은 바뀌지 않았다.

HIT body median은 배포 후12회에서 KR141.7ms·US262.0ms, timer 후 별도4회에서는200.4ms·231.9ms였다. 비교용 level5 pre-deploy 시료는 다른 시간대 HIT 6회, KR345.1ms·US359.0ms였으며 전송 throughput, network load 및 connection 상태를 통제하지 않았다. 따라서 두 sample set의 observed latency 감소는 level7 효과로 주장하지 않는다. 크기 감소만 확정 비교값이며, gzip bytes가 약2.4–2.5% 감소하고 production timer refresh가 정상 실행한 사실을 확인했다. 다음 단계는 matched HIT body throughput 측정과 level7의 refresh CPU 영향 장기 관찰이다.

### gzip level8/9 후보 기각 — 2026-11-30

운영 compact-v2 gzip을 다시 GET해 정확한 raw bytes를 확보한 뒤 Node.js v24.14.0 `createGzip`에서 level7/8/9를 시장별20회 교차 재생했다. `windowBits=12`, KR/US `memLevel=8/9`, `chunkSize=64KiB`, default strategy, opening bracket flush, 운영 batch 경계(KR 500×4+337, US 100+1,000×4+911), batch callback 대기를 유지했다. JSON top-level 원문을 파싱 후 재직렬화하지 않고 원래 UTF-8 문자열을 batch 경계에 따라 분리했고, 각 결과 gunzip bytes가 운영 raw body와 byte-identical임을 확인했다.

| market | level7 gzip / median / p95 | level8 gzip / median / p95 | level9 gzip / median / p95 |
|---|---:|---:|---:|
| KR | 998,085B / 147.32ms / 164.35ms | 997,527B / 158.40ms / 175.27ms | 997,527B / 156.84ms / 185.15ms |
| US | 2,311,852B / 338.20ms / 353.81ms | 2,310,494B / 346.29ms / 380.33ms | 2,310,492B / 350.45ms / 377.14ms |

level8은 level7보다 gzip을 KR558B(0.056%), US1,358B(0.059%) 줄였지만 생성 중앙시간을 각각11.08ms·8.09ms 늘렸다. level9는 level8보다 KR 크기 감소가 없고 US는2B만 줄면서 생성시간은 각각 level7보다9.52ms·12.25ms 길었다. 참고용 기존 HIT 처리량 KR3.23MiB/s·US6.44MiB/s가 현재도 유지된다고 가정하면 level8의 추가 크기 절감은 HIT당 약0.17ms·0.20ms 수준이며, level8 압축 추가시간을 상쇄하려면 대략 시장별 snapshot당 48/41회 이상의 HIT가 필요하다. 이는 다른 시점의 throughput을 사용한 거친 break-even 추정으로, 현재 트래픽의 실측치가 아니다.

따라서 default compact-v2는 level7을 유지하고 level8/9로 올리지 않는다. 추가 gzip bytes 감소가 너무 작아 각 HIT 완료시간의 실제 이득을 입증하기 어렵고, refresh/cold generation CPU 비용은 증가한다. US에서 현재 운영 gzip과 로컬 level7 replay gzip 크기가311B 차이 나므로 zlib 런타임/운영 경계의 재현 차이도 latency 수치 적용에 남는 위험이다. 이 replay는 압축 레벨 간 상대 방향과 raw parity를 평가했으며, production end-to-end latency 개선을 측정한 것은 아니다. 다음 개선은 matched production HIT byte throughput 또는 cold-MISS 전체 completion의 재현 가능한 감소를 요구한다.

### compact-v2 HIT Nginx buffering 시험 기준선 — 2026-11-30

현재 앱 cache HIT/STALE 응답은 `X-Accel-Buffering: no`로 Nginx response buffering을 끈다. Nginx 공식 문서는 이 헤더가 buffering을 on/off하는 데 사용되고, buffering on이면 Nginx가 upstream body를 빨리 읽어 지정 buffer에 담으며 응답이 크면 나머지를 temporary file에 쓸 수 있다고 설명한다([proxy buffering](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_buffering)). 후보는 default `compact-v2`의 이미 생성된 HIT/STALE snapshot만 buffering on으로 표시하고, cache MISS의 gzip streaming과 legacy formats는 유지하는 것이다. 목표는 느리거나 동시인 다운로드가 앱 upstream stream을 오래 점유하는 것을 줄이는 것이며, 단건 client latency 개선을 전제하지 않는다. 임시 파일 I/O, 동시 요청 메모리/처리량 및 payload parity를 함께 관찰하고 matched 결과가 나쁘면 즉시 rollback한다.

운영 기준선은 같은 Node HTTPS `keepAlive=true` agent로 KR/US default API를 순차 interleave 20회씩 요청했다. 모두 HIT 및 bytes/SHA 안정; 앞선 handshake/warm 표본2회를 제외한18회의 p50은 아래와 같다. 별도 4-way test는 매 round KR 2개+US 2개 요청을 동시 실행해 8 round 중 첫 warm round를 제외한 7회(시장별14 response)를 비교했다. gzip decode와 JSON parse는 매 응답에서 통과했다.

| 시장 | 요청 방식 / n | TTFB p50 | body p50 | 전체 p50 | 전체 p90 |
|---|---:|---:|---:|---:|---:|
| KR | 순차 / 18 | 59.0ms | 193.1ms | 252.3ms | 540.7ms |
| US | 순차 / 18 | 50.6ms | 435.3ms | 490.2ms | 699.1ms |
| KR | 동시4 / 14 | 65.2ms | 578.3ms | 638.4ms | 773.7ms |
| US | 동시4 / 14 | 64.5ms | 1,011.4ms | 1,078.3ms | 1,410.2ms |

시험 전 payload는 KR gzip997,817B/raw4,392,442B/SHA `adc3c43549f08350b54ca75c79866a1639d88817401ac4cc6465378d24829446`, ticker2,336; US gzip2,312,152B/raw9,437,196B/SHA `af92dc8e182d94c9b096b9a01005e94d6ecb52adb5931a28456f3ec551ab9589`, ticker5,011이었다. 각 최대20봉, required ticker/marketCap/daily fields 및 returnedCount parity 오류0. sequential p50와 4-way p50은 서로 다른 부하 조건의 기준이며, post-deploy 결과와 다른 시점이면 인과 개선을 주장하지 않는다. 같은 순서·client·sample 수의 paired rounds와 cache HIT/body hash 검사를 반복한다.

### compact-v2 HIT Nginx buffering 후보 롤백 — 2026-11-30

후보 commit `eadf6ffc` 배포 후 동일 keep-alive HTTPS client로 운영 default API를 순차 20회/시장(초기2회 제외), 4-way 동시 요청 8 rounds(첫 round 제외) 측정했다. 모두 HTTP200/HIT, gzip 해제 및 JSON parse 성공, 응답 gzip 크기 KR997,483B/US2,311,852B, ticker2,336/5,011로 표본 내 안정했다. `ticker`, `marketCap`, `daily.candles`, `daily.metadata.returnedCount` 계약, 반환 ticker 수, 최대20봉 확인도 통과했다. 검증기는 처음 `ticker`가 문자열이고 `daily`가 배열이라고 잘못 가정해 invalid로 표시했으나, 실제 구조는 `ticker` 객체와 `daily.candles` 배열이며 별도 직접 검사에서 정상임을 확인했다. 검증기 가정 오류이지 API 오류는 아니다.

| 시장 | 순차 p50 전 → 후보 (p90 후보) | 동시4 각응답 p50 전 → 후보 (p90 후보) |
|---|---:|---:|
| KR 전체 완료 | 252.3 → 300.7ms (556.7ms) | 638.4 → 533.9ms (807.2ms) |
| US 전체 완료 | 490.2 → 601.7ms (1,279.7ms) | 1,078.3 → 1,012.1ms (1,223.3ms) |

4-way round wall p50은 기준1,325.3ms에서 후보1,169.7ms(−11.7%)로 줄었으나 p90은1,524.4→1,448.7ms(−5.0%)였다. 단일 순차 완료는 두 시장에서 19–23% 악화됐고 동시 개별 latency/p90은 일관되지 않았다. 배포 전후 matched traffic이나 randomized A/B가 아니어서 buffering의 인과효과로 단정할 수 없다. 사용자 요청의 속도 우선 및 사전 rollback gate(순차 p50 악화 또는 반복 가능한 전체 응답 개선 부재)에 따라 이 후보를 유지하지 않는다.

`lib/public-daily-export.ts`의 cached default compact-v2 응답 `X-Accel-Buffering`을 `yes`로 바꾼 것을 `no`로 복구하고 route test 기대값을 원복한다. 이 응답 header는 Nginx 내부 proxy 동작 지시이며 브라우저 응답 header에는 보이지 않는 것이 정상이다. 롤백 후에는 동일한 API/status/schema/gzip 검증을 다시 수행한다. 남는 제한은 표본 시점의 서버·네트워크 부하를 통제할 수 없다는 점이며, 향후 proxy buffering을 재시도하려면 동시 요청에서 더 큰 반복 이득과 순차 non-regression을 같은 시간대 matched control로 확인해야 한다.

#### 롤백 배포 및 운영 확인

rollback commit `4d38410f`의 OCI run [46423587310](https://github.com/pjtss/StockMan/actions/runs/46423587310)은 Verify, Package, Upload, Activate 전부 성공했다. activation 직후 health endpoint는 HTTP200이었지만 내부 `responseTimeMs=3,397ms`; 20초 뒤에는175ms로 내려왔다. 활성화/부하가 가라앉는 시간대 차이가 있어 health 수치를 buffering 비교로 사용하지 않는다.

배포 직후 HTTPS keep-alive 순차 GET을 KR/US 교차 3회 실행했다. 여섯 응답 모두 HTTP200/HIT, `application/gzip`, Content-Encoding 없음, gzip decode, JSON parse, ticker/marketCap/daily.candles/returnedCount/max20 검증 성공. KR 2,336 ticker, gzip997,483B, raw4,392,442B, SHA `adc3c43549f08350b54ca75c79866a1639d88817401ac4cc6465378d24829446`; US5,011 ticker, gzip2,312,134B, raw9,437,196B, SHA `af92dc8e182d94c9b096b9a01005e94d6ecb52adb5931a28456f3ec551ab9589`. 순차 total p50은 이 세 표본에서 KR1,124.5ms, US1,054.3ms였고 activation 직후 표본 포함·n=3이라 이전 18회 baseline과 속도 직접 비교는 하지 않는다. `X-Accel-Buffering`은 응답에서 노출되지 않았으며 Nginx 내부 제어용이므로 이를 기대한 값은 아니다. route unit test가 upstream 응답 header `no`를 확인한다.

### buffering 롤백 후 운영 HIT 전송 기준선 재측정 — 2026-11-30

보고서 갱신 배포가 완료된 뒤 HTTPS HTTP/1.1 keep-alive 단일 Node client로 다시 측정했다. 순차 모드는 KR/US 교차 20회씩 호출해 앞 2회씩을 제외(n=18/market), 동시 모드는 KR 2개+US 2개를 8 round 호출해 첫 round를 제외(n=14 response/market, n=7 batch)했다. 각 요청에서 API body 완료시간을 gunzip/JSON parse와 별도로 기록했고, 모든 응답은 HTTP200/HIT/application-gzip, JSON/schema/max20/returnedCount 정상, gzip hash 및 raw hash가 각 모드 안에서 고정됐다.

| 요청 형태/시장 | TTFB p50/p90 | body 수신 p50/p90 | HTTP body 완료 p50/p90 | 로컬 gunzip+parse p50/p90 |
|---|---:|---:|---:|---:|
| 순차 KR (n18) | 56.4/183.9ms | 199.0/361.4ms | 260.8/626.8ms | 53.8/56.9ms |
| 순차 US (n18) | 50.6/146.8ms | 441.0/799.6ms | 487.8/946.4ms | 136.8/209.6ms |
| 동시4 KR (n14) | 62.2/76.4ms | 466.3/1,210.6ms | 538.8/1,266.3ms | 51.5/56.6ms |
| 동시4 US (n14) | 72.2/84.6ms | 937.1/1,517.0ms | 1,002.7/1,600.3ms | 149.0/197.1ms |

동시 4-request round wall은 p50 1,598.4ms/p90 2,071.7ms였다. sequential gzip/raw sizes는 KR997,483/4,392,442B, US2,312,156/9,437,196B; ticker 수는2,336/5,011, raw SHA는 KR `adc3c43549f08350b54ca75c79866a1639d88817401ac4cc6465378d24829446`, US `af92dc8e182d94c9b096b9a01005e94d6ecb52adb5931a28456f3ec551ab9589`다. 반환 종목의 `ticker`, `marketCap`, `daily.candles`, `daily.metadata.returnedCount` 및 일봉 최대20개 검사는 모두 통과했다.

이 기준선 문서 commit `de69ba8a`의 OCI run [46430555170](https://github.com/pjtss/StockMan/actions/runs/46430555170)은 Verify/Package/Upload/Activate가 모두 성공했다. 배포 후 health는 HTTP200/내부 responseTime718ms. KR/US API는 각각 HTTP200/HIT/application-gzip, gunzip/JSON/schema/max20/returnedCount 정상, ticker2,336/5,011 및 raw SHA가 위 값과 동일했다. 최신 snapshot gzip은 KR997,483B, US2,312,496B였다. 같은 raw SHA인데 직전 측정 gzip과 US340B 차이는 stream flush/zlib 경계가 달라질 수 있어 용량 상수나 성능 개선으로 주장하지 않는다. 추가 API completion은 KR731ms, US486ms였으며 post-activation 1회라 percentile 비교에는 사용하지 않는다.

rollback 상태의 sequential total p50은 buffering 시험 전 baseline KR252.3ms/US490.2ms와 거의 같은 수준(KR+3.4%, US−0.5%)이었다. 반면 동시 batch wall p50은 이전1,325.3ms보다20.6% 느리고 p90도1,524.4→2,071.7ms로 넓어졌다. 두 시점의 서버/네트워크 부하를 통제하지 못했으며 sequential body p50도 KR199ms/US441ms에서 동시 상황 KR466/937ms로 커졌다. 그러므로 어느 후보의 인과 영향으로 해석하지 않는다. 다만 sequential path에서 network body가 HTTP completion의 큰 몫이고 서버 응답 TTFB는 약50–56ms였다는 현재 표본상 방향은 확인했다. 로컬 gunzip+parse는 별도로 Node client에서 측정한 값이며 사용자 LLM 처리 시간은 아니다. 다음 API 속도 후보는 전송량을 줄일 수 있고 gzip/JSON 계약을 지키는 변경이어야 하며, 운영된 matched payload로 압축비와 생성 CPU를 함께 재현해야 한다. 현재 확인한 gzip level8/9는 추가 bytes 감소가 약0.06%에 불과해 이미 기각 상태로 유지한다.

### gzip 출력 chunkSize 재측정 및 후보 기각 — 2026-11-30

운영 default compact-v2 KR/US gzip HIT를 한 번씩 받아 해제한 동일 raw bytes로 Node.js v24.14.0의 `createGzip` `chunkSize` 64/128/256KiB를 순서를 섞어 각22회 재생했다(처음2회 warm-up 제외, 시장별·설정별20개 비교 표본). `level=7`, `windowBits=12`, `memLevel=8`, 운영 ticker 경계(KR 500×4+336, US 100+1,000×4+911), 시작 `[` write/flush, batch write callback 대기 및 마지막 `]`를 유지했다. 각 gzip을 gunzip해 원문과 byte equality 및 기존 raw SHA를 확인했다. 같은 시장의 세 chunk size 모두 gzip bytes도 동일했다(KR997,483B, US2,316,706B; US source API gzip bytes와의 차이는 replay 경계/환경이 달라 source 크기 기준으로 쓰지 않는다).

Node.js 공식 문서는 `chunkSize`를 zlib stream의 내부 출력 버퍼 크기로 설명하고 이 값이 추가 stream memory를 차지한다고 명시한다([Node.js v24.14.0 zlib memory tuning](https://nodejs.org/download/release/v24.14.0/docs/api/zlib.html#for-zlib-based-streams)). 따라서 완료시간뿐 아니라 첫 ticker 출력과 동시 stream 메모리도 후보 판단에 포함했다.

| 시장 | chunkSize | 전체 압축 p50 / p90 | 첫 ticker gzip 출력 p50 / p90 | process CPU p50 | output chunks p50 |
|---|---:|---:|---:|---:|---:|
| KR | 64KiB | 119.84 / 146.07ms | 10.38 / 13.93ms | 125ms | 23 |
| KR | 128KiB | 122.60 / 137.65ms | 16.34 / 18.56ms | 125ms | 15 |
| KR | 256KiB | 121.58 / 132.35ms | 22.97 / 26.27ms | 125ms | 11 |
| US | 64KiB | 259.63 / 278.59ms | 4.29 / 5.92ms | 265ms | 44 |
| US | 128KiB | 255.56 / 281.86ms | 4.25 / 5.80ms | 250ms | 26 |
| US | 256KiB | 250.68 / 270.41ms | 4.24 / 6.03ms | 265ms | 17 |

256KiB는 US replay p50/p90이 64KiB보다3.4%/2.9% 낮았으나 process CPU 중앙값은 더 낮지 않았고, KR 전체 p50은64KiB보다1.5% 느렸다. KR 첫 ticker gzip 출력은 chunk size가 커질수록 지연되어 256KiB에서64KiB 대비12.59ms(약2.2배) 늦었다. US는 작은 첫 100 ticker 입력이므로 이 first-output 지연 양상이 KR과 달랐다. 표본 내 개별 완료시간 분산도 존재하며, production API server/network completion이나 MISS를 측정한 A/B는 아니다.

판정: 공통 기본 `chunkSize` 변경은 적용하지 않고64KiB를 유지한다. US local replay에서 나타난 완료시간 이득은 두 시장에서 재현되지 않았으며, KR에서는 더 늦은 첫 gzip body output과 소폭 느린 완료가 함께 관찰됐다. 따라서 단일 설정을 키우면 KR 초기 body latency를 악화시킬 수 있고, server RSS 및 동시 요청 영향도 이 replay에서 측정하지 않았다. 이 후보는 성능 개선으로 채택하지 않는다. 후속으로 시장별 상이한 설정을 검토하려면 실제 운영 MISS에서 end-to-end 완료와 first-byte, CPU/memory를 matched 표본으로 검증해야 한다.

### Next.js Route Handler와 native Node HTTP 응답 비교 — 2026-11-30

운영 US compact-v2 gzip HIT를 한 번 받아 같은2,311,852B `Buffer`를 쓰는 로컬 Node.js v24.14.0 HTTP/1.1 keep-alive 서버 두 경로를 교차 비교했다. 기준은 현재 Route Handler와 같은 one-chunk Web `ReadableStream`→`WritableStream` 응답으로, Next.js의 Node response writer처럼 `res.write()`/backpressure/`res.end()`를 사용하고 HTTP chunked framing을 유지했다. 후보는 Node native `res.end(buffer)`와 명시적 `Content-Length`였다. 각 경로 22회 실행하고 처음2회를 버려 n=20을 비교했다. 두 경로의 client 수신 body 길이는 모두2,311,852B였고, source 동일 `Buffer`를 전송했다.

| 경로 | total p50 / p90 | TTFB p50 / p90 | framing |
|---|---:|---:|---|
| native `res.end(Buffer)` | 6.712 / 11.176ms | 1.256 / 5.839ms | Content-Length |
| Web stream → `res.write()` | 7.410 / 9.268ms | 1.659 / 2.967ms | chunked |

native 경로는 local p50에서0.698ms 빨랐지만 p90은1.908ms 느렸고 TTFB p90도 악화됐다. 이 지연은 2.3MB body의 loopback 전송시간이므로 운영 인터넷/Nginx end-to-end 개선량으로 일반화할 수 없다. 실제 API는 HTTP200, `Server: nginx/1.24.0`, HTTP/1.1 keep-alive, `Transfer-Encoding: chunked`, `Content-Length` 없음, TTFB318.5ms/total701.5ms를 한 번 관측했다(n=1; 비교값 아님). Node TLS ALPN handshake는 `http/1.1`을 협상했다.

Node.js 공식 문서는 명시한 `Content-Length`가 기본 chunked transfer encoding을 비활성화한다고 설명한다([Node.js v24.14.0 HTTP](https://nodejs.org/download/release/v24.14.0/docs/api/http.html#messagewritechunk-encoding-callback)). Next.js 15의 Pages API는 Buffer 전송용 `res.send`를 제공하지만, 공식 문서는 Next.js 14 이상에서 Pages API보다 App Router Route Handler를 점진 채택할 것을 권장한다([Next.js 15 API Routes](https://nextjs.org/docs/15/pages/building-your-application/routing/api-routes)). 현 Route Handler에서는 Next.js가 `content-length` 전달을 제거하는 점도 앞선 운영 trial에서 확인했다.

판정: App Router의 두 public route를 Pages API로 이관하지 않는다. local p50의 차이는0.7ms이고 p90 개선이 없으며, 운영 body p50 약0.44초 기준으로 예상할 수 있는 최대 효과도 미미하다. 이전 production wire 측정에서 chunk framing은 body의 약0.20%뿐이었고 route 이관과 회귀 위험을 정당화하지 못한다. 같은 gzip `Buffer`를 직접 전달하는 것으로 확인한 이 benchmark는 생산 route 코드나 Nginx 운용 설정을 변경하지 않았고, deploy도 하지 않았다. 후속으로 검토하려면 동일 서버에서 두 구현을 randomized production matched A/B하고 API completion p50/p90 모두 non-regression 및 반복 가능한 이득을 입증해야 한다.

### Next.js 기본 HTTP compression의 gzip 파일 이중 압축 여부 — 2026-11-30

`next.config.ts`는 `compress` 설정을 지정하지 않았다. Next.js 공식 문서는 서버 기본 동작이 rendered content/static files의 gzip compression이라고 설명한다([Next.js `compress` config](https://nextjs.org/docs/15/app/api-reference/config/next-config-js/compress)). public gzip endpoint가 이 기본 middleware에서 다시 압축되는지 운영 서버로 직접 확인했다. 요청은 `Accept-Encoding: gzip, deflate, br`을 명시하고 KR/US compact-v2 HIT의 전체 body를 수신했다. 추가로 US는 `Accept-Encoding: identity`도 호출해 결과를 대조했다.

모든 응답은 HTTP200/HIT/`Content-Type: application/gzip`, `Content-Encoding` 없음, gzip signature `1f8b0800`이었다. KR body997,483B는 한 번 gunzip해 raw4,392,442B가 됐고, US는 body2,311,852B/raw9,437,196B였다. US `identity` 요청도 동일한2,311,852B gzip body와 raw 길이를 돌려줬다. 즉 API는 HTTP content-coding 협상 대상 JSON이 아니라 gzip 파일 그 자체를 제공하며, Next.js middleware가 이 파일을 gzip으로 한 번 더 감싸지 않았다.

판정: `compress: false`를 설정하지 않는다. 해당 설정은 Next.js의 다른 rendered/API 응답에 대한 기본 gzip도 전역 비활성화할 수 있지만, 대상 public daily-export의 이중 압축이나 그 CPU 비용은 관측되지 않았다. gzip endpoint에서 Next middleware를 별도로 우회할 속도 후보를 찾지 못했고, 코드/응답 계약/설정을 바꾸지 않았으며 배포도 하지 않았다. 재검증은 응답 status, `Content-Encoding`, gzip magic, gzip 해제 raw schema/hash parity를 함께 확인한다.

### 최신 운영 HIT 기준 재측정 — 2026-11-30

현재 운영 default compact-v2 API를 HTTP/1.1 keep-alive 단일 Node client로 KR/US 교차순서 각12회 완전히 수신했다. 첫2회/시장 warm-up으로 제외한 n=10 표본에서 두 시장 모두 HTTP200/HIT/application-gzip, `Content-Encoding` 없음, `Transfer-Encoding: chunked`였다. 각 응답의 gzip을 해제하고 JSON을 파싱해 `ticker`, `marketCap`, `daily.candles`, 8값 candle tuple, `returnedCount` parity 및 최대20봉을 확인했고 위반0이었다.

| 시장 | ticker | gzip / raw bytes | raw SHA-256 | TTFB p50/p90 | 전체 완료 p50/p90 |
|---|---:|---:|---|---:|---:|
| KR | 2,336 | 997,483 / 4,392,442B | `adc3c43549f08350b54ca75c79866a1639d88817401ac4cc6465378d24829446` | 52.7 / 104.5ms | 343.3 / 550.6ms |
| US | 5,011 | 2,311,852 / 9,437,196B | `af92dc8e182d94c9b096b9a01005e94d6ecb52adb5931a28456f3ec551ab9589` | 55.2 / 150.2ms | 650.3 / 1,457.3ms |

이전 동일 형태 API 측정의 total p50 KR260.8ms/US487.8ms에 비해 이번 p50은343.3/650.3ms였지만 측정 구간의 서버 부하 및 외부 네트워크 상태가 matched되지 않았고 이번 US p90 변동도 컸다. TTFB/total만으로 차이를 application, Nginx 또는 network 중 하나에 귀속할 수 없으므로 이 결과는 최신 관측 기준선이며 회귀 판정이나 개선률이 아니다. HIT 구현은 cache byte buffer를 `copyBytes=false`로 빌리고 단일 stream chunk로 전달한다. 추가 복사나 매 요청 재압축은 코드 경로에 없으므로 다음 속도 탐색은 실제로 바꿀 수 있는 MISS 생성 구간의 계측을 우선한다.

### 운영 HIT 응답 지연 재측정 — 2026-12-01

Node.js v24.14.0 HTTPS keep-alive client로 공개 KR/US API를 교차 순서로 각8회 요청하고 앞2회를 warm-up으로 분리했다. 이 run에서 KR은 n=6 전부 HIT, US는 n=2 STALE/n=4 HIT라 cache state를 따로 요약했다. 두 번째 세트는 새 keep-alive 세션으로 각6회 추가했고 전부 HTTP200/HIT였다. 모든 gzip body를 gunzip해 JSON을 파싱했으며 ticker/필수 `ticker`·`marketCap`·`daily.candles`/max20 위반은0이었다. 아래 percentile은 nearest-rank 방식이다.

| 측정 세트 | 시장/cache | n | TTFB p50 / p90 | 전체 응답 p50 / p90 |
|---|---|---:|---:|---:|
| 첫 run, warm-up 제외 | KR HIT | 6 | 55.9 / 130.4ms | 350.7 / 625.5ms |
| 첫 run, warm-up 제외 | US STALE | 2 | 153.8 / 1,319.8ms | 1,316.8 / 2,557.1ms |
| 첫 run, warm-up 제외 | US HIT | 4 | 49.2 / 58.4ms | 582.6 / 1,088.9ms |
| 새 keep-alive run | KR HIT | 6 | 98.2 / 2,419.5ms | 654.4 / 3,816.7ms |
| 새 keep-alive run | US HIT | 6 | 87.9 / 138ms | 1,091.9 / 1,980.2ms |

모든 응답의 gzip 길이/raw JSON 길이/레코드 수는 KR997,483/4,392,442B/2,336개, US2,311,852/9,437,196B/5,011개였다. 두 세트의 pure HIT 측정 간 지연 차가 크고 KR TTFB에 2.42초 outlier가 있다. 이 지연은 요청 전체/전송 기준선이지 서버 내부 처리시간 비교가 아니다. cache HIT 경로는 저장된 gzip buffer를 직접 반환하고 재압축하지 않는다. matching된 서버 timing 없이 분산을 Next.js API 코드에 귀속할 수 없으므로 런타임 후보를 적용하거나 배포하지 않는다. 후속 운영 측정은 HIT/STALE/MISS를 분리해 같은 연결·시장·cache 상태의 표본과 가능한 경우 인증된 app timing을 함께 비교한다.

### gzip heartbeat flush 방식 최적화 — 2026-12-01

`gzipJsonStream`은 초기 `[` write 뒤 flush해 gzip response bytes를 일찍 내보내고, 5초마다 heartbeat flush를 호출한다. Node.js v24.14.0 공식 문서에 따르면 `zlib.flush()`의 기본은 `Z_FULL_FLUSH`이고 조기 flush는 압축 효율을 떨어뜨릴 수 있다([Node.js zlib flush](https://nodejs.org/download/release/v24.14.0/docs/api/zlib.html#zlibflushkind-callback)). zlib 공식 매뉴얼은 `Z_FULL_FLUSH`가 `Z_SYNC_FLUSH`처럼 pending output을 내보내면서 compression state를 reset한다고 설명한다([zlib manual](https://www.zlib.net/manual.html#Constants)). Heartbeat는 대기 중인 bytes를 내보낼 목적이므로 주기 호출에서 압축 dictionary를 초기화할 필요가 없는 후보를 측정했다. 초기 flush는 첫 gzip bytes 전달 특성이 달라지지 않도록 유지했다.

운영 KR/US default compact-v2 API에서 raw JSON을 read-only로 받은 뒤 원본 gzip을 해제했다. Node.js v24.14.0에서 실제 level7/windowBits12/market memLevel/64KiB chunk/default strategy와 운영 ticker batch 경계를 사용해 첫 `[` 뒤 기존 full flush를 유지하고, 2·4번째 batch 뒤 heartbeat를 2회 추가해 재생했다. `none`은 heartbeat 없음, `Z_FULL_FLUSH`는 현 구현, `Z_SYNC_FLUSH`는 제안 방식이다. 각 조건12회 교차 replay 중 최초2회를 제외해 조건별 n=10을 계산했다. 모든 gzip을 해제해 운영 raw JSON bytes 및 SHA가 원본과 완전히 같은지 확인했다.

| 시장 | heartbeat | 압축 p50 / p90 | gzip bytes | 현 full flush 대비 |
|---|---|---:|---:|---:|
| KR | 없음 | 143.54 / 147.58ms | 997,483 | 기준 |
| KR | `Z_FULL_FLUSH` | 143.92 / 176.55ms | 998,133 | +0.38 / +28.97ms, +650B |
| KR | `Z_SYNC_FLUSH` | 143.82 / 159.81ms | 997,530 | −0.10 / −16.74ms, −603B |
| US | 없음 | 312.01 / 326.94ms | 2,311,852 | 기준 |
| US | `Z_FULL_FLUSH` | 320.27 / 342.12ms | 2,312,516 | +8.26 / +15.18ms, +664B |
| US | `Z_SYNC_FLUSH` | 314.37 / 325.23ms | 2,311,966 | −5.90 / −16.89ms, −550B |

판정: production warm/refresh가 5초를 넘는 경우 current full-flush heartbeat보다 sync-flush heartbeat가 두 시장 모두 replay p50·p90과 output bytes를 낮췄다. heartbeat 없음과 비교하면 sync flush는 압축 p50이 KR+0.28ms/US+2.36ms이고 body가47/114B 크므로 heartbeat 자체가 압축 계산만 빠르게 하지는 않는다. 다만 현 5초 주기의 progressive output 시점을 보존하면서 dictionary reset을 피하므로, 기존 동작을 대체하는 API-only 최적화로 `Z_SYNC_FLUSH`를 채택했다. 단순 local replay는 운영 DB/network latency를 재현하지 않으므로 실제 production total 개선 수치로 주장하지 않는다.

수정 위치는 `lib/public-daily-export.ts` heartbeat callback 한 곳이다. gzip format, initial flush, heartbeat 주기, JSON schema, cache policy 및 max20은 그대로다. 다음 검증은 전체 `npm run deploy:verify`와 OCI 활성화 뒤 KR/US fresh warm gzip decode/raw SHA/schema/max20 및 운영 HIT를 확인한다. 새 bytes와 timing이 회귀하거나 gzip parity 실패가 있으면 heartbeat flush kind를 기본값으로 복구하고 다시 전체 검증·배포한다.


#### `Z_SYNC_FLUSH` 적용 배포 후 운영 확인 — 2026-12-01

`npm run deploy:verify` 통과 뒤 commit `27efe994`를 `codex/perf-export-process-cpu-20261128`에 push하고, `HEAD:oci`를 순차 push했다. [OCI workflow run 46450260965](https://github.com/pjtss/StockMan/actions/runs/46450260965)은 Verify, Package Next.js standalone, Upload release, Activate release가 모두 성공했다. 활성화 직후 공개 KR/US endpoint가 502를 잠시 반환했으나, 워크플로 성공 후 재조회에서 양쪽 모두 정상 응답했다.

| 운영 API | HTTP/cache | client total | gzip body | gunzip raw | 확인 |
|---|---|---:|---:|---:|---|
| KR | 200 / HIT | 2,982ms | 997,483B | 4,392,442B | gzip decode/JSON parse, `ticker`·`marketCap`·`daily`, 20 candles |
| US | 200 / HIT | 3,277ms | 2,311,852B | 9,437,196B | gzip decode/JSON parse, `ticker`·`marketCap`·`daily`, 20 candles |

응답은 `Content-Type: application/gzip`이고 `Content-Encoding`은 없었다. 이번 확인은 시장별 1회 GET의 uncontrolled network/server latency라 기존 운영 latency 측정과 matched되지 않는다. 배포 후 API 정상성 및 payload parity는 검증했지만 이 수치만으로 sync flush의 production end-to-end 속도 개선을 주장하지 않는다. gzip raw length와 schema/최대 일봉 수는 확인했으며 이번 post-deploy request에서는 raw SHA를 별도로 계산하지 않았다.


### 현재 운영 payload gzip 레벨 재측정 — 2026-12-01

이번 배포의 current production default KR/US API를 같은 Node.js v24.14.0 HTTPS keep-alive connection에서 교차 12회 호출했다. 시장별 첫2회를 제외한 n=10은 모두 HTTP200/HIT/application-gzip/`Content-Encoding` 없음이었다. gzip 해제 후 필수 `ticker`·`marketCap`·`daily`와 max20을 검사했다. KR은 raw4,392,442B/gzip997,483B/ticker2,336, SHA `adc3c43549f08350b54ca75c79866a1639d88817401ac4cc6465378d24829446`; US는 raw9,437,196B/gzip2,311,852B/ticker5,011, SHA `af92dc8e182d94c9b096b9a01005e94d6ecb52adb5931a28456f3ec551ab9589`로 기존 production payload와 일치했다. nearest-rank p50/p90은 KR TTFB52.3/67.2ms, 전체완료176.2/257.2ms; US TTFB51/96.7ms, 전체완료331.8/1,518ms였다. US p90은 1.52초 outlier의 영향이 있어 분산이 크며 이 값은 server-only timing이 아니다.

같은 production raw bytes와 실제 gzip 옵션 (`windowBits=12`, KR/US `memLevel=8/9`, `chunkSize=64KiB`, default strategy), 운영 batch 구성을 써 Node.js v24.14.0에서 level1–9를 각10회 교차 재생하고 warm-up2회를 뺀 n=8의 압축완료시간과 output size를 측정했다. heartbeat 5초 주기는 이번 재생시간보다 길어 발동하지 않았다. 모든 출력은 gunzip해 source raw bytes/SHA와 일치했다.

| level | KR 압축 p50/p90 | KR gzip bytes | US 압축 p50/p90 | US gzip bytes |
|---:|---:|---:|---:|---:|
| 1 | 73.97/83.23ms | 1,135,913 | 172.48/188.48ms | 2,683,380 |
| 2 | 79.61/102.56ms | 1,124,512 | 180.26/196.65ms | 2,645,188 |
| 3 | 84.86/88.12ms | 1,122,683 | 179.97/208.65ms | 2,639,481 |
| 4 | 90.17/116.92ms | 1,047,179 | 202.26/220.29ms | 2,438,815 |
| 5 | 104.73/124.69ms | 1,022,637 | 231.12/237.93ms | 2,362,771 |
| 6 | 113.29/119.42ms | 1,020,593 | 241.40/262.31ms | 2,359,825 |
| 7 (운영) | 117.29/147.56ms | 997,483 | 253.29/265.70ms | 2,311,852 |
| 8 | 128.96/138.16ms | 997,304 | 281.87/289.75ms | 2,310,494 |
| 9 | 125.09/158.63ms | 997,304 | 286.56/308.47ms | 2,310,492 |

레벨5는 level7 대비 local compress p50이 KR12.56ms, US22.17ms 짧은 대신 gzip body가 각각25,154B와50,919B 커졌다. 반대로 level7은 every cache HIT에서 lower body size를 보장하고, 특히 US gzip은2.2MiB이므로 실제 client network 영향을 받는다. 이번 local generation replay와 uncontrolled public HIT timings은 서로 다른 경로/표본이며 server timing 또는 matched production MISS pair를 제공하지 않는다. 그러므로 gzip level을 바꾸지 않고 level7을 유지한다. 즉시 적용 가능한 반복 이득 후보는 이 실험에서 확인되지 않았다.

다음 후보를 판정하려면 production protected `exportTimingsOnly`에서 fresh compact-v2 generation의 `batchQueryWallMs`, `queryExecutionDurationMs`, `jsonMinifyDurationMs`, gzip write 및 `totalElapsedMs`를 얻어 stage 병목을 확인해야 한다. 이 워크트리에는 `.env.local`/CRON_SECRET이 없어 protected timing endpoint에는 접근할 수 없었다. 운영 token을 로그/질의 문자열에 기록하지 않고, 사용 가능한 승인된 운영 인증 경로에서 timing을 얻은 다음 repeatable API runtime improvement가 확인될 때만 코드를 변경·전체검증·배포한다.


### 예약 예열 후 새 운영 MISS timing 및 minifier 대체 후보 기각 — 2026-12-01

루트 프로젝트의 `scripts/local-env.mjs`로 `.env.local` 값을 프로세스 메모리에만 읽어 protected diagnostics GET의 Authorization을 구성했다. secret 값/URL query parameter는 출력하거나 저장하지 않았다. 2026-11-30 UTC 16:10:40(KR), 16:11:35(US)에 `exportTimingsOnly`에서 새 compact-v2 generation이 확인됐다. API timing ring의 최근 generation 및 pool activity를 대조했다.

| Market | status (`universeCacheStatus`) | ticker / batch | total | batch query wall | query execution 누계 | pool acquire 누계 | minify 누계 | gzip input write callback 누계 | gzip bytes |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| KR | MISS | 2,336 / 5 | 1,148ms | 805ms | 2,301ms | 177ms | 128ms | 798ms | 997,483B |
| US | MISS | 5,011 / 6 | 3,101ms | 1,593ms | 7,054ms | 304ms | 221ms | 1,428ms | 2,311,852B |

이 generation의 gzip은 운영 GET으로 확인한 원문 KR4,392,442B/SHA `adc3c43549f08350b54ca75c79866a1639d88817401ac4cc6465378d24829446`, US9,437,196B/SHA `af92dc8e182d94c9b096b9a01005e94d6ecb52adb5931a28456f3ec551ab9589`에 대응한다. 여기의 queryExecution/write callback은 병렬 작업 동안 누적된 시간이라 `totalElapsedMs`에 더해 총 처리시간을 만들면 안 된다. 직전 generation은 KR2,714–3,021ms, US3,099–7,814ms였고 run별 편차가 크다. 새 sample은 시장별 한 건뿐이므로 latency 변화 원인이나 개선률을 주장하지 않는다. 당시 pool waiting peak는 KR4/US5, idle minimum0이었지만 pool counters는 프로세스 전체 관측값이다. 직후 `exportActivityOnly`에는 visible active exporter query가 없었다. 낮은 부하 시점과 generation 중의 pool waiting 상태를 같은 시간의 paired measurement로 볼 수 없다.

minifier 후보로 native `Buffer.indexOf`를 사용해 JSON string 구간을 건너뛰는 scanner를 prototype하고 운영 raw JSON의 실제 batch 경계( KR 500×4+336, US 100+1,000×4+911 )에 적용했다. 운영 SQL source text는 직접 읽지 않았으므로 JSON 문자열 밖 comma/colon 뒤에 공백을 추가한 4.82MB/10.35MB synthetic input을 만들고, 기존 byte scanner와 interleaved 15회 replay(warm-up3 제외 n=12)를 비교했다. 출력 batch concat이 운영 compact-v2 raw JSON과 byte-identical인지 매회 확인했다. 기존 scanner p50/p90은 KR32.19/43.43ms, US65.56/72.11ms였고 indexOf prototype은 KR52.38/66.01ms, US114.98/126.19ms로 각각 p50 약63%/75% 느렸다. synthetic spacing이 PostgreSQL source body와 완전히 같은지는 검증되지 않았지만 후보의 상대 열세는 분명해 이 구현을 채택하지 않는다. 기존 minifier 및 API 코드는 유지한다.

현재 운영 측정에서 전체 지연은 DB batch wall, connection wait, JSON/minify/gzip stream의 병렬 처리와 네트워크가 함께 관여한다. batch concurrency를 올리면 이미 관측된 pool waiting을 더 키울 위험이 있고, 낮추면 처리 wave를 늘릴 수 있으므로 이 단일 sample로 변경하지 않는다. 다음 단계는 background refresh가 아닌 동일 request window에서 authenticated timing과 DB activity snapshot을 반복 수집해 pool acquisition/query wall 상관을 확인하는 것이다. 이번 작업은 read-only 조사/문서 반영이며 runtime change와 OCI redeploy는 없다.


### 9분 예열 주기의 PostgreSQL Pool cold-acquire 완화 후보 — 2026-12-01

운영 protected diagnostics의 가장 최근 3개 compact-v2 generation은 다음과 같다. Cache state는 `universeCacheStatus`로, response gzip cache HIT/MISS를 뜻하지 않는다.

| Market | 시작시각 UTC | universe | total | batch wall | query acquire 누계 / max | peak pool waiting | gzip bytes |
|---|---|---|---:|---:|---:|---:|---:|
| KR | 16:02:08 | HIT | 3,021ms | 1,960ms | 1,387 / 464ms | 4 | 997,483 |
| US | 16:02:15 | HIT | 3,099ms | 1,808ms | 109 / 90ms | 5 | 2,311,852 |
| KR | 16:10:40 | MISS | 1,148ms | 805ms | 177 / 97ms | 4 | 997,483 |
| US | 16:11:35 | MISS | 3,101ms | 1,593ms | 304 / 290ms | 5 | 2,311,852 |
| KR | 16:20:53 | HIT | 3,678ms | 2,948ms | 6,295 / 1,318ms | 0 | 997,483 |
| US | 16:21:00 | HIT | 2,834ms | 1,638ms | 96 / 84ms | 5 | 2,311,852 |

`stockman-public-daily-export-warm` target source order is KR compact-v2, KR compact, KR full, then US compact-v2, compact, full. Timer cadence is about9min; the official node-postgres Pool docs specify default `idleTimeoutMillis=10,000ms`. The runtime `getPool()` did not configure `min`, whose default is0. Thus the database sessions may be discarded well before the next timer warm, and the first market's query wave may pay cold connection setup while later market refreshes reuse the pool. This is a hypothesis consistent with KR-first high-acquire samples and US-follow-up low-acquire samples; it is not proven causal because external load, query wall and API total vary and pool counters are process-wide. The later live `exportActivityOnly` snapshot showed two visible DB sessions, zero active, but there is no paired timer-start snapshot.

A targeted runtime candidate sets the shared Next.js API Pool `min` to5. According to the [official node-postgres Pool docs](https://node-postgres.com/apis/pool), `min` does not eagerly open connections; it prevents existing idle clients from being removed below that floor. KR's first export uses five parallel batch queries. This retains up to five already-created idle sessions between timer cycles without increasing `max` or initial connection creation. It affects the shared API database pool, so the operational tradeoff is up to five longer-lived idle PostgreSQL sessions once the pool has served traffic. Current peak pool demand in these samples was5–8 clients across the process, and production database `max_connections` could not be read through the available diagnostics; the local `.env.local` URL points to the separate localhost DB and its read-only connection attempt was refused.

The candidate is in `lib/db.ts`; `lib/db.test.ts` asserts that new Pool configuration keeps `min:5`. It requires full build/test/typecheck/runtime verification and OCI deployment before judging. Baseline over three cycles: KR pool-acquire median1,387ms and total median3,021ms; US acquire median109ms and total median3,099ms. These small, noisy samples are descriptive only. After deploy, collect at least three new timer cycles and compare acquire max/sum, batch wall, total, pool visibility, output gzip/raw SHA/schema/max20. If acquire does not fall repeatedly, overall generation regresses, or retained connections pressure the DB, revert `min:5`, rerun the full verifier, and deploy the rollback.

### `min:5` pool retention candidate rolled back — 2026-12-01

The candidate was deployed and measured through protected production diagnostics. Activation refreshes were KR2,514ms total / 1,711ms batch wall and US5,503/3,282ms. The next KR generation took11,996ms total / 8,385ms batch wall; its five batches completed in4,195–8,382ms. The corresponding US generation took4,075/2,514ms. The observed previous ranges were KR1,148–3,678ms and US2,834–3,101ms. A later expected timer window did not produce a new timing record during this observation period, so repeat-cycle efficacy was not established. A protected activity snapshot showed visible sessions rising from2 before deployment to7 after deployment, with zero active exporter queries at the snapshot. The session increase and KR regression are correlated observations only; neither proves causality.

Under the speed-first requirement, this candidate did not establish repeatable end-to-end benefit and introduced additional idle database sessions while a large KR regression was observed. Remove the `min:5` override from `lib/db.ts` and its test assertion from `lib/db.test.ts`, returning to node-postgres defaults. Preserve the API data contract and gzip behavior. The rollback still requires `npm run deploy:verify`, sequential feature-branch then `oci` push, successful OCI activation, and post-deploy KR/US gzip decode/raw SHA/schema/max20 checks plus fresh generation timings. The diagnosis remains limited by small, unmatched samples and non-atomic pool activity snapshots.

Rollback verification completed: `npm run deploy:verify` passed (292 test files passed/1 skipped; 1,734 tests passed/3 skipped; build, typecheck, standalone HTTP and Chrome desktop/mobile smoke, documentation/API/security/cron gates). Commit `70b44b00` was pushed feature-branch first and then to `oci`; [OCI Deploy workflow 46471655868](https://github.com/pjtss/StockMan/actions/runs/46471655868) completed Verify, Package, Upload and Activate successfully. Post-deploy compact-v2 GETs both returned HTTP200/HIT/application-gzip and decoded to valid JSON with `ticker`, `marketCap`, `daily`, at most20 candles and 8-field tuples. KR: 2,336 tickers, raw4,392,521B, gzip998,048B, SHA `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd`. US: 5,011 tickers, raw9,437,211B, gzip2,314,343B, SHA `4b64eab3a3aa27369deea15e1ccd96caa8de0355687c537b1131adb2c805fc73`. The post-activation timing ring reported KR2,791ms total / 1,412ms batch wall and US4,588ms / 2,483ms for the generations matching these gzip sizes. These are only initial post-activation samples, not matched to baseline. Visible DB sessions were3 after rollback (one active, no active exporter query group), versus7 while `min:5` was deployed; the earlier pre-candidate snapshot had2. Session snapshots and generation timings are not atomic, and the sample does not prove cause or speed uplift.

### Production JSON minifier RegExp candidate rejected — 2026-12-01

To investigate elevated production `jsonMinifyDurationMs`, the current byte scanner was compared with a quoted-string-preserving native RegExp scanner. Inputs were built from current production compact-v2 KR/US JSON and pretty-serialized to add insignificant whitespace; this is a synthetic shape, not byte-identical to PostgreSQL `row_to_json` batch text. After three warmups, 13 interleaved samples were run per market. Every output from both implementations matched the compact JSON serialization byte-for-byte. Input size was KR9,706,925B and US20,654,315B. Existing scanner p50/p90 was KR57.92/61.53ms and US126.38/149.44ms; RegExp p50/p90 was KR177.16/228.48ms and US394.26/424.95ms. The candidate was about3.1× slower at p50 in both markets and was rejected. This local relative microbenchmark does not imply production server CPU or full API latency. No runtime change or deployment was made; only a repeatable end-to-end winner should replace the current scanner.

### Production summary batch input/lookup comparison — 2026-12-01

The protected `exportSummaryAnalyzeBatchOnly` diagnostic ran the real read-only 1,000-ticker compact-v2 summary SELECT under `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)`. After one warm-up for each path, four sequential paired comparisons per market interleaved the current `jsonb + join` path with the `arrays + LATERAL` alternative. PostgreSQL executor p50 was KR57.95ms vs72.76ms (+25.6% for the candidate), and US89.95ms vs143.76ms (+59.8%). Individual values varied widely (KR baseline47.01–81.58ms/candidate55.76–116.92ms; US baseline48.90–290.25ms/candidate50.71–382.94ms), so the candidate showed no repeatable win. All measured warm samples had zero shared disk read and temp I/O; the plan used the fundamental lookup index and summary primary key. The diagnostic query does not measure the full public export's batching/concurrency, DB-to-Node transfer, gzip, or response completion. Retain `jsonb + join`; no API code change or deployment was made.

### gzip output chunkSize comparison — 2026-12-01

The current production compact-v2 gzip payloads were gunzipped and replayed through Node.js v24.14.0 `createGzip` with level7, windowBits12, market memLevel, default strategy, production batch boundaries, opening flush and sequential batch writes. Output chunk sizes64/128/256/512KiB were interleaved for8 measured runs per configuration after two warmups. Every output decoded byte-for-byte to the same reconstructed compact JSON source. KR p50/p90 generation time was149.44/157.83ms at64KiB and140.13/160.65ms at512KiB; US was347.27/390.63ms and344.71/352.67ms. Gzip bytes and SHA remained identical; output events decreased KR23→9 and US44→13.

A second 16-pair 64KiB-vs-512KiB comparison did not confirm a consistent win. KR p50/p90 shifted152.14/166.16→151.36/162.12ms and the larger buffer was faster in9/16 pairs (paired latency delta median−2.12ms). US shifted359.72/366.88→354.52/369.30ms but was faster in7/16 pairs (delta median+2.31ms). This is local stream generation, not full API request completion. Keep64KiB; no source change or deployment was made.

### Removing JSON whitespace minification before gzip — candidate rejected — 2026-12-01

To test whether skipping the synchronous JSON byte scanner could improve generation, production compact-v2 ticker/candle values were parsed and serialized into synthetic row JSON with a space after each comma and colon outside quoted strings, approximating PostgreSQL `row_to_json` text. The candidate wrote those values directly to gzip; the baseline removed whitespace first. Both used the production batch boundaries (KR five batches of500; US first100 then five remaining batches), gzip level7, windowBits12, market memLevel, 64KiB chunk, default strategy and initial flush. After two warmups, eight interleaved runs per path were measured. Every gzip was decompressed and JSON-parsed; all values matched the same source data.

KR minify-then-gzip p50/p90 was241.29/292.05ms and gzip size998,035B; passthrough was258.94/274.01ms and1,041,636B (+43,601B/4.37%). US baseline was546.74/571.28ms and2,314,343B; passthrough was589.46/628.72ms and2,439,950B (+125,607B/5.43%). Since passthrough was slower at p50 in both markets and produced larger gzip bodies, keep minification. The reconstructed whitespace is synthetic rather than the exact PostgreSQL batch text, and this local replay excludes full API/network latency; no runtime change or deployment was made.

### Public gzip HIT client timing — 2026-12-01

Using one Node.js v24.14.0 HTTPS keep-alive client, KR and US compact-v2 endpoints were requested in alternating order12 times each. After excluding the first two requests per market, all10 samples per market were HTTP200/HIT/application-gzip and passed gunzip, JSON parse, required fields and max20 checks. KR was2,336 tickers, raw4,392,521B, gzip998,048B, SHA `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd`; TTFB p50/p90 58/61.6ms, body receive140.6/167.7ms, gunzip25.4/28ms and parse25.6/76.9ms. US was5,011 tickers, raw9,437,211B, gzip2,314,361B, SHA `4b64eab3a3aa27369deea15e1ccd96caa8de0355687c537b1131adb2c805fc73`; TTFB51.7/53.9ms, body320.1/366.3ms, gunzip55/61.5ms and parse76.3/141.3ms.

This single client/network measurement does not predict another LLM host's download or parsing time. It indicates that the HIT server path is already reusing cached gzip bytes; client body transfer and decode/parse are substantial in this run. No runtime change or deployment was made. Any payload reduction must be checked for full JSON API compatibility and repeatable end-to-end benefit.

### 운영 gzip HIT 전송 방식 후보 재확인 — 2026-12-01

현재 branch의 cache HIT은 8분 TTL/5분 stale grace 안에서 immutable gzip bytes를 빌려 `ReadableStream` 한 청크로 반환한다. 공개 KR/US API를 Node v24.14.0의 동일 HTTPS keep-alive 연결에서 시장별 12회씩 호출하고 첫2회를 제외했다. KR 10회는 HTTP200/HIT, gzip998,048B, TTFB p50/p90 48.18/55.61ms, body 완료 p50/p90 172.52/188.23ms였다. US 10회는 HTTP200/HIT, gzip2,314,361B, TTFB47.81/50.36ms, 완료345.15/441.03ms였다. 보호된 timing GET도 HTTP200으로 응답했고 최신 기록상 KR compact-v2 generation은 total3,105ms/batch wall2,374ms, US는 total2,329ms/batch wall1,712ms였다. HIT client timing과 서로 다른 background generation timing은 동일 요청의 matched timing이 아니다.

서버-side candidate인 `ReadableStream` 대신 `Uint8Array`를 직접 반환하는 변경은 운영 API 호출만으로 대조할 수 없다. 가져온 동일 production gzip bytes를 같은 Node의 synthetic Response→Writable pipeline으로 interleave 40회씩 재생한 탐색 측정은 direct body가 KR p50 1.176ms/US2.159ms, stream p50 KR0.256ms/US0.268ms로 나타났다. 이 미세 benchmark는 Next.js HTTP adapter/TLS transfer를 포함하지 않고 Node Response body conversion 특성이 결과에 영향을 줄 수 있어 해석 방향도 불확실하다. 한 번의 깨진 harness 시도도 수정 후 재측정했으며 최종 결과만 채택했지만, 어느 쪽도 production latency 이득 증거가 아니다. 따라서 캐시 응답 코드는 수정·배포하지 않았다.

현재 운영 요청의 TTFB와 전체 완료시간은 안정적으로 관측되지만, cache HIT에서 payload transport가 차지하는 시간을 조절할 수 있는 반복 재현 후보는 이번 조사에서도 확인되지 않았다. 서버의 cache HIT 경로는 gzip bytes를 재압축·복사하지 않는 구조다. 추가 변경은 authenticated request-correlated server timing 또는 실제 Next.js/OCI HTTP handler의 대조 부하 측정이 가능할 때만 추진하고, 아직 후보를 입증하지 못한 상태를 이유로 API 동작을 추측 변경하지 않는다. 원인 미해결 범위는 CDN/ingress/클라이언트 수신과 Next.js adapter 안쪽이며, 다음 단계는 운영 관측 경로에서 동일 요청 ID의 server+client timing을 묶을 수 있는 기존 계측의 제공 범위를 조사하는 것이다.

### stale refresh 내부 gzip initial flush 제거 후보 재생 — 2026-12-01

`lib/public-daily-export.ts`의 stale background refresh는 cache-only mode이며 압축 결과를 caller에 전달하지 않고 cache에 보관한다. 따라서 사용자에게 첫 gzip byte를 일찍 전달하려는 initial flush를 cache-only 생성에서 생략할 수 있는지 후보로 비교했다. 최초 탐색은 US 첫 batch를 실제 설정(100 rows)이 아닌 1,000-row grouping으로 실행했으므로 유효하지 않아 판정에서 제외했다. 이 설정을 고친 뒤 운영 default gzip을 가져와 JSON으로 해제하고 KR500-row, US100+1,000-row batches로 재구성해 production level7/windowBits12/market memLevel/64KiB/default strategy로 initial flush on/off를 interleave 30회 실행했다. 최초6회(조건별3회)를 제외해 n=12를 요약했다. 각 출력은 gunzip·JSON parse 후 원본 production object graph와 deep-equal이었다. 이 재구성은 SQL 원문이나 운영 서버 실행을 그대로 재현하지 않는다.

| 시장 | initial flush | 압축 wall p50 / p90 | process CPU p50 | gzip bytes |
|---|---|---:|---:|---:|
| KR | 있음 | 117.675 / 133.035ms | 110ms | 998,035 |
| KR | 없음 | 117.002 / 119.449ms | 109ms | 998,028 |
| US | 있음 | 256.872 / 277.454ms | 250ms | 2,314,343 |
| US | 없음 | 251.299 / 259.820ms | 250ms | 2,314,336 |

정확한 batch boundary matched comparison을 추가로 수행했다. KR20 pair는 flush on p50/p90 120.011/157.144ms, off 121.426/141.187ms였고 off가 빠른 쌍은8/20, pair delta median(+이면 off가 느림)은+0.809ms였다. US12 pair는 on 273.781/326.118ms, off268.056/306.644ms, off가 빠른 쌍은8/12, pair delta median−8.407ms였다. 모든 gzip bytes는 조건 내 안정적이었고 off에서7B 작았다. replay JSON parity는 전체 KR 샘플 및 US warm-up·첫 matched pair에서 확인했다. CPU delta의 median은 양쪽 시장에서 계측 정밀도 수준상 같았다.

flush 생략은 US에서는 빠른 방향이지만 KR에서는 p50 및 matched pair 우세가 없어 시장 공통 개선으로 재현되지 않았다. 수 ms의 불균일한 local stream replay 이득만으로 cache-only branch를 바꾸지 않고 배포하지 않았다. serverless/OCI CPU·DB 동시부하와 exact PostgreSQL batch bytes가 빠져 있으므로 다음 후보는 동일 운영 request window와 request-correlated stage timing으로 DB→Node, minify, gzip을 연결해 귀속할 수 있을 때 검토한다.

운영 계측 한계도 확인했다. `deploy/oci/nginx-stockman.conf`는 HTTP 성공 요청 중 `$request_time`이1초 이상일 때만 access log를 남긴다. log format에는 `$bytes_sent`가 없어 정상적인 빠른 gzip HIT의 전송 byte/time 표본이나 client transfer 상관 분석에 쓸 수 없다. 기존 운영 운영보고서의 journal 수집 이력은 tag 수정 이후에도 nginx access 결과0건, `stockman.service` journal은 timeout으로 기록되어 있어 이를 우회하려고 journal 진단을 다시 반복하지 않았다. 현재 사용 가능한 protected `exportTimingsOnly`는 process-local 최근 완료 generation의 requestId와 DB/gzip stage를 제공하지만 public request의 cache HIT과는 연결되지 않는다. 개선 후보를 계속 측정하려면 진단 로그를 무제한으로 늘리지 말고 기존 public request/correlation 체계가 있는지 먼저 확인해야 한다.

2026-12-01 후속 점검에서 protected `exportSummaryTransferProbe`는 지정한 ticker limit 한 batch의 aggregate/rows transfer를 비교하며 production API 전체의 multiple concurrent batch wave와 gzip response stream을 실행하지 않는 것을 route source에서 확인했다. public route는 cache bypass option을 외부 query로 노출하지 않는다. 따라서 이 diagnostic로 batch-size p50을 산출해 전체 API 개선률로 해석하지 않았고, 동일한 production DB에 synthetic full-size extra query를 추가하지도 않았다. full API cold generation의 server timing을 반복적으로 강제·상관시킬 현재 승인된 read-only endpoint는 확인되지 않았다. 다음 유효 측정은 실제 timer/background generation을 requestId 기준으로 관측하거나, 해당 timing이 제공되는 운영 경로를 사용해야 한다.

### 자연 cache refresh generation 및 JSON minifier 후보 재측정 — 2026-12-01

기존 authenticated `exportTimingsOnly`를 한 번씩 읽어 timer/background generation에서 이미 생긴 최근 compact-v2 표본을 확인했다. 추가 public refresh·DB query는 강제하지 않았다. UTC 시작시각별 실제 API generation은 다음과 같다.

| 시장 | 시작 UTC | total / batch wall | pool acquire 누계 / 최대 | minify / gzip write callback 누계 | first ticker | batch query 완료 시간(ms, 요청 시작 기준) |
|---|---|---:|---:|---:|---:|---|
| KR | 18:12:13 | 1,976 / 1,542ms | 127 / 32ms | 293 / 752ms | 1,058ms | 1,042, 1,225, 1,237, 1,322, 1,542 |
| KR | 18:22:03 | 1,435 / 618ms | 408 / 101ms | 48 / 828ms | 630ms | 483, 521, 592, 601, 617 |
| KR | 18:31:35 | 3,188 / 1,564ms | 757 / 257ms | 360 / 1,709ms | 1,470ms | 1,450, 1,464, 1,481, 1,498, 1,563 |
| US | 18:12:20 | 9,647 / 5,091ms | 548 / 187ms | 826 / 6,734ms | 2,241ms | 292, 2,678, 3,592, 4,623, 4,702, 5,087 |
| US | 18:22:08 | 2,101 / 923ms | 23 / 15ms | 634 / 983ms | 376ms | 86, 489, 780, 799, 814, 922 |
| US | 18:31:46 | 4,594 / 2,682ms | 681 / 295ms | 631 / 2,299ms | 290ms | 280, 1,862, 2,084, 2,182, 2,585, 2,679 |

각 generation은 한 batch wave이며 query completion samples는 입력 순서를 유지해 출력된 값이다. queryExecution, pool acquire, minify 및 gzip write callback 누계는 stream과 batch 실행의 중첩을 포함할 수 있으므로 더해서 total을 만들지 않는다. 특히 US total은2.10–9.65초로, 동일 시장의 세 timer 표본만으로 단일 병목을 정할 수 없다. 최신 compact-v2 응답 gzip bytes는 KR998,048B/US2,314,343B로 유지됐다. 출력값·ticker 데이터는 바꾸지 않았다.

이후 같은 generation의 `gzipBatchWriteSamples.inputCodeUnits`를 public gzip HIT에서 받은 identical SHA payload로 batch-partition한 뒤 `JSON.stringify(row)` output length와 비교했다. Current DB batch text input length는 KR4,818,345 code units, US10,313,237 code units였고 Node reconstruction output은 각각4,372,172/9,369,810 code units였다. batch별 차이는 KR446,173, US943,427 code units이며, DB 입력에서 상당한 formatting byte가 제거되고 있음을 나타낸다(입력 JS string과 재직렬화의 escape/number lexical 차이는 남아 있으므로 whitespace count 자체로 단정하지 않는다). Node 재직렬화 batch UTF-8 output bytes는 server `minifiedBytes`와 12개 중11개에서 정확히 같았고 KR 한 batch에서만3B 차이가 났다. 따라서 minifier 제거는 no-op scanner cost 제거가 아니라 실제 batch input을 크게 만들 수 있어, 기존 passthrough replay의 gzip bytes/시간 악화와 일치한다.

운영 API gzip을 해제해 records를 구성하고 전체 production batch 경계(KR500×4+336, US100+1,000×4+911)에 맞춰 minifier 후보를 재생했다. `scanner`는 현재 byte scanner이며 후보는 `JSON.stringify(JSON.parse('['+batch+']')).slice(1,-1)`이다. 입력을 압축 JSON 그대로 만든 경우와 JSON string 밖 comma/colon 뒤에 공백만 넣은 경우를 각각 Node v24.14.0에서 8회 interleave하고 첫2회 warm-up을 뺐다. 두 경로 결과는 batch별로 current scanner 출력과 byte-identical했다.

| 시장 / 입력 | 현재 scanner p50/p90 | parse+stringify p50/p90 | 가장 큰 batch의 heap 증가 p50 (scanner → 후보) |
|---|---:|---:|---:|
| KR compact | 148.82 / 173.62ms | 141.26 / 149.32ms | 7.47 → 11.31MiB |
| KR punctuation-spaced | 154.17 / 162.08ms | 146.31 / 164.38ms | 7.65 → 11.66MiB |
| US compact | 321.46 / 431.14ms | 479.63 / 507.61ms | 12.55 → 25.11MiB |
| US punctuation-spaced | 359.58 / 373.82ms | 482.46 / 529.79ms | 12.90 → 25.81MiB |

KR p50 절감은5–8ms 수준이고 batch 임시 heap은약3.8–4.0MiB 증가했다. US 후보는34–49% 느리고 최대 batch의 heap 증가량이 약12.6–12.9MiB 더 높았다. 이전 pretty-printed JSON 입력 결과에서는 KR 후보가 약20% 빨랐지만 PostgreSQL source JSON의 정확한 whitespace를 재현하지 못해 이번 compact/spaced 비교를 함께 사용했다. `JSON.parse/stringify`는 두 시장에 공통 적용할 수 없고 KR 미세 이득도 generation 전체와 API end-to-end 개선을 입증하지 못하므로 채택하지 않았다. 현재 byte scanner와 gzip/API bytes를 유지하며 코드 변경 및 배포는 없다.

다음 단계는 자연 refresh timing에서 3개뿐인 최근 sample을 주기별로 추가 관측해 큰 outlier가 반복되는지 보는 것이다. 단일 API timing ring이 process-local이고 10개만 유지하므로 한 번 읽어서 가져온 표본이 가장 오래된 historical 운영 로그를 대체하지는 않는다. 공개 API HITS는 저장된 gzip bytes만 전송하며 이 generation 후보를 실행하지 않는다.

### 다음 자연 refresh 주기 및 운영 HIT 확인 — 2026-12-01

2026-11-30 UTC 18:50:25 (KR)와18:50:31 (US)에 운영 timing ring에서 새 compact-v2 generation을 확인했다. 직전 주기18:40과 비교해 total/batch wall은 KR1,276/781ms→3,211/2,503ms로 증가하고, US3,155/1,806ms→1,919/1,305ms로 감소했다. 새 KR sample의 minify/write callback 누계는560/1,002ms, first ticker1,807ms, process CPU user/system1,227/331ms; US는156/996ms, first ticker198ms, CPU1,514/92ms였다. KR batch query completion은1,667–2,502ms, per-batch minify는23.1–312.75ms; US query completion은195–1,304ms, minify는2.28–80.59ms였다. 반대 방향 변화와 큰 stage variance 때문에 공통 속도 회귀/개선이나 minifier·DB·gzip 하나의 인과효과로 해석하지 않았다.

같은 시각 이후 public API client를 단일 HTTPS keep-alive 연결로 한 번씩 호출했다. KR은 HTTP200/HIT, application/gzip, Content-Encoding 없음, 998,048B gzip/4,392,521B raw, 2,336 tickers, invalid 필수필드/20봉 상한 위반0, SHA `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd`, client TTFB/전체377.63/767.58ms. US는 HTTP200/HIT,2,314,343B gzip/9,437,211B raw,5,011 tickers, invalid0, SHA `4b64eab3a3aa27369deea15e1ccd96caa8de0355687c537b1131adb2c805fc73`, TTFB47.46ms/전체529.58ms였다. 이 시장별 단일 client/network sample은 percentiles도, refresh generation과 matched server/client request도 아니다. Payload raw SHA·gzip bytes/schema/max20은 기존 baseline과 같으며 code/deploy는 변경하지 않았다.

### 세 번째 natural refresh 주기 확인 — 2026-12-01

UTC18:59 주기의 protected timing ring compact-v2 sample은 KR recorded start `2026-11-30T18:59:45.533Z`, total3,704ms/batch wall2,504ms/minify237ms/gzip write callback1,235ms/process CPU user1,225ms/first ticker2,375ms였다. US recorded start `2026-11-30T18:59:51.852Z`, total2,784ms/batch wall1,719ms/minify322ms/write callback1,222ms/CPU user1,243ms/first ticker558ms였다. 18:50 대비 양쪽 total 및 batch wall이 증가했으나 stage variance가 커 두 시장 공통 병목을 지목하지 않았다.

자연 refresh 뒤 무인증 public GET은 둘 다 HTTP200/HIT/application-gzip, `Content-Encoding` 없음, schema/gunzip/JSON parse/max20 검증 성공, violation0이었다. KR raw/gzip4,392,521/998,048B,2,336 tickers, SHA `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd`, client TTFB/total229.35/487.84ms. US9,437,211/2,314,343B,5,011 tickers, SHA `4b64eab3a3aa27369deea15e1ccd96caa8de0355687c537b1131adb2c805fc73`, TTFB/total79.93/3,654.68ms. 단일 US body 완료 outlier는 동일 request server timing과 맞지 않아 network/client 변동일 가능성을 배제하지 않는다. 이는 percentile이나 gzip CPU 영향이 아니다. gzip/raw SHA와 API data contract는 기존 기준과 같고 runtime code/deployment change는 없다.
### 2026-12-01 — 운영 HIT 기준선 재측정 및 fetchedAt 재표현 후보 기각

운영 `PUBLIC_BASE_URL`의 무인증 `/api/public/daily-export/{kr,us}`를 KR/US 교차 순서로 5회씩 호출했다. 전 요청이 HTTP200/HIT, `application/gzip`, `Content-Encoding` 없음이었고 gzip 전체 해제/JSON 파싱, 최상위 배열과 `ticker`·`marketCap`·`daily`, tuple 8개 필드 및 최대20봉을 통과했다. 시장별 모든 응답의 raw SHA와 gzip/raw bytes가 일정했다.

첫 연결 표본을 제외한 4회 p50:

| 시장 | TTFB p50 | 완료 p50 | ticker | gzip bytes | raw bytes | raw SHA-256 |
|---|---:|---:|---:|---:|---:|---|
| KR | 58.7ms | 180.0ms | 2,336 | 998,048 | 4,392,521 | `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd` |
| US | 51.9ms | 316.3ms | 5,011 | 2,314,343 | 9,437,211 | `4b64eab3a3aa27369deea15e1ccd96caa8de0355687c537b1131adb2c805fc73` |

해당 시점의 protected timing ring은 KR 19:07:54 UTC compact-v2 total1,924ms/batch wall1,447ms/minify197ms/gzip input-write callback390ms, US 19:07:56 UTC total3,209ms/batch wall2,304ms/minify339ms/callback2,208ms를 기록했다. callback 누계는 스트림 중첩 구간이어서 total에 더하지 않는다. process-local ring은 요청/주기별 분산이 크고 작은 표본이므로 두 시장 공통 개선 대상으로 특정할 수 없다.

압축 해제 운영 payload에서 각 tuple의 `fetchedAt`을 제거하고 daily metadata로 기준값과 변경 index를 옮기는 재표현을 생성했다. 이후 원래 tuple을 복원하고 최상위 전체 JSON의 deep equality를 검사했다. KR 2,336 ticker/46,720 candles 중 2,048 ticker에서 fetchedAt 전환 1회, US 5,011/98,500 중 4,566 ticker에서 전환 1회였다. 재압축은 gzip level7/windowBits12 및 시장별 memLevel을 적용했다.

| 시장 | 기준 gzip 재생 | 재표현 gzip | 절감 |
|---|---:|---:|---:|
| KR | 998,041B | 998,028B | 13B (0.001%) |
| US | 2,314,336B | 2,314,336B | 0B (0.000%) |

완전 복원은 확인됐지만 gzip 절감이 무시할 수준이다. 기존 8-field tuple 계약을 바꿔도 사용자 전송 크기가 개선되지 않으므로 후보를 기각했다. API 계약·gzip 수준·DB 동작 변경, build/test, commit/push/deploy는 없다. 이 후보는 반복 조사하지 않고 다음에는 API 계약을 유지하며 실제 HIT latency 또는 timing ring에서 반복적으로 큰 stage를 보이는 구간에만 좁혀 성능 실험한다.

추가로 기존 request correlation/ingress 계측 경로를 조사했다. `/api/public/daily-export/{kr,us}` route는 `withRequestTrace`를 사용하지 않아 공개 응답의 `x-request-id`/`Server-Timing`이 없다. 보호된 diagnostics의 `nginx-access` 로그 포맷은 request ID를 담지 않으며, Nginx 설정상 4xx/5xx 또는 성공 응답 중 request time 1초 이상만 남긴다. 5회 교차 HIT의 모든 완료시간은 1초 미만이었고 그 직후 60분 조회에서도 export access log가 0건이었다. 따라서 현재 보유한 서버 timing ring(응답 생성만 측정)과 클라이언트 GET 시간을 동일 HIT에 붙여 비교할 수 없다. 공개 응답 형식을 확장하거나 로그 정책을 바꾸지는 않았다. 현재 evidence로 가능한 조정은 없으며, 다음 후보 검토에는 existing observability가 실제 HIT의 upstream processing time을 기록하는지부터 포함한다.

HTTP transport도 운영에서 확인했다. PowerShell `HttpClient`는 HTTP/2를 요청했지만 서버가 HTTP/1.1로 협상했으며, KR/US 3회 교차 HIT 모두 `Transfer-Encoding: chunked`, `Content-Length` 없음, gzip bytes 동일을 보였다. cached HIT 경로는 immutable `Uint8Array`를 단일 `ReadableStream` chunk로 enqueue하므로, 정확한 `Content-Length` 헤더를 추가해도 현재 응답에서 제거 가능한 chunk framing은 작다. 동일 production ingress에서 길이 헤더 on/off 비교를 할 수 없는 상태이고 기대 이득은 바이트 프레이밍에 한정되어 종단간 속도 개선을 입증하지 못했다. 이 헤더 후보도 배포하지 않는다.

### 운영 gzip 다운로드 후 소비자 해제/JSON 파싱 비용 — 2026-12-01

같은 운영 gzip HIT payload를 시장별 한 번 받아 Node.js v24.14.0에서 `gunzipSync`와 Web Streams `DecompressionStream('gzip')`으로 각각 16회 interleave했다. 각 경로 첫4회 warm-up을 제외한 12회에서 해제된 JSON을 파싱하고 ticker·marketCap·daily·최대20봉 계약을 확인했다. 두 경로/시장 모두 raw SHA가 운영 응답과 정확히 일치했다. Web Streams 입력은 이미 받은 Buffer를 복사하지 않고 전달했다. p50/p90은 짝수 표본 median 및 nearest-rank p90이다.

| 시장 | gzip/raw | 해제 SHA-256 | 처리 방식 | inflate p50/p90 | JSON parse p50/p90 | 해제+parse p50/p90 |
|---|---:|---|---|---:|---:|---:|
| KR | 998,048 / 4,392,521B | `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd` | `gunzipSync` | 21.56 / 35.22ms | 25.37 / 36.79ms | 50.97 / 72.83ms |
| KR | 998,048 / 4,392,521B | 동일 | `DecompressionStream` | 42.60 / 51.21ms | 23.01 / 34.74ms | 68.17 / 90.08ms |
| US | 2,314,343 / 9,437,211B | `4b64eab3a3aa27369deea15e1ccd96caa8de0355687c537b1131adb2c805fc73` | `gunzipSync` | 50.09 / 59.75ms | 93.22 / 108.69ms | 143.56 / 170.25ms |
| US | 2,314,343 / 9,437,211B | 동일 | `DecompressionStream` | 93.84 / 122.49ms | 90.54 / 127.90ms | 207.95 / 240.50ms |

Node에서 동기 zlib이 web stream 경로보다 이 표본에서 빨랐지만, 외부 LLM의 browser/runtime 및 입력 API를 제어하지 않으므로 이를 API server 속도 향상으로 간주하거나 응답 계약을 바꾸지 않는다. `JSON.parse`는 두 경로 모두 필요했고 stream 해제는 이 Node sample에서 추가 pipeline 비용이 컸다. 다운로드 시간·해제/parse는 서로 다른 처리 단계이므로 각 수치를 더한 end-to-end 결과로 주장하지 않는다. consumer benchmark는 이식성 없는 관측으로만 기록하며, API runtime code/build/test/deploy는 변경하지 않았다.

### zlib `memLevel` 7/8/9 재생 — 2026-12-01

공식 [Node.js v22 zlib 문서](https://nodejs.org/download/release/v22.18.0/docs/api/zlib.html#memory-usage-tuning)는 `memLevel`을 compression-only 옵션으로 설명하고 더 큰 memory option이 write당 처리량을 높여 호출 수를 줄일 수 있는 반면 메모리 비용이 있다고 명시한다. 현재 설정은 KR8/US9다. 운영 compact-v2 gzip을 받아 정확한 UTF-8 원문을 top-level item 단위로 lexical 분리한 뒤 생산 배치(KR500×4+336, US100+1,000×4+911) 경계로 재구성했다. Node v24.14.0에서 level7/windowBits12/64KiB/default strategy/opening flush와 쓰기 callback 대기는 고정하고 memLevel7/8/9를 16회 순환 실행해 처음4회 warm-up을 제외한 12회씩 측정했다. 각 출력 gzip의 gunzip bytes가 운영 raw와 매번 완전히 같았다.

| 시장 | memLevel | 압축 wall p50/p90 | gzip bytes p50 | 현행 설정 대비 |
|---|---:|---:|---:|---|
| KR | 7 | 124.54/137.57ms | 1,001,577 | 기준8보다 느리고 +3,529B |
| KR | 8 (현재) | 122.96/137.02ms | 998,048 | — |
| KR | 9 | 122.08/129.70ms | 996,168 | p50 −0.7%, −1,880B |
| US | 7 | 265.33/288.19ms | 2,328,421 | 기준9보다 느리고 +14,078B |
| US | 8 | 255.27/260.90ms | 2,319,202 | 기준9 대비 p50 +0.4%, +4,859B |
| US | 9 (현재) | 254.34/288.76ms | 2,314,343 | — |

추가한 KR paired 재측정 12회에서 memLevel9는 4회만 더 빨랐고 memLevel8 대비 paired median 절감은 −0.96ms(즉 후보가 약간 느림)였다. 따라서 첫 독립 표본의 KR p50 이득은 재현되지 않았다. 3단계 재생에서도 p50 차이는 0.4–0.7%로 작고 US p90은 현재9가 8보다 27.86ms 느렸다. memLevel8→9는 zlib 상태 메모리를 대략128KiB/stream 증가시키며 gzip 절감 1.9–4.9KB는 기존 운영 처리량에서 약1ms 미만 전송 절감에 그친다. 속도 우위가 반복되지 않고 tail/메모리 tradeoff가 있어 market 설정을 바꾸지 않는다.

같은 시점 protected timing ring의 compact-v2 natural generation은 KR total1,909–2,592ms/batch wall1,517–1,786ms, US2,302–4,054ms/batch wall1,716–3,033ms였다. Batch wall이 total의 약69–79%였고 zlib tuning으로 이 큰 가변 query phase는 개선되지 않는다. query wall은 중첩 batch의 벽시계이고 query duration/acquire/callback 합계는 서로 중첩될 수 있으므로 합산하지 않는다. 현재 활성화할 gzip candidate는 없으며 runtime 코드/빌드/테스트/배포는 변경하지 않았다. 다음 개선 후보는 반복된 query phase의 production `EXPLAIN`/buffer와 연결되는 batch SQL 경로다. 기존 jsonb+join 대체안, batch count/concurrency 및 first-batch tuning이 이미 기각되어 있으므로 동일 실험은 되풀이하지 않고 새로 관측되는 SQL 변형이나 자료 접근경로 이득만 검증한다.

### 내부 DB 결과용 packed tuple 후보 재생 — 2026-12-01

운영 default compact-v2 gzip HIT의 정확한 본문을 받아 각 ticker를 내부 전용 11칸 tuple로 바꾸고 다시 공개 object schema로 복원했다. `ticker`, `marketCap`, `daily`, 모든 candle 및 metadata에 대한 전체 deep equality를 KR 2,336건과 US 5,011건에서 확인했다. 이 후보는 SQL `row_to_json(payload)` 대신 선택 컬럼 tuple을 반환해 PostgreSQL→Node 결과 문자열의 반복 key/JSON 구두점을 줄인다는 가정이다. 공개 JSON 계약은 tuple로 바꾸지 않는 전제로 측정했다.

| 시장 | 현재 raw JSON | 내부 packed tuple | 내부 결과 절감 | packed tuple 내부 gzip replay | 현재 object gzip replay | 확장+재직렬화 p50 |
|---|---:|---:|---:|---:|---:|---:|
| KR | 4,392,521B | 3,981,388B | 411,133B (9.36%) | 988,345B | 998,028B | 28.43ms |
| US | 9,437,211B | 8,555,275B | 881,936B (9.34%) | 2,280,648B | 2,319,195B | 93.88ms |

두 gzip 수치는 서로 다른 representation을 압축한 것이므로 공개 API 응답 크기 개선 비교로 해석할 수 없다. packed gzip은 internal tuple artifact 크기일 뿐이고, API는 기존 object schema로 재구성한다. 해당 replay는 PostgreSQL 실행, DB 네트워크 전송, 실제 query callback 또는 production end-to-end latency를 측정하지 않았다. 내부 결과 문자열이 작아져도 Node의 tuple parse/object reconstruction/stringify가 추가되며, 현재 운영 timing에는 DB serialization/transfer만 분리된 metric이 없다. 따라서 추정 절감만으로 속도 개선이라고 판정할 수 없어 코드 변경 및 배포를 하지 않는다. 다음에는 후보 재실험 전에 DB 결과 전송 stage를 기존 운영 계측으로 직접 식별할 수 있는지 확인하며, packed tuple은 같은 운영 조건에서 total latency의 반복 감소를 비교할 관측 경로가 있을 때만 다시 검토한다.

### compact-v2 packed DB tuple 후보 구현 — 2026-12-01 (운영 배포 전)

운영 HIT/source payload를 이용한 tuple replay는 내부 DB 결과 JSON을 KR411,133B(9.36%), US881,936B(9.34%) 줄였고, parse+public-object 재구성/serialization p50 합산은 KR 약46ms, US 약169ms였다. 동일 production getter의 최근 natural refresh에서는 KR1,508ms / US3,405ms의 batch query wall, US 1,000-key batch당 약1.9–2.1MB와 2.48–3.20초 completion이 관측됐다. 기존 generation timing의 JSON minify 누계는 KR331ms/US397ms였다. 이 수치는 병렬 작업과 network/DB 상태가 섞인 before sample이며 인과 비교나 예상 개선률로 간주하지 않는다.

이 근거로 후보를 compact-v2 내부 표현에 한해 구현했다. SQL이 11칸 packed JSON array를 반환하고 Node가 기존 public `ticker`·`marketCap`·`daily` object order/schema로 복구해 한 batch 문자열로 만든다. 이 경로는 이미 compact JSON이므로 기존 whitespace minifier를 건너뛴다. public default format, gzip MIME/encoding, max20, candle tuple 값/순서, 보통주 필터 및 cache behavior는 그대로 유지한다. 명시적 legacy `compact`/`full` SQL은 계속 object JSON을 반환한다. compact-v2의 prepared statement 이름만 v5로 분리했고 protected timing/log에 reconstruction duration을 추가했다.

사전 검증 중 gzip stream에서 지역 범위에 없는 `format`을 참조한 오류가 집중 테스트에서 발견돼 `metrics.format`으로 고쳤다. 이어 mock fixture 두 건을 legacy object rows에서 실제 packed tuple rows로 수정했다. 최종 집중 실행 `npx vitest run lib/public-daily-export-json.test.ts lib/public-daily-export-timing.test.ts app/api/public/daily-export/kr/route.test.ts`는 3 files / 39 tests 통과했다. 이 항목 작성 시 full `npm run deploy:verify`, commit/push, production deployment, 운영 API 재측정은 아직 완료되지 않았으므로 후보 효과는 미검증이다. 전체 검증/배포 후 compact-v2 raw parsed object graph, ticker count, maximum20 candles, gzip decode, before/after generation `totalElapsedMs`, batch wall, DB result code units, reconstruction/minify timing과 gzip bytes를 대조한다. 순수 속도 이득이 없거나 payload parity fails면 rollback하고 rollback도 full verify/deploy한다.

### 2026-12-01 — packed tuple production candidate implementation
- 목적/범위: compact-v2만 내부 JSON 11-field tuple을 사용하게 해 DB→Node 결과 bytes와 minification CPU를 줄일 후보를 구현했다. public schema는 객체로 복원하며 `compact`/`full` 경로는 기존 object SQL을 유지한다.
- 변경: `lib/public-daily-export-json.ts`·unit test에 tuple expansion/parity 검사 추가, `lib/public-daily-export.ts`에서 compact-v2 SQL, v5 prepared name, JSON reconstruction timing/compact output path 적용, route/timing tests 갱신.
- 사전 검증: 세 집중 test files의 39 tests 통과. 초기 집중 run에서 찾은 scope error와 test fixture mismatch를 고쳐 재실행 green. 전체 build/test/runtime verify, deploy, commit/push는 후속이다.
- 운영 측정: 배포 전 fresh sample 2026-11-30 20:03:50Z KR / 20:03:52Z US. KR total2,090ms/batch wall1,508ms/acquire284ms/minify331ms; US total4,274ms/batch wall3,405ms/acquire582ms/minify397ms. US five large batch outputs were1.94–2.11M code units with completion2,480–3,196ms; first100 rows 187KB/880ms. All stage metrics may overlap; they are baseline, not additive.
- 배포 판정: 아직 운영 적용 전이며 속도 개선 결과는 다음 production cycle에서 확인한다. parity 또는 반복적 total-generation speedup을 입증하지 못하면 rollback한다.

### packed tuple 후보 운영 배포 후 롤백 판정 — 2026-12-01

커밋 `3a624248` OCI workflow [46505566782](https://github.com/pjtss/StockMan/actions/runs/46505566782)의 원격 Verify deployment, standalone package, release upload, activation이 모두 성공했다. `/api/health`는 HTTP200. 운영 default compact-v2와 explicit `format=full`을 모두 gunzip/JSON parse하고 전 ticker를 대조했다. KR2,336 / US5,011 ticker에서 ticker, marketCap, daily metadata와 candle tuple↔object 값·순서가 일치했으며 최대20봉/HTTP200/HIT/application-gzip/Content-Encoding 없음 검증이 통과했다. candidate gzip은 KR998,035B/raw4,392,524B/SHA `fd13b412fd75768fac60a8ac8404e2564211b782386581ada46a284b34f595e9`, US2,314,333B/raw9,437,211B/SHA `4b64eab3a3aa27369deea15e1ccd96caa8de0355687c537b1131adb2c805fc73`였다. predeploy SHA와 비교할 때 KR raw 직렬화가 3B 달라졌지만 전체 값 parity는 full format으로 확인됐고, US raw SHA는 완전히 같았다. public gzip body 절감은 KR13B, US10B에 그쳐 사용자 전송속도 이득은 미미했다.

activation 직후 generation timing과 비교 가능한 predeploy 표본은 다음과 같다. 시간/누계 metric은 병렬 batch·압축 진행이 겹치므로 더해 total을 만들지 않는다.

| 시장 / sample | total | batch wall | pool acquire | query execution 누계 | JSON 재구성 | JSON minify | gzip write callback |
|---|---:|---:|---:|---:|---:|---:|---:|
| KR before 20:03:50Z | 2,090ms | 1,508ms | 284ms | 5,805ms | 해당 없음 | 331ms | 461ms |
| KR after 20:30:51Z | 2,878ms | 1,572ms | 12ms | 5,331ms | 680ms | 0ms | 1,382ms |
| US before 20:03:52Z | 4,274ms | 3,405ms | 582ms | 13,302ms | 해당 없음 | 397ms | 929ms |
| US after 20:31:01Z | 7,177ms | 5,386ms | 788ms | 15,799ms | 3,882ms | 0ms | 5,140ms |

Postdeploy sample은 market별 1건이고 서버 부하/DB pool 상태가 matched되지 않아 total 차이만으로 인과를 단정하지 않는다. 그러나 candidate의 직접 JSON reconstruction stage가 KR에서 기존 minify보다349ms, US에서3,485ms 더 오래 걸렸고, 13/10B public gzip 절감으로는 이 비용을 상쇄할 수 없다. 따라서 packed tuple의 운영 속도 이득은 입증되지 않았고 오히려 관측된 변환 비용이 커 runtime code를 baseline object JSON + byte minifier로 되돌린다. packed tuple runtime code는 baseline object JSON/minifier path로 되돌렸다. rollback의 `npm run deploy:verify`는 security/docs/API/cron checks, production build, 전체 테스트(292 files passed, 1 skipped; 1,734 tests passed, 3 skipped), typecheck, standalone HTTP/Chrome smoke를 모두 통과했다. 이전 packed-tuple rollback은 commit `53a92d68`, OCI workflow [46509553697](https://github.com/pjtss/StockMan/actions/runs/46509553697)로 배포 완료했고, baseline 운영 API parity는 이 보고서의 rollback 확인 항목에 기록했다. 재현 위험은 activation 시점 단일 표본과 process-wide noise이며, 같은 tuple 확장 구현은 다시 시도하지 않는다. 향후 내부 transfer optimization은 LLM/public payload가 아닌 DB protocol/path에서 Node per-ticker object reconstruction 없이 줄이는 방법만 탐색한다.

### Single-pass packed tuple candidate — deployment and rollback, 2026-12-01

Candidate commit `bf6040e1` OCI deployment workflow [46517692095](https://github.com/pjtss/StockMan/actions/runs/46517692095) completed successfully. `/api/health` returned HTTP200. Twelve public default-format GETs per market all returned HTTP200/HIT, `application/gzip`, no `Content-Encoding`, valid gzip JSON, ticker/marketCap/daily fields, and at most20 candles. KR2,336 rows produced raw4,392,521B and SHA `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd`, identical to baseline; gzip was998,048B. US5,011 rows produced raw9,437,211B and SHA `4b64eab3a3aa27369deea15e1ccd96caa8de0355687c537b1131adb2c805fc73`, identical to baseline; gzip was2,314,347B, 4B above the prior sample. Client body duration varied substantially under the same run (after excluding the first two calls, p50/p90 KR570.2/683ms, US438.2/469.2ms); these HIT measurements are not matched server-generation comparisons.

The newest private exportTimingsOnly compact-v2 sample on each worker was captured at 21:38Z. Stage metrics overlap and are not additive:

| Market | total | batch wall | DB result code units | tuple expansion | minify | gzip bytes |
|---|---:|---:|---:|---:|---:|---:|
| KR candidate | 3,884ms | 3,195ms | 4,355,817 | 1,395ms | 0ms | 998,048 |
| US candidate | 5,079ms | 3,987ms | 9,321,059 | 1,418ms | 0ms | 2,314,347 |
| KR baseline rollback sample | 1,695ms | 996ms | — | 0ms | 423ms | 998,048 |
| US baseline rollback sample | 3,006ms | 2,061ms | — | 0ms | 346ms | 2,314,343 |

Each candidate generation is one sample, so this does not isolate causality. Still, the scanner alone consumed about1.4s per market, versus346–423ms for the old minifier, while the public gzip body did not shrink. The candidate failed the speed-first criterion. Rollback commit `306d1bbd` OCI workflow [46521308711](https://github.com/pjtss/StockMan/actions/runs/46521308711) succeeded after the full verification gate (292 test files passed/1 skipped; 1,734 tests passed/3 skipped; build, typecheck, documentation/security/cron audits, standalone runtime smoke passed). Operating `/api/health` returned HTTP200. Post-rollback public GETs returned HTTP200/HIT/application-gzip/no Content-Encoding with valid schema and max20. KR raw4,392,521B/SHA `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd`/gzip998,048B; US raw9,437,211B/SHA `4b64eab3a3aa27369deea15e1ccd96caa8de0355687c537b1131adb2c805fc73`/gzip2,314,343B. Both raw hashes match baseline, and the tuple-expansion timing field is absent from the active runtime. Newest post-rollback generation samples were KR total1,921ms/batch wall895ms/minify501ms and US total5,000ms/wall2,514ms/minify771ms. Each is one sample under unmatched process/database conditions and is not evidence of a speedup; the US value remains noisy/slower than the prior 3,006ms sample. Keep the baseline implementation and do not retry this scanner.
### gzip deflate strategy 후보 재생 — 기각 — 2026-12-01

Node.js 공식 zlib 문서는 `Z_DEFAULT_STRATEGY`, `Z_FILTERED`, `Z_RLE`, `Z_FIXED`, `Z_HUFFMAN_ONLY`를 지원되는 deflate compression strategy로 열거한다([Node.js v24 zlib constants](https://nodejs.org/download/release/v24.14.0/docs/api/zlib.html#constants)). 현재 level7/windowBits12/market memLevel/chunkSize64KiB/`Z_DEFAULT_STRATEGY`를 고정하고 strategy만 운영 gzip raw replay에서 교차 비교했다. gzip level·HTTP/API·DB route는 변경하지 않았다.

운영 KR2,336 ticker/4,392,521B/SHA `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd`와 US5,011 ticker/9,437,211B/SHA `4b64eab3a3aa27369deea15e1ccd96caa8de0355687c537b1131adb2c805fc73`를 공개 API에서 읽었다. JSON을 parse/re-serialize하지 않고 byte scanner로 array item을 분리해 실제 production batch grouping(KR500×4+336, US100+1,000×4+911)으로 다시 압축했다. `level=7`, `windowBits=12`, KR/US `memLevel=8/9`, `chunkSize=64KiB`, opening `[` 뒤 flush, 순차 batch write/callback을 유지했다. 각 strategy 12회 interleaved 실행, 첫2회 제외 n=10. 매 출력 gzip을 해제해 운영 raw bytes와 byte-for-byte 동일함을 확인했다.

| 시장 / strategy | compression p50 | gzip bytes | default 대비 |
|---|---:|---:|---|
| KR default | 104.39ms | 998,048B | 기준 |
| KR filtered | 110.35ms | 974,723B | 5.96ms 느림, 23,325B 감소 |
| KR RLE | 67.79ms | 2,423,970B | 36.60ms 빠름, 약1.43MB 증가 |
| KR fixed | 102.96ms | 1,466,737B | 1.43ms 빠름, 468,689B 증가 |
| KR Huffman-only | 66.45ms | 2,424,255B | 37.94ms 빠름, 약1.43MB 증가 |
| US default | 224.01ms | 2,314,343B | 기준 |
| US filtered | 232.56ms | 2,326,648B | 8.55ms 느림, 12,305B 증가 |
| US RLE | 149.15ms | 5,345,341B | 74.86ms 빠름, 3,030,998B 증가 |
| US fixed | 247.75ms | 3,408,611B | 23.74ms 느림, 1,094,268B 증가 |
| US Huffman-only | 129.64ms | 5,342,506B | 94.37ms 빠름, 3,028,163B 증가 |

`Z_FILTERED`는 KR만 압축 크기를 약2.3% 줄였고 계산시간은 늘렸으며, US에는 속도·크기 모두 불리했다. RLE/Huffman-only는 빠른 대신 payload가 약1.43MB/3.03MB 늘어 운영 전달에 불리하다. Fixed는 크기와 시간이 두 시장에서 일관되게 열세였다. 따라서 market-neutral strategy 변경도 KR-only strategy 분기도 사용자 API의 반복 가능한 속도 개선을 입증하지 못해 기각했다. `Z_DEFAULT_STRATEGY` 유지. 입력 raw는 현재 운영 payload와 일치하지만 replay는 운영 Node worker, DB refresh, network를 측정하지 않았으므로 production latency 향상으로 주장하지 않는다. Runtime code/test/deploy 변경은 없다.
### gzip delimiter write 통합 후보 재생 — 기각 — 2026-12-01

현재 stream은 opening bracket과 batch 간 separator comma를 각각 별도 zlib write로 보낸다. batch 경계별 callback 대기 수를 줄이기 위해 comma byte와 다음 minified batch를 하나의 Buffer로 합쳐 write하는 후보를 production payload replay로 비교했다. 현재 설정(level7, windowBits12, KR/US memLevel8/9, chunkSize64KiB, default strategy), opening bracket 후 flush, 실제 production batch grouping(KR500×4+336, US100+1,000×4+911)은 고정했다. source row는 JSON parse/re-serialize하지 않고 gzip 원문을 byte scanner로 정확히 나눴다.

각 조건을 24회 번갈아 실행하고 첫4회를 제외해 n=20을 비교했다. 모든 결과 gzip을 해제해 source raw bytes와 SHA parity를 검사했다.

| 시장 | separator 방식 | compression p50 | p90 | gzip bytes |
|---|---|---:|---:|---:|
| KR | comma와 batch 별도 write | 106.15ms | 111.60ms | 998,048B |
| KR | comma+batch 1회 write | 104.73ms | 116.80ms | 998,048B |
| US | comma와 batch 별도 write | 226.11ms | 250.21ms | 2,314,343B |
| US | comma+batch 1회 write | 230.32ms | 243.53ms | 2,314,343B |

양 시장 모두 median 향상이 반복되지 않았다. KR 후보 p50 −1.42ms 대신 p90 +5.20ms, US 후보 p50 +4.21ms/p90 −6.68ms였다. output size와 데이터는 동일하지만 사용자 완료시간 개선 근거가 없어 runtime 변경 및 배포는 하지 않는다. Production raw와 stream/write 경계는 반영했으나 이 replay는 운영 DB, Node worker CPU scheduling 및 network를 포함하지 않는다. 다음 후보는 새로운 timing evidence가 있을 때만 선정한다.

### 보호된 최신 MISS 세대 stage 재확인 — 2026-12-01

운영의 인증된 read-only `exportTimingsOnly=true` endpoint를 22:17 UTC에 KR/US 각 두 차례 조회했다. 진단 GET은 DB/cache mutation이나 신규 export를 트리거하지 않는다. 두 조회 모두 기존 22:09 UTC generation만 반환했으며, 확인 시점까지 다음 자연 refresh generation은 기록되지 않았다.

| 시장 | generation UTC | total | batch wall | query execution 누계 | pool acquire 누계 | minify | gzip write callback | first ticker | process CPU user/system | gzip bytes |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| KR | 22:09:11–12 | 1,525ms | 942ms | 3,776ms | 227ms | 421ms | 864ms | 566ms | 988/173ms | 998,048 |
| US | 22:09:19–22 | 2,715ms | 2,088ms | 8,063ms | 91ms | 597ms | 1,540ms | 184ms | 1,861/257ms | 2,314,343 |

두 generation 모두 universe cache HIT이며 batch는 KR5개/US6개다. query execution, pool acquisition, minify, gzip write callback은 병렬 batch와 stream에서 중첩되므로 total에 더하지 않는다. 이 단일 세대씩의 최신 sample만으로 CPU·pool·SQL 중 어느 하나를 공통 병목이라고 단정할 수 없고 직전 sample과도 동일 조건 A/B가 아니다. API/DB 설정을 변경하거나 배포하지 않았다. 같은 시점 최신 30분 진단 범위에서 신규 generation이 관측되지 않았으므로 자연 refresh 이후의 반복 비교가 다음 판단 자료다.

운영 전송 프로토콜 후보로 `curl.exe --http2`를 로컬에서 확인하려 했으나 설치된 curl build는 HTTP/2 option을 지원하지 않아 협상 결과를 제공하지 못했다. 이는 서버의 HTTP/2 지원 여부에 대한 증거가 아니며 protocol/config 변경 근거로 쓰지 않는다. 기존 matched HTTP/1.1 HIT 결과는 앞서 기록한 측정 그대로 유지한다.


### 다음 자연 MISS 세대 확인 — 연결 대기 outlier 재관측 — 2026-12-01

22:20 UTC protected read-only timing 조회에서 22:18 UTC generation이 새로 기록된 것을 확인했다. 응답 계약·gzip bytes는 유지됐다. KR은 total3,716ms/batch wall2,703ms/pool acquire 누계6,217ms·최대1,531ms/waiting peak4, query execution 누계6,482ms, minify199ms, gzip callback605ms, first ticker2,164ms, process CPU1,310/365ms, gzip998,048B였다. US는 total5,195ms/batch wall2,285ms/acquire22ms·최대12ms/waiting peak5, query execution10,447ms, minify608ms, gzip callback2,393ms, first ticker1,307ms, CPU3,620/307ms, gzip2,318,166B였다. KR batch query completion은1,415–2,703ms, US398–2,284ms였다.

KR에서만 높은 connection acquisition이 한 번 더 관측됐으나, 앞 generation의 KR acquisition227ms와 US91ms에서 동일하지 않았고 US의 현재 waiting peak5도 acquire22ms였다. post-generation exportActivityOnly는 양 시장 모두 visible session3/active0/exporter query0였으며 과거 acquisition을 소급 설명하지 않는다. pool은 공유 기본 설정이고 프로세스 외부 DB 사용량은 이 시점 snapshot에 나타나지 않을 수 있다. 예전 min:5 connection-retention candidate는 운영 배포 후 KR11,996ms total/8,385ms batch wall 같은 큰 변동을 보여 rollback된 기록이 있어 재시도하지 않는다. 현재 표본은 pool 설정 조정의 반복 개선 근거가 되지 않는다. 설정/API/DB/code 변경과 배포는 없다. 다음 natural cycle에서 KR/US acquire max/sum, pool waiting, batch wall 및 total을 계속 비교한다.


### 원격 DB pool min:1 후보 — 배포 전 반복 패턴 확인 — 2026-12-01

2026-11-30 22:18Z와 22:28Z natural generation에서 KR이 먼저 실행될 때 pool acquire 누계는6,217ms(max1,531ms), 이후2,182ms(max438ms)였다. 대응 US generation은 각각22ms(max12ms),192ms(max182ms)였다. KR의 pool waiting peak는각각4와0, US는5와5였으므로 단순 queue 포화만으로 설명되지 않는다. 최근 두 cycle에서 첫 KR batch completion은약1.4s/1.2s였고 total은3.7s/3.4s였다. 한정된 n=2 관측이며 기존 timing도 외부 요청·DB 부하를 제어하지 않았다.

공식 [node-postgres Pool API](https://node-postgres.com/apis/pool)는 기본 idleTimeoutMillis가10초이며, min은 idle timeout으로 종료하지 않을 최소 기존 client 수라고 설명한다. min은 그 수까지 연결을 미리 열지 않는다. 이에 OCI 원격 DB Pool에만 min:1을 설정해 이미 생성된 연결 하나가 9분 export warm 주기 사이에 닫히지 않게 하는 후보를 구현했다. localhost 개발 DB에는 기존 설정을 그대로 둔다. 이전 min:5 후보는 운영에서 일관된 이득을 보이지 않아 rollback됐으므로 다시 사용하지 않는다. min:1은 공유 애플리케이션 pool의 원격 DB session 하나를 더 오래 유지하는 부작용이 있어 운영 DB connection usage를 함께 확인한다.

예상 이득은 첫 KR generation의 새 TLS/PostgreSQL connection setup 비용 감소다. 이는 아직 인과가 증명되지 않았으므로 후보 상태다. 다음은 전체 deploy verification 이후 운영 배포하며, 배포 이후 적어도 세 자연 timer cycle에서 KR/US acquire max/sum, waiting peak, total/batch wall, post-cycle DB session count, gzip bytes/raw SHA/schema/max20을 확인한다. KR acquire 또는 total이 반복 개선되지 않거나 US/기타 DB 요청이 악화되거나 session 수가 부담이면 min:0으로 즉시 rollback하고 재검증·재배포한다. 배포 전 API 응답·DB schema·query concurrency·gzip 설정은 변경하지 않았다.


### 원격 DB pool min:1 후보 운영 측정 및 원복 — 2026-12-01

후보 commit 794e37c9 OCI workflow [46528717334](https://github.com/pjtss/StockMan/actions/runs/46528717334)은 Verify·Package·Upload·Activate가 모두 성공했다. 배포 직후 health는 HTTP200, KR/US public gzip GET은 HTTP200/HIT, gzip 해제/JSON 구조/ticker·marketCap·daily/최대20봉/8-field tuple 검증 오류0이었다. 이 시점 KR raw4,392,521B/SHA 4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd, gzip998,048B. US raw9,437,203B/SHA 39f0000a8054c903161248249d1e43dbbe68140a621083d26f0a9523da2be7c1, gzip2,314,780B. US는 latest candle/fetchedAt 갱신으로 기존 raw hash와 달랐으나 schema 및 20-bar bound는 정상이다.

배포 후 natural timer cycle 세 건을 보호된 timing ring에서 확인했다. 비교용 최근 baseline natural generation은 22:09–22:28 UTC의 KR total1,525/3,716/3,383ms, acquire227/6,217/2,182ms; US total2,715/5,195/2,080ms, acquire91/22/192ms였다. 값은 server load와 universe cache state가 matched되지 않은 관측 기준이다.

| 후보 natural cycle | market | total | universe | batch wall | pool acquire 누계 / 최대 | waiting peak | query 누계 | gzip bytes |
|---|---|---:|---|---:|---:|---:|---:|---:|
| 22:52Z | KR | 4,695ms | HIT | 3,932ms | 3,118 / 625ms | 0 | 14,734ms | 998,048 |
| 22:52Z | US | 2,295ms | HIT | 1,508ms | 10 / 4ms | 5 | 6,370ms | 2,314,780 |
| 23:01Z | KR | 2,206ms | MISS | 1,593ms | 2,709 / 700ms | 4 | 3,343ms | 998,048 |
| 23:01Z | US | 2,178ms | MISS | 1,258ms | 203 / 68ms | 5 | 5,588ms | 2,314,780 |
| 23:11Z | KR | 2,863ms | HIT | 2,318ms | 2,910 / 586ms | 0 | 해당 없음 | 998,048 |
| 23:11Z | US | 2,193ms | HIT | 1,513ms | 90 / 77ms | 5 | 해당 없음 | 2,314,780 |

KR acquire는 min:1 배포 뒤 세 cycle에서 약2.7–3.1초로 줄지 않았고 대기열이0인 cycle에서도 높았다. 전체 KR HIT cycle의 median(4,695/2,863ms)은2,863ms이며 baseline HIT 표본의 median은3,383ms지만 n=2 대 n=2, process/DB 부하와 timer 상태가 통제되지 않았고 첫 candidate cycle은 오히려 느렸다. 따라서 15% 차이를 candidate 인과 효과로 판단하지 않는다. KR total 개선은 반복적이지 않으며 직접 acquire 가설은 기각한다. US total도 baseline 대비 개선이 반복되지 않았다.

post-cycle DB visibility는 시점별 visible session2–5, active0–1이며 active exporter query는0이었다. snapshot은 원자적이지 않으며 관측상 DB pool 상한 문제는 없었다. 연결 하나를 유지해도 KR acquisition 비용은 줄지 않았다. 응답 schema/data rule은 유지했다. 후보 코드와 테스트를 기본 min:0으로 원복했고, 전체 deploy verification과 OCI rollback 배포가 완료됐다. TCP/TLS 연결 준비와 driver pool checkout을 분리한 새 근거가 나오기 전까지 min:1/min:5는 재시도하지 않는다.


원복 commit ee81a343의 OCI workflow [46535461267](https://github.com/pjtss/StockMan/actions/runs/46535461267)은 Verify·Package·Upload·Activate 성공으로 완료됐다. post-rollback /api/health는 HTTP200. 무인증 KR/US default gzip GET은 모두 HTTP200/HIT/application-gzip, Content-Encoding 없음이며 gzip decode/JSON/schema/ticker·marketCap·daily/8-field tuple/max20 검증 violation0이었다. KR2,336 ticker/46,720 candles/raw4,392,521B/gzip998,048B/SHA 4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd. US5,011/98,500/raw9,437,203B/gzip2,314,780B/SHA 39f0000a8054c903161248249d1e43dbbe68140a621083d26f0a9523da2be7c1. 최신 US hash는 candidate activation 후 확인한 운영 데이터와 같으며 앞선 기준 raw hash는 당시 market data 시각이 달라 직접 parity 기준으로 쓰지 않는다.

rollback activation generation(22:24:57Z KR,22:25:04Z US)은 각각 total2,521/3,315ms, batch wall1,619/2,198ms, pool acquire10/236ms, pool peak7/7, waiting peak4/5였고 gzip998,048/2,314,780B였다. 단일 activation sample이라 pool baseline 개선으로 해석하지 않는다. 원격 Pool 설정은 node-postgres default min0으로 복원됐다.


### 원복 후 natural refresh와 default gzip API 재검증 — 2026-12-01

원복 release 뒤 23:34 UTC natural timer에서 process-local protected timing ring에 여섯 warm generation이 생성됐다. 현재 OCI warm 순서는 KR compact-v2/compact/full, US compact-v2/compact/full이다. generation마다 ticker 수와 gzip 크기는 유지됐다.

| 시장 | format | total | batch wall | pool acquire | query execution 누계 | gzip bytes |
|---|---|---:|---:|---:|---:|---:|
| KR | compact-v2 | 2,244ms | 1,850ms | 211ms | 6,501ms | 998,048 |
| KR | compact | 1,363ms | 1,071ms | 191ms | 2,090ms | 1,027,989 |
| KR | full | 1,304ms | 593ms | 8ms | 3,681ms | 1,226,488 |
| US | compact-v2 | 2,184ms | 1,380ms | 103ms | 9,701ms | 2,314,780 |
| US | compact | 1,747ms | 1,213ms | 9ms | 4,812ms | 2,376,690 |
| US | full | 2,897ms | 1,897ms | 999ms | 8,982ms | 2,845,359 |

이 세대는 원복 활성화 뒤 첫 natural refresh이며 format별 n=1이다. 모든 DB query·acquire·compression 누계는 내부 batch/stream 중첩을 포함하므로 합산해 job total로 해석하지 않는다. Legacy formats를 timer에서 제외하면 그 format의 cache freshness/후속 호출 latency에 영향이 있을 수 있으므로, 사용량/신선도 요구 근거 없이 warm target을 바꾸지 않는다. 총 timer elapsed는 process-local timing으로 직접 연결되지 않아 추정하지 않는다.

23:36 UTC 무인증 public default API 재검증: KR HTTP200/HIT, 2,336 ticker/46,720 candle, gzip/raw998,048/4,392,521B, SHA 4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd. US HTTP200/HIT, 5,011/98,500, gzip/raw2,314,780/9,437,203B, SHA 39f0000a8054c903161248249d1e43dbbe68140a621083d26f0a9523da2be7c1. gzip 해제, ticker/marketCap/daily, 8-field tuple, max20 검증 모두 violation0. Runtime code·API/DB 설정·배포는 변경하지 않았다.


운영 format별 호출 빈도를 판별하려고 23:3x UTC에 authenticated read-only server journal의 stockman.service를 15분/10줄 범위로 조회했다. 응답 endpoint에서 40초 내 JSON 응답이 오지 않아 client timeout으로 종료됐다. 요청은 GET이며 DB/API 데이터 변경은 없다. 이미 확인된 systemd journal latency 한계와 같으므로 추가 반복하지 않는다. 따라서 현재 자료만으로 public consumer가 compact-v2 외 format을 사용하는 비율은 알 수 없다. Timer warm target 변경이나 format cache 정책 변경은 이 사용량 근거 없이 적용하지 않는다.


### 운영 기본 compact-v2와 self-describing compact HIT latency 비교 — 2026-12-01

원복 운영 API의 KR/US gzip cache HIT를 동일 Node.js fetch keep-alive pool에서 교차 조회했다. compact-v2와 compact를 시장별 각10회씩 요청했고 처음2회를 warm-up으로 제외해 format/market별 n=8을 계산했다. 각 응답 HTTP200/HIT/application-gzip, Content-Encoding 없음이었다. gzip을 해제해 ticker, marketCap, daily, 8-value candles, 최대20봉을 확인했다. 추가로 format별 ticker·marketCap·daily metadata·candle tuple 전체를 normalized deep equality로 대조해 compact-v2와 compact의 값 parity를 확인했다. compact에만 candleEncoding/candleFields 설명 필드가 있다.

| 시장 | format | TTFB p50/p90 | 전체 완료 p50/p90 | gzip / raw bytes | tickers | raw SHA-256 |
|---|---|---:|---:|---:|---:|---|
| KR | compact-v2 | 52.72/99.78ms | 187.95/266.06ms | 998,048 / 4,392,521 | 2,336 | 4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd |
| KR | compact | 49.56/66.49ms | 188.15/196.32ms | 1,027,989 / 4,663,497 | 2,336 | b9db9fdbd0f7bbb6c130162a96d46b1fb90ef6c07d1caf8e734390e26c27e99b |
| US | compact-v2 | 49.08/56.69ms | 298.07/334.69ms | 2,314,780 / 9,437,203 | 5,011 | 39f0000a8054c903161248249d1e43dbbe68140a621083d26f0a9523da2be7c1 |
| US | compact | 50.06/69.06ms | 325.56/436.12ms | 2,376,690 / 10,018,479 | 5,011 | 1aedf9ddd01515b8bdcf7f611065052fd56391b5f6797e7540d2d6197872f2da |

compact-v2 saved gzip bytes by270,059B KR (26.3%) and61,910B US (2.6%) versus compact; raw SHA differs because compact includes two schema description fields per ticker, while normalized payload values are identical. Whole-completion p50 KR was effectively tied (+0.20ms for compact), and US compact was27.49ms slower. KR TTFB favored compact-v2 by p50 3.16ms but compact-v2 p90 is noisy; this single controlled client run is not a production percentile or universal network result. The smaller default showed no measured transfer regression and was faster for US in these samples, so keep compact-v2 as default. No runtime/API/DB changes or deployment were made.

### 운영 HIT 관측 공백 재확인 및 다음 성능 기준 — 2026-12-01

현재 public route는 각 시장별 `getPublicDailyExportFromRequest`에 위임한다. 캐시 HIT는 저장된 gzip bytes를 재사용하며, 완료 timing ring은 generation stream 종료 시점에만 기록된다. route에는 request ID 또는 `Server-Timing` header가 없다. OCI Nginx access format에는 `$request_time`과 `$upstream_response_time`이 있으나 성공 응답은 1초 이상만 기록하고 `$bytes_sent`/request ID는 없다. 따라서 느린 요청은 URI별 ingress/upstream 시간 확인이 가능하지만, 일반적인 sub-second HIT의 wire bytes와 client 완료시간을 연결하는 request-level 표본은 기존 로그에 남지 않는다. 기존 read-only systemd journal 조회도 client timeout됐고, 더 반복하지 않는다.

이 관측 조건에서는 새로운 코드 변경의 운영 효과를 검증할 수 없다. 최근 운영 matched HIT 비교에서 compact-v2/compact 차이는 사실상 동률인 KR과 compact-v2가 앞선 US 한 표본 집합이며, output chunk, gzip strategy, packed tuple, pool retention 등 generation 후보는 재현 가능한 공통 개선을 보이지 않아 롤백 또는 미채택됐다. 따라서 최신 근거상 production 변경/배포 후보는 없다. 다음 후보는 실제 sub-second HIT까지 포함해 기존 Nginx/journal 관측으로 upstream processing과 client TTFB/body time을 결합할 수 있는 방법이 있는지 확인하는 것이다. 이는 진단을 위한 것이며 공개 응답 schema/header 변경이나 Nginx 로그 정책 변경을 정당화하지 않는다. 그 계측이 확보되기 전까지 API/runtime/DB 설정은 변경하지 않고, 기존 9분 generation과 공개 gzip GET의 schema, tuple, max20, SHA, latency를 read-only로 계속 점검한다.

### 운영 default gzip API 최신 HIT 기준선 — 2026-12-01

`https://stockman.r-e.kr/api/public/daily-export/{kr,us}`를 동일 Node.js fetch keep-alive client에서 KR/US 교차 순서로 각12회 GET했다. 첫2회 warm-up을 제외해 시장별 n=10을 계산했다. 모든 응답은 HTTP200, `x-public-daily-export-cache: HIT`, `application/gzip`, `Content-Encoding` 없음이었다. Gzip decode/JSON parse와 ticker·marketCap·daily, 8-field candle tuple, max20 검증에서 violation은0이다.

| 시장 | 표본 | TTFB p50 | 완료 p50/p90 | gzip/raw bytes | ticker/candle 수 | raw SHA-256 |
|---|---:|---:|---:|---:|---:|---|
| KR | 10 | 48.98ms | 173.11/216.20ms | 998,048 / 4,392,521 | 2,336 / 46,720 | `4da7b979f3d9b405ce4363e5416c1f0ee52794772cbd1dce5cb787c872fe8bfd` |
| US | 10 | 48.97ms | 277.07/304.66ms | 2,314,780 / 9,437,203 | 5,011 / 98,500 | `39f0000a8054c903161248249d1e43dbbe68140a621083d26f0a9523da2be7c1` |

이 결과는 현재 날짜의 운영 HIT client 기준선이며 서버 처리시간이나 이전 run 대비 인과적 개선을 뜻하지 않는다. 최근 n=8 교차 기준선(KR complete p50 187.95ms, US298.07ms)과 비교하면 이번 client sample은 각각14.84ms/21.00ms 낮지만, 실행 시점·네트워크 상태가 다른 표본이어서 release 효과로 귀속하지 않는다. API/runtime/DB/Nginx 설정 변경, build/test/deploy는 없다.

동일 연결 pool에서 순차 KR→US와 두 시장 동시 요청을 각각6 round로 비교하고 첫 round를 제외해 mode/market별 n=5를 확인했다. 순차 complete p50/p90은 KR207.50/222.56ms, US398.25/440.06ms였고, parallel은 KR311.49/384.31ms, US424.78/450.62ms였다. Parallel p50 증가량은 KR103.99ms, US26.53ms다. 각 조건이 시간상 번갈아 수행됐으나 네트워크 및 shared ingress 부하를 통제하지 않은 한 클라이언트 실험이므로 이 차이를 서버 병목 또는 API 코드 효과로 귀속하지 않는다. 모든 응답은 HTTP200/HIT, 동일 gzip/raw bytes 및 SHA, schema/max20/tuple8 검증 violation0이었다. 이 자료는 여러 대용량 다운로드를 동시에 시작할 때 client 완료시간이 악화될 수 있다는 운영 client 관찰이며 API rate/queue 제한이나 응답 동작 변경 근거는 아니다.

### 일봉 gzip 경로 Nginx→Next.js 업스트림 연결 재사용 후보 — 2026-12-01

운영 edge GET baseline은 KR complete p50 173ms/US277ms이고 TTFB는 양쪽 약49ms다. 현재 Nginx `location /`은 `Connection: upgrade`를 상시 전달하며 public gzip route가 매 GET마다 별도 loopback upstream TCP connection을 사용할 수 있다. Node.js API가 응답하는 데 필요한 업그레이드는 없고 chart WebSocket은 브라우저에서 KIS endpoint에 직접 연결한다. Node.js 앱과 Nginx 사이의 loopback handshake를 재사용하면 짧은 server-side setup 비용과 socket churn을 줄일 가능성이 있으나, 이 구간은 기존 sub-second ingress 로그에서 분리되지 않아 예상 이득은 아직 수치화되지 않았다.

후보 변경은 `deploy/oci/nginx-stockman.conf`에서 KR/US public daily-export 경로만 upstream keepalive 8개를 사용하는 HTTP/1.1 location으로 분리하고 `Connection`을 비운다. Cache-Control/Pragma/Expires 및 forwarded headers는 기존 동작을 유지하며 다른 경로는 건드리지 않는다. 정적 운영 게이트는 이 exact-route 범위, bounded keepalive, Connection clear와 cache headers를 검사한다. 공식 [NGINX upstream keepalive 문서](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#keepalive)는 HTTP/1.1과 Connection 제거를 연결 재사용 조건으로 설명한다. 현재 로컬 환경에 Nginx binary 또는 실행 중 Docker engine이 없어 local `nginx -t`는 수행할 수 없으며, OCI activation은 설정을 복사한 뒤 실제 `nginx -t` 통과 후 reload한다.

full `npm run deploy:verify`(292 test files, 1,734 passed, 3 skipped; build, typecheck, docs/API/security/cron audits, standalone HTTP/Chrome smoke) 통과 후 commit `d75e4bbc`로 배포했고 OCI workflow [46542103506](https://github.com/pjtss/StockMan/actions/runs/46542103506)이 Verify/Package/Upload/Activate 성공으로 완료됐다. Activation의 실제 `nginx -t`는 syntax OK/test successful을 반환했고 `/api/health`는 HTTP200/ok였다. 다만 Nginx는 `conflicting server name "_" on 0.0.0.0:80, ignored` 경고를 남겼다. 같은 경고가 바로 전 baseline workflow [46535461267](https://github.com/pjtss/StockMan/actions/runs/46535461267)에도 있어 새 경고는 아니지만, 기존 active virtual server 선택 정보를 모르는 상황에서는 추가 route가 production request를 처리했음을 직접 증명하지 못한다.

배포 후 KR/US sequential public default GET은 시장별12회, warm-up2 제외 n=10이었다. 모두 HTTP200/HIT/application-gzip/Content-Encoding 없음, gzip decode/schema/8-field tuple/max20 violation0, baseline gzip/raw bytes와 SHA 일치였다. Sequential p50/p90: KR TTFB52.24ms, complete231.13/383.50ms; US61.08ms,367.96/554.51ms. 별도 두 시장 parallel pair 6회, 첫 pair 제외 n=5: KR TTFB47.09ms/complete167.31/713.03ms, US68.97ms/593.05/2,091.96ms. 직전 pre-deploy pair 기준은 KR311.49/384.31ms, US424.78/450.62ms였으나 시점/network conditions가 다르고 post US tail이 크게 증가해 양 시장 공통 개선이 확인되지 않는다. 앞선 sequential baseline KR173.11ms/US277.07ms 대비 이번 sequential p50도 낮아지지 않았다. 이 차이는 서버의 loopback connection reuse 효과라기보다 uncontrolled body/edge/network variance를 포함하며, API latency 원인으로 귀속하지 않는다.

따라서 keepalive 후보를 속도 성능 개선으로 입증하지 못했고, production Nginx route 선택도 로그에서 확정할 수 없어 적용을 종료하고 baseline Nginx 설정/static audit으로 되돌린다. Rollback도 full verify 후 `oci` 배포하고 실제 `nginx -t`, health, gzip/schema/hash/max20 parity를 다시 확인한다. HTTP API contract, gzip 형식, 응답 필드와 candle cap은 후보 적용 및 rollback 동안 바뀌지 않았다.

### v4 API 변환 제거를 위한 저장형 candle columns 후보 — 2026-12-01

Node JSON scanner replay도 원래 converter보다 느렸다(KR p50 33.14ms vs22.22ms, US106.36ms vs96.60ms). 따라서 문자열 parsing 자체를 더 꼬는 방식을 기각한다. 다음 후보는 bounded candle summary refresh에서 20봉을 한 번만 8개 field 배열로 집계해 `compact_candle_columns`에 저장하고, public compact-v4 batch가 이 값을 직접 읽어 API 요청 때 JSON.parse/transpose/stringify를 전부 없애는 것이다. v2/v3가 쓰는 tuple summary는 보존해 기존 소비자 계약과 다른 format은 변경하지 않는다.

V186 migration은 기존 최대20 tuple을 8개 ordered JSON aggregate로 한 번 backfill하고([PostgreSQL aggregate 공식 문서](https://www.postgresql.org/docs/current/functions-aggregate.html), [JSON 함수 공식 문서](https://www.postgresql.org/docs/current/functions-json.html)) 8열 길이·returned_count 제약을 건다. 이후 `refreshRecentDailyCandleCache`가 tuple/full summary와 column summary를 같은 transaction에서 함께 갱신한다. 이 설계는 API cold MISS 속도를 우선하며, summary 저장공간 및 일봉 cache 갱신 aggregate 작업을 추가한다. 배포 workflow의 Flyway migration 후 `/api/health` schema version, KR/US v4 warm, gzip parity/max20, fresh generation stage timing과 v3 비교를 모두 확인하기 전에는 효과가 검증됐다고 보지 않는다.

### compact-v4 저장형 candle columns 운영 1차 결과와 공백 제거 수정 — 2026-12-01

V186을 포함한 OCI 배포 [46588833521](https://github.com/pjtss/StockMan/actions/runs/46588833521)은 전체 Verify/Package/Upload/Activate 성공으로 끝났다. Flyway는 V185에서 V186으로 전환하고 운영 summary 전체를 30.527초에 backfill했다. activation fresh MISS generation은 KR v4 SQL wall381ms, query execution1,417ms, minify13ms, gzip callback574ms, total880ms/gzip849,249B였고 US는 각각916ms/4,294ms/181ms/1,021ms/1,904ms/1,983,520B다. 같은 순서의 v3 total은 KR1,403ms, US3,015ms였으므로 단일 순차 warm 기준 v4 total이 37.3%/36.8% 줄었다. v4 Node transpose 시간은 request path에서 제거됐다. 단일 순차 warm이라 원인 분리나 반복 성능 결론으로 확정하지 않는다.

운영 GET에서 v3/v4 전 ticker·marketCap·daily metadata와 모든 candles를 재구성해 deep equality를 확인했고, KR2,336/46,720 및 US5,011/98,500, max20이 일치했다. 다만 처음 배포된 저장형 JSON 경로는 v4만 batch minifier를 우회해 JSON whitespace가 gzip 전 입력에 남았다. 그 결과 v4 raw body KR4,332,378B/US9,295,942B, gzip KR849,249B/US1,983,520B로 직전 minified v4 대비 커졌다. 원인은 저장 JSON을 SQL `json_agg`로 다시 출력하면서 PostgreSQL JSON text의 공백이 보존될 수 있는 점을 고려하지 않고 v4 입력을 항상 compact로 간주한 것이다. 이 우회를 없애고 공통 `minifyPublicDailyExportBatch`를 적용하도록 수정했다. 4개 targeted test file/44 tests와 typecheck가 다시 통과했으며, 이 수정본의 전체 verify와 재배포/운영 성능 측정은 다음 단계다. 기대한 최종 비교는 semantic parity/max20 유지, v4 압축 body 축소와 v3보다 빠른 cold total을 함께 확인하는 것이다.
## Buffer.indexOf minifier 후보 기각 — 2026-12-01

운영 compact-v4 gzip 원문 크기의 ticker batch를 replay하고 각 ticker JSON의 문자열 밖 쉼표·콜론 뒤에 PostgreSQL JSON text와 유사한 공백을 넣었다. 기존 in-place byte scanner와 whitespace 구간을 `Buffer.indexOf`로 건너뛰는 bulk-copy 후보를 24회 interleave하고 앞 4회를 제외한 시장별 n=20을 측정했다. 두 변형의 minified bytes는 모든 batch에서 같았다.

| 시장 | 기존 scanner p50/p90 | indexOf 후보 p50/p90 | batch 입력 bytes |
|---|---:|---:|---:|
| KR | 26.78/47.87ms | 119.17/188.72ms | 4,311,640 |
| US | 42.14/55.54ms | 244.72/274.50ms | 9,228,140 |

후보는 KR 약 4.5배, US 약 5.8배 느려 기각했고 production 코드는 바꾸지 않았다. 이 replay 시 다른 worktree의 `deploy:verify`/Vitest가 공유 CPU에서 진행 중이었으므로 절대시간은 운영 기준선으로 쓰지 않는다. interleave 결과의 큰 상대 차이와 byte parity만 후보 선택에 사용했다. 운영 KR gzip endpoint는 HTTP200, `application/gzip`, 818,355B로 재확인했다. 이 한 건은 cache MISS 생성시간이 아니라 gzip API 요청 확인이며, 이 turn에서 새 배포는 없었다. 다음 개선은 경쟁 부하 없는 replay 및 운영 fresh MISS/HIT completion에서 반복 이득이 검증된 후보에 한해 적용한다.
