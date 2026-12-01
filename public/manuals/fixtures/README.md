# 검증 fixture·합성 계약 인덱스

`docs/fixtures/`는 공시·이벤트·권리·데이터 계약을 재현 가능한 JSON 입력과 기대 결과로 관리한다. 개별 fixture는 안정적인 `contractVersion`과 사례별 ID를 사용하며, 문서 카탈로그의 `fixtures` 범주에서 이름이나 계약 ID로 찾는다.

## 자료 분류

- **합성 설계·acceptance**: `SYNTHETIC_*` 분류는 실제 발행사·공시 원문·운영 결과가 아닌 검증 입력이다. 이를 runtime 통과나 제품 구현 완료의 증거로 사용하지 않는다.
- **공식 출처 관측**: `OFFICIAL_SOURCE_OBSERVATION_*`은 fixture 안에 출처 관측 사실이 있을 수 있음을 뜻한다. 권리 판정·법률 결론·기능 승인을 대신하지 않는다.
- **구조 스키마**: `schema/`의 JSON Schema는 fixture 구조를 검증하며 런타임 데이터나 DB 현황을 증명하지 않는다.

## 주제별 진입점

- **전체 공시 fixture 목록**: [공시·투자 검증 fixture 인덱스](/manuals/fixtures/disclosure/README.md)

- **공시 조회·coverage·출처 귀속**: [source coverage](/manuals/fixtures/disclosure/disclosure-source-coverage.v0.json), [일별 feed 시간 의미](/manuals/fixtures/disclosure/disclosure-feed-time-semantics.v0.json), [출처 귀속 projection](/manuals/fixtures/disclosure/source-attribution-projection.v0.json)
- **의사결정·권리·증거**: [decision register](/manuals/fixtures/disclosure/decision-register.v0.json), [권리 action decision](/manuals/fixtures/disclosure/rights-action-decision.v0.json), [증거 ledger](/manuals/fixtures/disclosure/decision-evidence-ledger.v0.json)
- **자본·희석·전환증권**: [issuer capital reconciliation](/manuals/fixtures/disclosure/issuer-capital-state-reconciliation.v0.json), [전환 outcome evidence](/manuals/fixtures/disclosure/convertible-outcome-evidence.v0.json), [follow-up equity raise](/manuals/fixtures/disclosure/follow-up-equity-raise.v0.json)
- **투자 dossier·thesis**: [공개 dossier read projection](/manuals/fixtures/disclosure/disclosure-dossier-public-read.v0.json), [투자 thesis journal](/manuals/fixtures/disclosure/investment-thesis-journal.v0.json), [investment evidence gate](/manuals/fixtures/disclosure/disclosure-investment-evidence-gate.v0.json)
- **정정·이벤트·알림**: [정정 전달 reconciliation](/manuals/fixtures/disclosure/correction-delivery-reconciliation.v0.json), [이벤트 date lifecycle](/manuals/fixtures/disclosure/event-date-lifecycle.v0.json), [push privacy dataflow](/manuals/fixtures/disclosure/push-privacy-dataflow.v0.json)
- **JSON Schema**: [database inventory golden case schema](/manuals/fixtures/disclosure/schema/database-inventory-golden-case.v0.schema.json)

새 fixture는 이름에 버전을 포함하고 실제 자료/합성 자료 구분, 포함 데이터 정책, stable contract ID, 기대 결과를 명시한다. 연결 설계 문서와 `scripts/check-docs.mjs`의 검증도 같은 변경에서 갱신한다. 공개 검색은 `GET /api/public/document-catalog?q=contract-id&category=fixtures&limit=10`을 사용한다.
