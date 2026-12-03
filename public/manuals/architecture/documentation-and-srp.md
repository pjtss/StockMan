# 문서 관리·SRP 검증 기준

## 목적

이 문서는 프로젝트 문서가 어디에 있어야 하는지와 코드의 단일 책임 경계가 실제로 지켜지는지 검증하는 기준이다. 설계 문서만 존재하는 상태를 구현 완료로 간주하지 않으며, 코드·테스트·운영 절차가 함께 확인되어야 한다.

## 문서 구조

| 영역 | 위치 | 담당 내용 |
|---|---|---|
| 아키텍처 | `docs/architecture/` | 모듈 경계, 데이터 흐름, DB 구조 |
| 개발 | `docs/development/` | 코딩·테스트·마이그레이션 규칙 |
| 운영 | `docs/operations/` | 배포·스케줄·장애 대응 |
| API | `docs/api/` | 외부 API 노출 정책·route 인벤토리·기능별 API 계약 |
| 분석 기록 | `docs/company-analysis/` | 시장별 기업 dossier와 다국가 RSS 날짜별 분석 아카이브를 분리 관리 |
| 검증 자료 | `docs/fixtures/` | 계약 버전·출처 분류가 지정된 재현용 JSON fixture와 schema |
| 공식 참고 | `docs/official/`, `docs/references/` | KIS·DART·SEC 공식 문서와 원본 보관 기준 |
| 기능 설계 | `docs/design/`, 레거시 루트 `docs/*.md`·독립형 `docs/*.html` | 기능별 계약과 사용자 동작 |
| 변경 이력 | `Development.md`, `DEVELOPMENT_LOG.md` | 구현·검증·운영 변경 기록 |

분류별 진입점은 [아키텍처](/manuals/architecture/README.md), [기능 설계](/manuals/design/README.md), [개발](/manuals/development/README.md), [운영](/manuals/operations/README.md), [API](/manuals/api/README.md), [기업 분석](/manuals/company-analysis/README.md), [검증 fixture](/manuals/fixtures/README.md), [공식 자료](/manuals/official/README.md), [참고 문서](/manuals/references/README.md) 인덱스에서 제공한다.

새 문서는 하나의 분류를 소유 분류로 정하고 해당 하위 README에 연결한다. 최상위 `docs/README.md`에는 분류표와 공통 discovery 경로만 유지한다. 레거시 루트 `docs/*.md`·`docs/*.html`도 아키텍처·설계·운영·API·참고 인덱스 중 정확히 하나가 소유해야 하며, 카탈로그 검사가 누락·중복 소유를 검출한다. 현재 동작 문서와 제안 문서는 제목과 상태를 구분한다. 비밀값과 실제 API 키·웹훅은 문서에 저장하지 않는다.

## 문서 인덱싱 흐름

문서 검색의 정본은 `docs/` 아래 원본 파일이다. `docs/README.md`는 사람을 위한 분류와 주요 진입점을 제공하고, `public/document-catalog.json`은 검색 API와 LLM discovery가 사용하는 검색 산출물이다. `public/manuals/`는 공개 정책을 통과한 모든 Markdown·HTML·JSON·CSV와 검토된 공식 Office 참고 문서의 발행본이므로 카탈로그보다 범위가 넓다. 크기 때문에 검색에서 제외한 문서와 연결된 JSON/CSV 산출물도 발행본에 포함한다. 발행본은 직접 편집하지 않는다. 인증·보안 전용 문서, 내부 route inventory, 대용량 로컬 캐시, 환경변수·credential 설정을 포함한 로컬 운영 문서, 개인 입력 원자료는 `scripts/document-publication-policy.json`에서 공개 제외 사유와 함께 관리한다. Office 문서는 형식별 검토 후 명시적으로 포함하며, 분류되지 않은 파일은 문서 검사를 실패시킨다. 문서 검사기는 구조화 민감 필드·할당형 비밀값·개인키·웹훅 및 일부 공급자 토큰 형식(현재 GitHub·AWS·Google Cloud·Stripe·Slack·Telegram)을 차단하지만 범용 DLP를 대체하지 않으므로 수동 보안 검토를 함께 수행한다. `npm run build`의 prebuild와 OCI 배포 검증이 카탈로그·매뉴얼 생성 및 실제 응답을 확인한다.

