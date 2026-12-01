# Verizon (VZ) — cash generation & financial soundness

> Status: reviewed — SEC FY2025 10-K, FY2026 Q3 10-Q, 10/26 Q3 8-K and subsequent November debt transactions reconciled; 2026 post-acquisition maturity/commitment roll-forward remains open; SEC issued less treasury shares × snapshot reference price matches snapshot within $0.16 | Identifier: `US-0000732712` | Market: US | Review date: 2026-11-20 | Universe snapshot: 2026-11-17

## Issuer and universe

- SEC registrant: VERIZON COMMUNICATIONS INC · CIK `0000732712`; sector: 통신
- Listed class: VZ; active COMMON_STOCK in project instrument master; snapshot issuer rank 55
- SEC FY2026 Q3 balance sheet reports 4,291,433,646 common shares issued and 146,835,310 treasury shares at 2026-09-30, yielding **4,144,598,336 common shares outstanding** (issued less treasury). × snapshot reference price $45.94 (2026-11-17) = **$190,402,847,555.84**, versus snapshot issuer marketCap $190,402,847,556; $0.16 residual. Count/price dates differ by 48 days; this is a mixed-date, non-fully-diluted common-share capitalization proxy.
- Snapshot row: [US-2026-11-17-r02.json](/manuals/company-analysis/top100/snapshots/US-2026-11-17-r02.json)
- 후속 가격 확인: Verizon [공식 IR quote](https://www.verizon.com/about/investors)는 2026-11-20 15:59 ET 종가를 $46.48로 표시한다. 2026-09-30 SEC 보통주 수를 곱하면 약 $192.641B이나, 이는 날짜가 다른 주식수를 사용한 기본 보통주 시총 proxy다. 11/20 시총 또는 완전희석 시총으로 간주하지 않는다.
- Latest SEC report: 10-Q, filed 2026-10-29, period ended 2026-09-30 — [primary filing](https://www.sec.gov/Archives/edgar/data/732712/000073271226000052/vz-20260930.htm)

## Initial assessment

- Cash generation: `높음 (예비)` — SEC 2026 10-Q reports company-defined nine-month FCF of $18.010B (CFO $29.936B less capex including capitalized software $11.926B), up from $15.760B in the comparable period. This differs from the project’s PP&E-only `CFO-capex`; see the original filing reconciliation below. Cash-flow quality and recurring investment demands remain under review.
- Financial soundness: `관찰` — 2026-09-30 debt was $166.2B, cash and cash equivalents $4.495B, restricted cash $0.319B and operating lease liabilities $22.735B. Debt less unrestricted cash is a calculated $161.7B proxy, excluding leases. $23.889B matures within one year. Verizon had $12.014B unused capacity on its $12B revolving facility and export credit lines; the main revolver had no borrowings. The 10-Q shows large acquisition, spectrum, debt-repayment and dividend cash uses. Covenant compliance is reported, but a full maturity ladder and normalized post-acquisition liquidity assessment remain incomplete.
- Period basis: USD billions. Annual values use fiscal periods shown by the SEC filing; 10-Q rows use year-to-date amounts and same-length prior-year comparisons. Company-defined free cash flow is not substituted for the CFO-minus-capex calculation.
- Key review boundary: 무선·유선 사업의 경쟁과 가입자 이탈, 대규모 네트워크 투자, 주파수·리스·차입 만기 및 배당 커버리지를 원문에서 확인한다.

## Cash generation

| Period | Revenue / net revenue | Net income | CFO | Productive asset purchases | CFO-capex | SEC primary source |
|---|---:|---:|---:|---:|---:|---|
| FY2023 (2023-12-31) | 133.974 | 11.614 | 37.475 | 17.059 | 20.416 | [SEC 10-K, FY2023 value](https://www.sec.gov/Archives/edgar/data/732712/000073271226000007/vz-20251231.htm) |
| FY2024 (2024-12-31) | 134.788 | 17.506 | 36.912 | 17.247 | 19.665 | [SEC 10-K, FY2024 value](https://www.sec.gov/Archives/edgar/data/732712/000073271226000007/vz-20251231.htm) |
| FY2025 (2025-12-31) | 138.191 | 17.174 | 37.137 | 16.658 | 20.479 | [SEC 10-K, FY2025 value](https://www.sec.gov/Archives/edgar/data/732712/000073271226000007/vz-20251231.htm) |
| 2026 2026-01-01–2026-09-30 YTD | 103.006 | 14.078 | 29.936 | 11.926* | 18.010* | [2026 10-Q](https://www.sec.gov/Archives/edgar/data/732712/000073271226000052/vz-20260930.htm) |
| 2025 2025-01-01–2025-09-30 YTD 비교 | 101.810 | 14.832 | 28.023 | 12.263* | 15.760* | [2026 10-Q 비교표](https://www.sec.gov/Archives/edgar/data/732712/000073271226000052/vz-20260930.htm) |

CFO-capex in prior annual periods is reported operating cash flow less the project’s extracted productive asset purchases. *For latest YTD comparatives the SEC filing directly reports capital expenditures **including capitalized software** and company-defined non-GAAP FCF. The two definitions are not fully interchangeable with the annual PP&E-only line; see 2차 filing reconciliation below. The SEC filing states company FCF excludes cash paid for acquisitions, wireless licenses and finance lease obligations.

## Financial soundness

| Item | Value | As of | SEC fact tag | Status / interpretation |
|---|---:|---|---|---|
| 현금·현금성자산·제한현금 합계 | $4.495B | 2026-09-30 | CashAndCashEquivalentsAtCarryingValue | 단일 계정 추출; 구성·만기 주석 미대조 |
| 유동자산 | $41.511B | 2026-09-30 | AssetsCurrent | 단일 계정 추출; 구성·만기 주석 미대조 |
| 유동부채 | $66.271B | 2026-09-30 | LiabilitiesCurrent | 단일 계정 추출; 구성·만기 주석 미대조 |
| 현재 장기부채 | $23.889B | 2026-09-30 | LongTermDebtCurrent | 단일 계정 추출; 구성·만기 주석 미대조 |
| 비유동 장기부채 | 미추출 | 2026-09-30 | Company Facts tag 미추출 | 단일 계정 추출; 구성·만기 주석 미대조 |
| Current ratio | 0.63x | 2026-09-30 | AssetsCurrent / LiabilitiesCurrent | calculated; does not replace maturity/liquidity review |
| Debt principal and maturity schedule | not reconciled | 2026-09-30 | SEC filing debt notes | Current/noncurrent tags are not a complete debt inventory; principal and carrying amounts may differ. |
| Restricted cash, leases, guarantees, covenants, undrawn facilities and commitments | not reconciled | 2026-09-30 | SEC filing notes | Not found/verified in this first-pass extract; not treated as absent. |

2026-09-30 SEC 10-Q original statement gives restricted cash separately at $0.319B, current and noncurrent operating lease liabilities of $4.772B and $17.963B, and long-term debt of $142.344B. Debt maturing within one year is $23.889B. The filing’s total debt disclosure is $166.2B, including secured debt of $30.1B. These filing-note values supersede the still-unreconciled XBRL extraction lines above and are not added together a second time.

## 2026-11-20 debt and cash-flow review

The 9M2026 CFO increase of $1.913B was attributed by Verizon primarily to timing of cash tax payments following the One Big Beautiful Bill Act and working-capital benefits related mainly to lower upgrade volumes and strategic cost efficiencies, partly offset by decreased earnings. This makes the $18.010B nine-month FCF improvement ($2.250B year over year) partly timing-sensitive. CFO less company-defined capex is not residual discretionary cash: Verizon explicitly excludes finance-lease principal, acquisitions and wireless licenses. The Frontier acquisition closed January 20 for approximately $9.8B gross cash consideration including cash acquired ($9.4B net), and Verizon assumed $12.9B Frontier debt at fair value. During the nine months it repaid $12.4B principal of assumed Frontier debt.

Facility table at September 30, 2026: Verizon revolving credit facility capacity $12.000B, unused $11.929B, drawn nil, maturity 2030; export credit facilities capacity $11.950B, unused $0.085B, outstanding principal $5.394B, maturities 2027–2033. Total unused capacity was $12.014B. The revolving facility does not require financial covenants or specified ratings under its stated terms and was extended to 2030 in September. Facility availability is a liquidity backstop, not cash or debt reduction. The company states its debt covenants were in compliance.

Debt maturity risk is concentrated enough to track: $23.889B current debt at quarter end (including $17.516B asset-backed current debt), against $4.495B cash; operating lease liabilities total $22.735B and are separate from debt principal. The $30.1B asset-backed debt is secured against receivable-related assets with specified cash collections deposited to segregated accounts; do not treat its cash flows as fully fungible unsecured corporate liquidity. The 10-Q does not give a complete forward-year-by-year debt maturity ladder in the reviewed disclosure, so use the FY2025 10-K only as a dated baseline pending refresh.

## Debt, lease and contractual-obligation baseline (FY2025 10-K)

The audited FY2025 10-K reports long-term debt principal maturities at December 31, 2025 of $17.267B in 2026, $9.569B in 2027, $13.032B in 2028, $8.115B in 2029, $11.081B in 2030 and $96.753B thereafter. The schedule excludes finance leases and unamortized debt issuance costs. It predates the January 2026 Frontier close, subsequent debt issuance/repayment and the 2026 note tenders; therefore it is a dated baseline, not a current forward maturity ladder. The 2026 Q3 balance-sheet current debt of $23.889B is the current-period amount and should not be replaced with the 2025 $17.267B maturity estimate.

At December 31, 2025, undiscounted operating lease payments were $28.169B (PV liability $23.493B) and finance lease payments were $2.746B (PV liability $2.511B). Annual operating/finance lease payments were respectively $5.272B/$0.994B in 2026, $4.983B/$0.736B in 2027, $3.580B/$0.510B in 2028, $3.087B/$0.259B in 2029, $2.512B/$0.108B in 2030 and $8.735B/$0.139B thereafter. These are annual-report baseline maturity estimates; Q3 2026 balance-sheet recognized operating lease liabilities total $22.735B and do not provide a refreshed maturity ladder in the reviewed note.

FY2025 contractual-obligation table separately disclosed $15.0B unconditional purchase obligations for contracts longer than one year, with $5.8B expected within 12 months, primarily content, network equipment, software/services and marketing. Q3 2026 10-Q does not provide an updated comparable total in the reviewed commitment disclosure. At September 30, supplier-finance obligations were $0.477B (down from $0.723B at December 31, 2025); Verizon reported that individual legal/regulatory matters were not material and excess loss/range could not be estimated. These absences are not interpreted as zero.

## 2026-11-20 subsequent filing and transaction review

Verizon’s October 26 8-K release reported Q3 cash from operations of $11.5B, company-defined free cash flow of $7.8B, GAAP EPS of $1.25 and adjusted EPS of $1.31; full-year guidance was raised. The release also announced an AWS commercial framework valued at over $2B. These release figures and forward guidance are not substitutes for 9M GAAP cash flow or recognized liabilities in the 10-Q.

A November 2 424B3 registered exchange offer exchanges outstanding notes for like-principal registered notes, so it is not treated as incremental debt issuance. Separately, Verizon accepted $663.976M principal across five series in its cash tender offers, with settlement on November 9. The stated $663.976M is principal retired, not cash paid: total consideration is determined by series and includes accrued coupon paid in addition. This post-quarter deleveraging uses cash and reduces principal, but does not revise September 30 balances.

## Assessment notes and next review

무선·유선 사업의 경쟁과 가입자 이탈, 대규모 네트워크 투자, 주파수·리스·차입 만기 및 배당 커버리지를 원문에서 확인한다.

- Reconcile latest filing cash-flow drivers, working capital, customer/settlement balances and reported capex against the original note tables.
- Refresh the post-Frontier debt maturity schedule and purchase/lease commitments in the next 10-K; FY2025 schedules above are explicitly dated baseline only. Review restricted cash, guarantees, covenants, undrawn facilities and contingencies.
- Keep the company’s fiscal-year end and period length explicit; update after the next SEC 10-Q/10-K and preserve corrections as separate dated review notes.
- This is a financial-condition review, not a buy/sell recommendation.

## 2026-11-19 2차 원문 주석 대조

The primary SEC 10-Q cash-flow statement reports nine-month CFO of $29.936B and capex (including capitalized software) of $11.926B, yielding company-defined FCF of $18.010B versus $15.760B in 2025. Capital expenditure guidance for 2026 is $16.0B–$16.5B. The filing explicitly cautions that this FCF measure excludes finance-lease principal, acquisitions and wireless licenses.

Separate cash uses in 2026 YTD included $9.480B net cash paid for acquisitions (Frontier closed in January for approximately $9.4B), $4.384B for wireless licenses, $17.349B in long-term borrowing/finance lease repayments, $14.285B in asset-backed debt repayments, $8.804B in dividends and $4.000B in share repurchases. These were partly financed by $13.658B long-term borrowing proceeds and $13.773B asset-backed borrowing proceeds. Cash, cash equivalents and restricted cash fell from $19.499B at the start of the period to $5.064B at September 30. This is not a clean recurring FCF-to-discretionary-cash conversion profile.

Debt at September 30 was $166.2B, including $136.1B unsecured and $30.1B secured, with a 5.0% effective interest rate for the nine-month period. Fixed-rate debt represented approximately 77% of principal; the company reports covenants in compliance. The debt total includes asset-backed obligations secured by receivables, so it is not treated as all structurally identical corporate debt. Lease liability total is $22.735B, separately reported. This original-note review resolves the previous missing latest-capex field but raises the leverage/liquidity risk; the preliminary assessment is revised to `높음 (예비)` cash generation and `관찰 (예비)` financial soundness. No conclusion about undervaluation is established.

## Sources

- SEC 10-Q, filed 2026-10-29, period 2026-09-30 — [primary report](https://www.sec.gov/Archives/edgar/data/732712/000073271226000052/vz-20260930.htm)
- SEC 10-K, filed 2026-02-17, period 2025-12-31 — [audited FY2025 report](https://www.sec.gov/Archives/edgar/data/732712/000073271226000007/vz-20251231.htm)
- SEC 8-K, filed 2026-10-26 — [Q3 earnings release and 2026 guidance](https://www.sec.gov/Archives/edgar/data/732712/000073271226000049/a2026q3exhibit99.htm)
- SEC 424B3, filed 2026-11-02 — [registered note exchange prospectus](https://www.sec.gov/Archives/edgar/data/732712/000119312526442969/d13100d424b3.htm)
- Verizon IR, 2026-11-06 — [cash tender-offer results](https://www.verizon.com/about/news/verizon-tender-offers-notes-results)
- SEC Company Facts — [CIK 0000732712 XBRL JSON](https://data.sec.gov/api/xbrl/companyfacts/CIK0000732712.json)
- Nasdaq Stock Screener — [official screener](https://www.nasdaq.com/market-activity/stocks/screener), snapshot issuer marketCap cross-checked against SEC common shares issued less treasury × snapshot reference price; mixed-date limitation noted above.
