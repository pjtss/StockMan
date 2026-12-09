# 미국 상승률 상위 100 활성 보통주 워런트 조사 (2026-12-07)

## 결과 요약

- 2026-12-07 19:04:37 KST 시점 프로젝트 운영 API의 KIS 상승률 자료와 공식 활성 보통주 마스터 필터를 사용했다. NAS·AMS·NYS 각 거래소 상승률 상위 100 원자료(각 100건)를 모아 프로젝트의 활성 `COMMON_STOCK` 조건을 적용한 101개 종목을 합산 상승률로 정렬했다. 상위 100위 경계는 SPIR +3.20%, 다음 FPI +2.92%였다.
- 이 정의에 따른 상위 100개 중 SEC 공시로 보통주 관련 warrant 발행/잔존의 양성 근거가 확인된 종목은 **최소 19개**다. 일부 발행은 9/30 또는 더 이른 기준일 잔량이라 최신 행사·만료까지 확인된 현재 잔량을 뜻하지 않는다. “확인되지 않음”은 “없음”으로 판정하지 않았다.
- 거래소 상장 warrant ticker가 확인된 경우만 별도다. 아래 표의 대다수는 사모, 기관 또는 pre-funded warrants이며 거래소 warrant 종목으로 오인하면 안 된다.

## 순위 자료와 적격성

