# 외부 API 문서 구조와 유지 기준

## 외부 배포 파일

- 사용자·AI용 상세 한국어 매뉴얼: [`/api-reference.md`](../../public/api-reference.md)
- AI discovery index: [`/llms.txt`](../../public/llms.txt)
- 구조화 문서 카탈로그: 개별 검색은 `GET /api/public/document-catalog?q=키워드&category=operations&limit=10`, 전체 탐색은 [`/document-catalog.json`](../../public/document-catalog.json). `format`은 `md`·`json`·`html`을 구분한다. `id`는 저장소 상대 경로에서 지원 확장자를 제거하고 구분 문자를 `-`로 정규화한다. 검색 결과 `indexUrl`은 소유 인덱스, `related`는 문서별 최대 20개의 본문 연결이다.
- Swagger식 공개 API 계약 검색: `GET /api/public/api-manual`
- 발행 문서 원문: `/manuals/...`는 공개 제외 정책을 통과한 `docs/`의 모든 Markdown·HTML·JSON·CSV와 검토를 통과한 Office 참고 문서에서 생성한다. 검색 카탈로그에 들지 않는 대용량 JSON/CSV 및 Markdown도 발행본에는 포함하고, 문서나 README에서 연결되는 탐색 경로를 요구한다. Office 참고 문서는 수동 검토 목록으로 관리하고 ZIP 내부 XML의 인증정보·외부 링크·활성 삽입 파트를 검사한다. 발행 Markdown의 내부 링크는 공개된 문서 URL 또는 `public/` 정적 경로로 다시 쓰며, 발행 범위 밖 로컬 코드·데이터·문서는 링크를 제거하고 표시 문구를 보존한다.
- 문서 발행 제외 정책은 `scripts/document-publication-policy.json`에서 관리한다. 환경·인증 정보가 있는 문서와 로컬 사용자 자료는 카탈로그 및 `public/manuals/`에 넣지 않으며, 배포 검증은 일반 문서 응답과 정확 제외 문서의 HTTP 404를 확인한다.
- OpenAPI 3.1.1 JSON: [`/openapi.json`](../../public/openapi.json)
- 전체 route method/access/source 인벤토리: [`route-inventory.json`](./route-inventory.json)

## 기능별 API 계약 원문

- [KIS 종목 탐지 API 카탈로그](../KIS_DETECTION_API_CATALOG.md) · [상장 일정 API](../LISTING_SCHEDULE_API.md)
- [SEC·RSS 이벤트 공개 API](../stockman-events-api.md)

새 route의 외부 공개 여부와 OpenAPI 반영은 아래 공개 범위 결정 및 생성 절차를 따른다. 이 문서들은 API별 계약 설명이고 `public/api-reference.md`와 OpenAPI JSON의 대체물이 아니다.

무인증 POST는 외부 읽기 전용 OpenAPI에 포함하지 않더라도 숨은 문서 경계가 되지 않도록 `public/api-reference.md`의 「무인증 POST API」에 모든 공개 경로를 기록한다. route inventory의 POST 전체를 실제 핸들러 인증 검사와 대조하며, 예약 인증·Discord 서명·사용자 세션/증명값이 필요한 경로는 공개 무인증 목록에서 제외한다. Telegram webhook은 secret 환경변수가 비어 있으면 인증 검사가 생략되는 구현 조건을 매뉴얼에 표시한다.

Next.js `public/` 파일은 동일 경로에서 정적으로 제공한다. OpenAPI `servers`는 `/` 상대 경로를 쓰므로 로컬·스테이징·운영 도메인에 주소를 하드코딩하지 않는다. 실제 프로젝트 계약은 각 operation의 `x-code-path`와 현재 `app/api/**/route.ts` 구현이다.

API path는 현재 `/api`이며 major version prefix는 없다. OpenAPI `info.version`은 문서 버전이며 API endpoint version으로 해석하지 않는다.

미국 상승률 순위는 무인증 `GET /api/stock/us/top-rising-chart`로 제공한다. `items`는 NAS·AMS·NYS 각 거래소 최대 100개 후보를 보통주 필터 후 합친 목록이고, `combinedTop100`은 이 후보 집합에서 ticker 중복을 제거해 상승률순으로 자른 통합 상위 100개다. 호출 예시·응답 필드·신선도·부분/실패 응답은 [`public/api-reference.md`](../../public/api-reference.md)의 “미국 상승률 TOP 종목” 항목을 따른다.

## 공개 범위 결정

외부 공개 범위는 무인증 데이터 조회를 기본으로 한다. 일반 snapshot write 및 KIS realtime 승인키 발급 GET은 `read-with-side-effect`로 분류해 공개 명세에서 제외한다. 단, 사용자가 공개 대상으로 지정한 KIS 시세·시장 데이터 GET 11개는 `public-kis-data`로 별도 분류해 OpenAPI와 API 매뉴얼에 포함한다. 해당 라우트는 응답 데이터와 요청 시각을 내부 신호 snapshot에 기록할 수 있으며, 호출자 인증은 요구하지 않는다. KIS 자격증명·계정·주문·realtime 승인키 발급은 공개 대상이 아니다. URL query에 서명 토큰을 싣는 다운로드 경로는 `signed-link`로 분류한다. 로그인·개인정보, 관리자, debug, cron, internal, webhook, 일반 쓰기/작업 실행 route는 public OpenAPI에 넣지 않는다. 무인증 POST는 OpenAPI에 넣지 않고 `public/api-reference.md`에 별도 문서화한다. 경로/메서드 전체는 inventory에 유지한다.

