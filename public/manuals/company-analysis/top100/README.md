# 국내·미국 시가총액 상위 100개사 재무 분석

<!-- catalog-description: 국내와 미국의 기준일별 시가총액 상위 100개 발행사를 추적하고 현금창출력·재무건전성을 공식 공시 근거로 평가하는 공통 기준과 진행 현황입니다. -->

> 상태: 분석 체계 수립 중. 현재 기준일의 시총 상위 유니버스는 잠정이며, 사용자 목표인 투자 매력 1~100 순위 보고서는 현재 자료 범위로 완성되지 않았다.

## 목적과 범위

- [재무 dossier 기반 저평가 후보 스크리닝·원문 추가 검토 (2026-11-19)](/manuals/company-analysis/top100/valuation-screen-2026-11-19/README.md): 국내·미국 종목의 현금흐름·재무건전성 dossier와 최신 가격을 연결한 후속 검토 후보 및 공시 주석 추가 대조 결과.
- [투자 매력 순위 보고서 (진행 중)](/manuals/company-analysis/top100/investment-ranking/README.md): 기업의 사업·재무 질과 기준일 가격의 매력을 분리하고, 근거가 갖춰진 후보만 순위화하는 최종 보고서 계약 및 현재 상태.

국내와 미국 시장 각각 시가총액 상위 100개 **발행사**를 기준일별로 확정하고, 최신 공시의 현금창출력과 재무건전성을 근거와 함께 누적 관리한다. 순위 화면의 종목 행을 그대로 100개 회사로 세지 않는다. 같은 발행사의 여러 보통주 클래스는 한 issuer로 묶으며, 펀드·ETF/ETN/ETP·우선주·워런트·권리·유닛·DR/ADR 등 보통주가 아닌 증권은 제외한다.

- 대한민국: KOSPI·KOSDAQ의 활성 보통주 발행사. KRX 공식 종목분류와 시가총액 자료를 기준으로 한다.
- 미국: Nasdaq·NYSE 등 미국 거래소에 상장된 미국 법인 보통주 발행사. 외국 법인의 ADR/ADS와 장외 종목은 제외하고 SEC 공시로 법인·증권 유형을 확인한다.
- 순위는 유니버스 기준일의 종가 및 해당 시점에 확인 가능한 보통주 클래스별 시가총액을 발행사 단위로 합산한다. 클래스별 가격·주식 수를 검증할 수 없으면 `미확인`으로 남기며, 단일 클래스 가격을 비상장 클래스에 임의 적용하지 않는다.
- 상위 100개 유니버스는 시장별로 별도 유지한다. 순위에서 밀려난 기업과 과거 dossier를 삭제하지 않고 기준일별 편입 이력을 보존한다.

## 공식 자료와 데이터 우선순위

