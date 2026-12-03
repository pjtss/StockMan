# 프로젝트 문서 아키텍처 평가

## 목적과 범위

2026-12-01 체크아웃에서 문서의 정본 위치, 분류 인덱스, 검색·발행 산출물, 자동 검증, 변경 기록의 연결을 점검했다. 애플리케이션 코드와 데이터 모델의 도메인 아키텍처 평가는 범위에 포함하지 않는다. 개인 조사 산출물과 작업 중인 변경은 이동·삭제하지 않았다.

## 현재 문서 흐름

```text
docs 원본 ──> 분류별 README ──> 문서 카탈로그 / 공개 manuals
    │                 │                    │
    └──── 문서 관리 기준 ── check-docs ────┘
                         │
                  DEVELOPMENT_LOG
```

- `docs/README.md`가 분류와 검색 경로를 제공하고, architecture·design·development·operations 등 하위 README가 문서 소유권과 상세 탐색을 맡는다.
- `docs/api/document-catalog.mjs`가 문서 카탈로그와 `public/manuals/`를 생성하고, 카탈로그 최신성·링크·발행 정책을 검사한다.
- `scripts/check-docs.mjs`는 필수 진입점, 로그 계약, API/공시 문서 불변식, 마이그레이션 파일 이름 및 운영 스키마를 한 실행 경로에서 검사한다.
- `docs/architecture/documentation-and-srp.md`가 분류·인덱싱 절차를 설명하고, `DEVELOPMENT_LOG.md`가 날짜별 변경 근거를 보관한다.

## 평가 결과

| 영역 | 상태 | 근거와 영향 |
|---|---|---|
| 사람용 분류와 소유 인덱스 | 양호 | 최상위 README는 진입점이고 상세 목록은 하위 README가 소유한다. 레거시 `docs/*.md`도 소유 인덱스가 있어 폴더 구조와 탐색 경로가 연결된다. |
| 검색·발행 파이프라인 | 양호 | 카탈로그 생성/검사가 전용 모듈에 모이고 원본과 생성본 경계가 문서화되어 있다. 현재 check는 463개 문서·8개 범주를 확인했다. |
| 분류 범위와 루트 문서 | 개선 필요 | `docs/` 밖의 `Pages.md`, `Env.md`, `PROJECT_DESIGN.md`, `Development.md`는 문서 포털의 일반 카탈로그 범위 밖이다. 역사 문서·환경 안내·기능 인벤토리 중 무엇이 정본인지 현재 인덱스만으로 결정하기 어렵고, 유사 내용의 중복·노후화가 조용히 남을 수 있다. |
| 검증 책임 경계 | 개선 필요 | `scripts/check-docs.mjs` 한 파일이 문서 구조 외에 공시 fixture, 마이그레이션, DB 운영 스키마 계약까지 검사한다. 문서 탐색 규칙의 작은 변경도 비문서 도메인 실패에 가려질 수 있다. |
| 검증 결과 | 부분 통과 | `node docs/api/document-catalog.mjs check`는 통과했다. `node scripts/check-docs.mjs`는 `Duplicate migration versions: 180`에서 중단되어 나머지 문서 및 스키마 검사는 이번 실행에서 증명되지 않았다. 두 파일 `V180__remove_user_action_event_metadata.sql`, `V180__kr_daily_candle_trading_value.sql`이 중복으로 확인됐다. |
| 변경 추적 | 양호하나 탐색 비용 있음 | `DEVELOPMENT_LOG.md`는 세부 근거를 보존하지만 누적 문서가 매우 길다. 현재는 개선 과제 ID와 다음 작업을 요구하는 로그 계약이 있으므로, 별도 요약 문서를 만들기보다 그 계약을 유지하고 주제별 운영 정본으로 연결하는 편이 적절하다. |

## 반영한 개선

- 이 평가를 아키텍처 분류의 독립 문서로 기록하고 `docs/architecture/README.md`에서 찾을 수 있게 했다.
- 결함을 단정적인 목록으로 남기지 않고, 관찰된 현재 증거와 검증하지 못한 범위를 분리했다. 특히 카탈로그 검사 성공이 전체 문서 검증 성공을 뜻하지 않음을 명시했다.

## 후속 개선 순서

1. 루트 문서 네 개의 상태를 하나씩 결정한다. 현행 정본이면 `docs/`의 소유 분류로 이전하고 기존 링크를 갱신한다. 역사 기록이면 날짜·기준 시점을 명시하고 보관 경로를 정한다. 폐기 후보는 참조처와 중복 여부 확인 후 별도 정리한다. 이번 점검에서는 내용을 임의로 이동하거나 삭제하지 않았다.
2. 문서 인덱스·카탈로그 검사를 `document-catalog.mjs check` 중심으로 독립 실행할 수 있게 유지하고, `check-docs.mjs`의 도메인별 계약을 별도 검사 모듈로 점진 분리한다. 각 gate가 실패해도 다른 gate 결과가 함께 보이도록 실행 순서를 조정한다.
3. 마이그레이션 V180 충돌은 두 SQL의 적용 여부와 Flyway 운영 이력을 먼저 대조한 뒤 별도 DB 변경 절차로 해결한다. 문서 아키텍처 작업에서 마이그레이션 파일명을 임의 변경하지 않는다.
4. 분류·발행·검증 경로를 바꿀 때 현재 평가표와 문서 관리 기준의 근거를 갱신한다. 분기별로 루트 문서 잔존, 카탈로그 범위, gate 독립 실행성을 다시 확인한다.

## 확인 방법

- 카탈로그·발행 무결성: `node docs/api/document-catalog.mjs check`
- 통합 문서·도메인 gate: `node scripts/check-docs.mjs`
- 변경 파일 whitespace: `git diff --check`

검토 근거는 [`DEVELOPMENT_LOG.md`](../../DEVELOPMENT_LOG.md)의 2026-12-01 문서 아키텍처 평가 기록에 남긴다.
