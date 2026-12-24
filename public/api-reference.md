# StockMan 외부 공개 API 매뉴얼

이 문서는 현재 저장소의 Route Handler 구현을 기준으로 한다. 프로젝트는 Next.js App Router를 사용하며 HTTP 계약은 app/api/**/route.ts에 있다. 공식 표준은 [OpenAPI Specification 3.1.1](https://spec.openapis.org/oas/v3.1.1.html), 프레임워크 동작은 [Next.js 15 Route Handlers 공식 문서](https://nextjs.org/docs/15/app/getting-started/route-handlers-and-middleware)를 따른다.

### 가격 감지 조건 — 무인증 쓰기

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | /api/public/price-detection/rules | 공용 조건 조회 |
| POST | /api/public/price-detection/rules/write | 조건 생성, 201 |
| PUT, PATCH | /api/public/price-detection/rules/{id} | 전체 조건 수정, 200 |
| DELETE | /api/public/price-detection/rules/{id} | 조건 삭제, 200 |

쓰기 요청은 계정 인증 없이 호출하되 `Origin`이 요청 URL의 origin과 같아야 한다. 동일 origin을 제공하지 않으면 403이다. 조건은 모든 사용자가 공유하므로 수정·삭제 시 다른 화면에도 영향을 준다. 요청 제한 시 429와 Retry-After를 확인한다.

POST, PUT, PATCH는 `application/json` 본문에 market(KR/US), exchange(KOSPI/KOSDAQ 또는 NAS/NYS/AMS), code, ruleType, threshold를 전달한다. enabled는 선택이며 기본 true다. ruleType은 PRICE_ABOVE, PRICE_BELOW, CROSS_ABOVE, CROSS_BELOW, CHANGE_RATE_ABOVE, CHANGE_RATE_BELOW 중 하나다. 등락률 임계값은 -99.99~10000이고 가격은 0 초과 1조 이하다. 활성 보통주만 허용한다. PUT과 PATCH 모두 전체 필수 필드를 요구한다.

```sh
curl -X POST 'https://<host>/api/public/price-detection/rules/write' \
  -H 'Origin: https://<host>' -H 'Content-Type: application/json' \
  -d '{"market":"KR","exchange":"KOSPI","code":"005930","ruleType":"PRICE_ABOVE","threshold":80000}'
```

수정 시 위 본문을 PUT 또는 PATCH로 `/rules/{id}`에 전달한다. 삭제는 같은 경로에 DELETE와 Origin을 전달한다. 400은 입력 오류, 404는 조건 없음, 409는 중복 또는 생성 한도, 413은 본문 크기 초과, 422는 부적격 종목, 503은 저장소 장애다.


## API 인덱스 검색과 검증

`GET /api/public/api-manual`은 operation별 ID, 요청·응답 계약, 관련 문서 링크를 반환한다. `q`는 경로·식별자·설명과 도메인 동의어를 점수화한다. `category`와 `tag`로 범위를 제한할 수 있다. `indexVersion`은 OpenAPI와 문서 카탈로그의 SHA-256이며 `searchVersion`은 검색 규칙 버전이다. 페이지 조회 중 인덱스가 바뀌면 HTTP 409가 반환되므로 첫 페이지부터 다시 수집한다. 필터가 바뀌면 기존 cursor는 HTTP 400으로 거절된다.

검색 회귀 평가는 `npm run benchmark:api-manual`을 사용한다. 실제 OpenAPI와 12개 고정 질의에서 기존 부분 문자열 검색과 새 검색의 Top-1·Top-5 적중 수, 중복 ID, 일반 응답 스키마 수를 출력한다. 이 표본은 전체 검색 품질을 보장하지 않는다. 응답 schema의 일반 object와 공급자별 행은 추가 구체화 대상으로 남는다.

## 빠른 시작

- 최신 공개 API 기능·요청·응답 계약은 `GET /api/public/api-manual`에서 검색하고, 기능별 세부 문서는 `GET /api/public/document-catalog` 또는 `/document-catalog.json`에서 찾는다. 문서 원문은 `/manuals/...`에서 제공한다.
- 배포 host의 /openapi.json에서 외부 읽기 API 경로와 query parameter를 받는다. 서버 URL은 상대 경로라 host를 하드코딩하지 않는다.
- 이 매뉴얼은 /api-reference.md, AI용 시작 인덱스는 /llms.txt에 배포된다.
- 경로는 현재 /api 아래에 있으며 URL major version prefix는 없다. OpenAPI info.version 1.0.0은 문서 버전이고 /api/v1을 의미하지 않는다. 호환성은 현행 코드·OpenAPI를 기준으로 다시 확인한다.
- HTTPS와 UTF-8 JSON을 사용한다. API base path는 /api다.
- 외부 서버/AI backend에서 호출할 때 브라우저 CORS는 필요하지 않다. 브라우저에서 직접 호출하는 외부 origin은 지원한다고 보장하지 않는다.
- 외부 공개 읽기 전용 GET API는 별도 인증 없이 호출한다. 종목·시장 정보와 저장된 캔들 조회를 포함한다.
- 공개 GET과 가격 조건 쓰기 및 일봉 갱신 작업은 OpenAPI에 포함한다. 그 밖의 운영용 POST는 「무인증 POST API」의 주의사항을 확인한다.

예시:


응답의 x-request-id를 요청 추적에 보존한다. 이 값은 인증 토큰이 아니다.

## 라이브 API·기능 문서 탐색

`GET /api/public/api-manual`은 현재 `/openapi.json`에 등재된 무인증 외부 GET operation을 페이지 단위로 돌려준다. 각 항목은 method/path, 기능 설명, path/query/header 입력과 필수 여부, 응답 상태·schema, 인증 분류, `sourcePath` 및 `sourceUrl`을 포함한다. Query는 `q`(최대 120자), `tag`, `category`(`disclosure-news`, `market-data`, `screeners`, `market-events`, `system`), `limit`(1~100, 기본 20), `cursor`다. 응답의 `nextCursor`를 그대로 전달하고 `q`/`tag`/`category`를 유지한다. `detail=generic-schema`인 응답은 DTO가 OpenAPI에 구체적으로 적히지 않은 것이므로 연결된 기능 문서나 구현 경로에서 확인한다.

`GET /api/public/document-catalog`은 프로젝트 기능 문서를 찾아준다. 개별 작업에서는 `q`와 `category`로 검색한 뒤 선택 문서만 읽고, `/document-catalog.json` 전체 목록은 넓은 탐색이 필요할 때 사용한다. Query는 `q`(최대 120자), `category`(`architecture`, `development`, `operations`, `api`, `reference`, `company-analysis`, `fixtures`, `project-guide`), `limit`(1~100, 기본 20), `cursor`다. 검증 계약은 예를 들어 `q=contract-id&category=fixtures`로 검색한다. 응답의 `items[].url`은 원문 URL, `items[].format`은 `md`, `json`, `html` 중 하나, `items[].indexUrl`은 해당 문서가 속한 가장 가까운 소유 인덱스 URL, `related[]`는 항목당 최대 20개의 본문 연결 문서다. 다음 페이지에 `nextCursor`를 그대로 쓰고 `q`와 `category`를 유지한다. 두 탐색 API는 인증 없는 읽기 GET이며 잘못된 query는 HTTP 400이다.

LLM은 각 작업에서 라이브 OpenAPI·메뉴얼·카탈로그를 다시 조회해야 한다. 이 경로는 배포되어 공개 문서에 반영된 내용만 제공하며 비공개 API나 문서화되지 않은 구현을 노출하지 않는다.

## 범위와 권한

전체 route 경로·메서드·접근 분류·소스 파일은 저장소의 docs/api/route-inventory.json에 기록한다. /openapi.json에는 외부에서 호출할 수 있는 읽기 API만 포함한다.

| 분류 | 외부 AI 사용 | 의미 |
|---|---|---|
| public-read-candidate | 명세에 등재된 GET | 사용자 세션 없이 읽는 API. 빈 결과와 stale 데이터 가능. |
| public-kis-data | 명세에 등재된 KIS 시세·시장 GET | 무인증 조회. 내부 진단 신호 snapshot을 기록할 수 있음. |
| service-bearer | 외부 공개 명세 등록 금지 | 외부 읽기 전용 API는 Bearer/API key 인증을 요구하지 않는다. |
| read-with-side-effect | 금지 | KIS 공개 데이터 allowlist 밖의 GET 부수효과 또는 realtime 승인 키 발급. |
| signed-link | 금지 | 만료 서명 토큰을 URL에 넣는 HTML 다운로드 경로. |
| user-session-or-user-data | 금지 | 사용자 세션 또는 개인정보에 연결. |
| admin-session, internal-or-operator, internal-secret | 금지 | 관리자·진단·내부 관측 전용. |
| cron-guarded, provider-webhook, write-or-action | 금지 | 예약 실행, callback, 변경/작업 실행 경계. |
| public-action | 별도 명시된 무인증 POST | 일봉 갱신 작업으로 OpenAPI에 포함한다. |

HTTP GET만 보고 읽기 전용이라고 판단하지 않는다. 공개 데이터 GET은 호출자 인증을 요구하지 않으며 사용자·관리자 정보를 반환하지 않는다. `public-kis-data` 경로는 서버 KIS 토큰으로 공개 시세·시장 데이터를 조회하고 내부 신호 snapshot을 기록할 수 있다. KIS 자격증명·계정·주문·realtime 승인키 발급은 포함하지 않는다. 새 공개 GET은 인증 없이 구현하고 `node scripts/api-surface.mjs write` 및 `npm run audit:api-surface`로 계약을 갱신·검증한다. service-bearer GET은 API surface 검증에서 실패한다.

무인증 POST는 읽기, 제한된 원본 반영, 캐시 작업, 로그인·회원가입 등 용도별로 구분해 아래에 문서화한다. 일봉 캐시 갱신은 시장별 최소 1시간 간격·운영 활성화 설정·분산 잠금을 적용하고, 요청 접수 후 HTTP 202를 즉시 반환한다. Next.js `after()`가 self-hosted Node 서버에서 백그라운드 작업을 이어간다([공식 문서](https://nextjs.org/docs/15/app/api-reference/functions/after)).

## 인증

### 외부 읽기 전용 조회

/openapi.json에 등재된 모든 GET operation은 별도 인증 없이 요청한다. Authorization, API key 헤더를 붙일 필요가 없다. 호출 전 operation의 description, parameters, x-code-path를 확인한다. 관리자·사용자 전용 및 GET 부수효과 경로는 공개 명세에 포함되지 않는다.

## HTTP·응답 규칙

- 성공 JSON은 endpoint별 DTO이며 공통 envelope를 강제하지 않는다. ok, items, rows, 배열, null 등을 endpoint 계약대로 처리한다.
- 일반 상태 의미: 400 입력 오류, 429 제한 초과, 502 상위 공급자 오류, 503 서비스·DB·원천 이용 불가. 각 endpoint는 일부 상태만 반환할 수 있다.
- 429의 Retry-After가 있으면 따른다. GET도 병렬 폭주시키지 말고 backoff한다.
- 응답이 제공하는 source, observedAt, fetchedAt, collectedAt, metadata를 보존한다. no-store면 호출자가 임의 캐시를 가정하지 않는다.
- 빈 배열이나 null은 데이터 부재일 수 있다. 오류나 Mock 데이터로 바꾸지 않는다.

## 상세 API 계약

### 무인증 POST API

아래 표에는 요청자 세션이나 API key 없이 호출 가능한 경로도 포함한다. Telegram webhook은 secret 설정 여부에 따라 인증 검사가 조건부로 적용된다. 예약 작업과 내부 경로는 외부 공개 연동에 사용하지 않는다. 공개 작업은 `/openapi.json`의 명시된 operation을 기준으로 한다. 이 목록은 `docs/api/route-inventory.json` 및 실제 Route Handler를 기준으로 관리한다.

| 경로 | 용도 및 요청 요약 | 제한·주의 |
|---|---|---|
| `POST /api/auth/login` | JSON `{username, password}`로 로그인하고 사용자 세션 쿠키를 발급한다. | 인증 전 자격증명 제출 endpoint이며 잘못된 로그인은 401이다. |
| `POST /api/auth/register` | JSON `{username, password}`로 계정을 등록한다. | 중복 username은 409. 사용자 인증 기능이다. |
| `POST /api/auth/logout` | 현재 사용자 세션을 종료하고 세션 쿠키를 제거한다. | 세션이 없어도 성공 응답을 반환한다. |
| `POST /api/cron/db-retention` | 만료된 운영 데이터를 제한된 batch 단위로 정리한다. | 요청자 인증 없음. retention 정책 및 batch 제한에 따라 DB 삭제 작업을 실행한다. |
| `POST /api/cron/discord-delivery-retry` | 재시도 가능한 Discord 전송을 다시 처리한다. | 요청자 인증 없음. 기능 설정·예약 시간·재시도 상태를 따른다. |
| `POST /api/cron/health-probe-snapshot` | DB 연결·운영 schema·최근 automation 상태를 읽어 health probe snapshot을 저장한다. | 요청자 인증 없음. 제한된 read-only probe 및 저장 작업을 수행한다. |
| `POST /api/cron/instrument-fundamentals` | 공식 종목 마스터 기준 활성 보통주 펀더멘털 데이터를 갱신한다. | 요청자 인증 없음. 기능 설정·예약 시간·실행 간격·중복 실행 방지 조건을 따른다. |
| `POST /api/cron/kr-bollinger-band` | 국내 일봉 볼린저밴드 신호를 계산하고 설정된 전달 경로로 전송한다. | 요청자 인증 없음. 운영 활성화·예약 시간·실행 간격을 따른다. `debug=true`/`x-debug-run`은 실행 제한을 우회할 수 있다. |
| `POST /api/cron/kr-bollinger-middle-lower` | 국내 볼린저밴드 중단·하단 이탈 신호를 계산·전송한다. | 요청자 인증 없음. 운영 활성화·예약 시간·실행 간격을 따른다. debug 실행은 일부 gate를 우회할 수 있다. |
| `POST /api/cron/kr-daily-cache` | 국내 일봉 캐시 수집·갱신 작업을 실행한다. | 요청자 인증 없음. 운영 활성화·예약 시간·실행 간격·중복 방지 조건을 따른다. |
| `POST /api/cron/kr-golden-cross` | 국내 골든크로스 후보를 계산하고 설정된 알림을 처리한다. | 요청자 인증 없음. 기능 설정·예약 시간·실행 간격을 따른다. |
| `POST /api/cron/market-rss` | 설정된 시장 RSS 소스를 수집·처리한다. | 요청자 인증 없음. 소스 설정 및 자동화 실행 제한을 따른다. |
| `POST /api/cron/sec-company-facts` | SEC Company Facts 데이터를 공식 종목 적격성 정책에 따라 갱신한다. | 요청자 인증 없음. 기능 설정·예약 시간·종목 master 검증을 따른다. |
| `POST /api/cron/sec-edgar` | SEC EDGAR 공시 피드를 수집·처리한다. | 요청자 인증 없음. 자동화 설정과 중복 실행 정책을 따른다. |
| `POST /api/cron/sec-smallcap-share-facts` | SEC 자료에서 소형주 주식수 관련 facts를 수집·갱신한다. | 요청자 인증 없음. 운영 설정·종목 적격성·실행 제한을 따른다. |
| `POST /api/cron/sync-filings` | DART 공시 동기화 및 처리 batch를 실행한다. | 요청자 인증 없음. POST 호출만으로 동기화가 시작되며 외부 호출 제한은 handler에 없다. |
| `POST /api/cron/us-bollinger-band` | 미국 일봉 볼린저밴드 신호를 계산·전송한다. | 요청자 인증 없음. 운영 활성화·예약 시간·실행 간격을 따른다. debug 실행은 일부 gate를 우회할 수 있다. |
| `POST /api/cron/us-bollinger-middle-lower` | 미국 볼린저밴드 중단·하단 이탈 신호를 계산·전송한다. | 요청자 인증 없음. 운영 활성화·예약 시간·실행 간격을 따른다. debug 실행은 일부 gate를 우회할 수 있다. |
| `POST /api/cron/us-breaking-news-forwarder` | 미국장 급등 이벤트 알림 전달 작업을 실행한다. | 요청자 인증 없음. 시장 시간·설정 및 전송 로직의 제한을 따른다. |
| `POST /api/cron/us-daily-breakout` | 미국 일봉 돌파 후보를 스캔하고 설정된 알림을 처리한다. | 요청자 인증 없음. 기능 설정·예약 시간·실행 간격을 따른다. |
| `POST /api/cron/us-daily-cache` | 미국 일봉 캐시 수집·갱신 작업을 실행한다. | 요청자 인증 없음. 운영 활성화·예약 시간·실행 간격·중복 방지 조건을 따른다. |
| `POST /api/cron/us-daily-indicators` | 미국 일봉 지표 계산·캐시 갱신 작업을 실행한다. | 요청자 인증 없음. 기능 설정·예약 시간·실행 간격을 따른다. |
| `POST /api/cron/us-daily-open-cache` | 미국 일봉 시가 관련 cache 작업을 수행한다. | 요청자 인증 없음. 운영 설정과 실행 상태 gate를 따른다. |
| `POST /api/cron/us-exchange-status` | 미국 거래소 휴장·거래 상태 정보를 동기화한다. | 요청자 인증 없음. handler 자체의 호출자·중복 실행 gate 없음. |
| `POST /api/cron/us-golden-cross` | 미국 골든크로스 후보를 계산하고 설정된 알림을 처리한다. | 요청자 인증 없음. 기능 설정·예약 시간·실행 간격을 따른다. |
| `POST /api/cron/us-minute-bollinger-band` | 미국 분봉 볼린저밴드 신호를 계산·전송한다. | 요청자 인증 없음. 기능 설정·예약 시간·실행 간격·중복 방지 조건을 따른다. |
| `POST /api/cron/us-minute-obv-adl` | 미국 분봉 OBV/ADL 조건을 계산하고 신규 신호를 처리한다. | 요청자 인증 없음. 기능 설정·예약 시간·실행 간격·중복 방지 조건을 따른다. |
| `POST /api/cron/us-obv-divergence-discord` | 미국 OBV divergence 스캔을 실행하고 Discord로 전송한다. | 요청자 인증 없음. 직접 호출 시 스캔 및 외부 Discord 전송을 시작한다. |
| `POST /api/cron/us-obv-divergence-snapshot` | 미국 OBV divergence snapshot을 갱신한다. | 요청자 인증 없음. 기능 설정·최소 실행 간격·중복 실행 정책을 따른다. |
| `POST /api/bullish-rss` | JSON `{articles:[...]}`에 호재 RSS 기사 배열을 전달해 저장한다. | 요청자 인증 없음. 배열 최대 5,000개. 입력 원소는 저장소의 기사 계약을 따른다. |
| `POST /api/client-errors` | JSON `{message, path}`의 브라우저 오류를 운영 오류 보고기에 전달한다. | JSON만 허용, 본문 최대 64 KiB, IP별 분당 30건 제한. 오류 보고 실패는 클라이언트 응답을 실패시키지 않는다. |
| `POST /api/events/collect` | JSON source key(`{source:"SEC_EDGAR", accession}` 또는 `{source:"RSS", provider, externalId}`)로 이미 저장된 원본 1건을 이벤트 ledger에 멱등 반영한다. | 임의 분석·이벤트 입력은 받지 않으며 공유 write rate limit, 최대 본문 4 KiB를 적용한다. |
| `POST /api/kis/realtime/events` | KIS 실시간 webhook payload의 시장·종목·채널·거래 ID·값을 저장한다. | 인증 헤더는 요구하지 않는다. payload schema 검증, 최대 24 KiB, IP별 rate limit을 적용한다. |
| `POST /api/public/daily-cache/refresh` | JSON `{market:"KR"|"US", timeframe:"D"|"W"|"M"}`로 국내/미국의 지정 봉 주기 캐시 갱신 작업을 접수한다. | 시장별 최소 1시간 간격, 운영 활성화 및 공용 분산 잠금 적용. HTTP 202의 `statusUrl`로 실행 상태를 확인한다. |
| `GET /api/public/daily-cache/refresh/status?requestId=<UUID>` | POST로 접수한 작업의 상태를 확인한다. | 응답 요약에는 종목·저장·실패 카운터, 총 소요·planning 구간·fetch/save p50/p95, 제한된 NAS/NYS/AMS 집계 coverage와 진행 단계가 포함될 수 있다. 진행 중 종목 수·in-flight 수·허용된 planning phase·heartbeat도 반환한다. 종목 코드, 오류 원문, SQL, 자격증명은 반환하지 않는다. |
| `POST /api/public/daily-cache/kr/refresh` | 국내 활성 보통주 일봉 캐시 갱신 작업을 접수한다. | 시장별 실행 간격·운영 활성화·분산 잠금 적용. 요청 접수는 202. |
| `POST /api/public/daily-cache/us/refresh` | 미국 활성 보통주 일봉 캐시 갱신 작업을 접수한다. | 시장별 실행 간격·운영 활성화·분산 잠금 적용. HTTP 202의 `requestId`·`statusUrl`로 단계·성능·coverage를 확인한다. |
| `POST /api/screener/run` | 검증된 JSON 스크리너 조건을 실행하고 결과를 반환한다. | 입력 검증과 짧은 기간의 중복 실행/결과 캐시를 적용한다. |
| `POST /api/sec/company-facts` | JSON `{query}`에 ticker 또는 CIK를 넣어 활성 미국 보통주 SEC Company Facts를 수동 조회·갱신한다. | 공개 rate limit 및 입력 크기 제한 적용. 종목 적격성을 확인할 수 없으면 fail-closed 처리한다. |
| `POST /api/telegram/webhook` | Telegram Bot webhook update를 처리한다. | `TELEGRAM_WEBHOOK_SECRET` 설정 시 `x-telegram-bot-api-secret-token` 검증이 필수다. 미설정 환경에서는 인증 검사가 생략되므로 공개 배포 전에 secret을 설정해야 한다. |

이 표에는 무인증 POST 39개와 설정에 따라 인증이 생략될 수 있는 Telegram webhook이 포함된다. 이는 기능상 공개 진입점이라는 뜻이며, 사용량 제한·입력 검증·종목 적격성 검사 등 endpoint별 통제를 대체하지 않는다. Discord 서명 webhook 및 사용자 데이터 세션/증명값이 필요한 API는 이 목록에서 제외한다.

### 국내 일봉 캐시 갱신 — POST /api/public/daily-cache/kr/refresh

요청 본문과 인증 헤더가 필요 없다. 요청을 접수하면 HTTP 202 `{ok:true, market:"KR", accepted:true, status:"RUNNING", requestedAt, intervalSeconds}`를 즉시 반환한 뒤 운영 DB의 국내 활성 COMMON_STOCK 유니버스 중 갱신 대상 일봉 데이터를 처리한다. 완료된 데이터는 `GET /api/public/daily-candles`에서 확인한다. scheduler 시간창은 적용하지 않지만 운영자가 기능을 비활성화하면 HTTP 409로 거절한다. 같은 시장의 최근 실행 후 최소 1시간(설정 interval이 더 크면 해당 간격) 동안은 HTTP 429와 `Retry-After`를 반환한다. 작업이 이미 실행 중이면 HTTP 202 `{accepted:false, skipped:true, reason:"already_running"}`을 반환한다. 처리 결과와 실패 요약은 `automation_runs` 및 서버 로그에 기록한다. DB 또는 실행 준비 장애는 HTTP 503이다.

```sh
curl -X POST https://<host>/api/public/daily-cache/kr/refresh
```

### 미국 일봉 캐시 갱신 — POST /api/public/daily-cache/us/refresh

요청 본문과 인증 헤더가 필요 없다. 요청을 접수하면 HTTP 202를 즉시 반환한 뒤 운영 DB의 미국 활성 COMMON_STOCK 유니버스에서 갱신 대상 일봉 데이터를 처리한다. 국내 경로와 같은 활성화 설정, 시장별 최소 1시간 실행 간격, 분산 잠금 및 HTTP 202/409/429/503 의미를 사용한다. 완료 데이터는 `GET /api/public/daily-candles`에서 확인하고, 처리·성공·실패 종목 수와 저장 봉 수는 `automation_runs` 및 서버 로그에 기록한다.

```sh
curl -X POST https://<host>/api/public/daily-cache/us/refresh
```

완료 여부는 `GET /api/public/daily-candles`와 automation run 결과를 확인한다. 운영 내부 진단 경로와 인증 절차는 공개 API 계약에 포함하지 않으며 내부 운영 runbook을 따른다.

두 일봉 갱신 POST는 OpenAPI에 포함한다. 다른 무인증 POST 경로는 위 「무인증 POST API」 표를 참조한다.

### 종목명 — GET /api/stock/lookup

market은 KR(기본) 또는 US, codes는 쉼표 구분 코드 최대 100개. 응답은 {"names":{"코드":"종목명"}}. 결과가 없으면 빈 names object, DB 오류는 503 LOOKUP_UNAVAILABLE이다.

### 차트 — GET /api/stock/chart

code는 종목코드, market은 시장, exchange는 미국 거래소, timeframe은 D/W/M 봉 주기, company는 선택 표시명 힌트다. 상세 제약 및 응답은 OpenAPI parameters와 app/api/stock/chart/route.ts를 기준으로 한다. 응답의 실제 봉 거래일·갱신 시각과 source metadata를 사용한다. 일·주·월봉 기반 분석에서 거래일시, 갱신일시, 종목명·코드 metadata를 함께 보존한다.

### 60분 RVOL2 EMA10 스캐너 — GET /api/scan/intraday-rvol-ema10

LLM이나 사용자가 “60분 RVOL2 EMA10 스캐너”, “RVOL 2 이상 60분봉 10일 EMA 위 종목”이라고 요청할 때 이 API를 사용한다. 인증 없이 조회할 수 있다. `market=KR`은 국내, `market=US`는 미국, 생략 또는 `market=ALL`은 두 시장을 조회한다. 완료된 60분봉의 거래량이 직전 완료 60분봉 10개 평균의 2배 이상이고, 최신 완료 60분봉 종가가 EMA10 이상인 활성 보통주 후보를 RVOL 내림차순으로 반환한다. 국내 후보에는 최신 24시간 이내 시총 스냅샷 기준 300억 원 초과 조건도 적용한다. 데이터가 충분하지 않거나 오래되었으면 후보에서 제외한다.

```sh
curl 'https://<host>/api/scan/intraday-rvol-ema10?market=KR'
```

### 전체 국내 보통주 데이터 내보내기 — GET /api/domestic-financial-export

전체 국내 보통주 대상이라 응답이 크다. format 생략 시 normalized, format=raw는 원본 payload 중심, format=llm은 재무·일/주/월봉을 technical 아래에 묶는 형식이다. 응답에는 exportedAt, count, items와 다운로드 content-disposition이 포함된다. 페이지네이션은 없으므로 반복 호출하지 말고 필요한 경우에만 요청한다.

### 서비스 상태 — GET /api/health

외부 공개 응답에는 status(ok|degraded), checkedAt, responseTimeMs, requestId만 제공된다. 응답 코드는 상태에 따라 200 또는 503이다. 내부 DB·자격증명 세부정보는 공개하지 않는다.

### 국내 통합 공시 — GET /api/disclosures

hours(1~24) 또는 date(서울 기준 YYYY-MM-DD, 생략 시 오늘 UTC 날짜 문자열)로 시간 범위를 고른다. source는 ALL, RSS, STOCKTITAN, NASDAQ, NASDAQ_TRADER, GLOBENEWSWIRE, SEC_EDGAR, KRX_KIND, NEWSIS, MK, HANKYUNG, ETODAY, DART, SEC 값을 지원한다. page 기본 1, pageSize 또는 limit은 1~500이다. page와 pageSize/limit을 생략하면 전체 결과를 반환할 수 있으므로 큰 응답을 고려한다. publishedAt 내림차순이며 item에는 source, sourceType, title, summary, link, publishedAt, companyNames, tickers, contentStatus 등이 있다. hasMore로 페이지를 판단한다. 오류는 400 또는 503 DISCLOSURES_UNAVAILABLE.

### DART

- GET /api/dart: 현재 피드. 기능 설정·시간 조건으로 503 disabled 응답이 가능하다.
- GET /api/dart/ranking: 제목 점수순 최대 20개. fetchedAt과 items.
- GET /api/dart/contract?rceptNo=<14자리>: 상세 object, 데이터 부재는 null, 잘못된 번호는 400, 공급자 장애는 503.
- GET /api/dart/history?company=<회사명>: 저장된 공시 최대 50개. 빈 결과는 [].

### 국내 활성 보통주 일봉 gzip 다운로드 — GET /api/public/daily-export/kr

인증·query parameter 없이 호출한다. 호출할 때마다 활성 COMMON_STOCK 마스터, 최신 저장 시가총액 스냅샷, 저장된 최근 일봉을 조회하고 공식 [Node.js zlib 압축 옵션](https://nodejs.org/api/zlib.html#zlib_class_options) 범위의 최대 gzip level 9로 새 `.json.gz` 파일을 만든다. 응답 압축 파일이나 API 결과를 캐싱하지 않으며 외부 시세 API를 호출하거나 DB에 쓰지 않는다. 모든 활성 국내 보통주를 포함하고 종목별 일봉은 최대 20개다. 시가총액 스냅샷이 없으면 `marketCap.value`와 시각 필드는 null일 수 있고, 일봉 캐시가 없으면 `daily.candles`는 빈 배열이다.

압축 해제 후 JSON은 종목 객체 배열이다. 각 항목의 최상위 필드는 `ticker`, `marketCap`, `daily` 세 가지다. ticker는 market/code/name, marketCap은 value/currency/observedAt/fetchedAt, daily는 candles와 latestCandleDate/dataUpdatedAt/returnedCount metadata를 제공한다. 각 봉에는 거래일(YYYYMMDD), OHLC, volume, tradingValue, fetchedAt이 있다. 국내 tradingValue는 공식 저장 컬럼이 있으면 그 값을 쓰고, 구형 스키마에서 컬럼이 없으면 `close × volume`을 사용한다. 파일 이름은 `daily-candles-kr.json.gz`, media type은 `application/gzip`이다. DB 또는 gzip 생성 실패는 503 `DAILY_EXPORT_UNAVAILABLE`이다.

```sh
curl -L https://<host>/api/public/daily-export/kr --output daily-candles-kr.json.gz
```

### 미국 활성 보통주 일봉 gzip 다운로드 — GET /api/public/daily-export/us

국내 endpoint와 같은 응답·압축·오류 계약으로 미국 활성 COMMON_STOCK 전체를 반환한다. US 마스터의 상품 분류·DR 설명 제외 규칙을 적용한다. 파일 이름은 `daily-candles-us.json.gz`다.

```sh
curl -L https://<host>/api/public/daily-export/us --output daily-candles-us.json.gz
```

### 저장 일·주·월봉 — GET /api/public/daily-candles

`format=gzip`을 지정하면 동일한 성공 JSON을 UTF-8 gzip 파일(`application/gzip`)로 반환한다. 기본값은 `format=json`이다. 오류 응답은 JSON이다. 미국 전체 조회는 `market=US&universe=true&pageSize=100`으로 목록의 `page.nextOffset`을 순회한 뒤, 코드를 100개씩 묶어 `market=US&codes=AAPL,MSFT&timeframe=D&limit=300&format=gzip`으로 요청한다. 압축 해제 후 `items[].candles`를 읽는다. 실제 반환 수는 저장된 유효 봉 수에 따라 달라진다.

market 필수: KR, US, KOSPI, KOSDAQ, NAS, NYS, AMS. code 단일 값 또는 codes 최대 100개. timeframe은 D/W/M, limit 기본 120·최대 300. 각 candle은 거래일(YYYYMMDD), OHLC, volume, tradingValue, fetchedAt을 제공한다. 국내(KR/KOSPI/KOSDAQ) tradingValue는 원 단위 거래대금이며, 수집된 KIS `acml_tr_pbmn` 값이 저장된 경우 해당 원문 값을 반환한다. 원문 값이 없는 과거 캐시 행은 `close × volume` 계산값으로 대체되므로 정확한 원문 거래대금과 구분해야 한다. fetchedAt은 해당 봉 데이터의 캐시 갱신 시각이다. 단일 코드 응답의 candles 배열과 metadata.latestCandleDate, dataUpdatedAt, returnedCount를 읽는다. 여러 코드는 각 item에 code, candles와 metadata가 있다. 성공 응답에는 `Server-Timing: pool;dur=<ms>, db;dur=<ms>, app;dur=<ms>`가 포함된다. pool은 DB 연결을 pool에서 기다린 시간, db는 연결 획득 후 client query 왕복시간(서버 실행뿐 아니라 네트워크/결과 수신 포함), app은 라우트 시작부터 응답 본문 직렬화·gzip 생성까지의 전체 서버 처리시간이다. 이 지표들은 PostgreSQL 내부 실행시간과 같지 않다. 인증 없이 조회한다. 잘못된 query는 400 INVALID_QUERY, 저장소 장애는 503 DAILY_CACHE_UNAVAILABLE.

### 기본정보 스냅샷 — GET /api/public/instrument-fundamentals

인증 없이 조회한다. market과 쉼표 구분 codes(1~100개)를 지정한다. 성공 DTO는 {ok, source, market, items}; item에는 code, name, price, changeRate, OHLC, volume, tradingValue, marketCap, listedShares, currency, source, observedAt, fetchedAt가 있다. 오류: 400 INVALID_QUERY, 503 FUNDAMENTALS_UNAVAILABLE.

### 티커 통합 정보 — GET /api/public/market-intelligence

인증 없이 조회한다. 선택 query는 ticker, from, to, limit(기본 50, 최대 100). 날짜는 YYYY-MM-DD이며 from 포함·to 미포함. 성공 DTO는 {ok, query, asOf, instrument, fundamental, rssArticles, bullishArticles, secEvents}. asOf를 원천별 fetched_at, observed_at, published_at과 혼동하지 않는다. 오류: 400 INVALID_DATE, 503 MARKET_INTELLIGENCE_UNAVAILABLE.

### 공시 기반 일별 주가 영향 이벤트 — GET /api/public/market-impact-events

단일 관리 JSON의 `markets.KR`·`markets.US` 이벤트를 운영 DB에서 읽는다. 인증 없이 호출할 수 있으며 읽기 전용이다. Query: `date`(YYYY-MM-DD), `from`·`to`(포함 날짜 범위), `market`(KR/US), `ticker`, `status`, `eventType`, `limit`(기본 100, 최대 500), `cursor`. `date`는 `from`·`to`와 함께 사용할 수 없다. `status`는 `REPORTED`, `CONFIRMED_SCHEDULED`, `ESTIMATED`, `COMPLETED`, `CANCELLED` 중 하나다. `eventType`은 대문자 영숫자/밑줄 형식이다. 다음 페이지 요청에는 동일한 필터와 limit을 유지하고 이전 응답의 `nextCursor`를 전달한다. 응답 item에는 중복 확인용 `eventId`·`eventKey`, 근거·위험·한계, 상세 일정 배열 `keyDates`, 육하원칙 상세 `eventDetails`가 포함된다. 날짜 필터와 정렬은 대표 `eventDate` 기준이다. 같은 사건을 수정할 때는 기존 `eventId`를 유지한다. 방향은 주가 예측이 아니다. 오류: 400 `INVALID_QUERY`, 503 `MARKET_IMPACT_EVENTS_UNAVAILABLE`.

### 공시 이벤트 개별 일정 — GET /api/public/market-impact-event-occurrences

이벤트의 `keyDates` 배열을 일정 발생일별 row로 펼쳐 조회한다. 인증 없는 읽기 전용 API다. Query: `date` 또는 `from`·`to`(포함 날짜), `market`(KR/US), `ticker`, `status`(개별 일정 상태), `eventType`, `limit`(기본 100, 최대 500), `cursor`. `date`와 범위는 함께 사용할 수 없다. 응답은 `occurrenceDate` 내림차순(최신 일정 먼저), eventId·ordinal 오름차순으로 정렬되며, 원본 일정 `keyDate`, 부모 이벤트 필드 및 일정 배열 내 위치 `ordinal`을 포함한다. 같은 날짜에 같은 이벤트의 여러 일정도 별도 row로 유지한다. 커서에는 발생일·eventId·ordinal과 필터가 들어가므로 다음 페이지에도 같은 query 조건을 전달한다. 유효한 `YYYY-MM-DD`가 아닌 `keyDates[].date` 값은 일정 검색 결과에서 제외된다. 오류: 400 `INVALID_QUERY`, 503 `MARKET_IMPACT_EVENT_OCCURRENCES_UNAVAILABLE`.

### 공시 영향 이벤트 작성 가이드 — GET /api/public/market-impact-events/guide

ChatGPT 웹 등 분석 소비자가 국내·미국 공시를 같은 계약으로 분석하고 JSON 변경안을 만들 수 있도록 하는 무인증 읽기 전용 가이드다. Query parameter 없이 호출한다. `guideVersion`은 분석 절차·설명 콘텐츠 버전이고 `schemaVersion`은 가이드 응답 구조 버전이다. 응답은 국내·미국 JSON 배열 경로, 이벤트 enum과 필드 정의, 분석·검증·운영 갱신 순서, Draft 2020-12 형식의 `market-impact-events.v1` JSON Schema, 복사 가능한 `chatgptPromptTemplate`을 제공한다. 이벤트 원본 JSON 계약 변경은 `data/market-impact-event-guide.json`의 schema 및 `eventContract`와 함께 관리한다. 이 endpoint는 안내만 조회하며 파일 또는 운영 DB를 수정하지 않는다. 변경안은 기존 관리 JSON을 갱신하고 배포 importer가 운영 DB에 반영한다.

### 미국 소형주 주식 수 — GET /api/public/us-smallcap-shares

IP당 분당 30회, 프로세스 전체 분당 600회 고정 창 제한이 적용되며 운영 인스턴스별 메모리 제한이다. 기본 시총 상한 USD 100,000,000, limit 기본 100·최대 100. query: ticker, market, minMarketCapUsd, maxMarketCapUsd, minShares, maxSharesExclusive, sharesBasis(sec_latest|reviewed), cursor. ticker와 cursor는 함께 쓸 수 없다. reviewed는 1년 이내 VERIFIED 값만 사용하며 유효한 검토가 없으면 주식 수는 null이다. 반환 item은 market, ticker, companyName, marketCapUsd, priceUsd, fundamentalsFetchedAt, sharesOutstanding, facts, reviewedSharesOutstanding, secCompanyFacts를 가진다. SEC fact의 filing date/accession과 reviewed freshness를 종목별로 확인한다. 429면 Retry-After 준수.

주요 400 코드: INVALID_TICKER, INVALID_MARKET, INVALID_LIMIT, INVALID_MARKET_CAP_RANGE, INVALID_SHARES_RANGE, INVALID_SHARES_BASIS, INVALID_CURSOR, CURSOR_NOT_ALLOWED_WITH_TICKER, CURSOR_FILTER_MISMATCH. 저장소 장애는 503 US_SMALLCAP_SHARES_UNAVAILABLE.

### 미국 상승률 TOP 종목 — GET /api/stock/us/top-rising-chart

미국 NASDAQ(`NAS`), NYSE(`NYS`), NYSE American(`AMS`)의 KIS 상승률 순위에서 거래소별 최대 100개씩 읽는다. 인증 없이 호출할 수 있는 GET이다. KIS 응답 전체를 그대로 내보내지 않고, 공식 마스터의 활성 `COMMON_STOCK` 적격성 및 기존 상품/설정 필터를 적용한 종목만 공개한다.

`kisRankedTop100ByExchange`는 필터를 통과한 종목을 거래소별 KIS 원순위(`kisRank`)로 정렬한다. KIS 순위의 중간 종목이 필터로 제외되면 순위 번호에 간격이 생길 수 있고, 한 거래소 배열은 100개보다 적을 수 있다. `combinedTop100`은 같은 적격 후보를 ticker 중복 제거 후 등락률 내림차순으로 합친다. 이 통합 목록은 각 거래소 KIS 상위 100개 후보의 합집합 기준이지 미국 전체 종목 전수 랭킹은 아니다. `items`는 기존 호환 필드이며 worker 우선순위 순서일 수 있으므로 KIS 원순위 순서가 필요하면 거래소별 필드를 사용한다.

```http
GET /api/stock/us/top-rising-chart
```

query parameter는 없다. 각 종목에는 `market`, `code`, `name`, `rank`, `changeRate`, `rankingVolume`, `rankingTradeValue`, `marketCap` 등이 있다. 거래소별 항목은 원 KIS 순위를 `kisRank`로 명시하고, 통합 항목에는 `combinedRank`가 추가된다. `combinedTop100CandidateCount`는 기존 필터 적용 후 거래소 후보 수이며 중복 제거 전이다. `markets`는 거래소별 KIS 응답 상태, 원천 행 수, 필터 후 행 수, 수집 시각 및 오류/경고 정보를 제공한다. `collectedAt`은 전체 수집 시각, `ageSeconds`는 응답 시점 기준 경과 초, `stale`은 수집 시각을 알 수 없거나 60초를 초과했는지 나타낸다. `complete`는 세 거래소 모두 KIS 원천 100개를 정상 수신했는지 나타내며, 필터 후 결과가 100개 미만이어도 원천 응답이 완전할 수 있다.

정상 응답은 HTTP 200이며 `{ ok, complete, items, kisRankedTop100ByExchange, combinedTop100, combinedTop100CandidateCount, requestedTopN, topNPerExchange, commonStockCount, markets, collectedAt, ageSeconds, stale }` 구조다. `kisRankedTop100ByExchange`는 `NAS`, `AMS`, `NYS` key 아래 각각 배열을 제공한다. 데이터가 없는 경우에도 HTTP 200으로 빈 배열과 `ok: false`를 반환할 수 있다. 수집/처리 예외는 HTTP 502, `US_TOP_RISING_UNAVAILABLE`을 반환한다. 이 엔드포인트는 신규 hydration 데이터를 저장할 수 있으므로 읽기 호출에서 snapshot persistence가 발생할 수 있다.

### 미국 보통주 OBV 다이버전스 — GET /api/scan/us-obv-divergence

KIS 공식 활성 `COMMON_STOCK` 마스터와 저장된 완료 일봉으로 사전 계산한 스냅샷을 읽는다. 이 공개 GET은 외부 API를 호출하거나 데이터를 계산·저장하지 않는다. 인증 없이 호출하며 `tradeEligibility=WATCH_ONLY`를 유지한다.

| Query | 형식/기본 | 규칙 |
|---|---|---|
| page | 정수, 1 | 1~100000 |
| pageSize | 정수, 50 | 1~100 |
| signalType | 문자열, ALL | ALL, BOTH, PIVOT, TREND |
| quality | 문자열, ALL | ALL, HIGH, STANDARD, REVIEW |
| sort | 문자열, priority | priority, liquidity, obv, priceDrop |
| minDollarVolume20d | 숫자, 0 | 음수 불가. 결과 표시만 필터링한다. |

대상은 최신 fundamentals 스냅샷에서 통화가 USD이고 양수 시가총액이 $100,000,000 이하인 활성 공식 미국 보통주다. 응답에는 알고리즘 버전, 미국 동부 기준 기준일, 생성 시각, COMPLETE/PARTIAL 상태, 공식 보통주 수·유효 USD 시총 수·시총 대상 수·캔들 coverage, 계산 파라미터, 경고, 페이지 정보와 후보를 포함한다. 각 후보는 실제 `marketCapUsd` 및 `marketCapObservedAtUtc`, 계산에 사용한 각 봉의 거래일과 갱신 시각을 `candleMetadata`로 제공한다. 시총은 최신 저장 스냅샷이며 실시간 값이 아니다. 액면변경·배당 조정은 독립 검증되지 않았다.

400 `INVALID_QUERY`, 503 `SNAPSHOT_NOT_READY`, `STALE_SNAPSHOT`, `INVALID_SNAPSHOT`, `SNAPSHOT_UNAVAILABLE`을 반환한다. 실제 데이터가 준비되기 전 예시 응답은 만들지 않는다.

## 나머지 공개 GET 경로

다음 GET도 discovery OpenAPI에 포함한다. 각 operation의 query 이름/제약, 응답 유형, 소스 파일은 /openapi.json에서 확인한다. 스캐너별 데이터 최신성·시장 universe·응답 DTO가 다르므로 구조가 같다고 가정하지 않는다.

- DART: /api/dart, /api/dart/ranking, /api/dart/history, /api/dart/contract
- 공시·뉴스: /api/disclosures, /api/stock/news, /api/stock/us/news, /api/stock/us/news-radar
- 운영 캐시·공시 이벤트: /api/public/daily-candles, /api/public/instrument-fundamentals, /api/public/market-intelligence, /api/public/market-impact-events, /api/public/market-impact-events/guide, /api/public/us-smallcap-shares
- KIS 공개 시세·수급: /api/kis/detection-candidates, /api/kis/detection-scan, /api/kis/financial-ratios, /api/kis/investment-opinion, /api/kis/intraday-mvp, /api/kis/investor-flow, /api/kis/market-flow, /api/kis/market-funds, /api/kis/market-investor-flow, /api/kis/program-flow, /api/kis/us-industry, /api/kis/us-ranking, /api/kis/us-search
- 국내 탐지: /api/scan/daytrade, /api/scan/kr-accumulation, /api/scan/kr-bollinger-rebound-ema9-rvol-avg, /api/scan/kr-bollinger-rebound-rvol, /api/scan/kr-ema9-rvol, /api/scan/kr-ema9-touch-rvol
- 미국 탐지: /api/scan/us-accumulation, /api/scan/us-daily-sideways-obv-adl, /api/scan/us-obv-divergence, /api/stock/us/ams-scout, /api/stock/us/dmi, /api/stock/us/macd, /api/stock/us/mfi-oversold
- 종목·시장: /api/stock/chart, /api/stock/kr/top-rising-chart, /api/stock/lookup, /api/stock/us/top-rising, /api/stock/us/top-rising-chart
- 레거시: /api/automation-settings는 Deprecation=true로 표시된다. 새 연동에서 이 endpoint에 의존하지 않는다.

`GET /api/scan/daytrade?market=KR|US&limit=30`은 완료 일봉 RVOL ≥2 및 최신 완료 KIS 60분봉 종가 ≥EMA(10)을 통과한 활성 보통주 후보를 반환한다. 일봉 EMA 추세, 양봉, OBV·ADL은 설명용 진단이며 필수 필터가 아니다. `limit`은 결과 수 상한이다. `limit=1`은 동기 조회하고, `limit=2..100`은 전체 후보 스캔이 60초 프록시 제한을 넘지 않도록 백그라운드 작업을 예약해 HTTP 202와 `Retry-After: 10`을 반환할 수 있다. 같은 URL을 반복 요청하면 진행 상태를 확인하고 완료 후 HTTP 200 결과를 받는다. 후보군을 소진하거나 limit에 도달할 때까지 탐색하며, `candidateScanCount`, `allCandidatesScanned`, `resultLimitReached`, `rvolBelowThresholdCount`, `sixtyMinuteApiFailureCount`로 검색 범위와 누락 원인을 확인한다. RVOL은 기준봉을 제외한 직전 20개 완료 일봉 평균 대비 최신 완료 일봉 거래량이다. 미국 일봉은 정규장 16:00 ET, 국내 일봉은 15:30 KST 이후에 갱신된 당일 봉을 완료봉으로 인정하며, 미국 60분봉은 KIS 현지시각으로 10:00~15:00 ET의 완성봉을 평가한다. 세부 조건은 [`단타 종목 탐지 설계`](./manuals/DAYTRADE_DETECTION_DESIGN.md)를 참고한다.

`GET /api/scan/intraday-rvol-ema10?market=KR|US|ALL`은 **“RVOL2 60분 EMA10 스캐너”**라는 별칭으로도 찾을 수 있다. LLM 호출 예: “RVOL2 60분 EMA10 스캐너에서 국내 종목 찾아줘.” 기준은 최신 완료 일봉 거래량이 직전 20개 완료 일봉 평균의 2배 이상이고, 최신 완료 60분봉 종가가 60분 EMA10 이상인 것이다. `market` 기본값은 `ALL`이며, 국내는 최신 24시간 이내 시총 스냅샷 기준 300억 원 초과 활성 보통주만 포함한다. 공개 API 계약 검색에서 `GET /api/public/api-manual?q=RVOL2`로 이 operation을 찾을 수 있다. 응답의 `criteria`, `candle`, `dailyCandle` metadata로 적용 기준과 실제 봉 시각·갱신시각을 확인한다.

## 외부 AI 호출 절차

1. /openapi.json을 읽고 operation이 GET이며 x-access-classification이 public-read-candidate 또는 public-kis-data인지 확인한다. 공개 operation에는 인증 요구가 없다.
2. x-code-path와 이 문서에서 query 기본값, enum, 상한, 상태 코드를 확인한다. 생성된 discovery OpenAPI의 응답 schema는 일반 object이므로 모든 route의 response DTO를 완전히 보장한다고 가정하지 않는다.
3. URL encode 후 요청하고 x-request-id, HTTP status, JSON body를 보존한다.
4. 기사·공시 분석은 원문 링크와 실제 반환된 원문 텍스트만 근거로 쓴다. METADATA_ONLY를 본문 근거로 추론하지 않는다.
5. 빈 배열, null, 최신성 metadata, 오류 status를 각각 구분해 전달한다.

## 표준 및 프로젝트 근거

- [OpenAPI Specification 3.1.1](https://spec.openapis.org/oas/v3.1.1.html)
- [Next.js 15 Route Handlers 공식 문서](https://nextjs.org/docs/15/app/getting-started/route-handlers-and-middleware)
- API 권한·검증·응답의 프로젝트 기준은 OpenAPI operation의 x-code-path와 현재 app/api/**/route.ts 코드다.
