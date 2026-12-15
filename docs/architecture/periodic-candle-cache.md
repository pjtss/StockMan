# 국내·해외 일·주·월봉 캐시 운영 설계

공개 일봉 일괄 응답은 조회 결과를 종목 코드별로 한 번 색인한다. 요청 코드와 거래소의 순서, 봉 시각 및 갱신 메타데이터는 유지한다.

상태: 구현 완료·운영 중  
최종 검증: 2026-08-26 로컬 DB 캐시 및 자동화 실행 이력 확인

## 운영 목표

국내·해외 유니버스를 기준으로 KIS 봉 데이터를 DB에 캐시하고, 탐지 API는 KIS를 직접 반복 호출하지 않고 `us_instrument_universe_candles`, `kr_instrument_universe_candles`만 읽는다.

| 데이터 | 목표 갱신 주기 | 당일/최근 봉 | 알림 |
|---|---:|---|---|
| 일봉 | 1시간 freshness 판정 | 당일 포함 | 자동화 완료 요약 |
| 주봉 | 24시간 freshness 판정 | 최신 저장 봉 포함 | 자동화 완료 요약에 포함 |
| 월봉 | 24시간 freshness 판정 | 최신 저장 봉 포함 | 자동화 완료 요약에 포함 |

## 실행 흐름

```text
OCI cron tick
  ↓
DB feature_module_settings에서 활성·시간창·간격 조회
  ↓
timeframe별 마지막 성공 실행 시각 확인
  ↓ (기한이 지난 timeframe만)
기한이 지난 국내·해외 유니버스 배치 조회
  ↓
KIS 응답을 timeframe별 캐시 테이블에 upsert
  ↓
종목별 성공·실패·원인·소요시간 이력 저장
  ↓
하루 1회 누적 결과 요약을 Discord webhook으로 전송
```

## 데이터 무결성 규칙

- 일·주·월봉은 `(market, code, timeframe, candle_date)`를 고유 키로 사용한다.
- 당일 또는 최신 미완성 봉도 저장한다. 동일 날짜가 다시 오면 upsert한다.
- KIS 실패 시 기존 캐시를 삭제하지 않는다.
- 실패 종목은 실행 이력에 원본 상태 코드와 오류 원인을 저장한다.
- 알림 실패는 캐시 성공과 분리하여 재전송 이력으로 관리한다.

## KIS 조회 범위와 저장

- 국내 KIS 기간봉은 유효 캐시가 일봉 35개, 주봉 20개, 월봉 20개 미만이면 기존 초기 적재 기간을 사용한다. 이 기준을 충족한 종목은 반복 갱신에서 최근 60/210/915 calendar days만 조회한다. 휴장·거래정지 등으로 인한 봉 부족을 고려해 지표 최소치보다 여유를 둔다.
- KIS가 반환한 봉은 유효성 검사와 중복 날짜 정규화 후 모두 저장한다. 반복 조회 범위 밖의 기존 과거 봉은 삭제하지 않으며, 최근 구간의 미변경 과거 봉은 재작성하지 않고 DB 존재를 확인한다.
- 일봉은 EMA/MACD와 직전 20봉 거래량 비교가 가능하도록 35봉을 최소 이력으로 둔다. 주봉·월봉 Bollinger 계산은 각 20개 봉을 요구한다. 20은 주·월봉에서는 각각 20주·20개월을 뜻한다.
- 국내 공식 샘플은 `FID_INPUT_DATE_1`, `FID_INPUT_DATE_2`, `FID_PERIOD_DIV_CODE` 기간 조회와 호출당 최대 100건을 명시한다. 따라서 반복 조회 기간을 좁히되 응답 배열을 임의로 자르지 않는다. [KIS 공식 국내 기간봉 샘플](https://github.com/koreainvestment/open-trading-api/blob/main/examples_llm/domestic_stock/inquire_daily_itemchartprice/inquire_daily_itemchartprice.py)
- 해외 기간봉은 현재 사용 중인 KIS API 요청에 기준일(`BYMD`)만 있어 국내처럼 날짜 시작 범위를 지정할 수 없다. API가 반환한 유효한 행 전체를 유지한다. [KIS 공식 해외 기간봉 샘플](https://github.com/koreainvestment/open-trading-api/blob/main/examples_llm/overseas_stock/dailyprice/dailyprice.py)
- 처리 행 감소는 KIS 호출 수를 줄이지 않으므로 총 실행 시간 개선율은 배포 후 fetch/DB write 단계 계측으로 판정한다.

## 일봉 공개 조회

일봉 API는 V67의 시장·코드·주기·날짜 유일 제약을 전제로 유효 봉을 날짜 역순으로 제한 조회한다. 단일·일괄 조회는 같은 SQL과 유효성 조건을 사용한다. PostgreSQL 회귀 테스트는 기존 순위 조회와 결과 및 방문 행을 비교한다.

## 현재 구현 및 남은 작업

- 신규 유니버스 적재·무결성 디버깅 API: 완료
- 유니버스 기반 일·주·월봉 캐시 테이블: 구현 완료 (`V67`)
- 운영 검증: 국내 유니버스는 `KOSPI`·`KOSDAQ` 시장 코드로 저장하며, 캐시 현황은 `market`별로 검증한다.
- 일봉 캐시 자동화: `D` 1시간, `W` 24시간, `M` 24시간 freshness 판정
- 주봉·월봉 timeframe별 독립 간격 판정: 구현 완료 (`fetched_at` 기준)
- 하루 1회 캐시 결과 Discord 요약: 구현 완료 (DB dedupe)

현재 탐지와 캐시는 `*_instrument_universe` 및 `*_instrument_universe_candles`만 사용한다.

## 검증 API

`GET /api/admin/instrument-universe-debug`는 유니버스 건수·시장별 분포·중복·최근 동기화 이력을 반환한다. 캐시 작업 결과는 `automation_runs`와 각 캐시 테이블의 `fetched_at`을 함께 대조한다.
