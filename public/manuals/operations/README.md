# 운영 문서 인덱스

<!-- catalog-description: 배포·운영 runbook, 데이터 갱신과 장애 진단, SEC·RSS·시장 이벤트 운영 문서 및 날짜별 결과 인덱스. 일반 Markdown·HTML 결과는 카탈로그에서 검색하고, 300KB 초과 Markdown은 아래 대용량 결과 링크를 이용한다. 미국 보통주 $1 이하(us-common-stocks-under-1), 2026 희석 SEC filing 색인(us-2026-dilution-sec-filing-index). -->

운영 자료는 절차의 정본(runbook), 점검·진단 기준, 시점이 고정된 결과 보고서로 나눈다. 반복 실행할 때는 보고서를 복사하지 말고 해당 runbook과 데이터 계약을 먼저 따른다.

## 운영 절차·통제

- [운영 runbook 진입점](/manuals/operations/runbook.md)
- 배포: [배포 체크리스트](/manuals/operations/deployment-checklist.md) · [배포 검증 절차](/manuals/operations/deployment-verification.md)
- 지속 개선: [개선 운영 기준](/manuals/operations/continuous-improvement.md) · [개선 검토 주기](/manuals/operations/improvement-review.md)
- 대화 단축어: [단축어 및 운영 조회 절차](/manuals/operations/shortcuts.md)
- 독립형 보고서: [HTML 데이터 보고서 스타일 기준](/manuals/operations/html-data-report-style-guide.md)

## 데이터 갱신·장애 진단

- 국내 일봉: [갱신 runbook](/manuals/operations/kr-daily-cache-refresh-runbook.md) · [현재 진단 기록](/manuals/operations/daily-candle-cache-refresh-diagnosis.md)
- 미국 일봉: [최신성 runbook](/manuals/operations/us-daily-cache-freshness-runbook.md)
- 종목 기준정보·기초자료: [기초정보 갱신](/manuals/operations/instrument-fundamentals-refresh.md) · [기초정보 진단 API](/manuals/operations/instrument-fundamentals-debug-api.md) · [계측 데이터 사전](/manuals/operations/instrument-data-dictionary.md)
- 시장 API·성능: [시장 API 디버깅](/manuals/operations/market-api-debugging.md) · [스크리너 성능](/manuals/operations/screener-performance.md) · [공개 일봉 export 성능](/manuals/operations/public-daily-export-performance-report.md)
- 거래소·유니버스 상태: [미국 거래소 상태 동기화](/manuals/operations/us-exchange-status-sync.md) · [해외 종목 갱신 감사](/manuals/operations/overseas-instrument-refresh-audit-2026-10-14.md)

## 뉴스·공시·이벤트

- [Codex 직접 RSS 호재 분석 runbook](/manuals/operations/llm-rss-bullish-report-runbook.md)
- [시장 영향 이벤트 ChatGPT 분석 절차](/manuals/operations/market-impact-event-chatgpt-web-runbook.md)
- [SEC 공시 분석 기록 인덱스](/manuals/operations/sec-edgar-analysis-records.md)
- [SEC filing 요약 기준](/manuals/operations/sec-filing-detail-summary-standard.md) · [티커 dossier 기준](/manuals/operations/sec-ticker-company-analysis-dossier-standard.md)
- [미국 시장 이벤트 분석 기준](/manuals/operations/us-market-event-analysis-standard.md) · [SEC Form/Item 촉매·위험 가이드](/manuals/operations/us-sec-form-item-catalyst-risk-guide.md)
- [RSS 번역 검수 API](/manuals/operations/market-rss-translation-debug-api.md) · [정규화 요약 검증 기록](/manuals/operations/market-rss-normalized-summary-validation-20261027.md) · [RSS 복구 절차](/manuals/operations/globenewswire-rss-recovery.md)
- 이벤트 데이터: [공통 데이터 계약](/manuals/operations/us-smallcap-event-data-contract.md) · 각 검토 배치는 [문서 카탈로그](/document-catalog.json)에서 `us-smallcap-event-review`로 검색한다.

## 루트에 보관된 운영 기준

- 오류·장애: [오류 대응](/manuals/ERROR_HANDLING.md) · [자동화 진단](/manuals/automation-observability.md)
- 탐지 운영: [TOP100 운영 체크리스트](/manuals/TOP_RISING_OPERATIONAL_CHECKLIST.md) · [볼린저 탐지](/manuals/bollinger-band-operations.md) · [골든크로스](/manuals/daily-golden-cross.md)
- SEC·이벤트 운영: [SEC 리스크 갱신 파이프라인](/manuals/SEC_RISK_LOCAL_REFRESH_PIPELINE.md) · [이벤트 저장·운영](/manuals/stockman-events-operations.md)

## 보관 결과와 데이터 파일