- 출처: 프로젝트 공개 읽기 API [US 상승률 상위 차트](https://stockman.r-e.kr/api/stock/us/top-rising-chart), 내부 수집은 KIS `/uapi/overseas-stock/v1/ranking/updown-rate`이며 상세 구현은 `lib/kis-us-api.ts`, `lib/us-top-rising-universe.ts`에 있다.
- snapshot: `2026-12-07T10:04:37.105Z` (KST 2026-12-07 19:04:37), `stale=false`, 전체 3개 거래소 응답 완료. 거래소별 원자료 100건씩, 공식 활성 COMMON_STOCK 적격수 NAS 60·AMS 19·NYS 22. 마스터 조회 실패/대체 경로 사용 없음으로 응답됐다.
- 프로젝트 조건은 `us_common_stock_universe.enabled=true`, `instrument_type='COMMON_STOCK'`와 ETF/warrant/derivative/DR/leveraged/inverse 제외다. 마스터의 비활성/미확인 종목은 fail-closed로 빠진다.
- 합산 결과 101개를 상승률로 재정렬해 100개를 취했다. 따라서 이는 “각 거래소 원자료 상위 100의 합집합 중 적격 종목 상위 100”이지 KIS가 제공하는 단일 전국 통합 랭킹은 아니다. 거래소 원자료 100위 밖의 종목은 들어오지 않는다.

## SEC 공시에서 warrant 관련 양성 근거 확인

| 티커 | 상승률 | 증권/마지막 확인 상태 | SEC 1차 근거 |
|---|---:|---|---|
| TWG | +82.94% | 2025년 unit offering에서 Class A 보통주 warrant 발행. 2026-09 prospectus가 outstanding warrants를 주식수에서 제외한다고 기재; 최신 수량 미확인 | [SEC 424B5 (2026-09-11)](https://www.sec.gov/Archives/edgar/data/1978057/000121390026098991/ea0304944-424b5_topwealth.htm) |
| WFF | +56.72% | 2026-10-15 offering 종결분 Ordinary Warrants. 10/28 공시에 amended 2,568,000 outstanding, 18:1 무현금행사 조건 포함; 상장 warrant 아님 | [SEC 424B5 (2026-10-28)](https://www.sec.gov/Archives/edgar/data/1980210/000121390026113145/ea0309923-424b5_wfholding.htm) |
| ANTX | +49.34% | 2026-12-03 종결 offering에서 1,754,388 PFW @ $0.00001 발행; 보통주 취득 권리지만 통상 warrant와 구분, 상장 아님 | [SEC 8-K (2026-12-03)](https://www.sec.gov/Archives/edgar/data/1880438/000119312526486959/antx-20261201.htm) |
| NTHI | +21.61% | 2026-09 offering warrant 3,571,430개 및 PFW 960,715개; 2026-09-30 기준 즉시 행사 가능 warrant strike $4.20. 이후 상태 미확인 | [SEC 10-Q (2026-11-05)](https://www.sec.gov/Archives/edgar/data/1979414/000182912626012001/neonctechnologies_10q.htm) |
| EPRX | +19.94% | 2026-09-30 기준 보통 warrant 185,000 @ C$0.50 및 PFW 1,428,571 @ $0.00001 | [SEC 6-K (2026-11-10)](https://www.sec.gov/Archives/edgar/data/1581178/000119312526455405/d98561dex991.htm) |
| BXBL | +18.20% | 2026-09-30 기준 merger에서 승계한 private warrants 1,000,000개 잔존. 과거 일반 warrant는 2026-03-01 만료 | [SEC 10-Q (2026-11-16)](https://www.sec.gov/Archives/edgar/data/1906364/000149315226052442/form10-q.htm) |
| NKLR | +18.08% | 2026-09-30 기준 warrant 대상 보통주 5,465,591주; strike 범위 $11.50–$16.00 | [SEC 10-Q (2026-11-16)](https://www.sec.gov/Archives/edgar/data/2067627/000121390026120810/ea0312348-10q_terra.htm) |
| ACXP | +16.36% | 2026-09-30 common warrants 2,574,566개, 가중평균 strike $6.81 | [SEC 10-Q (2026-11-12)](https://www.sec.gov/Archives/edgar/data/1736243/000110465926125761/acxp-20260930x10q.htm) |
| CHAI | +15.10% | 2026-08-10 기준 common warrants 대상 33주 및 placement agent warrants 대상 25주. 단위/극단적으로 높은 strike 주의; 2026년 PFW 잔량 최신치 미확인 | [SEC 424B5 (2026-08-11)](https://www.sec.gov/Archives/edgar/data/1649009/000149315226037195/form424b5.htm) |
| GLOO | +14.25% | 2026-07-31 기준 Series A preferred units 취득 warrant 199,999개; 보통주 warrant가 아님 | [SEC 10-Q (2026-09-10)](https://www.sec.gov/Archives/edgar/data/2069785/000206978526000003/gloo-20260731.htm) |
| CVKD | +14.06% | 2026-06 placement에서 보통주 warrant C-1 960,000 및 C-2 960,000개 발행; PFW 960,000개는 3분기 행사. warrant 후속 잔량/행사 변동 미확인 | [SEC 10-Q (2026-11-16)](https://www.sec.gov/Archives/edgar/data/1937993/000121390026120837/ea0311341-10q_cadrenal.htm) |
| ENLV | +13.83% | 2026-11-14 계약, 11/17 prospectus supplement로 최대 5,703,462 Ordinary Warrants의 offering 공시; 종결/실제 발행 여부는 별도 후속 확인 필요 | [SEC 424B5 (2026-11-17)](https://www.sec.gov/Archives/edgar/data/1596812/000121390026121432/ea0312603-424b5_enlivex.htm) |
| SNTI | +12.82% | 2026-09-30 기준 common warrants 31,735,500개 @ $2.30; 11/20 조건부 buyout 권리 만료 후 행사/취소 여부 미확인 | [SEC 10-Q (2026-11-16)](https://www.sec.gov/Archives/edgar/data/1854270/000162828026074183/snti-20260930.htm) |
| UPXI | +10.47% | 2026-06-30 공시상 여러 tranche 총 16,786,908 warrants; 9/30 후속 분기 공시에서 최신 roll-forward 재확인 필요 | [SEC 10-Q (2026-11-10)](https://www.sec.gov/Archives/edgar/data/1775194/000147793226006820/upxi_10q.htm) |
| REKR | +9.99% | 2026-09-30 기준 warrants 12,902,528개, 가중평균 strike $2.54 | [SEC 10-Q (2026-11-12)](https://www.sec.gov/Archives/edgar/data/1697851/000143774926036581/rekr20260930_10q.htm) |
| INUV | +9.74% | 2026-09-30 기준 Class A/B common warrants 5,937,628개 @ $1.28, PFW 1,337,693개, placement warrants 148,441개 | [SEC 10-Q (2026-11-13)](https://www.sec.gov/Archives/edgar/data/829323/000165495426009771/inuvo_10q.htm) |
| LTRN | +9.39% | 2026-05 offering 관련 3,669,725 common warrants @ $1.09, placement 183,485 @ $1.3625 및 2.2M PFW 보고; 최신 분기 잔량 대조 필요 | [SEC 8-K (2026-11-18)](https://www.sec.gov/Archives/edgar/data/1763950/000149315226052991/ex99-1.htm) |
| KAPA | +6.21% | 2026-09-30 기준 warrant table 611,577개, 평균 strike $10.35 (공시 범위 $2.80–$33.60) | [SEC 10-Q (2026-11-13)](https://www.sec.gov/Archives/edgar/data/1962011/000149315226051822/form10-q.htm) |
| TOVX | +6.06% | 2026년 9월 분기보고서에 warrant/PFW 발행 잔량 근거. 이후 reverse split로 수량·행사가 조정; 현재 단위 환산/잔량 미확인 | [SEC 10-Q](https://www.sec.gov/Archives/edgar/data/894158/000110465926125918/tmb-20260930x10q.htm) · [SEC 8-K (2026-11-30)](https://www.sec.gov/Archives/edgar/data/894158/000110465926133811/tm2630928d1_8k.htm) |
| SOC | +3.67% | 2026-09-30 기준 warrants 7,568,870개 | [SEC 10-Q (2026-11-09)](https://www.sec.gov/Archives/edgar/data/1831481/000183148126000120/socc-20260930.htm) |

## 추가 SEC 대조가 필요한 상위 100 후보

다음은 SEC 색인/검색에서 warrant 문맥이 발견됐지만, 이번 자료만으로는 현재 유효 잔량 또는 보통주 대상 여부를 충분히 확정하지 못했다. 확인 목록을 부재 판정으로 읽으면 안 된다: AZI, CENN, SERA, ENHA, ROMA, IPDN, GVH, ZBAO, QNC, TOPP, SPIR 등.

## 재현용 상위 100 목록

아래는 위 snapshot에서 공식 활성 COMMON_STOCK 적격으로 나온 종목 101개를 상승률 순 정렬한 뒤 100위까지 자른 목록이다. 등락률은 API 응답값이며, 상승률 동률 처리나 장중 후속 갱신에 따라 순서가 달라질 수 있다.

```text
TWG 82.94%, AZI 59.02%, WFF 56.72%, ANTX 49.34%, AMOD 27.64%, GSUN 24.23%, KYNB 23.98%, JEM 22.80%, NTHI 21.61%, EPRX 19.94%, SLNH 18.67%, BXBL 18.20%, NKLR 18.08%, INTT 17.95%, MXCT 17.64%, HUHU 17.25%, ACXP 16.36%, CENN 16.15%, PFSA 16.09%, AURE 15.38%, CHAI 15.10%, YCBD 15.00%, MDAI 14.98%, VNTG 14.98%, RGP 14.83%, PBM 14.75%, CHGG 14.73%, SILC 14.72%, RVSN 14.46%, TWAV 14.29%, CSTE 14.28%, GLOO 14.25%, CVKD 14.06%, NAGE 14.05%, LIVE 13.90%, ENLV 13.83%, FOXX 13.71%, ARAI 13.64%, SERA 13.33%, KTCC 13.27%, ENHA 13.15%, BDMD 13.07%, NWTG 12.92%, SNTI 12.82%, WBUY 12.34%, JLHL 12.14%, NXTT 11.85%, ITP 11.81%, ILAG 11.51%, ACON 11.50%, BENF 11.18%, ROMA 11.04%, IPDN 10.84%, GVH 10.69%, ZBAO 10.65%, SLI 10.53%, UPXI 10.47%, PACK 10.41%, EXYN 10.09%, QUCY 10.03%, LZM 10.00%, REKR 9.99%, IBG 9.79%, BIOT 9.76%, INUV 9.74%, FAMI 9.59%, TNON 9.58%, GXAI 9.57%, SKYX 9.40%, LTRN 9.39%, UAVS 9.29%, XRN 9.24%, KULR 9.01%, LDI 8.88%, QNC 8.86%, EONR 8.46%, NPWR 7.90%, SMJF 7.78%, MEC 7.69%, EXOD 7.19%, AUNA 7.02%, KAPA 6.21%, SMHI 6.09%, TOVX 6.06%, STEM 5.71%, SNSC 5.68%, CABO 5.12%, AIB 4.97%, DDD 4.92%, DBI 4.76%, TOPP 4.75%, MCRP 4.50%, OEC 3.88%, POAS 3.86%, NYC 3.74%, SOC 3.67%, BKKT 3.61%, GOOS 3.61%, WTI 3.45%, SPIR 3.20%
```

## 한계 및 해석

- 이 결과는 warrant 존재/잔량 조사이며 매수 추천이나 주가 방향 예측이 아니다. 행사 가능 여부, 거래소 상장 여부, 실제 유통·행사량은 표의 SEC 공시 근거를 확인해야 한다.
- 잔량 기준일 이후 행사·만료·수정 여부는 각 행에 명시적으로 “미확인”이라고 표시했다. 기준일 이전 발행 증거만 있는 종목은 최신 잔량 확정으로 해석하지 않는다.
- SEC 검색어 히트나 prospectus의 일반적인 “warrants” 설명만으로는 발행 사실로 세지 않았다. 추가 후보는 원문별 잔량표/후속 공시를 더 대조해야 한다.
