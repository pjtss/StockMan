# 공시·투자 검증 fixture 인덱스

이 디렉터리의 JSON은 공시 수집, 출처 귀속, 발행사·상품 식별, 자본·희석 판단, 투자 의사결정 및 알림 계약을 재현하는 검증 입력이다. 각 파일은 `contractVersion`과 사례 ID를 가진다. fixture의 존재만으로 런타임 구현, 운영 데이터 또는 투자 판단의 정확성을 증명하지 않는다.

## 공시·출처·식별

- [공식 OpenDART 근거](./opendart-official-evidence.v0.json)
- [공시 출처 coverage](./disclosure-source-coverage.v0.json)
- [출처 귀속 projection](./source-attribution-projection.v0.json)
- [feed 시간 의미](./disclosure-feed-time-semantics.v0.json)
- [종목 식별 시간 교차표](./instrument-identity-temporal-crosswalk.v0.json)
- [소비자 identity revision](./consumer-identity-revision.v0.json)

## 자본·금융·희석

- [발행사 자본 상태 reconciliation](./issuer-capital-state-reconciliation.v0.json)
- [자본 영향 분리](./capital-impact-separation.v0.json)
- [전환증권](./convertible-securities.v0.json)
- [전환 결과 근거](./convertible-outcome-evidence.v0.json)
- [금융 timeline 시나리오](./financing-timeline-scenarios.v0.json)
- [금융 주장 adjudication package](./financing-adjudication-package.v0.json)
- [금융 주장 검토 trace](./financing-claim-review-trace.v0.json)
- [DS005 금융 필드 acceptance](./ds005-financing-field-acceptance.v0.json)
- [후속 증자](./follow-up-equity-raise.v0.json)

## 의사결정·투자 thesis·증거

- [decision register](./decision-register.v0.json)
- [decision register lifecycle](./decision-register-lifecycle.v0.json)
- [decision evidence ledger](./decision-evidence-ledger.v0.json)
- [decision ledger checkpoint](./decision-ledger-checkpoint.v0.json)
- [공개 투자 dossier read projection](./disclosure-dossier-public-read.v0.json)
- [투자 dossier projection](./disclosure-investment-dossier-projection.v0.json)
- [투자 evidence gate](./disclosure-investment-evidence-gate.v0.json)
- [투자 evidence gold-set protocol](./disclosure-investment-gold-set-protocol.v0.json)
- [투자 효과 projection bridge](./investment-effect-projection-bridge.v0.json)
- [투자 evidence gap 후속 조치](./investment-evidence-gap-followup.v0.json)
- [투자 thesis journal](./investment-thesis-journal.v0.json)
- [투자 thesis 검토 trigger](./investment-thesis-review-trigger.v0.json)
- [반대 증거 검토](./disclosure-counterevidence-review.v0.json)
- [개인 공시 검토 메모](./personal-disclosure-review-note.v0.json)

## 이벤트·정정·일정

- [이벤트 일정 lifecycle](./event-date-lifecycle.v0.json)
- [이벤트 가격 관측](./event-price-observation.v0.json)
- [이벤트 일정 알림](./event-schedule-notification.v0.json)
- [정정 전달 reconciliation](./correction-delivery-reconciliation.v0.json)
- [사실 정정 remediation](./fact-correction-remediation.v0.json)
- [legacy 이벤트 revision 전환](./legacy-event-revision-transition.v0.json)
- [발행사 위험 상태 timeline](./issuer-risk-status-timeline.v0.json)

## 권리·알림·소비자 검증

- [권리 action decision](./rights-action-decision.v0.json)
- [투자 권리 action propagation](./investment-rights-action-propagation.v0.json)
- [공시 권리 surface inventory](./disclosure-rights-surface-inventory.v0.json)
- [사용자 이벤트 구독](./disclosure-user-event-subscription.v0.json)
- [Push producer catalog](./push-producer-catalog.v0.json)
- [Push privacy dataflow](./push-privacy-dataflow.v0.json)
- [잠금 화면 알림 설정](./push-preference-lockscreen.v0.json)
- [Push 시험 전송 안전성](./push-test-delivery-safety.v0.json)
- [consumer identity acceptance](./consumer-identity-executable-acceptance.v0.json)
- [consumer identity acceptance report](./consumer-identity-acceptance-report.v0.json)

JSON Schema는 [`schema/`](./schema/)에 둔다. fixture 검색은 [`문서 카탈로그`](../../api/README.md#생성-감사)의 `fixtures` 범주를 사용한다.
