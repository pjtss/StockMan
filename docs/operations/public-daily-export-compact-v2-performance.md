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

## Implementation and delivery

The code changes make `compact-v2` the default, preserve the exact payload schemas of explicit `format=compact` and `format=full`, and share existing compact batch size/concurrency and gzip parameters with v2. The cache admits all six market/format snapshots and the existing warm service covers compact-v2, compact and full for KR/US, sequentially. The combined compressed payload is expected to remain below the process cache's 32MiB total limit; activation log gzip bytes are checked.

사전 배포 검증은 `npm run deploy:verify` 성공(292개 test files 통과/1 skipped, 1,733 tests 통과/3 skipped, typecheck, build, API/security/cron/docs audits, standalone HTTP 및 Chrome desktop/mobile smoke)으로 완료했다. 코드 commit은 만들어졌으며 branch push, OCI workflow·activation 및 post-deploy gzip decode/JSON/schema/max20 운영 검증은 진행 전이다. 아래에 실제 workflow 결과와 운영 측정치를 추가한 뒤 납품 완료로 처리한다.
