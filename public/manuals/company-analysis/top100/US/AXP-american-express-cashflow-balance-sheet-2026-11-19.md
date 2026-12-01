# American Express Company (AXP) — 현금창출력·재무건전성 검토

> 상태: FY2026 Q3 10-Q, 2026-10/11 후속 8-K 및 채권발행 자료 대조 완료; SEC 보통주 수×snapshot 가격 시총 proxy 대사 완료; 연말 감사·자본/신용위험 추적 유지 | 식별자: `US-0000004962` | 시장: US | 검토일: 2026-11-20 | snapshot: 2026-11-17-r02

## 발행사와 분석 경계

- SEC 등록 법인 American Express Company · CIK `0000004962`; 카드 네트워크, 회원 대출, 고객 예금, debt issuance 및 자산유동화 사업을 운영한다.
- 프로젝트 instrument master상 AXP 활성 COMMON_STOCK; snapshot 발행사 rank47. SEC FY2026 Q3 10-Q cover의 2026-10-15 보통주 670,552,018주 × 2026-11-17 snapshot 가격 $315.77 = 상장 보통주 capitalization proxy $211,740,210,723.86. Nasdaq screen 값 $211,740,210,724와 $0.14 차이로 반올림 내 일치한다. 두 기준일은 33일 차이며, 발행주식수 proxy는 EPS용 diluted weighted-average shares와 다르므로 정확한 snapshot-date fully diluted 시총으로 취급하지 않는다.
- snapshot: [US-2026-11-17-r02.json](/manuals/company-analysis/top100/snapshots/US-2026-11-17-r02.json)
- 최신 정기공시: 2026-10-23 제출, 2026-09-30 종료 10-Q — [SEC 원문](https://www.sec.gov/Archives/edgar/data/4962/000000496226000409/axp-20260930.htm) · [SEC filing detail](https://www.sec.gov/Archives/edgar/data/4962/000000496226000409/0000004962-26-000409-index.htm)
- 최신 후속 공시: 2026-11-16 월간 신용 통계 [8-K](https://www.sec.gov/Archives/edgar/data/4962/000000496226000434/axp-20261116.htm); 2026-10-30 신규채권 발행 [8-K](https://www.sec.gov/Archives/edgar/data/4962/000000496226000411/axp-20261030.htm); 2026-10-08 금융범죄방지 프로그램 관련 규제합의 [8-K](https://www.sec.gov/Archives/edgar/data/4962/000000496226000376/axp-20261008.htm).
- 연간 비교 근거: FY2025 10-K, [SEC 원문](https://www.sec.gov/Archives/edgar/data/4962/000000496226000080/axp-20251231.htm). 달리 명시하지 않으면 USD billions; 연간 FY2023–25, 분기 비교는 9개월 누적이다.
- 카드대출·수취채권과 예금·차입 변동이 현금흐름에 들어가므로 일반 기업 CFO−PP&E “잉여현금”이나 current ratio를 건전성 대리지표로 사용하지 않는다. 은행의 자본·유동성·신용위험 지표로 평가한다.

## 결론 요약

- **이익과 카드 네트워크 규모는 성장했다.** 9M2026 총매출에서 이자비용 차감 후 수익 $58.606B(+10.1%), 순이익 $9.794B(+17.0%), network volumes +9%다. 카드잔액은 $221.074B로 +7%이며 premium consumer/small business의 30일+ 연체율은 1.2%로 전년 1.3%보다 낮았다.
- **신용손실률은 개선됐지만 충당금 감소를 별도 감시한다.** 9M provision $3.320B는 전년 $3.842B보다 감소했고 순상각 $3.550B는 전년 $3.397B보다 증가했다. 총 reserve는 $6.089B에서 $5.634B로 감소했고 card balance 대비 2.5%(전년 2.9%)다. 회사는 lower delinquencies와 reserve model enhancement를 주요 요인으로 들었다. 모델변경 기여와 실질적인 신용환경 효과를 향후 분기에서 구분한다.
- **규제 자본은 공시된 최소치와 회사 목표 위다.** 9/30/2026 Amex Company CET1 10.9% vs effective minimum 7.0%, Tier1 11.5% vs 8.5%, total 13.6% vs 10.5%, leverage 10.3% vs 4.0%, SLR 8.7% vs 3.0%. 회사 CET1 목표범위 10–11% 안에 있다. AENB 자회사 비율은 별도이며 CET1 10.9%, total 13.0%다.
- **유동성은 충분한 것으로 공시되나 funding markets와 card asset growth에 의존한다.** 3Q 평균 LCR은 226%(HQLA $15.245B / adjusted outflow $6.739B)다. 6.0B committed bank facility 중 $3.5B가 9월말 인출돼 있었고 이후 전액 상환; 두 securitization facility는 합계 $5.0B이며 미사용이었다. AENB의 Fed discount window 담보가능 차입능력 $93.3B는 은행 자회사 안에서 주로 사용 가능하고 모회사 가용 현금과 동일시하지 않는다.
- **주주환원은 이익의 큰 몫이다.** 9M2026 common buyback $5.505B, common dividend $1.938B, preferred dividend $0.053B; common shareholder 대상 buyback+dividend는 common에 사용 가능한 이익의 약 77%였다. 잔여 자본은 카드 잔액 성장·자본규제 및 credit loss buffer와 함께 봐야 한다.
- **대형 규제벌금과 분기 후 $3B 신규 선순위채를 별도 반영한다.** 2026-10-08 AENB는 OCC와 민사벌금 $0.350B 지급에 동의했으며 일부는 이전 기간 충당금으로 잡혀 있었다. 회사는 2026 가이던스 영향이 없고 동의명령이 asset cap을 부과하지 않으며 관련 remediation cost가 2027 가이던스에 영향을 줄 것으로 예상하지 않는다고 공시했지만, 실제 지급일·잔여 개선비용은 후속 추적 대상이다. 2026-10-30 AXP는 만기 2030·2034년 선순위채 $3.0B를 발행해 조달을 보강했다.

## 수익·현금흐름

| 기간 | 매출(net of interest expense) | 순이익 | 영업현금흐름 | PP&E 매입 | CFO−PP&E |
|---|---:|---:|---:|---:|---|
| FY2023 | 60.515 | 8.374 | 18.559 | 1.563 | 비교 부적절 |
| FY2024 | 65.949 | 10.129 | 14.050 | 1.911 | 비교 부적절 |
| FY2025 | 72.229 | 10.833 | 18.428 | 2.425 | 비교 부적절 |
| 9M2025 | 53.249 | 8.371 | 15.361 | 1.703 | 비교 부적절 |
| 9M2026 | 58.606 | 9.794 | 14.559 | 2.994 | 비교 부적절 |

연간 수치는 [FY2025 10-K](https://www.sec.gov/Archives/edgar/data/4962/000000496226000080/axp-20251231.htm), 분기 누적은 [FY2026 Q3 10-Q](https://www.sec.gov/Archives/edgar/data/4962/000000496226000409/axp-20260930.htm)에서 가져왔다. 은행·카드사의 대출잔액 증가/감소, 예금조달, 증권 포트폴리오 매입이 현금흐름표 여러 구역을 이동하므로 CFO−PP&E를 다른 기업과 나란히 평가하지 않는다.

9M2026 CFO는 전년 동기 $15.361B에서 $14.559B로 줄었다. 현금흐름표에는 순이익 $9.794B, credit-loss provision add-back $3.320B, depreciation/amortization $1.450B, SBC $0.495B, deferred tax −$0.077B, 기타 항목 −$2.825B, held-for-sale card balance 감소 +$0.069B, 기타자산 −$1.298B, AP/기타부채 +$3.631B가 표시된다. 이 숫자는 net income 및 카드·금융자산을 반영하는 회계기반 CFO이고 고객결제·대출증가/조달에 따른 현금 변동을 영업의 자율 현금잉여로 읽으면 안 된다.

같은 9개월 기간에 투자활동 현금흐름은 −$16.884B, 주로 카드 및 기타대출 증가·증권매입·본사 건설 및 Swisscard 투자로 설명됐다. 재무활동은 customer deposits +$2.446B, 장기부채 발행 $10.895B / 상환 $7.823B, common repurchase 및 기타 −$5.805B, 배당 −$1.916B, preferred issuance/redemption 각 +$1.584B/−$1.600B였고 순액 −$2.345B다. 이 분류가 왜 CFO 하락만으로 유동성 악화를 단정할 수 없는지 보여준다.

## 신용위험

| 지표 | 9M/Q3 2026 | 비교기간 | 해석 |
|---|---:|---:|---|
| 총 card balances (2026-09-30) | 221.074 | 205.837 (2025) | +7%; 잔액은 대차대조표의 reserve 차감 후 $215.440B |
| Card reserve | 5.634 | 6.068 (2025 Q3) | 총 card balances의 2.5% vs 2.9% |
| Card provision | 3.099 | 3.587 | 9개월 누적, −14% |
| Card net write-offs | 3.550 | 3.397 | 9개월 누적, +5% |
| Card net write-off rate, principal+interest+fees | 2.2% | 2.3% | 9개월 누적 |
| consumer/small business principal-only net write-off rate | 1.9% | 2.0% | 회사 업계비교 정의 |
| consumer/small business 30+ day delinquency | 1.2% | 1.3% | 안정/개선 |
| corporate Card 90+ days past billing | 0.3% | 0.4% | 회사가 90일 외 corporate delinquency 통계는 system constraints로 미제공 |
| Other loans net balance / reserve | 11.744 / 0.335 | 10.605 / 0.323 (2025말) | 기타 대출도 증가하고 reserve 상승 |

회사 FY2026 Q1부터 Card Member loans와 receivables를 “Card balances”로 합쳐 표시하고 과거 비교치를 재분류했다. Reserve release는 세 분기 동안 card balance 증가에도 provision을 낮추었으며, 신용질 개선뿐 아니라 회사 모델 정기검토에서의 추정방법 개선도 반영됐다. 따라서 낮아진 provision만으로 미래 loss trend를 확정하지 않는다. macroeconomic assumptions, origination cohort별 연체·손실, 회수액 및 charge-off를 후속 추적한다.

## 자본·유동성·조달

| 지표 | 2026-09-30 | 2025-12-31 | 해석 |
|---|---:|---:|---|
| 총자산 | 310.275 | 300.052 | 대출·증권 중심 |
| 총부채 / 주주자본 | 274.478 / 35.797 | 266.578 / 33.474 | consolidated balance sheet |
| 현금 및 현금성자산 | 43.203 | 47.792 | 현금, 은행 예치금, 단기투자증권; $0.166B restricted cash 포함 |
| Card balances net of reserves | 215.440 | 207.774 | gross $221.074B, reserve $5.634B |
| Customer deposits | 155.019 | 152.488 | 회사 funding source |
| Short-term borrowings | 1.415 | 1.371 | 대차대조표 부채 |
| Long-term debt | 58.538 | 56.387 | 여기에는 consolidated VIE debt $12.177B 포함 |
| Debt total (short + long, carrying) | 59.953 | 57.758 | deposits와 분리; 원금 만기액과 동일하지 않음 |
| Amex Company CET1 / Tier1 / total risk capital | 10.9% / 11.5% / 13.6% | — | effective minimum 7.0% / 8.5% / 10.5% |
| AENB CET1 / total risk capital | 10.9% / 13.0% | — | regulated bank subsidiary |
| Average LCR / HQLA / adjusted outflow | 226% / 15.245 / 6.739 | — | 2026년 3분기 평균 |

현재비율과 net debt는 미산출한다. 금융사의 고객예금은 일반 미지급금과 다른 조달 성격이고 총 현금은 카드결제, 고객예금 인출 및 금융채권을 지원하므로 현금−차입 차액을 보통 기업의 순현금으로 해석하지 않는다. Capital measure는 American Express Company와 AENB를 구분해 비교한다. 회사는 Basel III standardized approach 및 current effective buffers를 기준으로 관리하며, 2026-09-30 현재 CET1 목표범위 10–11%를 제시했다.

- Unsecured committed bank line $6.0B (만기 2028-09-24): 9/30에 $3.5B draw가 있었으나 이후 전액 상환; draw와 상환 날짜/기간현금 변동을 기준일 잔액과 분리.
- Charge Trust secured revolving capacity $3.0B, 만기 2028-07-17; Lending Trust eligible AAA notes $2.0B, 만기 2028-09-15. 두 시설은 9/30 미인출.
- AENB의 Fed discount window pledged card balances 기반 available borrowing capacity $93.3B; 담보 적격성과 대출가능액은 Federal Reserve 재량이고 affiliate/규제 제한으로 parent에 즉시 이전 가능한 것으로 간주할 수 없다.
- Unused customer credit $533B는 회사 공시상 많은 한도가 인출되지 않을 것으로 예상하는 카드회원 사용가능액이며, 부채·자금약정 총액처럼 더하지 않는다.
- 회사 unsecured debt ratings는 Amex Company: Moody’s A2 / S&P A− / Fitch A, stable outlook. 등급하락은 unsecured·securitization 조달비용과 facilities 비용/접근을 악화할 수 있다.
- 장기부채 상세 maturity roll-forward 전체는 여기서 재구성하지 않았고 10-Q의 short-term/long-term carrying values 및 9M issuance/repayment를 제시했다. 10-K에서 만기 ladder·secured funding·ABS renewal risk를 갱신한다.

### Q3 종료 후 규제·조달·월간 신용 업데이트

10월 8일 Fed, OCC 동의명령에서 AXP와 American Express Travel Related Services Company는 Fed 주문에 동의했고 AENB는 OCC 주문 및 $350M 민사벌금에 동의했다. 일부 벌금은 과거 기간에 reserve로 인식됐으며 회사는 2026 full-year guidance 영향이 없고 asset cap이 부과되지 않는다고 공시했다. 회사는 동의명령 이행비용이 2027 가이던스에 영향을 미칠 것으로 예상하지 않는다고 밝혔지만, 이는 시점 기준 경영진 전망이다. 벌금의 현금 지급시기·이미 충당된 부분과 추가 remediation 비용을 Q4 10-K/후속 규제 공시에서 분리 확인한다.

10월 30일 AXP는 5.447% fixed-to-floating $1.500B(2030-10-30 만기), 5.817% fixed-to-floating $1.150B(2034-10-27 만기), 변동금리 $0.350B(2030-10-30 만기)를 발행했다. SEC free-writing prospectus의 총 순조달액은 비용 전 $2.990775B이며 용도는 general corporate purposes다. 이는 9월말 debt carrying value에 포함되지 않는 분기 후 조달이다. 2026-10-30 만기 2023년 발행 6.338% $1.2B 채권과 날짜가 겹치나, 여기 인용한 8-K는 새 proceeds의 실제 사용처나 동시만기 채권 상환을 밝히지 않으므로 이를 자동으로 상환된 것으로 처리하지 않는다. 후속 debt schedule에서 총 원금·장부가·만기를 roll-forward한다.

11월 16일 제출 월간 신용통계에서 미국 consumer/small business held-for-investment balances 합계는 10월말 $163.2B로 9월말 $160.9B보다 늘었다. Consumer balance는 $115.1B, 30일 이상 연체율 1.2%, principal-only net write-off rate 1.6%; small business는 $48.1B, 연체 1.3%, write-off rate 2.0%였다. 9월과 비교해 consumer 연체율은 1.2%로 같고 small business는 1.4%에서 1.3%로 낮아졌으나 consumer write-off는 1.5%에서 1.6%로 올라갔다. 이 월간 8-K는 held-for-sale balances 제외이며, 분기 평균 및 10-Q의 모든 포트폴리오/interest-fee 포함 rate와 동일 척도가 아니다. 카드잔액 확대와 월간 변동성을 감안해 단일 월의 개선을 신용사이클 전환으로 단정하지 않는다.

10월 23일 8-K/실적자료에 따르면 Q3 총수익(이자비용 차감 후) $20.062B(+9%), 순이익 $3.712B(+28%), common EPS $5.42(+31%)였다. GBTG equity interest 매각이익 $982M pretax($751M after-tax)가 반영됐고, 이를 restructuring charge와 함께 제외한 adjusted EPS는 $4.68(+13%)였다. 2026 EPS guidance는 $18.30–18.60, adjusted $17.60–17.90으로 인상됐다. 분기 총 provision $0.985B는 전년 $1.287B보다 낮았고 net write-off rate은 1.8%(전년 1.9%)였으나, 회사는 provision 감소가 전년 reserve build 대비 Q3 reserve release와 higher write-offs를 반영했다고 밝혔다. 이익 증가의 일부는 비반복 매각손익 및 세금효과와, 신용비용 분기 추정 변화에서 왔으므로 조정/GAAP 성과를 함께 본다.

## 핵심 위험·다음 업데이트

1. Card reserve ratio 2.5%로 내려온 가운데 reserve model enhancement 영향이 명시됐다. 다음 분기 카드 잔액 성장, reserve coverage, net write-offs와 delinquency 간 방향을 함께 확인한다.
2. 9M buyback/dividend는 common shareholders earnings의 약 77%다. 대출증가, 손실충당, stress capital 및 funding markets에 따라 환원 지속가능성이 달라진다.
3. 이자비용이 deposits 및 long-term debt에서 발생하며 금리·direct deposit mix·ABS 시장 access가 net interest income에 영향을 준다. Card revenue와 rewards/partner spending costs 간 spread와 회원 소비·여행 지출을 추적한다.
4. FY2026 10-K에서 audited cash flow, maturity schedule, collateralized borrowing/ABS, loan loss/cohort, deposit concentration·보험, regulatory liquidity/capital, off-balance-sheet guarantees와 capital commitments를 갱신한다.
5. Q4 10-K에서 $350M OCC penalty paid/accrued bridge, remediation cost, new $3.0B note issuance의 proceeds 및 2030/2034 maturity, 같은 날 만기였던 6.338% $1.2B note의 actual repayment/roll-forward를 대조한다.
6. 최종 판정: 수익성·신용지표·규제자본·LCR은 현재 강하고 개선 또는 목표범위지만, credit loss 모델 민감도, 대출·예금 확대에 필요한 조달, 대규모 주주환원, regulatory remediation cost와 신규 조달/만기변화를 상시 반대 근거로 관리한다. 상장 보통주 시총 proxy는 SEC 주식수×snapshot 가격으로 대사했으나 기준일이 33일 다르고 fully diluted 값은 아니다. company/Bank subsidiary 간 자산이전 한계 및 FY2026 연말 감사·신용위험 업데이트가 남아 있어 universe 완료 상태는 `in-progress`다. 이 문서는 재무상태 검토이며 매수·매도 권고가 아니다.

## 출처 및 한계

- [SEC FY2026 Q3 10-Q](https://www.sec.gov/Archives/edgar/data/4962/000000496226000409/axp-20260930.htm) — 손익·현금흐름·balance sheet·capital ratios·LCR·credit risk/allowance·debt/deposit·facilities.
- [SEC 2026-10-23 Q3 results 8-K](https://www.sec.gov/Archives/edgar/data/4962/000000496226000405/axp-20261023.htm), [Exhibit 99.1 earnings release](https://www.sec.gov/Archives/edgar/data/4962/000000496226000405/q326exhibit991.htm), [Exhibit 99.2 statistical tables](https://www.sec.gov/Archives/edgar/data/4962/000000496226000405/q326exhibit992.htm) — guidance, GBTG sale gain, quarterly credit and capital data.
- [SEC 2026-10-08 regulatory orders/penalty 8-K](https://www.sec.gov/Archives/edgar/data/4962/000000496226000376/axp-20261008.htm) — AENB OCC $350M civil money penalty and remediation expectations.
- [SEC 2026-10-30 debt issuance 8-K](https://www.sec.gov/Archives/edgar/data/4962/000000496226000411/axp-20261030.htm), [Rule 433 free writing prospectus](https://www.sec.gov/Archives/edgar/data/4962/000110465926118858/tm2628309d1_fwp.htm) — $3B issuance terms, $2.990775B proceeds before expenses and stated use.
- [SEC 2026-11-16 monthly credit statistics 8-K](https://www.sec.gov/Archives/edgar/data/4962/000000496226000434/axp-20261116.htm) — October held-for-investment U.S. consumer/small-business delinquency and write-off data.
- [SEC FY2025 10-K](https://www.sec.gov/Archives/edgar/data/4962/000000496226000080/axp-20251231.htm) — FY2023–2025 감사 3개년 비교와 만기·조달 구조.
- [SEC Company Facts, CIK 0000004962](https://data.sec.gov/api/xbrl/companyfacts/CIK0000004962.json) — 태그 교차확인용이며 공식 filing 표/주석을 우선한다.
- Nasdaq [Stock Screener](https://www.nasdaq.com/market-activity/stocks/screener) — 유니버스 잠정 시총 discovery; issuer-wide 값 독립검증은 미실시.
