# 미국 시총 1조 달러 이상 보통주 기업 재무 추적

> 상태: 운영 중인 조사 기록(첫 기준선) | 최초 스크리닝 확인일: 2026-11-18 | 가격 기준: 2026-11-17 미국 종가 | 금융 통화: USD

## 범위 및 유니버스

미국 거래소(Nasdaq/NYSE)에 보통주를 상장한 **미국 법인 발행사**를 발행사 단위로 관리한다. 법인 설립 관할과 미국 내 본사 소재를 포함 기준으로 삼으며, SEC 등록만으로 미국 발행사로 분류하지 않는다. SpaceX는 2026-09-30 10-Q에 Texas 법인으로 기재되고 SPCX Class A Common Stock가 Nasdaq 등록 보통주로 표시되어 포함한다. 다만 상장되지 않은 Class B는 별도 의결권을 가지며 Class A와 동일 가격으로 거래된다는 근거가 없으므로, 발행사 전체 시가총액은 미확정이다. 보통주 클래스가 여럿인 발행사는 한 문서에 묶고(Alphabet GOOGL/GOOG, Berkshire BRK.A/BRK.B), ADR/DR 등 예탁증서는 제외한다. 외국 발행사 TSM은 NYSE 증권 등록표에 common shares도 기재되어 있지만, SEC Form 20-F는 실제 NYSE 상장 증권을 ADS로 구분하고 SEC Exhibit 2.1은 common shares가 ADS 등록 요건상 기재된 것으로 거래용이 아니라고 밝힌다. 이에 따라 TSM은 미국 상장 보통주가 아닌 예탁증서 경로로 취급해 제외한다([2025 Form 20-F](https://www.sec.gov/Archives/edgar/data/1046179/000162828026025362/tsm-20251231.htm), [Exhibit 2.1](https://www.sec.gov/Archives/edgar/data/1046179/000162828026025362/exhibit21.htm)). 우선주, ETF/ETN, DR/ADR 및 펀드 증권은 포함하지 않는다.

2026-11-18 (KST) Nasdaq 공식 [Stock Screener](https://www.nasdaq.com/market-activity/stocks/screener)의 전체 거래소 조회를 통해 해당 화면의 [공개 JSON 데이터(offset 0)](https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=5000&offset=0&exchange=all)와 [다음 페이지(offset 5000)](https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=5000&offset=5000&exchange=all) (`exchange=all`, `limit=5000`) 7,291개 symbol 행을 확인했다. 화면의 `marketCap`이 $1T 이상인 행은 아래 15개 symbol이었다. 같은 issuer의 여러 클래스(Alphabet, Berkshire)는 한 회사로 중복 집계하지 않았고, SEC 법인·증권 공시를 대조해 TSM 행은 미국 상장 common stock이 아니라 NYSE ADS로 제외했다. 이에 따라 현재 기준선은 Nasdaq 공식 화면의 전 종목 시총 스캔과 SEC 법인·증권 유형 확인을 결합한 12개 미국 법인 issuer 목록이다. 다만 Nasdaq 화면의 관측 시각·주식수 산정 방식은 응답에 별도 노출되지 않으며 다중 클래스·SPCX의 클래스별 가치에 대한 독립 시총 산출은 아니므로, 아래 값은 유니버스 발견 근거이지 정확한 issuer-wide valuation으로 합산하지 않는다.

| Nasdaq symbol | 화면의 증권명 | Nasdaq `marketCap` (USD T) | 처리 |
|---|---|---:|---|
| AAPL | Apple Inc. Common Stock | 5.114 | 포함 |
| MSFT | Microsoft Corporation Common Stock | 3.759 | 포함 |
| NVDA | NVIDIA Corporation Common Stock | 3.747 | 포함 |
| GOOGL | Alphabet Inc. Class A Common Stock | 3.445 | 포함; GOOG와 같은 issuer |
| GOOG | Alphabet Inc. Class C Capital Stock | 3.413 | 포함; GOOGL과 같은 issuer |
| AMZN | Amazon.com, Inc. Common Stock | 2.789 | 포함 |
| SPCX | Space Exploration Technologies Corp. Class A Common Stock | 1.924 | 포함; Class B의 독립 가치 미확인 |
| TSM | Taiwan Semiconductor Manufacturing Company Ltd. | 1.865 | 제외; NYSE ADS |
| AVGO | Broadcom Inc. Common Stock | 1.631 | 포함 |
| META | Meta Platforms, Inc. Class A Common Stock | 1.582 | 포함 |
| TSLA | Tesla, Inc. Common Stock | 1.502 | 포함 |
| LLY | Eli Lilly and Company Common Stock | 1.332 | 포함 |
| BRK/A | Berkshire Hathaway Inc. | 1.302 | 포함; BRK/B와 같은 issuer |
| BRK/B | Berkshire Hathaway Inc. | 1.296 | 포함; BRK/A와 같은 issuer |
| WMT | Walmart Inc. Common Stock | 1.012 | 포함; $1T 경계 |

Stockinsky는 TSM을 포함해 13개, CompaniesMarketCap의 미국 기업 순위는 12개를 $1T 이상으로 표시하여 화면 결과의 보조 교차확인으로 사용했다. WMT는 Nasdaq screener 표시값 약 $1.012T이며, Nasdaq 공식 2026-11-17 종가 $127.52 × SEC 최신 공시 주식수 7,933,746,241주(2026-08-26) 산식은 약 $1.0117T다. 종가와 주식수 기준일이 달라 확정 동일일 시총은 아니며 다음 갱신 때 경계 상태를 재평가한다. 향후 자료가 바뀌면 유니버스 포함·제외 이력을 남기며 과거 기준선을 덮어쓰지 않는다. SpaceX의 9월 말 SEC filing은 법인 소재지를 Texas로, Class A Common Stock의 등록 거래소를 Nasdaq으로 기재한다. 회사별 금융 사실은 각 dossier의 SEC 원문을 기준으로 하고, 2026-11-18 확인 가능한 최신 공시에서 유동자산·유동부채·현금성 자산·이자부채·리스·보고된 만기 및 신용한도 요약을 정리했다. 업종별 공시 분류 차이와 미공개 만기표는 후속 filing에서 확인한다.

## 공통 분석 계약

- 기록 단위는 발행사이며, 각 문서는 공통 식별자 `US-TD-<TICKER>` 및 영속 경로를 사용한다. 재무금액은 달리 표시하지 않는 한 USD 10억(billion)이며, 재무제표의 현지 회계기간을 그대로 표기한다.
- 기본 출처: SEC EDGAR 10-K/10-Q 및 회사 IR에 실린 SEC 제출 실적자료. 조회 시각은 2026-11-18 (KST); 보고기간 종료일은 각 문서에서 따로 적는다.
- 현금창출력은 GAAP 영업현금흐름(CFO), 유형자산 취득액(capex), `CFO-capex` 계산치를 같은 기간 기준으로 기록한다. 회사가 정의한 비GAAP FCF와 이 자체 계산치를 혼동하지 않는다. 리스 원금, 인수, 투자자산 매입 등은 간이 FCF에서 빠질 수 있다.
- 재무건전성은 현금·유동 투자자산, 이자부채, 리스, 원금 만기, 신용한도/약정, CFO와 capex 추세 및 중요한 보증·법률 위험을 함께 본다. 업종 특성이 다른 보험·지주회사·유통업의 지표를 단순 순위화하지 않는다.
- 각 dossier의 재무상태 표준 필드는 보고기간 종료일, SEC filing form·보고기간·접수일·accession 번호/URL, 유동자산·유동부채 및 계산 유동비율(비교 부적절 시 사유), 제한 여부를 구분한 현금·유동투자, 이자부채(원금/장부가 및 유동/비유동 구분), 운영·금융리스, 채무원금 만기, 미사용/사용 credit facility와 covenant, 모회사·자회사 차입 및 보증관계다. 각 항목의 기준일을 문서의 재무상태표 날짜에 연결한다.
- 금액 상태는 `확인`, `미공시`, `미확인`, `해당 없음`을 구분한다. `미공시`는 검토한 filing에 별도 총액/일정이 없는 경우, `미확인`은 자료 검토나 근거 연결을 완료하지 못한 경우, `해당 없음`은 filing이 비적용을 뒷받침하는 경우에 쓴다. 공시에서 0이라고 확인하지 않은 값은 0으로 기록하지 않는다. 원금과 장부가, 모회사와 자회사, 부채와 리스, 현금과 제한/투자자산을 합산해 하나의 값처럼 표시하지 않는다.
- 매 filing 갱신 시 CFO/capex/FCF의 기간 일치 계산, 유동비율, debt/lease/만기/facility 표를 재계산하고 이전 기준 대비 변화·주요 위험·미확인 항목을 기록한다. 정정 공시는 새 revision으로 남기고 SEC accession URL과 접수일을 갱신한다.
- 평가어는 `높음`, `중간`, `관찰`이며 매수/매도 등급이 아니다. `높음`은 지속적인 양(+)의 CFO와 투자 이후에도 충분한 유동성/관리 가능한 부채가 공시에 드러날 때, `중간`은 양호한 현금창출과 함께 큰 투자·부채 요인이 확인될 때, `관찰`은 투자로 CFO를 초과하는 지출·급격한 레버리지·신규 상장 또는 핵심 재무자료 미확인이 지배할 때 쓴다. 숫자만으로 기계 판정하지 않으며 근거 문장을 각 문서에 적는다.
- 확인되지 않은 숫자는 위 상태값으로 표시한다. 다음 갱신은 새 SEC 분기/연차 보고서 공시 때 수행하고 filing period·접수일·정정 여부를 dossier와 cohort index에 반영한다. 시총 스크리닝은 월 1회 및 급격한 경계 이탈 때 재평가한다.

## 분기 dossier 갱신 체크리스트

각 issuer dossier를 갱신할 때 아래 순서를 적용하고 완료되지 않은 항목은 `미확인` 또는 `미공시`로 남긴다. 수정은 해당 발행사 문서와 이 인덱스 요약에만 반영하고, cohort 전체 수치·평가에는 근거 없이 전파하지 않는다.

1. **기준 filing 고정**: SEC submissions/filing index에서 최신 10-Q/10-K와 정정 filing 여부를 확인한다. form, period end, 접수일, accession, 공식 원문 URL을 기록한다. 8-K/IR 실적자료가 최신이면 해당 자료의 미감사·비GAAP 여부와 10-Q 미제출 상태를 분리 표기한다.
2. **현금창출력 재산출**: 동일한 fiscal period의 GAAP CFO와 PP&E additions/purchases를 추출해 `CFO-capex`를 직접 계산한다. 회사 FCF는 별도 대조 열에 둔다. TTM 값을 쓸 때 분기 누적과 혼합하지 않고, 계산에 포함한 네 분기/기간을 기록한다.
3. **기말 유동성 재산출**: balance sheet 날짜를 고정하고 current assets/current liabilities와 유동비율을 계산한다. 현금, unrestricted marketable securities, restricted cash/investments, receivables, 재고·선급금은 별도로 분류한다. 현금에 시장성 지분증권·미수금·제한투자를 포함하지 않는다.
4. **부채·리스·만기 분리**: 원금과 net carrying value, 유동·비유동 debt, 금융·운영 lease liability, 비소구/담보 채무를 원문 분류대로 기록한다. maturity schedule이 없으면 단기분을 연도별 만기로 추정하지 않는다. 각 분기마다 상환·신규발행·차환 및 다음 12개월 금액을 이전 기준과 비교한다.
5. **조달여력·우발부담 확인**: facility별 committed amount, drawn/undrawn balance, 만기, 통화/담보, covenant, LC/보증 sublimit을 확인한다. CP 프로그램은 facility와 구별한다. purchase/supplier financing, guarantees/backstops, leases not commenced, investment commitments, acquisition milestones 및 related-party debt는 지급조건·trigger·법적 채무자를 붙여 기록하고 funded debt에 더하지 않는다.
6. **법인 책임 경계 검증**: parent, subsidiary, non-recourse borrower와 보증인을 SEC debt/guarantee note 및 관련 계약 exhibit에서 확인한다. 연결표만으로 개별 법인 보증을 유추하지 않는다. 검토한 filing·note 범위를 기록해 `미공시`와 `미확인`을 구별한다.
7. **판정·인덱스·로그 반영**: 변화 원인, 현금창출의 질, 투자·차입·약정에 따른 위험과 남은 미확인을 문장으로 재평가한다. cohort 표의 기준기간·평가 요약과 dossier 링크를 갱신하고, `DEVELOPMENT_LOG.md`에 목적·범위·근본 원인/변경·검증·배포 상태를 기록한다. 문서 카탈로그 write/check와 `git diff --check`를 수행한다.

## 현금흐름 기준선 비교표

아래 `CFO-capex`는 dossier 수치를 그대로 옮긴 산술 비교값이다. 기간 길이와 회사별 capex 정의가 같지 않으므로 금액 크기만으로 기업을 순위화하지 않는다. 보고기간 종료일과 capex 범위는 각 행의 dossier에서 SEC 원문 근거를 확인한다. 금액은 USD 10억이며, 음수는 해당 보고기간 CFO보다 표기 capex가 컸다는 뜻이다.

| 발행사 | 기간·종료일 | CFO | capex/투자지출 기준 | CFO-capex | 상세 |
|---|---|---:|---|---:|---|
| Apple (AAPL) | FY2026 연간 · 2026-09-26 | 145.097 | PP&E 취득 9.041 | 136.056 | [dossier](/manuals/company-analysis/us/trillion-dollar/AAPL-cashflow-balance-sheet-2026-11-18.md) |
| Microsoft (MSFT) | FY2027 Q1 · 2026-09-30 | 58.000 | 유형자산 취득 39.367 | 18.633 | [dossier](/manuals/company-analysis/us/trillion-dollar/MSFT-cashflow-balance-sheet-2026-11-18.md) |
| NVIDIA (NVDA) | FY2027 첫 9개월 · 2026-10-25 | 122.675 | 유형·무형자산 취득 8.856 | 113.819 | [dossier](/manuals/company-analysis/us/trillion-dollar/NVDA-cashflow-balance-sheet-2026-11-18.md); 회사 미감사 보충자료 |
| Alphabet (GOOGL/GOOG) | 2026 첫 9개월 · 2026-09-30 | 127.149 | 유형자산 취득 131.953 | -4.804 | [dossier](/manuals/company-analysis/us/trillion-dollar/GOOGL-cashflow-balance-sheet-2026-11-18.md) |
| Amazon (AMZN) | 최근 12개월 · 2026-09-30 | 168.300 | PP&E 취득액에서 매각대금·인센티브 차감 210.657 | -42.357 | [dossier](/manuals/company-analysis/us/trillion-dollar/AMZN-cashflow-balance-sheet-2026-11-18.md) |
| SpaceX (SPCX) | 2026 첫 9개월 · 2026-09-30 | 13.097 | PP&E 취득 48.069 | -34.972 | [dossier](/manuals/company-analysis/us/trillion-dollar/SPCX-cashflow-balance-sheet-2026-11-18.md) |
| Meta (META) | 2026 첫 9개월 · 2026-09-30 | 96.873 | PP&E 취득 83.055 | 13.818 | [dossier](/manuals/company-analysis/us/trillion-dollar/META-cashflow-balance-sheet-2026-11-18.md) |
| Broadcom (AVGO) | FY2026 첫 9개월 · 2026-08-02 | 32.950 | PP&E 취득 1.013 | 31.937 | [dossier](/manuals/company-analysis/us/trillion-dollar/AVGO-cashflow-balance-sheet-2026-11-18.md) |
| Tesla (TSLA) | 2026 첫 9개월 · 2026-09-30 | 14.897 | PP&E 취득 13.014 | 1.883 | [dossier](/manuals/company-analysis/us/trillion-dollar/TSLA-cashflow-balance-sheet-2026-11-18.md) |
| Eli Lilly (LLY) | 2026 첫 9개월 · 2026-09-30 | 27.420 | PP&E 취득 8.437 | 18.983 | [dossier](/manuals/company-analysis/us/trillion-dollar/LLY-cashflow-balance-sheet-2026-11-18.md) |
| Berkshire (BRK.A/BRK.B) | 2026 첫 9개월 · 2026-09-30 | 33.914 | PP&E + lease용 장비 취득 16.137 | 17.777 | [dossier](/manuals/company-analysis/us/trillion-dollar/BRK.B-cashflow-balance-sheet-2026-11-18.md); 보험·지주 구조로 일반사업회사 capex와 직접 비교 주의 |
| Walmart (WMT) | FY2027 상반기 · 2026-07-31 | 19.710 | PP&E 취득 14.181 | 5.529 | [dossier](/manuals/company-analysis/us/trillion-dollar/WMT-cashflow-balance-sheet-2026-11-18.md); 회사 공시 FCF와 일치 |
## 기준선 문서

| 발행사 | 추적 ticker/class | 2026-11-18 Nasdaq Stock Screener snapshot (USD T) | 최신 재무기간 종료 | 초기 평가 | 문서 |
|---|---|---:|---|---|---|
| Apple Inc. | AAPL | 5.114 | 2026-09-26 | 높음 | [dossier](/manuals/company-analysis/us/trillion-dollar/AAPL-cashflow-balance-sheet-2026-11-18.md) |
| Microsoft Corporation | MSFT | 3.759 | 2026-09-30 | 중간; capex·$364.6B 미개시 리스·인식 finance lease/제한 투자 및 OpenAI 약정 관찰 | [dossier](/manuals/company-analysis/us/trillion-dollar/MSFT-cashflow-balance-sheet-2026-11-18.md) |
| NVIDIA Corporation | NVDA | 3.747 | 2026-10-25 | 현금·부채 여력 높음; $518B 미래 약정·별도 $32B 조건부 약정·$118B 보증 최대노출 및 interim CEO 체제·Hugging Face 인수조건 미공개 관찰(미감사 자료) | [dossier](/manuals/company-analysis/us/trillion-dollar/NVDA-cashflow-balance-sheet-2026-11-18.md) |
| Alphabet Inc. | GOOGL / GOOG | 3.445 (GOOGL row; GOOG 3.413) | 2026-09-30 | 중간/관찰; capex·$924.4B 구매약정·backstop/보증 감시; 기준일 후 €6B 모회사채 발행 | [dossier](/manuals/company-analysis/us/trillion-dollar/GOOGL-cashflow-balance-sheet-2026-11-18.md) |
| Amazon.com, Inc. | AMZN | 2.789 | 2026-09-30 | 중간; TTM 단순 FCF -$42.357B·리스 및 최대 $80B 담보부 공급금융 감시 | [dossier](/manuals/company-analysis/us/trillion-dollar/AMZN-cashflow-balance-sheet-2026-11-18.md) |
| Space Exploration Technologies Corp. | SPCX | 1.924 (화면 추정; Class B 미검증) | 2026-09-30 | 관찰; 투자부담·관련자 sale-leaseback debt·신규 상장 | [dossier](/manuals/company-analysis/us/trillion-dollar/SPCX-cashflow-balance-sheet-2026-11-18.md) |
| Meta Platforms, Inc. | META | 1.582 | 2026-09-30 | 중간/관찰; $454.52B 계약의무·$355.73B 미개시 lease·restricted cash 감시 | [dossier](/manuals/company-analysis/us/trillion-dollar/META-cashflow-balance-sheet-2026-11-18.md) |
| Broadcom Inc. | AVGO | 1.631 | 2026-08-02 | 현금 높음; 레버리지·2031년 이후 만기 집중 감시 | [dossier](/manuals/company-analysis/us/trillion-dollar/AVGO-cashflow-balance-sheet-2026-11-18.md) |
| Tesla, Inc. | TSLA | 1.502 | 2026-09-30 | 중간; FCF 얇음·보증 노출 확인 | [dossier](/manuals/company-analysis/us/trillion-dollar/TSLA-cashflow-balance-sheet-2026-11-18.md) |
| Eli Lilly and Company | LLY | 1.332 | 2026-09-30 | 중간; 9개월 단순 FCF +$18.983B, 부채·사업개발 후속대가 감시 | [dossier](/manuals/company-analysis/us/trillion-dollar/LLY-cashflow-balance-sheet-2026-11-18.md) |
| Berkshire Hathaway Inc. | BRK.A / BRK.B | 1.296 (BRK/B row; BRK/A 1.302) | 2026-09-30 | 유동성 높음; float·보증·자회사 부채 분리 | [dossier](/manuals/company-analysis/us/trillion-dollar/BRK.B-cashflow-balance-sheet-2026-11-18.md) |
| Walmart Inc. | WMT | 1.012 | 2026-07-31 | 중간; 운전자본·$6.4B supplier financing 감시; 시총 경계 | [dossier](/manuals/company-analysis/us/trillion-dollar/WMT-cashflow-balance-sheet-2026-11-18.md) |

## SEC 원문 재대조 기록

- [발행사별 SEC 원문 재대조 인덱스](/manuals/company-analysis/us/trillion-dollar/reviews/README.md): 최신 filing과 dossier 수치·범주 대조 기록.

> 위 기준선 표는 2026-11-18 Nasdaq Stock Screener symbol 행의 `marketCap`을 기록한다. 이 screen은 전체 미국 거래소 symbol universe의 후보를 좁히는 데 사용하며, 아래 11월 17일 SEC 주식수 × 공식 종가 표는 기준일이 다른 독립 교차검산이므로 직접 혼합하지 않는다. 다중 클래스와 SpaceX Class B screen 계산은 별도 검증되지 않았다. WMT는 경계 종목으로 월간 재평가한다.


## 산식 교차검산 (2026-11-17 종가)

다음 표는 SEC 공시 발행주식 수와 Nasdaq 공식 2026-11-17 historical close로 계산한 잠정 검산이다. 종목별 SEC 주식수 기준일이 달라 공식 시총이 아니다. Alphabet은 클래스별 상장 종가로 산출하고 Meta는 A/B가 동일 경제적 권리라는 공시에 따라 META 종가를 적용했다. Berkshire는 회사가 제공한 A/B 환산 관례를 사용했다. SpaceX Class B는 10:1 의결권을 가진 비상장 주식이다. SEC가 1:1 자발적 전환권을 공시하지만 Class B 자체의 거래가격은 없으므로 Class A 가격으로 계산한 전체 주식가치는 조건부 참고값이다. SEC가 공시한 최근 Class A 주식수만 사용한 Class A 가치도 별도 산출해 컷오프 비교에 쓴다.

| 발행사 | 종가 기준 | SEC 발행주식 수 기준 | 산식상 시총 (USD T) | 종가 및 SEC 주식수 근거 |
|---|---:|---:|---:|---|
| Apple (AAPL) | $351.91 | 14,532,182,000 (2026-10-23) | 5.114 | [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/aapl/historical), [SEC 10-K](https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/aapl-20260926.htm) |
| Microsoft (MSFT) | $506.24 | 7,426,194,552 (2026-10-22; 10-Q cover) | 3.7594 | [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/msft/historical), [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/789019/000119312526436133/msft-20260930.htm) |
| NVIDIA (NVDA) | $155.46 | 약 24,100,000,000 (2026-08-21; 10-Q 반올림) | 3.747 | [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/nvda/historical), [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/1045810/000104581026000075/nvda-20260726.htm) |
| Alphabet (GOOGL/GOOG) | GOOGL $280.20; GOOG $277.60 | A 5.888B, B 0.827B, C 5.579B (2026-10-21; 10-Q 반올림) | 3.430 | [Nasdaq GOOGL](https://www.nasdaq.com/market-activity/stocks/googl/historical), [Nasdaq GOOG](https://www.nasdaq.com/market-activity/stocks/goog/historical), [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/1652044/000165204426000084/goog-20260930.htm). Class B는 비상장이나 경제적 권리 기준으로 Class A close 적용 |
| SpaceX (SPCX) | $141.70 (Class A, Nasdaq 2026-11-17 종가) | A 8,246,541,218 + B 5,334,522,491 (SEC 기준 2026-10-15) | Class A만 1.169; 전체주식 1.924* | Class A-only 계산은 약 $1.169T로 컷오프 초과(가격/주식수 기준일 불일치로 잠정). $1.924T는 Class A 가격을 Class B에도 적용한 조건부 값이며 issuer-wide 확정 시총 아님. [Nasdaq 공식 과거시세](https://www.nasdaq.com/market-activity/stocks/spcx/historical), [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/1181412/000162828026066880/spcx-20260930.htm)
| Amazon (AMZN) | $257.89 | 10,813,138,306 (2026-10-21; 10-Q cover) | 2.7886 | [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/amzn/historical), [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/1018724/000101872426000040/amzn-20260930.htm) |
| Meta (META) | $618.87 | A 2,214,472,367 + B 341,768,886 (2026-10-16; 10-Q cover) | 1.5820 | [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/meta/historical), [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/1326801/000162828026066773/meta-20260930.htm) (A/B 동일 배당·청산 권리) |
| Broadcom (AVGO) | $341.60 | 4,773,629,865 (2026-08-28) | 1.631 | [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/avgo/historical), [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/1730168/000173016826000080/avgo-20260802.htm) |
| Tesla (TSLA) | $380.11 | 3,952,757,946 (2026-10-15) | 1.502 | [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/tsla/historical), [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/1318605/000162828026066775/tsla-20260930.htm) |
| Eli Lilly (LLY) | $1,415.55 | 940,745,031 (2026-10-26) | 1.3317 | [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/lly/historical), [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/59478/000005947826000108/lly-20260930.htm) |
| Berkshire Hathaway (BRK.A/BRK.B) | BRK.B $586.76 | B 1,403,805,594 + A 480,476 × 1,500 (2026-10-28) | 1.247 | [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/brk.b/historical), [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/1067983/000119312526452412/brka-20260930.htm) |
| Walmart (WMT) | $127.52 | 7,933,746,241 (2026-08-26) | 1.012 | [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/wmt/historical), [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/104169/000010416926000154/wmt-20260731.htm) |

## 유니버스 전수성 확인 상태

SEC의 `company_tickers_exchange.json` 및 submissions API는 상장사 ticker/거래소/CIK와 filing 자료를 제공하지만 시총 자체는 제공하지 않는다. 별도로 Nasdaq Stock Screener 전체 거래소 query(`exchange=all`, `limit=5000`, offsets 0·5000)를 순회해 7,291개 symbol 행을 확인했다. 응답의 `marketCap >= $1T`는 15개 행/13개 issuer였고, 다중 클래스 issuer 두 곳을 중복 제거하고 SEC 공시로 TSM NYSE ADS를 제외하면 12개 미국 보통주 issuer가 남아 현재 dossier와 일치한다. 이 절차는 screen 시점 universe completeness의 근거다. 단, Nasdaq 응답은 quote/share-count 산정시각과 정확한 fully diluted count를 제공하지 않으므로 화면 수치를 정확한 동일시각 issuer-wide market cap으로 해석하지 않는다. Stockinsky 13개(TSM 포함) 및 CompaniesMarketCap 미국 12개 목록은 독립적인 보조 교차확인이다.

SEC의 공식 [EDGAR data API 설명](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)와 [상장 ticker/CIK/exchange 파일 설명](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data)을 기준으로 보면 SEC filing만으로는 동일일 시총을 전수 계산할 수 없다. 이 문서의 issuer inclusion은 전체 symbol을 반환하는 Nasdaq screen과 SEC issuer/security classification을 결합한 기준이며, 각 기업의 SEC 재무상태 평가와 정확한 fully diluted issuer valuation은 구분한다. 동일일 정확 주식수·다중 클래스별 실제가격을 별도 산출하지 못한 시총은 화면 관측값 또는 근사치로 표기한다.

NVDA와 Alphabet의 SEC 주식수 일부는 반올림 공시되어 산식 결과도 근사치다. Microsoft, Amazon, Meta는 10-Q cover의 정확한 주식수를 사용했으나 기준일(각각 10/22, 10/21, 10/16)과 종가 기준일(11/17)은 다르다. Alphabet Class B 가격은 Class A를 대리값으로 사용했다. Meta filing은 Class A/B가 동일한 배당·청산 권리를 가진다고 설명한다. Meta Class C 주식 배당은 2027-01-19 효력 예정이므로 2026-11-17 계산에서 제외했다. *SPCX $1.924T는 SEC 최신 cover page의 Class A와 Class B 발행주식 수 합계에 상장 Class A 종가를 모두 적용한 민감도 계산일 뿐이다. Class B는 10:1 의결권 및 Class A로의 1:1 자발적 전환권을 가진 비상장 주식이다. Class A 거래가격을 Class B에 대입한 $1.924T 전체주식 값은 조건부 참고 계산이며 Class B의 독립 가격·동일한 가격 형성 근거가 없어 공식 issuer-wide 시총으로 해석할 수 없다. Class A 자체 가치 proxy는 최신 SEC share count(10/15)와 Nasdaq 공식 종가(11/17)를 사용해 약 $1.169T로 계산되며, 두 기준일이 달라 근사치다. Class C 미발행 수권주식은 제외했다. WMT 계산치는 약 1.2% 경계 초과여서 민감도가 높다. 거래소 공식 종가와 동일일 정확 주식수를 확보하지 않아 전체 표는 잠정 검산으로 유지한다.
## 경계 종목 상세 산식 확인

아래 4개 경계 종목의 기존 계산 세부 내역이다. 공식 거래소 시총이나 11월 17일 당일 발행주식 수를 의미하지 않는다. 주식수는 가장 최근 확인한 SEC filing 기준일을 그대로 표시했다. 2026-11-17 종가는 SPCX뿐 아니라 표의 모든 ticker에 대해 Nasdaq 공식 historical API에서 다시 확인했다. SPCX Class B에 Class A 종가를 적용한 계산은 조건부다. 계산식은 `SEC 공시 주식수 × 2026-11-17 종가`이며, 반올림은 십억 달러 단위다.

| 발행사 | 종가 (USD) | 주식수 (SEC 기준일) | 산식상 시총 | 해석 |
|---|---:|---:|---:|---|
| Walmart (WMT) | $127.52 | 7,933,746,241 (2026-08-26) | $1.0117T | close [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/wmt/historical), shares [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/104169/000010416926000154/wmt-20260731.htm). 추정치가 경계에서 약 1.2% 위여서 다음 filing shares 및 동일 거래일 가격 확인 전까지 잠정 포함. |
| Eli Lilly (LLY) | $1,415.55 | 940,745,031 (2026-10-26) | $1.3317T | close [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/lly/historical), shares [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/59478/000005947826000108/lly-20260930.htm). |
| Berkshire Hathaway (BRK.A/BRK.B) | $586.76 (BRK.B) | 2,124,519,594 Class B-equivalent (2026-10-28: B 1,403,805,594 + A 480,476 × 1,500) | $1.2466T | close [Nasdaq historical](https://www.nasdaq.com/market-activity/stocks/brk.b/historical), shares and 1,500:1 equivalent convention [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/1067983/000119312526452412/brka-20260930.htm). |
| SpaceX (SPCX) | $141.70 (Class A) | A 8,246,541,218 + B 5,334,522,491 (2026-10-15) | Class A $1.1685T; all A/B $1.9244T* | Class A-only proxy exceeds $1T using 2026-11-17 Nasdaq close and 2026-10-15 SEC share count; combined value is conditional and issuer-wide cap remains unconfirmed. [Nasdaq](https://www.nasdaq.com/market-activity/stocks/spcx/historical), [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/1181412/000162828026066880/spcx-20260930.htm) |

같은 날짜 종가라도 가격 출처·장외/수정 종가 처리, SEC 주식수 기준일 이후 자사주 매입·발행, 다중 클래스 권리 구조에 따라 값이 달라질 수 있다. 그래서 기존 스크리닝을 소급해 공식 확정치로 바꾸지 않는다. 후속 월간 점검은 거래소 공식 closing-price feed와 같은 날의 filing/공시 share count를 확보하고 모든 발행사에 동일 산식을 적용한다.


## 업종별 비교 예외

보험·지주회사인 Berkshire는 일반 사업회사의 유동자산/유동부채 비율로 평가하지 않는다. dossier에는 총자산·총부채·자기자본, 보험 float, 모회사/자회사 부채 범위, 현금·미국 국채와 자회사별 보증 범위를 기록하고 이 기준으로 자본구조를 비교한다. 다른 기업도 유동비율은 보조지표이며 단독 지급능력 등급으로 사용하지 않는다.

## 시총 경계 상태 및 유니버스 편입 이력

시장 스크리닝 관측일은 2026-11-18이고 독립 산식의 종가 기준은 마지막 완전 거래 세션인 2026-11-17이다. Nasdaq screen은 전체 7,291개 symbol 결과에서 컷오프 초과 15개를 반환했고 SEC issuer/security 분류 대조 결과 12개 미국 보통주 issuer가 dossier에 등록되어 있다. 화면 산정시각과 SEC share-count 기준일은 서로 다를 수 있다. 후보 스크리닝과 독립 산식은 별도 표로 유지하고 가격·주식수 기준일, 다중 클래스 규칙, 거래 상태를 함께 기록한다. 특정 시점의 컷오프 아래 하락은 과거 문서를 삭제하지 않고 상태를 `경계/기준일 이탈`로 바꾸며, 이후 재진입도 이력으로 남긴다.

- 2026-11-18 확인: Stockinsky의 TSM 포함 13개와 CompaniesMarketCap 미국 법인 12개 목록은 보조 교차확인으로 남겼다. Nasdaq Stock Screener 전체 symbol scan(7,291행)과 SEC 발행사·증권 분류를 같은 날짜 추가 대조해 15개 $1T 이상 행/13개 issuer 중 TSM ADS와 issuer 중복을 제외한 12개 미국 보통주 issuer 후보를 확정했다. Nasdaq screen 값은 동일시각 완전희석 가치가 아니라 screen 산출 필드로 표시한다.
- 2026-11-17 교차검산: 12개 후보 issuer의 가장 최근 확인 SEC 주식수와 Nasdaq 공식 종가를 곱한 잠정값이다. 가격은 거래일 공식 종가지만 share count 기준일은 issuer별로 다르므로 같은 날 확정 시총이 아니다. WMT는 share count 기준일이 2026-08-26으로 특히 오래된 상태다.
- WMT: 2026-11-18 화면상 약 $1.02T, 11월 17일 산식상 약 $1.012T로 경계 초과 폭이 작다. 이 값은 다음 세션에서 컷오프 아래로 바뀔 수 있으며, dossier는 재무 추적을 위해 보존하고 편입 여부는 월간 기준으로 다시 확인한다.
- WMT 경계 상태 (2026-11-18): 최신 기준 dossier의 SEC 10-Q는 2026-07-31 종료·2026-08-28 접수이며, Nasdaq 공식 11/17 close와 최신 SEC share count를 적용한 proxy는 $1.0117T다. Walmart IR은 FY2027 Q3 결과 발표를 2026-11-19로 공지했으므로, 11/18 현재 새 분기 filing이나 당일 share count를 선반영하지 않는다. [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/104169/000010416926000154/wmt-20260731.htm), [Walmart IR 발표 일정](https://corporate.walmart.com/news/2026/11/Walmart-To-Host-Q3-Earnings-Call-Nov-19-2026)
- SPCX: SEC 10-Q상 Class A 8,246,541,218주(2026-10-15), Nasdaq 공식 2026-11-17 종가 $141.70을 곱한 Class A-only proxy는 약 $1.169T다. 상장 Class A만으로도 잠정 $1T 문턱을 넘지만, 주식수와 종가의 기준일이 일치하지 않아 같은 날 확정 산식은 아니다. Class B 5,334,522,491주는 10:1 의결권·1:1 자발적 전환권을 가진 비상장 주식이며 독립 시세가 없다. Class A 종가를 Class B에 대입한 약 $1.924T는 조건부 참고치이고 issuer-wide market cap은 계속 미확인이다.

## 갱신 이력 및 한계

- 2026-11-18: 12개 발행사 기준선 및 balance-sheet/liquidity overlay 작성. filing 기간은 FY, 9개월, 분기 등 회사별 회계 일정에 따라 다르므로 서로 다른 기간의 FCF 수치를 직접 순위화하지 않는다. current ratio는 보조 지표로만 쓰며, 보험·유통·플랫폼의 운전자본과 lease/debt 구조를 따로 해석한다.
- 2026-11-18 Nasdaq Stock Screener 시총 표시는 공식 Nasdaq 화면의 universe screen field다. 스크리너 산정 시각·fully diluted shares·비상장 클래스 가격은 공개 응답에서 독립 검증되지 않으므로 정밀 기업가치나 투자 판정·보유 권고로 해석하지 않는다.
- 2026-11-18: Alphabet 2026-11-05 SEC Form 8-K의 €6B 모회사 notes 발행을 GOOGL dossier와 교차검토 기록에 추가했다. 발행 법인·자회사 무보증·구조적 후순위는 해당 prospectus로 확인했으며, 2026-09-30 재무상태표와 분리했다. 3분기 AUD A$5.6B와 9월 말 연결 debt 전체의 법인별 책임 범위는 미확인으로 유지한다.
- AVGO 2026-08-02 SEC 원금 만기표: 2026 remainder 2.252, 2027 0, 2028 5.127, 2029 2.405, 2030 6.406, 이후 44.889 (USD billion). TSLA 2026-09-30 debt note의 current/noncurrent principal과 담보 debt/시설 만기 구간, LLY의 2026 신규발행 채권 만기 구간 및 미사용 facility를 각 dossier에 추가했다. LLY는 전체 연도별 만기 합계표를 해당 10-Q가 제공하지 않는다.
- 후속 갱신에서 각 회사 원문 cash flow statement, balance sheet, debt/lease maturity schedule을 재확인하고, 조정/정정 보고서는 새 revision으로 기록한다. 대형 capex·인수·소송·규제 변화가 발생하면 다음 정기 갱신을 기다리지 않고 근거를 추가한다. 시총 유니버스 검증은 잠정 산식 표를 유지하며, 같은 날짜 거래소 종가·정확한 주식수·다중 클래스 가격권리 및 IPO 거래상태가 확인될 때 공식 경계 검산으로 승격한다.





## 신규 상장 감시

- Anthropic, PBC (ANT)는 2026-10-26 Form S-1로 Nasdaq Global Select Market Class A 상장을 신청했고 SEC Form 8-A는 2026-11-17 Class A common stock을 Nasdaq에 등록했다. Nasdaq Trader 공지상 실제 상장·거래 개시 예정일은 2026-11-19이므로, 2026-11-18 기준 기존 12개 거래 후보에 포함하지 않는다. Form 8-A 등록은 거래 개시나 시가총액 확정이 아니다.
- 2026-11-17 제출 S-1/A-3는 IPO 예상가격 범위 $70~$78, 공모 후 Class A 7,427,991,791주와 Class N 5,658,680,800주를 제시한다. Class N은 Class A와 동등한 경제적 권리를 갖고 공개시장 매도 등 일정 이전 시 같은 수의 Class A로 자동 전환된다. 두 보통주 클래스 합계 13,086,672,591주에 예상가격 범위를 적용한 기초주식 기준 참고값은 약 $0.916T~$1.021T (주당 $74 midpoint 약 $0.968T)이다. 이는 최종 공모가·거래가격이 아닌 잠정 계산이며, 옵션·미가득 RSU 등 희석증권을 포함하지 않는다. 범위 상단이 $1T를 넘으므로 상장 후 실제 종가와 최신 주식수로 즉시 재판정할 경계 후보로 감시한다.
- 상장 후 첫 거래가격, 실제 발행주식수 및 희석 기준별 값을 SEC 최종 prospectus와 거래 자료로 확인하기 전에는 투자 유치 valuation을 상장 시가총액으로 간주하지 않는다.
- 공식 근거: [Nasdaq Trader ANT listing notice](https://www.nasdaqtrader.com/TraderNews.aspx?id=DTN2026-28), [SEC Form 8-A (2026-11-17)](https://www.sec.gov/Archives/edgar/data/2130357/000162828026074342/anthropic-8xa12b.htm), [SEC S-1/A-3 (2026-11-17)](https://www.sec.gov/Archives/edgar/data/2130357/000162828026074338/anthropicpbc-sx1ax3.htm).
