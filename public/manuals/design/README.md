# 기능 설계 문서 인덱스

단일 기능의 입력·응답 계약과 화면 동작 설계를 관리한다. 여러 기능의 모듈 경계와 시스템 데이터 흐름은 [`docs/architecture/`](/manuals/architecture/README.md)에 둔다. 호환성을 위해 아직 루트에 있는 설계 문서도 이 인덱스에서 찾을 수 있다.

## 시장 데이터·스캐너

- 봉·캐시: [일·주·월봉 갱신](/manuals/CANDLE_REFRESH_DESIGN.md), [일봉 전체 동기화](/manuals/DAILY_CACHE_BULK_SYNC_DESIGN.md), [일봉→주봉 upsert](/manuals/DAILY_TO_WEEKLY_UPSERT.md), [최신 일봉 요약 캐시](/manuals/LATEST_DAILY_CANDLE_CACHE_DESIGN.md)
- 종목 탐지: [통합 스크리너](/manuals/SCREENER_DESIGN.md), [사용자 조건 추출](/manuals/CHARTS_CUSTOM_SCREENER_DESIGN.md), [단타 탐지](/manuals/DAYTRADE_DETECTION_DESIGN.md), [KIS 매집 탐지](/manuals/KIS_ACCUMULATION_DESIGN.md), [외인·기관·프로그램 수급](/manuals/KIS_INVESTOR_PROGRAM_FLOW_DESIGN.md)
- 장중 처리: [KIS 메모리 우선 수집](/manuals/INTRADAY_KIS_MEMORY_DESIGN.md), [TOP100 장중 설정](/manuals/INTRADAY_MVP_SETTINGS.md), [미국 TOP100 집중 갱신](/manuals/US_TOP_RISING_FOCUS_POOL_DESIGN.md), [미국 TOP100 분봉 차트](/manuals/US_TOP_RISING_MINUTE_CHART_DESIGN.md), [상승률 TOP100 데이터 품질](/manuals/US_TOP_RISING_UI_DATA_QUALITY.md)
- 지표·전략: [매집 의심 탐지 v2](/manuals/ACCUMULATION_V2.md), [볼린저 하단 재터치](/manuals/bollinger-rebound.md), [미국 체결강도 급등 탐지](/manuals/us-trade-intensity-breakout-design.md)

## 제품·화면·알림

- 화면 구조: [UI 디자인 시스템](/manuals/UI_DESIGN_SYSTEM.md), [모바일 UI/UX](/manuals/MOBILE_UI_UX_DESIGN.md), [내비게이션](/manuals/NAVIGATION_UI_UX_DESIGN.md), [드래곤 위협 오버레이](/manuals/DRAGON_THREAT_OVERLAY.md), [폭죽 오버레이](/manuals/FIREWORKS_OVERLAY.md)
- 사용자 기능: [일정 캘린더](/manuals/INVESTMENT_CALENDAR.md), [국내 투자분석 JSON 내보내기](/manuals/DOMESTIC_INVESTMENT_EXPORT.md), [사용자 인증], [문의 게시판](/manuals/INQUIRY_BOARD_DESIGN.md), [공지 게시판](/manuals/NOTICE_BOARD_DESIGN.md), [Discord 단일 종목 개요](/manuals/discord-ticker-overview.md)
- 알림·외부 콘텐츠: [RSS 번역](/manuals/rss-translation-design.md), [KIS 속보 전달], [StockTitan RSS](/manuals/stocktitan-rss.md)
- 도메인 제안: [한솔로지스틱스 배당투자 분석](/manuals/HANSOL_LOGISTICS_DIVIDEND_INVESTMENT_DESIGN.md), [SEC 리스크 관리](/manuals/SEC_RISK_MANAGEMENT_DESIGN.md)
- 시각 기획안: [스윙 후보 탐지 조건](/manuals/swing-screening-plan.html)

## 개발·구현 기준

- [KIS DB 성능](/manuals/KIS_DB_PERFORMANCE_DESIGN.md) · [KIS 요청 프레임워크](/manuals/KIS_REQUEST_FRAMEWORK.md) · [관리자 모듈 그룹](/manuals/admin-module-groups.md)

새 설계 문서는 [설계 문서 관리 기준](/manuals/architecture/design-management.md)과 [설계 템플릿](/manuals/architecture/design-template.md)을 따른다. 설계 상태와 구현 완료를 구분하고, 세부 문서는 문서 카탈로그에서 검색한다.
