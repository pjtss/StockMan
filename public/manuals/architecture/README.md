# 아키텍처·기능 설계 인덱스

이 디렉터리는 현재 시스템 경계와 기능 설계를 관리한다. 현재 구현 기준과 제안 설계를 구분하고, 같은 계약을 여러 문서에 복제하지 않는다.

## 시스템 기준

| 목적 | 정본 문서 |
|---|---|
| 현재 구조·데이터 흐름·핵심 불변식 확인 | [현재 시스템 기준서](/manuals/architecture/current-system-reference.md) |
| 제품·데이터·자동화 전체 구성 | [프로젝트 아키텍처](/manuals/architecture/project-architecture.md) |
| 디렉터리·코드 배치 규칙 | [코드 구조](/manuals/architecture/code-structure.md) |
| 모듈별 책임·의존성·분리 후보 | [시스템 모듈 카탈로그](/manuals/architecture/system-module-catalog.md) |
| DB 테이블·마이그레이션 구조 | [데이터베이스 스키마](/manuals/architecture/database-schema.md) |
| 문서 분류·SRP·인덱싱 절차 | [문서 관리 기준](/manuals/architecture/documentation-and-srp.md) |
| 외부 요청·인증·rate limit 경계 | [외부 요청 경계](/manuals/architecture/external-request-boundaries.md) |
| 구현 기능 전체 목록 | [기능 인벤토리](/manuals/architecture/feature-inventory.md) |

## 도메인 설계

- **공시·이벤트·투자 기록**: [국내 공시 이벤트 아키텍처](/manuals/architecture/kr-disclosure-event-architecture.md), [공시 기능 기획 현황](/manuals/architecture/disclosure-feature-planning-current.md), [투자 기획 인덱스](/manuals/architecture/kr-disclosure-investment-planning-index.md), [일별 공시 피드](/manuals/architecture/daily-disclosure-feed-design.md), [통합 공시·RSS 수집](/manuals/architecture/unified-disclosure-rss-ingestion-design.md), [시장 영향 이벤트](/manuals/architecture/market-impact-events-design.md), [시장 이벤트 캘린더](/manuals/architecture/market-event-calendar-design.md), [투자 thesis journal](/manuals/architecture/investment-thesis-journal-design.md)
- **종목·시장 데이터**: [종목 유니버스 동기화](/manuals/architecture/instrument-universe-sync.md), [상장 주식수 자료 정책](/manuals/architecture/listed-shares-source-policy.md), [주기별 봉 캐시](/manuals/architecture/periodic-candle-cache.md), [원격 일봉 비동기 동기화](/manuals/architecture/remote-daily-cache-async-sync.md), [미국 업종 분류](/manuals/architecture/us-industry-classification-data-design.md)
- **가격감지**: [가격 조건 및 공용 관리 화면](/manuals/architecture/price-movement-detection-design.md)
- **분석·화면 기능**: [기술적 진입 분석](/manuals/architecture/technical-entry-analysis.md), [시장 자금 흐름 기획](/manuals/architecture/market-money-flow-feature-plan.md), [미국 OBV 다이버전스 API](/manuals/architecture/us-obv-divergence-api-design.md), [미국 거래 추세 모듈](/manuals/architecture/us-trade-trend-module-design.md)
- **RSS·외부 콘텐츠**: [미국 로컬 RSS 분석·알림], [StockTitan 번역](/manuals/architecture/stocktitan-translation.md), [SEC 티커 공시 분석](/manuals/architecture/sec-ticker-disclosure-analysis-design.md)
- **SEC·RSS 이벤트 저장**: [현황·구현 분석](/manuals/stockman-events-current-analysis.md), [이벤트 아키텍처](/manuals/stockman-events-architecture.md), [이벤트 데이터 모델](/manuals/stockman-events-data-model.md)
- **시스템 진단**: [디버깅 구조](/manuals/DEBUGGING_ARCHITECTURE.md)

## 설계 문서 작성

[설계 문서 관리 기준](/manuals/architecture/design-management.md)과 [설계 템플릿](/manuals/architecture/design-template.md)을 사용한다. 기획 문서는 현행 상태를 설명하는 기준서와 분리하고, 아직 승인되지 않은 내용은 제안 또는 검토 상태를 제목·본문에 표시한다.

세부 문서는 [문서 카탈로그](/document-catalog.json)에서 `category=architecture`로 검색한다.
