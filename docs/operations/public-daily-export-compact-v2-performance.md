# 공개 일봉 gzip API 속도 개선 후속 실측 — 2026-11-29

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

이를 `format === "full" ? "full_candles" : "compact_candles"`로 고쳤고 기본 형식 route test가 생성 SQL에 `d.compact_candles`가 있는지 검사하도록 했다. 집중 테스트 34/34 통과. 수정 후 전체 `npm run deploy:verify`도 통과했다: 292 test files passed/1 skipped, 1,733 tests passed/3 skipped, typecheck, Next production build, docs/API/security/cron audits, standalone HTTP와 Chrome desktop/mobile smoke 성공. 생성된 `docs/api/route-inventory.json`, `next-env.d.ts`, `tsconfig.json`은 verify 산출물이어서 변경분을 복원했다. 수정 커밋/푸시와 두 번째 OCI 배포, 운영 tuple/parity 재검증은 아직 진행해야 한다.

## Implementation and delivery

The code changes make `compact-v2` the default, preserve the exact payload schemas of explicit `format=compact` and `format=full`, and share existing compact batch size/concurrency and gzip parameters with v2. The cache admits all six market/format snapshots and the existing warm service covers compact-v2, compact and full for KR/US, sequentially. The combined compressed payload is expected to remain below the process cache's 32MiB total limit; activation log gzip bytes are checked.

최초 코드 커밋 `3d7bf748`는 사전 `npm run deploy:verify` 통과 뒤 branch와 `oci`에 push했다. [OCI workflow 46273947890](https://github.com/pjtss/StockMan/actions/runs/46273947890)은 Verify, Package, Upload, Activate 모두 성공했다. 그러나 운영 사후 검증에서 v2/default가 compact tuple 대신 full object candle을 반환하는 오류를 발견해 해당 배포는 schema 검증에 실패했다. 근본 원인은 SQL candle 컬럼 선택에서 `compact-v2`가 `full_candles`를 사용한 것이다. 실패 응답 수치와 회귀 수정은 DEVELOPMENT_LOG 및 아래 운영 결과 섹션에 기록한다. 수정 코드의 전체 검증·별도 배포와 그 뒤 parity 실측 완료 전에는 이 후보를 완료 처리하지 않는다.