- 종목별 결과의 CSV는 해당 보고서에서 원자료·보조검토표로 연결한다. 연결 검사는 카탈로그 점검에 포함된다.
- 사용자 제공 티커·회전율 원자료 중 별도 보고서가 없는 파일은 로컬 전용으로 유지하고 공개 카탈로그·발행 매뉴얼에 개별 등재하지 않는다.
- 미국 $1 이하 기준일별 표와 가격·상장 상태·lock-up 보조 CSV는 `us-common-stocks-under-1-*` Markdown을 검색해 해당 결과 문서에서 연다.
- 소형주 일봉·저점 반등 스냅샷은 `us-common-stocks-under-10m-*` 문서에서 기준과 JSON 산출물을 확인한다.
- 업종 거래대금, RVOL, OBV 및 저점·VWAP 후보는 `kr-` 또는 `rvol2-` 검색어로 찾는다. HTML·CSV 산출물은 해당 보고서나 하위 분석 인덱스에 연결한다.
- 특정 cohort·SEC accession 분석은 [SEC EDGAR 분석 기록 인덱스]의 하위 인덱스를 이용한다.

## 분석 결과·시점 고정 자료

결과 보고서는 작성 당시의 모집단·데이터 최신성·조회 범위에 한정된다. 현재 운영 상태나 재현 가능한 절차로 인용하지 말고, 사용한 산출 기준과 최신 runbook을 함께 확인한다.

- 독립 HTML 보고서: [국내 최신 거래일 RVOL ≥1](/manuals/operations/kr-rvol-ge-1-20261123.html) · [RVOL·OBV 상승 후보](/manuals/operations/rvol2-obv-rising-20261123.html) · [60분봉 EMA10 상회 재추출](/manuals/operations/rvol2-obv-60m-ema10-20261125.html)

요청별 원시 진단 기록은 `debug-history/`에 보관하며 로컬 전용으로 유지한다. 이 기록은 공개 카탈로그와 발행 메뉴얼에서 제외되고, 현재 재현 절차는 위 runbook·진단 기준을 따른다.

- **국내 스크리너·업종 분석**: `kr-` 접두사의 일자별 결과, 업종 거래대금, RVOL 및 단타 기록. [보통주 RVOL runbook](/manuals/operations/kr-common-stock-rvol-under-1t-runbook.md)을 기준으로 재현한다.
- **미국 후보·시세 분석**: `us-common-stock` 또는 `us-common-stocks` 접두사의 날짜별 Markdown·HTML 결과는 카탈로그에서 검색할 수 있다. CSV·JSON은 각 결과 보고서가 연결하는 원본 산출물로 별도 색인하지 않는다.
- **미국 RVOL·SEC 공시 리스크**: [2026-12-02 RVOL ≥2·60분 EMA10 이상 164개 티커 보고서](/manuals/operations/sec-risk-review-rvol-ge2-60m-20261202.md)와 [원본 스크리닝 JSON]. · [2026-12-04 RVOL·유동성·60분 EMA10 SEC 리스크 보고서](/manuals/operations/sec-risk-review-rvol-ge2-60m-20261204.md) 및 [재현용 봉 데이터 JSON](/manuals/operations/sec-risk-review-rvol-ge2-60m-20261204.json)
- **색인 제외 경계**: CSV·JSON은 결과 보고서에서 링크로 추적한다. 보고서가 없는 임시 검토표는 이 인덱스에서 키워드 탐색 대상으로 취급하지 않는다. `daily-candles-kr.json`·`daily-candles-us.json` 및 압축본은 2026-11-19 실행 기록의 검증된 당시 snapshot이며, 공개 카탈로그/게시 매뉴얼이 아닌 로컬 재현용 대용량 산출물이다. 최신 운영 데이터로 사용하지 않는다.
- **희석·SEC 조사**: [2026년 희석 검토 요청](/manuals/operations/us-2026-dilution-review-request.md), [SEC filing 색인](/manuals/operations/us-2026-dilution-sec-filing-index.md), [희석 조사 harness](/manuals/operations/us-equity-dilution-risk-harness.md), [SEC 주식수 자료](/manuals/operations/us-smallcap-sec-shares.md)
- **이벤트·리스크 기록**: `us-smallcap-event-review-*.md`와 `us-*-2026*.md`는 배치 또는 기준일별 기록이다. canonical event-data contract와 리뷰 기준을 먼저 확인한다.

세부 결과와 검색 대상 파일은 [문서 카탈로그](/document-catalog.json)에서 `category=operations`로 조회한다. 공개 검색 API는 `GET /api/public/document-catalog?q=키워드&category=operations&limit=20`이다.

### 대용량 결과 파일

카탈로그는 공개 검색 응답과 발행본 크기를 제한하기 위해 300KB를 초과하는 원문 Markdown을 개별 색인·발행하지 않는다. 아래 보고서는 이 제한에 걸리므로 이 인덱스에서 직접 연다.

- [미국 2026 희석 SEC filing 색인](/manuals/operations/us-2026-dilution-sec-filing-index.md) (약 1.5MB)
- [미국 보통주 $1 이하 결과, 2026-10-20](/manuals/operations/us-common-stocks-under-1-20261020.md)
- [미국 보통주 $1 이하 결과, 2026-10-21](/manuals/operations/us-common-stocks-under-1-20261021.md)
- [미국 보통주 $1 이하 현재 결과, 2026-10-23](/manuals/operations/us-common-stocks-under-1-live-20261023-current.md)
- [미국 보통주 $1 이하 현재 결과, 2026-10-24](/manuals/operations/us-common-stocks-under-1-live-20261024-current.md)
