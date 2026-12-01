# 공시·투자 검증 fixture 인덱스

이 디렉터리의 JSON은 공시 수집, 출처 귀속, 발행사·상품 식별, 자본·희석 판단, 투자 의사결정 및 알림 계약을 재현하는 검증 입력이다. 각 파일은 `contractVersion`과 사례 ID를 가진다. fixture의 존재만으로 런타임 구현, 운영 데이터 또는 투자 판단의 정확성을 증명하지 않는다.

## 공시·출처·식별

- [공식 OpenDART 근거](/manuals/fixtures/disclosure/opendart-official-evidence.v0.json)
- [공시 출처 coverage](/manuals/fixtures/disclosure/disclosure-source-coverage.v0.json)
- [출처 귀속 projection](/manuals/fixtures/disclosure/source-attribution-projection.v0.json)
- [feed 시간 의미](/manuals/fixtures/disclosure/disclosure-feed-time-semantics.v0.json)
- [종목 식별 시간 교차표](/manuals/fixtures/disclosure/instrument-identity-temporal-crosswalk.v0.json)
- [소비자 identity revision](/manuals/fixtures/disclosure/consumer-identity-revision.v0.json)

## 자본·금융·희석

- [발행사 자본 상태 reconciliation](/manuals/fixtures/disclosure/issuer-capital-state-reconciliation.v0.json)
- [자본 영향 분리](/manuals/fixtures/disclosure/capital-impact-separation.v0.json)
- [전환증권](/manuals/fixtures/disclosure/convertible-securities.v0.json)
- [전환 결과 근거](/manuals/fixtures/disclosure/convertible-outcome-evidence.v0.json)
- [금융 timeline 시나리오](/manuals/fixtures/disclosure/financing-timeline-scenarios.v0.json)
- [금융 주장 adjudication package](/manuals/fixtures/disclosure/financing-adjudication-package.v0.json)
- [금융 주장 검토 trace](/manuals/fixtures/disclosure/financing-claim-review-trace.v0.json)
- [DS005 금융 필드 acceptance](/manuals/fixtures/disclosure/ds005-financing-field-acceptance.v0.json)
- [후속 증자](/manuals/fixtures/disclosure/follow-up-equity-raise.v0.json)

## 의사결정·투자 thesis·증거

- [decision register](/manuals/fixtures/disclosure/decision-register.v0.json)
- [decision register lifecycle](/manuals/fixtures/disclosure/decision-register-lifecycle.v0.json)
- [decision evidence ledger](/manuals/fixtures/disclosure/decision-evidence-ledger.v0.json)
- [decision ledger checkpoint](/manuals/fixtures/disclosure/decision-ledger-checkpoint.v0.json)
- [공개 투자 dossier read projection](/manuals/fixtures/disclosure/disclosure-dossier-public-read.v0.json)
- [투자 dossier projection](/manuals/fixtures/disclosure/disclosure-investment-dossier-projection.v0.json)
- [투자 evidence gate](/manuals/fixtures/disclosure/disclosure-investment-evidence-gate.v0.json)
- [투자 evidence gold-set protocol](/manuals/fixtures/disclosure/disclosure-investment-gold-set-protocol.v0.json)
- [투자 효과 projection bridge](/manuals/fixtures/disclosure/investment-effect-projection-bridge.v0.json)
- [투자 evidence gap 후속 조치](/manuals/fixtures/disclosure/investment-evidence-gap-followup.v0.json)
- [투자 thesis journal](/manuals/fixtures/disclosure/investment-thesis-journal.v0.json)
- [투자 thesis 검토 trigger](/manuals/fixtures/disclosure/investment-thesis-review-trigger.v0.json)
- [반대 증거 검토](/manuals/fixtures/disclosure/disclosure-counterevidence-review.v0.json)
- [개인 공시 검토 메모](/manuals/fixtures/disclosure/personal-disclosure-review-note.v0.json)

## 이벤트·정정·일정

- [이벤트 일정 lifecycle](/manuals/fixtures/disclosure/event-date-lifecycle.v0.json)
- [이벤트 가격 관측](/manuals/fixtures/disclosure/event-price-observation.v0.json)
- [이벤트 일정 알림](/manuals/fixtures/disclosure/event-schedule-notification.v0.json)
- [정정 전달 reconciliation](/manuals/fixtures/disclosure/correction-delivery-reconciliation.v0.json)
- [사실 정정 remediation](/manuals/fixtures/disclosure/fact-correction-remediation.v0.json)
- [legacy 이벤트 revision 전환](/manuals/fixtures/disclosure/legacy-event-revision-transition.v0.json)
- [발행사 위험 상태 timeline](/manuals/fixtures/disclosure/issuer-risk-status-timeline.v0.json)

## 권리·알림·소비자 검증

- [권리 action decision](/manuals/fixtures/disclosure/rights-action-decision.v0.json)
- [투자 권리 action propagation](/manuals/fixtures/disclosure/investment-rights-action-propagation.v0.json)
- [공시 권리 surface inventory](/manuals/fixtures/disclosure/disclosure-rights-surface-inventory.v0.json)
- [사용자 이벤트 구독](/manuals/fixtures/disclosure/disclosure-user-event-subscription.v0.json)
- [Push producer catalog](/manuals/fixtures/disclosure/push-producer-catalog.v0.json)
- [Push privacy dataflow](/manuals/fixtures/disclosure/push-privacy-dataflow.v0.json)
- [잠금 화면 알림 설정](/manuals/fixtures/disclosure/push-preference-lockscreen.v0.json)
- [Push 시험 전송 안전성](/manuals/fixtures/disclosure/push-test-delivery-safety.v0.json)
- [consumer identity acceptance](/manuals/fixtures/disclosure/consumer-identity-executable-acceptance.v0.json)
- [consumer identity acceptance report](/manuals/fixtures/disclosure/consumer-identity-acceptance-report.v0.json)

JSON Schema는 [`schema/`]에 둔다. fixture 검색은 [`문서 카탈로그`](/manuals/api/README.md#생성-감사)의 `fixtures` 범주를 사용한다.