문서를 추가·이동·삭제하거나 제목, 요약, 링크를 바꿀 때는 다음 순서로 반영한다.

1. 문서 하나의 변경 목적과 소유 분류를 정하고, 같은 내용을 이미 다루는 정본이 있는지 확인한다. 반복되는 보고서·분석 자료는 기존 유형의 하위 인덱스에 연결해 최상위 인덱스가 개별 결과 목록으로 비대해지지 않게 한다.
2. 원본 문서의 제목과 첫 설명 문단을 검색어만으로도 구분되게 작성한다. 제목은 카탈로그 안에서 서로 구분되며 문서 주제, 대상 시장·기능, 문서 성격을 식별할 수 있어야 한다. 첫 설명 문단이 없으면 첫 목록 항목이 검색 요약으로 사용되므로, 문서 의미와 맞지 않는 목록보다 `catalog-description` 주석으로 짧은 요약을 제공한다.
3. 해당 분류의 `README.md`에서 탐색 경로를 갱신한다. 최상위 `docs/README.md`는 분류를 새로 추가할 때만 수정한다. 다른 문서에서 참조하는 문서는 상대 링크로 연결하고, 원문을 복제하지 않는다.
4. `npm run docs:catalog:generate`로 검색 카탈로그와 전체 공개 문서의 `public/manuals/` 발행본을 생성한다. 발행 Markdown 안에서 발행 대상 문서를 연결하면 절대 `/manuals/...` 경로로 변환하고, `public/` 정적 자산은 공개 루트 URL로 변환한다. 발행 범위 밖의 로컬 코드·데이터·문서 링크는 클릭 가능한 잘못된 상대 경로로 남기지 않고 링크 텍스트를 보존한다. 생성 파일을 직접 편집하거나 생성 전후 산출물만 별도로 수정하지 않는다.
5. `npm run docs:catalog:check`로 카탈로그 최신성, 문서 식별자, 관련 문서 연결, 전체 Markdown·HTML 원본의 상대 로컬 링크 유효성, 발행본 동기화와 발행본 내부 상대 링크 유효성을 확인하고, 작업 범위에 따라 `npm run docs:check`를 실행한다. 크기 제한·로컬 전용으로 발행에서 제외된 문서도 원본 링크 무결성 검사는 계속 적용한다.

카탈로그는 제목·요약·분류를 우선 검색 단위로 삼는다. 각 항목의 `indexUrl`은 가장 가까운 소유 README를 가리키며, 본문에서 연결한 상세 문서는 `related`로 별도 제공한다. `related`는 검색 응답의 크기를 제한하기 위해 문서당 최대 20개만 제공하고 전체 목차는 해당 README에 보존한다. 날짜별 운영 Markdown·독립 HTML 보고서와 기업 분석 dossier는 검색 대상으로 유지하되 개별 파일을 최상위 README에 모두 나열하지 않고 안정적인 하위 README에서 집계한다. `company-analysis/rss/` 날짜별 분석과 `operations/debug-history/` 요청별 원시 진단 기록은 로컬 전용이며 공개 카탈로그에 넣지 않는다. 문서 카탈로그 검사는 발행 가능한 기업 분석·운영 Markdown과 HTML이 검색 범위에서 빠지지 않았는지 확인한다. 크기 제한으로 검색에서 빠지는 문서는 가장 가까운 README에 직접 링크해야 하며, 이 연결도 검사 대상이다. CSV·임의 JSON 등 대량 산출물은 용량과 민감도에 따라 원본 인덱스 링크 또는 상위 보고서를 통해 찾게 한다. 삭제·이동된 문서가 기존 카탈로그에 남거나 발행 경로가 고아로 남지 않도록 생성 및 검사 결과를 함께 확인한다.

문서 변경을 마칠 때는 다음 항목을 작업 로그에 기록한다: 목적과 범위, 원본·인덱스·생성 산출물의 변경 여부, 실행한 검사와 결과, 커밋·푸시·배포 여부. 문서 구조에서 발견한 반복 문제는 해당 분류의 인덱스나 검증 절차에 연결해 재발을 줄인다.

## SRP 경계

