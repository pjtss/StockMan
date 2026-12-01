# 미국 보통주 RSS 호재 모니터링 샘플 — 2026-11-24

## 범위 및 조회 상태

- 대상: 미국 거래소 상장 보통주만. 공식 미국 보통주 마스터에서 활성 `COMMON_STOCK`으로 확인되지 않으면 제외한다.
- 조회: 운영 서버 `GET /api/disclosures?date=2026-11-24&source=stocktitan` (Asia/Seoul 기준), 조회 시각 2026-11-24 KST.
- 응답: `ok=true`, `date=2026-11-24`, `total=241`; 오늘 게시 항목 6건을 확인했다.
- 데이터 한계: 오늘 항목은 제목·ticker 위주의 `METADATA_ONLY`이며 요약/본문이 비어 있었다. 원문 페이지 일부는 접근 거부되었고 ACI Worldwide의 해당 발표를 확인해주는 1차 자료도 찾지 못했다.

## 샘플 카드 (아직 호재 원장에 기록하지 않는 검토 예시)

### ACIW — ACI Worldwide / NEOPAY 제휴 확대 및 AI 사기 탐지

- **RSS 제목 요약:** ACI Worldwide가 NEOPAY와의 전략적 제휴를 확대해 중동 가맹점에 AI 사기 탐지 기능을 제공한다고 RSS 제목이 전했다.
- **판정:** `INSUFFICIENT` — 제목만으로는 계약 범위·상용화 여부·매출 기여를 확인할 수 없어 확정 호재로 집계하지 않는다.
- **보통주 확인:** 운영 `/api/public/us-stock-metadata?ticker=ACIW`가 `market=NAS`, `countryCode=US`, `instrumentType=COMMON_STOCK`, `enabled` 상태 확인 성공 및 ETF·워런트·파생·DR·레버리지·인버스 플래그 false를 반환했다. SEC 10-Q도 ACIW를 Nasdaq Global Select Market 상장 보통주로 기재한다.
- **호재 요약(1줄):** 제휴가 실제 상용 매출과 가맹점 확대로 이어지면 ACIW의 결제 보안 사업 성장에 보탬이 될 수 있다.
- **리스크:**
  - 계약 규모·기간·매출 조건이 공개되지 않아 실적 기여도를 산정할 수 없다.
  - 서비스 출시·고객 도입 일정이 확인되지 않아 발표가 실제 매출로 전환되지 않을 수 있다.
  - 중동 결제시장 경쟁과 현지 규제·데이터 요건이 도입 속도와 수익성을 낮출 수 있다.
- **원문:** [StockTitan RSS 기사](https://www.stocktitan.net/news/ACIW/aci-worldwide-expands-strategic-partnership-with-neopay-adding-ai-xqpodtjq9pvv.html)
- **종목 유형 근거:** [SEC 2026년 3분기 10-Q](https://www.sec.gov/Archives/edgar/data/935036/000093503626000035/aciw-20260930.htm)
- **확인할 1차 근거:** ACI Worldwide 또는 NEOPAY의 해당 제휴 발표 원문과 계약·도입 조건.

> 이 카드는 한 줄 요약·리스크 표기 형식을 보여주는 샘플이다. 확인되지 않은 제목을 `POSITIVE`로 분류하거나 실제 호재 문서 건수에 포함하지 않는다.

## 운영 기록 형식

신규 수록 건은 `POSITIVE` 및 명확한 ticker, 미국 활성 보통주 마스터 확인, 원문에서 확인한 촉매 근거를 모두 갖춘 뒤 아래처럼 추가한다.

```text
## YYYY-MM-DD HH:mm KST — TICKER — 촉매 제목
- 호재: (근거와 사업 영향이 드러나는 한 문장)
- 리스크:
  - (리스크별 한 문장)
- 원문: [출처](https://...)
- 판정: POSITIVE | priority 0–100 | confidence HIGH/MEDIUM/LOW
```