| 목적 | 국내 | 미국 |
|---|---|---|
| 상장종목·시총 기준선 | [KRX 정보데이터시스템 시가총액 상·하위 50종목](https://data.krx.co.kr/contents/MDC/EASY/ranking/MDCEASY017.jsp) 및 상장 종목 다운로드 자료. 상위 50 페이지 단독으로 100위를 채우지 말고 공식 전체 종목 자료를 같은 기준일로 정렬한다. | [Nasdaq Stock Screener](https://www.nasdaq.com/market-activity/stocks/screener) 및 공개 스크리너 데이터는 후보 검색용. SEC 공시의 법인·주식수·클래스 자료와 Nasdaq/NYSE 공식 종가로 경계 및 복수 클래스를 재검증한다. 스크리너 시총 산식·관측시각이 공개되지 않으면 정확 시총으로 단정하지 않는다. |
| 재무제표·공시 원문 | [DART 전자공시](https://dart.fss.or.kr/) 정기보고서 연결재무제표 및 [OpenDART 재무정보 API](https://opendart.fss.or.kr/guide/main.do). API 추출값은 해당 정기보고서 원문과 대조한다. | [SEC EDGAR filings](https://www.sec.gov/edgar/search/)의 10-K/10-Q/20-F 등 해당 발행사 최신 원문. [SEC Company Facts/Submissions API 안내](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)는 탐색·구조화 추출에 사용하고 중요한 수치는 filing 원문으로 확인한다. |
| 기업 공시 보완 | 회사 IR은 공식 공시·거래소 자료의 보조 근거로 표시한다. | 회사 IR에 게시된 실적자료는 SEC filing과 제출시각·감사 여부·GAAP/비GAAP 구분을 대조한 보조 근거로 표시한다. |

미국 시총 스크리너는 거래소 공식 자료여도 산식이 불투명할 수 있으므로 유니버스 발견과 정밀 산출을 분리한다. 각 snapshot은 조회시각, 가격 기준일, 주식수 기준일, 출처 URL, 추출 규칙, 제외·병합 판단과 데이터 한계를 기록한다. 서로 다른 날짜의 가격과 주식수를 곱한 값은 `잠정 proxy`로 이름 붙이고 공식 동일일 시총처럼 쓰지 않는다.

## 공통 재무 평가 기준

기업별 상세 양식은 [평가 dossier 템플릿](/manuals/company-analysis/top100/dossier-template.md)을 따른다. 통화는 기업의 보고 통화를 유지하고 환산값을 만들면 환율 출처·시각·산식을 함께 기록한다. 최소 최근 3개 회계연도와 최신 중간보고기간을 검토하되 회계연도 종료일이 다른 기업의 분기·연간 수치를 같은 기간인 것처럼 비교하지 않는다.

### 현금창출력

- 영업현금흐름(CFO), 유형자산 취득(capex), `CFO-capex` 계산값을 기간 일치로 나란히 기록한다. 이를 회사가 정의한 FCF와 분리한다.
- 연간 추세와 최신 12개월 또는 동일 길이 기간을 함께 보고, 운전자본 변화·주식보상·일회성 세금/합의금·고객 선수금 등 현금흐름의 질을 설명한다.
- 운전자본 세부 bridge를 적을 때는 해당 발행사의 같은 보고기간 원문 주석/API 행과 항목별로 대조한다. 공식 자료가 aggregate만 제공하면 aggregate까지만 기록하고, 다른 발행사에서 본 세부 계정을 복사하거나 역산해 채우지 않는다.
- 인수, 투자자산 매입, 배당·자사주, 리스 원금, 계약상 투자 약정은 `CFO-capex`에서 자동 차감하지 않고 별도 현금 사용으로 보여준다.
- 순이익 대비 CFO, 누적 CFO와 capex 추세를 보조로 활용하되 단일 비율을 독립 등급 기준으로 삼지 않는다.

### 재무건전성

현금 및 제한 현금, 유동 투자자산, 유동자산·유동부채, 이자부채의 원금/장부가와 만기, 리스, 미사용 신용한도와 covenant, 보증·담보·구매/투자 약정, 자본조달 의존도를 보고한다. 유동비율·순현금/순부채는 보조 계산치이며 각 구성 항목과 기준일을 명시한다. 총액이 공시에 없거나 검증이 끝나지 않은 경우 0으로 처리하지 않고 `미공시` 또는 `미확인`으로 표시한다.

### 업종별 해석

은행·보험·증권은 예금·보험계약·규제자본·유동성 및 자본적정성 공시 중심으로 평가한다. 이 업종의 CFO와 `CFO-capex`는 제조·기술 기업의 FCF와 직접 비교하지 않는다. REIT는 운영현금흐름, 유지보수·개발 capex, 배당, 순부채와 만기, 임대 점유/만기 자료를 별도 해석한다. 지주회사·복합기업은 자회사 현금과 모회사 채무 및 배당 가능성의 법인 경계를 구분한다.

## 평가 언어와 근거 상태

현금창출력과 재무건전성을 각각 `높음`, `중간`, `관찰`로 서술하고, 근거가 부족하면 `평가 보류`로 둔다. dossier는 재무 원자료의 기반 자료다. 사용자가 요청한 투자 매력 순위는 별도의 [투자 매력 보고서](/manuals/company-analysis/top100/investment-ranking/README.md)에서 기업의 사업·재무 질, 가격/가치, 위험 및 증거 신뢰도를 분리해 명시적 규칙으로 산정한다. 자료·가격·issuer 유니버스가 비교 가능한 수준이 아니면 억지로 1~100을 채우지 않고 `순위 미확정` 또는 `제외/보류`를 쓴다. 순위는 매수·매도 권고나 수익률 보장이 아니다.

원자료 상태는 `확인`(공식 자료와 기준일 확보), `미공시`(정해진 원문·주석 범위에서 항목이 공시되지 않음), `미확인`(조사 또는 근거 연결 미완료), `해당 없음`(공시상 비적용 확인)으로 통일한다. 각 수치에 원문 링크·문서 종류·접수일·보고기간·페이지/주석 또는 XBRL 태그를 남긴다.

### OpenDART 중간보고서 기간 처리

OpenDART `fnlttSinglAcntAll`은 보고서 코드(`reprt_code`)와 연결구분(`fs_div`)을 기록한다. 공식 응답 정의상 분·반기 손익계산서의 `thstrm_amount`/`frmtrm_q_amount`는 3개월 값이고, 당기·전년 동기 누적 손익은 `thstrm_add_amount`/`frmtrm_add_amount`다. 현금흐름표·재무상태표는 계정 유형과 보고기간 의미를 확인해 동일 기간끼리 비교하고, 보고서 원문과 대조한다. 3분기 API의 단일 `thstrm_amount`를 누적 매출·순이익처럼 사용하지 않는다. [공식 전체 재무제표 API 필드 정의](https://opendart.fss.or.kr/guide/detail.do?apiGrpCd=DS003&apiId=2019020).
## 문서·데이터 구조

```text
docs/company-analysis/top100/
  README.md                       # 이 조사 계약, 시장별 현황과 갱신 절차
  dossier-template.md             # 기업 dossier 공통 양식
  snapshots/                       # 기준일별 시장별 상위 100 목록과 제외 이력
    KR-YYYY-MM-DD.json
    US-YYYY-MM-DD.json
  KR/                              # 국내 issuer dossier 및 개별 갱신 기록
  US/                              # 미국 issuer dossier 및 개별 갱신 기록
```

회사 식별자는 `시장-공식발행사ID`를 기본 키로 한다(국내 DART 고유번호, 미국 SEC CIK). DART 고유번호가 아직 교차검증되지 않은 국내 후보는 `KR-종목코드`를 임시 키로 쓰고 `issuerIdBasis=KIS_STOCK_CODE_FALLBACK`으로 드러낸다. DART 고유번호 연결 전에는 검증 완료 issuer identity로 간주하지 않는다. 티커/종목코드와 회사명은 변경 가능한 표시 속성으로 저장한다. 시장·기준일·순위·증권 클래스·시총 통화/금액·가격 기준일·주식수 기준일·공식 원문 URL을 snapshot 행의 공통 데이터 계약으로 삼는다. JSON 형식과 필수 필드는 [snapshot schema](/manuals/company-analysis/top100/snapshot.schema.json)에서 관리한다. `npm run validate:company-top100`은 snapshot 100행·순위·issuer 중복·활성 COMMON_STOCK·dossier 기본 키/공식 출처·파일 경로·index 순서/링크를 확인하며 `npm run docs:check`에도 연결되어 있다. 재무 보고서는 이 기본 키를 참조하며 제목의 날짜는 재무자료 확인일, 내부에는 별도로 보고기간 종료일과 filing 접수일을 기록한다.

### 스냅샷 파일 목록과 발행 범위

| 파일 | 역할·상태 | 공개 검색 |
|---|---|---|
| [KR-2026-11-18.json](/manuals/company-analysis/top100/snapshots/KR-2026-11-18.json) | 국내 잠정 후보. 최신 종목 master·시총 경계 검증 대기 | 공개 문서 카탈로그에는 미포함; 이 인덱스와 validator가 관리 |
| [US-2026-11-17.json](/manuals/company-analysis/top100/snapshots/US-2026-11-17.json) | 초기 US 후보 스냅샷. 후속 r02가 진행 현황의 기준 | 공개 문서 카탈로그에는 미포함; 이전 버전 보존 |
| [US-2026-11-17-r02.json](/manuals/company-analysis/top100/snapshots/US-2026-11-17-r02.json) | 현재 US 잠정 후보. 클래스·시총 산식 교차 검증 대기 | 공개 문서 카탈로그에는 미포함; 이 인덱스와 validator가 관리 |

이 JSON은 대화형 문서 검색용 자료가 아니라 유니버스 입력 데이터다. 이 인덱스를 사람이 읽는 검색 진입점으로 두고, schema와 `validate:company-top100`에서 구조·참조를 검증한다. 새 snapshot을 만들면 표와 진행 현황을 함께 갱신하고, 이전 snapshot은 삭제하지 않는다.

### 진행 현황

| 시장 | 목표 | 유니버스 기준일/상태 | 평가 dossier | 완료 |
|---|---:|---|---:|---:|
| 대한민국 | 100개 issuer | [2026-11-18 후보 snapshot](/manuals/company-analysis/top100/snapshots/KR-2026-11-18.json), 잠정. KIS master 2026-10-24 common 2,438종 중 2,345종에 11-18 시총 확인; 93종 누락. OpenDART 공식 corpCode.xml로 100/100 종목코드-법인코드 연결 완료. 최신 master·시총 누락 검증 대기 | [상위 100개 진행 문서](/manuals/company-analysis/top100/KR/README.md): rank 91~95 dossier reviewed | 0 완료 · 100 진행 |
| 미국 | 100개 issuer | [2026-11-17 잠정 snapshot r02](/manuals/company-analysis/top100/snapshots/US-2026-11-17-r02.json). Nasdaq all-exchange 7,291행 후보를 SEC CIK·법인 소재지와 KIS 활성 COMMON_STOCK master로 결합. 100개 잠정 issuer, SEC CIK 기반. Broadcom(AVGO)은 KIS 보통주 확인에도 SEC metadata join 실패로 제외 후보에 남음. 시총 산식·관측 시각 및 클래스 경계 교차 검증 대기 | [상위 100개 dossier index](/manuals/company-analysis/top100/US/README.md): 기존 $1T dossier 및 SEC 원자료 기반 신규 자료 89개를 snapshot rank순 연결; 48개 dossier reviewed, 유니버스 재검증 별도 대기 | 100/100 진행 중 |

완료 수는 해당 snapshot에 편입된 issuer 중 최신 dossier의 필수 수치·공식 출처·평가·반대 근거·갱신일이 확인된 기업만 센다. 기존 [미국 $1T cohort](/manuals/company-analysis/us/trillion-dollar/README.md)는 중복 분석하지 않고 top100 snapshot과 일치하는 발행사의 자료만 검토 후 참조한다. `완료`로 연결되기 전에는 top100 분석 완료 수로 계산하지 않는다.

## 작업 순서와 품질 게이트

1. 같은 거래일의 공식 종목 universe와 종가·시총 자료를 내려받고 보통주/활성 상태를 확인한다.
2. 클래스별 행을 공식 issuer ID로 통합하고, 제외 사유와 경계 불확실성을 별도 기록한 뒤 상위 100개를 고정한다.
3. 각 issuer의 최신 정기보고서 원문과 최근 3개 연도 자료를 확보한다. 국내는 DART 연결재무제표, 미국은 SEC filing을 우선한다.
4. 템플릿의 현금흐름·유동성·부채·만기·업종별 필드를 채우고 모든 핵심 수치와 계산에 원문 근거를 연결한다.
5. 반대 근거·자료 누락·기간 차이를 독립 점검하고 현금창출력/재무건전성 평가를 기록한다.
6. 시장별 index와 snapshot 상태를 갱신하고, 상위 문서 인덱스·카탈로그·게시 매뉴얼·`DEVELOPMENT_LOG.md`를 같은 작업에서 반영한다.

순위는 월 1회 및 큰 편입 경계 변화 때 갱신한다. 재무 dossier는 새 정기보고서 제출 때 갱신하며 정정 공시는 기존 이력을 덮지 않고 새 확인 기록으로 남긴다. 새 기준일 snapshot으로 전환할 때는 validator의 대상 snapshot 설정과 본 문서의 기준일·시장 현황·index를 함께 갱신한다. 이 검증은 링크·식별·상태 연결을 보장하며 시총 산식이나 재무 원문 수치의 정확성을 대신 확인하지 않는다.

## 다음 실행

1. 국내 후보 snapshot의 미갱신 93종 경계 영향·최신 공식 master coverage를 검토하고 시총 순위를 KRX 동일 거래일 자료와 대조해 `verified` 여부를 판단.
2. 미국 snapshot의 AVGO SEC metadata join 실패와 Nasdaq 시총 산식·기준시각, SEC 공시 주식수/복수 클래스 경계값을 검산하고 verified 후보 확정.
3. 200개 1차 dossier의 핵심 현금흐름·잔액 계정을 SEC/DART 원문 표·주석과 기간·법인범위별 대조하고 결측·차이를 기록.
4. 은행·보험·REIT 등 업종별 대체지표, 이자부채 원금·만기·리스·제한현금·보증/약정을 검토해 긍정/반대 근거와 최종 평가를 rank batch별로 기록.
5. 필수 필드·근거·반대 근거 검토를 마친 issuer만 `complete`로 변경하고, 각 시장 snapshot의 보통주 유니버스·기준일 시총 경계 검증을 마친 후 최종 200개 상태를 감사.

초기 기준일은 거래소 자료의 실제 최신 완료 거래일로 정하며, 기준일을 검증하기 전에는 현재 순위라고 표시하지 않는다.