| 책임 | 허용 위치 | 금지되는 혼합 |
|---|---|---|
| HTTP 입력·인증·응답 | `app/api/**/route.ts` | 지표 계산, 장시간 수집, 직접적인 복합 SQL |
| 화면 상태·렌더링 | `components/` | DB 연결, 서버 비밀값, 외부 API 직접 호출 |
| 도메인 계산·판정 | `lib/*screener*`, `lib/*indicator*` | HTTP 요청/응답 형식 |
| 외부 API 수집·파싱 | `lib/*client*`, `lib/kis*`, `lib/sec*`, `lib/dart*` | 화면 전용 상태와 알림 전송 |
| 저장소 | `lib/*repository*`, DB 경계 모듈 | 도메인 판정과 사용자 화면 렌더링 |
| 전송 | `lib/discord*`, `lib/push*` | 원본 수집과 지표 계산 |
| 오케스트레이션 | `lib/*pipeline*`, `lib/*job*`, cron | 세부 파서·전송 구현의 중복 |

라우트는 입력 검증과 애플리케이션 서비스 호출까지만 담당한다. 컴포넌트는 API를 통해서만 서버 기능을 사용한다. KIS 인증·throttle, 캐시 저장, 지표 계산, 알림 전달은 각각의 공통 모듈 경계를 우회하지 않는다.

## 변경 시 필수 산출물

1. 책임이 바뀐 코드와 대응 문서를 같은 변경 세트에서 수정한다.
2. 외부 API·DB·오케스트레이션 변경에는 관련 단위 테스트를 추가하거나 갱신한다.
3. 오류 수정은 `docs/ERROR_HANDLING.md`에 원인·영향·수정 위치·검증 결과를 기록한다.
4. DB 변경은 새 Flyway migration으로만 추가하고 `docs/architecture/database-schema.md`를 갱신한다.
5. 검증은 `npm run typecheck`, `npm run docs:check`, 관련 테스트, 필요 시 `npm run build` 순서로 수행한다.

## 현재 점검 결과

- 최신 현재 상태 기준서는 [`current-system-reference.md`](/manuals/architecture/current-system-reference.md)다. 구조·정책·SRP 판단의 출발점으로 사용한다.
- 상세 책임·의존성·검증 증거는 [`system-module-catalog.md`](/manuals/architecture/system-module-catalog.md)에서 책임별로 나누어 관리한다. 이 문서가 전체 원칙을, 카탈로그가 파일군과 변경 촉발 조건을 담당한다.

- 문서 진입점: 충족 (`docs/README.md` 및 `architecture/`, `design/`, `development/`, `operations/`, `company-analysis/`, `fixtures/`, `references/` 분류별 README).
- 분석 기록 경계: 시장별 회사 dossier와 다국가 RSS 링크 분석 기록을 하위 인덱스로 분리한다 (`docs/company-analysis/{kr,us,rss}/README.md`).
- 공식 문서 보관 경계: 충족 (`docs/official/`, `docs/references/`).
- 코드 책임 분류: 충족하는 구조가 있으나, 대형 UI·통합 모듈은 기능 추가 시 분리 후보로 계속 점검한다.
- 자동 검증: 필수 문서 진입점과 migration 파일명은 `scripts/check-docs.mjs`가 검사하고, `docs/api/document-catalog.mjs check`가 카탈로그·발행본 동기화, 전체 Markdown·HTML의 상대 로컬 링크, 루트 문서의 단일 하위 인덱스 소유, 발행 가능한 운영·기업 분석 문서 coverage, 대용량 문서의 소유 README 연결을 검사한다.

이 문서는 특정 파일의 크기만으로 SRP 위반을 판정하지 않는다. 책임이 둘 이상으로 분리되어야 하는 근거가 있고, 테스트 가능한 경계가 필요한 경우에만 분리한다.

## 문서 자체의 SRP

문서도 하나의 변경 이유만 가져야 한다.

- `current-system-reference.md`: 전체 실행 경계·데이터 흐름·불변식
- `system-module-catalog.md`: 책임별 모듈·의존성·분리 백로그
- `code-structure.md`: 디렉터리와 파일 배치 규칙
- `external-request-boundaries.md`: 외부 요청 공통 계약
- 기능별 설계서: 특정 기능의 정책과 사용자 계약
- 운영 문서: 배포·장애·지속 개선 절차

새 문서가 기존 문서의 책임을 복제하면 인덱스에 추가하기 전에 어느 문서를 권위로 삼을지 결정한다. 동일 내용을 여러 문서에 복사하지 않고 링크로 연결한다.
