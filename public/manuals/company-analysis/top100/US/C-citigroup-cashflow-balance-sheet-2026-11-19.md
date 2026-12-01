# Citigroup (C) — cash generation & financial soundness

> 상태: FY2026 Q3 SEC 10-Q 원문 대조 완료; FY2025 원금 만기 기준선과 2026-11-09 개별 채권 발행을 추가 대조; SEC common shares × snapshot price capitalization proxy는 snapshot과 0.0003% 차이로 대사; 최신 debt rollforward 후속 검증 | 식별자: `US-0000831001` | 시장: US | 검토일: 2026-11-20 | snapshot: 2026-11-17-r02

## 발행사와 분석 경계

- SEC 등록 법인 Citigroup Inc. · CIK `0000831001`; 글로벌 금융지주회사로 은행·브로커딜러·카드·자산관리·시장·결제 및 거래은행 사업을 수행한다.
- Listed class C; 프로젝트 instrument master상 활성 COMMON_STOCK; snapshot issuer rank52. SEC FY2026 Q3 10-Q cover reports 1,655,204,519 common shares outstanding at 2026-09-30. × snapshot reference price $119.94 (2026-11-17) = **$198,525,230,008.86**, vs Nasdaq snapshot issuer marketCap $198,524,688,000; gap is $542,008.86 (0.00027%). The share count and price dates are 48 days apart; this is a mixed-date, non-fully-diluted common-share proxy, not a same-day fair value.
- snapshot: [US-2026-11-17-r02.json](/manuals/company-analysis/top100/snapshots/US-2026-11-17-r02.json)
- 최신 확인 공시: 2026-11-05 제출, 2026-09-30 종료 10-Q — [SEC 원문](https://www.sec.gov/Archives/edgar/data/831001/000083100126000056/c-20260930.htm) · [SEC filing detail](https://www.sec.gov/Archives/edgar/data/831001/000083100126000056/0000831001-26-000056-index.htm)
- 금융기관 재무력은 산업사 CFO−capex가 아니라 수익성, 대출손실과 충당금, 예금 안정성, 위험조정자본 및 HQLA/LCR·NSFR, 모회사/은행 자금이동 가능성으로 평가한다. SEC 10-Q의 Citigroup 연결 기준과 규제대상 은행 Citibank 기준을 혼합하지 않는다.

## 결론 요약

- **수익과 순이익은 크게 증가했다.** 9M2026 순이자수익(NII) $49.848B(+13.0%), 이자비용 차감 후 총수익 $73.244B(+12.1%), Citigroup 귀속 순이익 $16.861B(+42.5%)였다. 3Q 단독 순이익 $5.245B와 9개월 누적을 분리해 본다. Markets와 Services 성과, 은행카드 대손 및 비용이 서로 다른 동인이다.
- **충당금은 총액상 소폭 감소했으나 대출손실충당금은 늘었다.** 9M 전체 provision은 $7.913B로 전년 $8.045B보다 낮았지만, 대출충당금 expense는 $7.624B로 늘었다. 대출 ACL $20.091B(대출의 2.48%)와 미사용 약정 ACL $2.044B를 별도 확인한다. 미국 카드 90일 이상 연체율은 전체 USCC 1.30%(2025-12-31 1.45%), GPCC 1.21%, PLCC 1.92%다.
- **규제자본은 요구치 위지만, 높은 GSIB 추가자본 요구와 주주환원으로 완충을 지켜봐야 한다.** Citigroup 표준접근 CET1 12.77%는 공시 요구 11.6% 대비 1.17%p 위, Advanced CET1은 12.00% vs 10.5% 요구다. Citibank 법인 규제자본 수치는 별도 표로 병기한다.
- **공시된 글로벌 유동성은 탄탄하나 은행내 현금은 법인간 자유롭게 옮길 수 있는 자원과 같지 않다.** 3Q 평균 LCR 114% (HQLA $661.3B / net outflow $581.7B), 총 이용가능 유동성 자원 약 $1.1T라고 회사는 밝혔다. 추가 HQLA $223B 중 일부는 은행법인에 묶여 다른 Citi 법인으로 이전할 수 없다고 명시했다. NSFR은 100% 최저요건을 준수했다.
- **대출·예금·시장성 부채가 커서 총부채/현금 current ratio는 의미가 제한적이다.** 기말 예금 $1.505T, 장기부채 장부 현재가치 $345.8B, 단기차입 $61.5B다. 이 중 customer-related funding, 담보부 FHLB, 은행·비은행 발행을 분리한다.
## 수익력 및 현금흐름 해석

USD billions. 은행은 대출, 예금, trading securities 및 funding 거래의 현금흐름을 영업활동에 반영하므로 일반기업 CFO−capex를 잉여현금으로 읽거나 비교하지 않는다. 아래 CFO는 SEC에 제출된 값이 있어도 평가·등급에 사용하지 않고, NII·수익·순이익과 규제자본/유동성 지표를 주 기준으로 한다.

| 기간 | Net interest income | 총수익(이자비용 차감 후) | Citigroup 귀속 순이익 | 대출 손실충당금 비용 | 총 provision(혜택·청구 포함) | 출처 |
|---|---:|---:|---:|---:|---:|---|
| FY2023 | 45.806 | 78.066 | 9.228 | 8.347 | 10.055 | [FY2025 SEC 10-K](https://www.sec.gov/Archives/edgar/data/831001/000083100126000011/c-20251231.htm) |
| FY2024 | 48.002 | 80.722 | 12.682 | 8.121 | 9.327 | [FY2025 SEC 10-K](https://www.sec.gov/Archives/edgar/data/831001/000083100126000011/c-20251231.htm) |
| FY2025 | 47.358 | 85.225 | 14.306 | 9.411 | 10.342 | [FY2025 SEC 10-K](https://www.sec.gov/Archives/edgar/data/831001/000083100126000011/c-20251231.htm) |
| 9M2025 | 44.127 | 65.354 | 11.835 | 7.297 | 8.045 | [FY2026 Q3 10-Q](https://www.sec.gov/Archives/edgar/data/831001/000083100126000056/c-20260930.htm) |
| 9M2026 | 49.848 | 73.244 | 16.861 | 7.624 | 7.913 | [FY2026 Q3 10-Q](https://www.sec.gov/Archives/edgar/data/831001/000083100126000056/c-20260930.htm) |
| 3Q2026 단독 | 16.982 | 23.845 | 5.245 | 2.416 | 2.586 | [FY2026 Q3 10-Q](https://www.sec.gov/Archives/edgar/data/831001/000083100126000056/c-20260930.htm) |

9M2026 vs 9M2025 계산: NII +13.0%, 총수익 +12.1%, 귀속 순이익 +42.5%, 대출 provision +4.5%, 전체 provision −1.6%. 대출 ACL은 $20.091B(2025년말 $19.247B), 미사용 대출약정 ACL은 $2.044B($1.833B)다. 대출 및 약정 ACL 합계 $22.135B; 기타자산 및 HTM 증권 ACL까지 합한 total ACL은 $22.375B($21.373B)로 증가했다. 9M 순대손은 $6.829B로 전년 $6.907B와 유사하지만 포트폴리오 혼합·상각 규모 변화와 카드별 연체 추이를 함께 본다.

## 금융건전성·자본·유동성

은행에 일반기업 current ratio를 적용하지 않는다. 대차대조표 예금·차입은 영업 funding의 일부이며 상환의무·담보구조·규제 엔티티별 이동제한을 함께 봐야 한다.

| 지표 | 값 | 기준/정의 |
|---|---:|---|
| 기말 deposits | $1,505.3B | 2026-09-30; 미국 $805.3B, 미국 외 $700.0B |
| 기말 loans net of unearned income, gross of ACL | $819.7B | 2026-09-30; 2025년말 $752.2B |
| Loans net of ACL | $799.6B | ACL $20.091B 차감 후 |
| Total ACL | $22.375B | 대출·미사용 약정·기타자산·HTM 채권 포함 |
| 장기부채 현재 장부가 | $345.8B | 은행 $56.8B + 비은행 $289.0B |
| 단기차입 | $61.5B | CP $22.3B + 기타 차입 $39.2B; 은행 및 broker-dealer 등 여러 법인 포함 |
| Citigroup CET1, standardized | 12.77% | 요구 11.6%; 1.17%p 초과 |
| Citigroup CET1, advanced | 12.00% | 요구 10.5%; 1.50%p 초과 |
| Citigroup Tier1 / Total capital, standardized | 14.56% / 17.39% | 공시 요구 13.1% / 15.1% |
| Citigroup SLR | 4.99% | 최소 requirement 4.0% (eSLR 포함) |
| Citibank CET1, standardized / advanced | 14.52% / 13.67% | 자회사 은행 기준; Citigroup 연결값과 별도 |
| Citibank Tier1, standardized / advanced | 14.72% / 13.86% | binding capital table의 기준 접근법 확인 |
| Citibank Total capital, standardized / advanced | 15.94% / 14.29% | 은행 자회사 기준 |
| Citibank SLR | 6.75% | 2026-09-30 기준 표; 별도 자회사 규제비율 |
| Citi 3Q 평균 LCR | 114% | HQLA $661.3B / net outflow $581.7B; 초과 HQLA $79.6B |
| Consolidated NSFR | 100% 이상 요건 준수 | 3Q2026 quarter end; 10-Q에서 해당 사실 확인, 상세 분기 수치는 IR 별도 공시 |
| 가용 유동성 자원 | 약 $1.1T | HQLA와 추가 무담보 HQLA 및 미사용 차입능력; 구성·법인간 이전제약 주의 |

### 자산건전성·예금구성 및 대출손실

9M 대출손실 provision $7.624B(전년 $7.297B)는 일반 카드대출 포트폴리오 성장, 시기, reserve build/release 영향을 포함한다. FY2026 Q3 대출 ACL $20.091B는 순대출잔액 대비 2.48%, 전년말 2.58%였다. 총 ACL 증가는 거시경제전망·포트폴리오 성장/품질 변화가 손실가정 개선을 일부 상쇄했다고 회사가 설명했다.

미국 카드 전체 USCC EOP 대출은 $182.0B, 90일 초과 연체 $2.370B(1.30%)로 전년말 $2.567B(1.45%)보다 비율이 낮았다. GPCC는 1.21%(전년말 1.32%), PLCC는 1.92%(2.13%). 카드 90일 초과 잔액은 일반적으로 180일까지 이자를 계속 인식할 수 있다는 주석이 있어 이 연체율을 곧바로 미수이자·손실률과 동일시하지 않는다. USCC 3Q 연환산 net credit loss는 평균 대출 대비 3.51%(전년 3.85%)였다. 국가·상품별 경기·빈티지·소비자 대출 추이를 후속 분기에 확인한다.

기말 예금 $1.505T는 전년 대비 9% 증가했다. 평균 예금은 $1.528T, 전년 대비 +11%였으며 성장의 큰 부분은 Services였다. Citi는 $1.033T institutional deposits가 약 90개국의 Services 고객에 걸쳐 분포한다고 밝혔다. 이 중 상당 부분은 operating deposits로 기업 거래관계·결제 수요와 연동된다. 따라서 예금의 분산은 안정 요인이 될 수 있으나, 도매성·운영계좌 유출 스트레스 및 법인별 유동성 요구를 계속 본다.

### 자금조달과 구조적 제한

기말 LTD $345.8B에는 비은행 $289.0B와 은행 $56.8B가 포함된다. 비은행 benchmark senior $112.8B, subordinated $26.3B, customer-related debt $130.6B이며, 은행에는 FHLB $23.0B·securitizations $4.2B·Citibank senior $23.7B가 있다. 이 수치는 공정가치 hedge·발행할인 등을 포함한 balance sheet current value이지 원금 만기 스케줄이 아니다. 총 단기차입 $61.5B에는 상업어음과 담보부 단기자금이 포함되어 있어 corporate issuer의 단순 차입과 성격이 다르다.

기말 $1.1T liquidity resource 중 $223B 추가 HQLA에는 은행법인에 보유돼 Citigroup 내 다른 법인으로 이전되지 못하는 초과 유동성이 포함된다. $158B unused borrowing capacity도 이미 HQLA에 포함하지 않은 담보가능 자산 기준의 FHLB/Federal Reserve discount window borrowing capacity다. 이를 unrestricted 모회사 현금으로 합산하지 않는다. Citi의 HQLA·예금·부채는 다수 규제법인과 관할에 나뉘므로 severe stress 시 이동 가능성을 별도 검토한다.
### FY2025 debt maturity and funding baseline (as of 2025-12-31)

| Issuing entity | 2026 | 2027 | 2028 | 2029 | 2030 | Thereafter | Total |
|---|---:|---:|---:|---:|---:|---:|---:|
| Citigroup Inc. parent | $13.826B | $12.482B | $24.460B | $10.107B | $14.942B | $102.038B | $177.855B |
| Bank entities | $11.998B | $7.165B | $3.386B | $2.772B | $5.969B | $5.191B | $36.481B |
| Broker-dealer and other non-bank | $21.031B | $15.620B | $11.539B | $8.422B | $8.626B | $36.253B | $101.491B |
| Total long-term debt principal | $46.855B | $35.267B | $39.385B | $21.301B | $29.537B | $143.482B | $315.827B |

At FY2025 year-end, the balance sheet carrying amount matched the $315.827B principal schedule. The entities and measurement basis matter: the schedule includes parent, insured bank and broker-dealer obligations; it excludes the separately reported $51.878B short-term borrowings ($19.941B commercial paper and $31.937B other, including secured FHLB advances). Average coupon on long-term debt was 4.29% contractual and 4.36% including derivatives. The 2026 maturity column is a year-end 2025 baseline, not remaining maturities at 2026-09-30; Q3 10-Q reports updated debt carrying amounts ($345.8B) but no comparable full annual principal maturity ladder. Do not add this historical maturity schedule to Q3 balances or infer that all entity-level liquidity is fungible.

The SEC submissions feed checked on 2026-11-20 shows the Nov. 5 10-Q as the latest 10-Q, with no later 10-K, 10-Q or 8-K in the filings returned through that date; subsequent submissions include numerous 424(b) pricing supplements. One specifically identified post-quarter issue is a $15M Citigroup Global Markets Holdings Series N floating-rate note issued Nov. 9, due Nov. 7, 2031 and guaranteed by Citigroup Inc.; disclosed proceeds were $14.94M. This is one individually disclosed issue, not a complete post-quarter debt rollforward. Aggregate principal from the later structured-note supplements and issuance/redemption netting are not derived here, so the full current debt ladder remains unverified.

FY2025 10-K also reported $245.512B of time deposits maturing during calendar 2026 ($87.485B U.S. offices; $158.027B outside U.S.) at year-end 2025. These are customer deposits, not bond maturities; the Q3 filing gives updated total deposits but not the same detailed time-deposit maturity schedule. Treat this as a dated funding-runoff baseline, not a forecast of actual withdrawals or current remaining balance.

## 평가 및 후속 검토

- **수익창출력: 중상.** 9M2026 NII·총수익·귀속순이익 모두 증가했고 Services 예금기반과 Markets NII가 성장했다. 다만 NII는 금리·예금 beta·시장활동에 민감하므로 순이익 증가율을 매 분기 반복성으로 가정하지 않는다.
- **재무건전성: 양호한 규제자본·유동성, 신용 및 법인간 자금이동 지속 감시.** Citigroup과 Citibank 규제비율이 각 요구치를 웃돌고 LCR 114%, NSFR은 요건 충족이다. 다만 법인별 자금이동 제한, $345.8B LTD와 단기조달, GSIB 추가자본 요구, 대규모 주주환원에 따라 규제 완충의 민감도가 다르다.
- **신용건전성: 카드 연체율과 순상각 지표는 전년말/전년 동기보다 개선됐지만 포트폴리오와 reserve는 성장 중.** 9M 대출 provision 및 total ACL 절대액 증가는 계속 감시하고 Mexico/USCC·Wealth 상품별 변화를 분리한다.
- **재발 감지:** 다음 FY2026 10-K 및 후속 10-Q에서 연결 NII, business/Markets NII, provision/ACL/USCC·GPCC·PLCC delinquency and net credit losses, 예금 구성, LCR HQLA/net outflows/이전제한, NSFR, Citigroup 및 Citibank binding CET1/Tier1/Total/SLR, LTD·commercial paper maturity, 자사주·배당을 같은 기간 기준으로 갱신한다. 평균 비율과 기말잔액을 혼합하지 않는다.
- **현금흐름 표시 원칙:** 은행 CFO를 산업사 FCF로 비교하지 않는다. 대출·예금·증권 현금이동은 정상 금융중개에 따른 규모 변화이며 상환능력은 규제 유동성·예금 구조 및 시장조달 접근으로 판단한다.
- SEC cover common shares × snapshot reference price gives $198,525,230,008.86 versus snapshot $198,524,688,000, a $542,008.86/0.00027% difference consistent with close rounding/proxy alignment. Dates differ by 48 days and the calculation is not fully diluted; it is a cross-check rather than a same-day capitalization.
- 본 문서는 SEC 공시기반 재무상태 검토이며 매수·매도 권고가 아니다.
## Sources

- SEC 10-Q, filed 2026-11-05, period 2026-09-30 — [primary report](https://www.sec.gov/Archives/edgar/data/831001/000083100126000056/c-20260930.htm)
- SEC Company Facts — [CIK 0000831001 XBRL JSON](https://data.sec.gov/api/xbrl/companyfacts/CIK0000831001.json). 최신 10-Q 수치 해석은 filing 원문과 표/주석을 기준으로 했다.
- SEC submissions — [CIK 0000831001 filing inventory](https://data.sec.gov/submissions/CIK0000831001.json), checked 2026-11-20 for post-Q3 filings.
- Nasdaq Stock Screener — [official screener](https://www.nasdaq.com/market-activity/stocks/screener), snapshot issuer marketCap cross-checked against SEC common shares × snapshot price; a small residual and mixed-date limitation remain.

- SEC FY2025 10-K, annual comparison, entity-level long-term debt maturities, short-term borrowings and 2026 time-deposit maturity baseline — [primary filing](https://www.sec.gov/Archives/edgar/data/831001/000083100126000011/c-20251231.htm).
- SEC Form 8-A12B (filed Nov. 9, 2026) registering the Series N floating-rate notes; incorporated pricing supplement states the $15M issuance, $14.94M proceeds, maturity and Citigroup guarantee — [primary filing](https://www.sec.gov/Archives/edgar/data/831001/000095010326017175/dp256578_8a12b.htm) and [pricing supplement](https://www.sec.gov/Archives/edgar/data/200245/000095010326016845/dp256250_424b2-26nir115322d.htm).