외부 공개 OpenAPI에 포함되는 GET은 호출자 인증이 없어야 한다. KIS 데이터 GET의 내부 snapshot 기록은 허용된 부수효과이며, 그 외 사용자·관리자 정보, 내부 진단, 작업 실행 및 승인키 발급 route는 공개 명세에서 제외한다. 일봉 갱신 POST는 읽기 OpenAPI 밖에서 문서화하며, 시장별 최소 1시간 cooldown, 공용 cron/action 분산 잠금, 운영 활성화 설정을 적용한다. API surface 감사는 공개 GET의 요청자 인증, 공개 KIS 경로 allowlist 이탈, 허용목록 밖 공개 action, cron/action 간 잠금 키 불일치를 실패 처리한다.

인벤토리의 `service-bearer`는 내부·운영 전용 분류로만 남길 수 있으며 외부 읽기 전용 GET 명세에 포함할 수 없다.

## 생성·감사

`scripts/api-surface.mjs`는 `app/api/**/route.ts`의 exported HTTP methods, path, 제한적 인증/side-effect 표식을 읽어 inventory와 public GET OpenAPI operation을 만든다.

미국 OBV 다이버전스 공개 `GET /api/scan/us-obv-divergence`는 사전 계산 DB 스냅샷만 읽는다. 계산·쓰기 작업은 `POST /api/cron/us-obv-divergence-snapshot`에서 cron secret으로 보호하고 외부 OpenAPI에는 GET만 노출한다. 응답·query 계약은 [`public/api-reference.md`](../../public/api-reference.md)의 OBV 항목과 API surface generator의 응답 schema를 함께 갱신한다.

공시 영향 이벤트의 분석·JSON 작성 계약은 무인증 `GET /api/public/market-impact-events/guide`에서 구조화 JSON으로 제공한다. `data/market-impact-event-guide.json`을 해당 응답의 단일 원본으로 관리하고, `guideVersion`과 `schemaVersion`을 분리해 안내 콘텐츠 변경과 응답 구조 변경을 구분한다. 이벤트 조회 API와 guide API는 모두 무인증 읽기 전용이며, 저장은 관리 JSON 변경 후 기존 배포 importer 경로로 운영 DB에 upsert한다.

공시 이벤트 조회는 `status`·`eventType` 필터와 keyset `cursor` 페이지네이션을 제공한다. 다음 페이지 요청에는 같은 필터와 `limit`을 유지하고 응답 `nextCursor`를 전달한다. 응답 item은 `keyDates` 및 `eventDetails`도 포함한다. 개별 일정 발생일을 검색할 때는 `/api/public/market-impact-event-occurrences`를 사용한다. 이 API는 `keyDates`를 발생일별 row로 펼쳐 날짜·일정 상태·시장·티커·이벤트 유형 필터와 독립적인 keyset 페이지네이션을 제공한다.

공시 영향 이벤트 중복 방지는 `eventId`와 별도의 자연 키 `(market, sourceType, sourceId, ticker, eventType, eventKey)`를 사용한다. importer는 입력 JSON 내 자연 키 중복 및 운영 DB의 다른 eventId와의 충돌을 쓰기 전에 거부하고, V164 unique index는 동시 importer 실행까지 막는다. 독립 사건 여러 개가 한 공시에 있으면 `eventKey`를 각각 명시한다.

    npm run docs:api:generate
    npm run audit:api-surface
    npm run docs:catalog:generate
    npm run docs:catalog:check

생성 전후 다음을 검토한다.

1. 신규 API의 실제 입력 검증, 인증, 사용자별 데이터 여부, DB write와 외부 action을 확인한다.
2. route access 분류가 부정확하면 `accessFor`의 규칙을 보완한다. 자동 분류는 검토를 대신하지 않는다.
3. 공개 GET의 query validation, 응답 예시/schema, 오류 코드와 freshness metadata를 `public/api-reference.md`에 기술한다.
4. 새 API는 필요하면 OpenAPI operation의 manual schema 보강을 반영하고, OpenAPI spec을 OpenAPI 공식 문서 기준으로 확인한다.
5. route 추가·변경·삭제 때 inventory와 OpenAPI를 재생성한 뒤 audit을 실행한다.
6. `npm run deploy:verify`는 실제 standalone package에 discovery 파일을 복사해 HTTP로 읽을 수 있는지 검증한다.

## 현재 한계와 다음 개선

- OpenAPI generator는 query key 이름을 코드에서 추출하지만, 모든 복잡한 타입·조건부 필수성·응답 DTO를 정적으로 알아낼 수는 없다. 현재 문서에 상세 계약이 명시되지 않은 endpoint는 소스 경로를 기준으로 확인해야 하며, 생성된 generic object 응답 schema를 완전 계약으로 해석하면 안 된다.
- 인증 없이 열려 있는 read route에 전역 API quota/key가 적용되지는 않는다. route별 현재 제한은 구현에 따르며, 공통 public API rate limit 및 운영 key 발급·회수 정책은 별도 후속 설계다.
- CI에 `npm run audit:api-surface`를 연결해 route drift를 자동 검출한다.

## 공식 문서

- [OpenAPI Specification 3.1.1](https://spec.openapis.org/oas/v3.1.1.html)
- [Next.js 15 Route Handlers](https://nextjs.org/docs/15/app/getting-started/route-handlers-and-middleware)
