# StockMan 문서 인덱스

프로젝트 문서의 원본은 `docs/`에 둔다. 이 페이지는 분류별 진입점과 공통 탐색 경로를 제공하며, 문서별 상세 링크는 소유 분류의 하위 인덱스에서 관리한다.

## 분류별 인덱스

| 분류 | 범위 | 인덱스 |
|---|---|---|
| 아키텍처 | 시스템 구조, 모듈 경계, 데이터 흐름 | [아키텍처](./architecture/README.md) |
| 기능 설계 | 단일 기능 계약·화면·사용자 동작 | [기능 설계](./design/README.md) |
| 개발 | 코딩·테스트·마이그레이션 규칙 | [개발](./development/README.md) |
| 운영 | 배포·스케줄·장애 대응·결과 보고서 | [운영](./operations/README.md) |
| API | 외부 공개 API와 기능별 호출 계약 | [API](./api/README.md) |
| 기업 분석 | 국내·미국 dossier와 다국가 RSS 아카이브 | [기업 분석](./company-analysis/README.md) |
| 검증 fixture | 버전 관리 JSON 계약·합성 입력·schema | [검증 fixture](./fixtures/README.md) |
| 공식 자료 | DART·SEC·KIS 등 제공자 명세와 출처 | [공식 자료](./official/README.md) · [참고 자료](./references/README.md) |
| 변경 기록 | 구현·검증·운영 이력 | [Development.md](../Development.md) · [DEVELOPMENT_LOG.md](../DEVELOPMENT_LOG.md) |

설계·운영 기록이 루트 `docs/*.md` 또는 독립형 `docs/*.html`에 남아 있는 경우에도 해당 하위 인덱스에서 주제별로 찾을 수 있다. 문서 추가 시 최상위 README에 개별 파일을 반복 등록하지 않는다. 새 분류나 별도 아카이브를 만들 때만 분류표를 갱신한다.

## 검색·발행 경로

- 사람과 LLM 모두 우선 [문서 검색 API](../app/api/public/document-catalog/route.ts)를 `q`와 `category`로 조회한다. 응답의 `url`은 원문, `indexUrl`은 소유 분류 인덱스다.
- [전체 JSON 카탈로그](../public/document-catalog.json)는 넓은 탐색에 사용한다. 관련 문서는 항목당 최대 20개이며, 전체 목록은 각 분류 README에 둔다.
- [배포 문서 메뉴얼](../public/manuals/README.md)은 발행본 진입점이고, [API 문서·OpenAPI 안내](./api/README.md)는 외부 읽기 API의 정본 경로다.
- 검색 자동 발견은 [`llms.txt`](../public/llms.txt)를 따른다. `public/manuals/`와 카탈로그 JSON은 `docs/` 원본에서 생성하므로 직접 편집하지 않는다.

문서 이동·삭제·제목·요약·링크 변경은 [문서 인덱싱 흐름](./architecture/documentation-and-srp.md#문서-인덱싱-흐름)에 따라 카탈로그를 재생성하고 검사한다. 로컬 전용 RSS 개별 분석 자료는 발행 카탈로그에 넣지 않는다.
