# 미국 보통주 RSS 호재 기록

이 문서는 운영 RSS에서 직접 원문을 확인하고, POSITIVE 근거와 활성 미국 COMMON_STOCK 분류를 모두 검증한 항목을 기록한다. 요약은 한국어로 작성한다.

감시 중복 커서는 gitignore 대상인 `.local-rss-analysis-inbox/us-common-stock-monitor-state.json`에서 관리한다. 첫 실행과 KST 날짜 변경 시 현재 RSS 목록을 baseline으로 잡아 과거 항목을 신규로 취급하지 않는다.

## 수록 기준

- 운영서버 RSS 항목에서 발행사 원문 링크를 직접 열어 근거를 확인한다.
- 사건의 직접적인 기업 영향이 근거로 뒷받침되는 `POSITIVE` 항목만 기록한다.
- 운영 종목 마스터에서 미국 상장 활성 `COMMON_STOCK`임을 확인한다. 분류 조회 실패·불일치는 제외한다.
- ETF/ETN/펀드/워런트/권리/유닛/우선주/DR/ADR/레버리지·인버스 등 비보통주는 제외한다.
- 호재는 한 문장, 리스크는 리스크마다 한 문장으로 한국어 작성하며 촉매 상태와 확인 한계를 함께 표시한다.
- 같은 RSS ID 또는 원문 링크는 한 번만 기록한다.

## 기록

### 2026-11-24 — GCL 나스닥 최소호가 요건 준수

- **종목 자격**: GCL Global Holdings Ltd. (NASDAQ: GCL). 운영 종목 마스터에서 `countryCode=US`, `market=NAS`, `instrumentType=COMMON_STOCK`, `isCommonStock=true`를 확인했으며 ETF·워런트·파생·DR·레버리지·인버스 분류는 모두 `false`다.
- **촉매**: 발행사 GCL은 2026-11-23에 나스닥으로부터 최소호가 요건 준수 통지를 받았다고 2026-11-24 05:00 ET (2026-11-24 19:00 KST)에 공지했다. Nasdaq Capital Market 상장 유지에 적용되는 Rule 5550(a)(2) 요건을 충족했다는 내용이다.
- **호재**: 최소호가 요건 미준수에 따른 상장폐지 위험이 완화되어 GCL 보통주의 나스닥 상장이 해당 요건 때문에 중단될 즉시 위험이 낮아졌다.
- **리스크**:
  - 보도자료는 준수 판정의 구체적인 측정 기간과 당시 호가를 공개하지 않아 최소호가를 장기간 유지할 수 있는지는 확인되지 않는다.
  - 별도 주주총회 안건으로 10:1~30:1 범위의 주식 병합 권한 부여가 2026-12-01 09:00 싱가포르 시간 (10:00 KST)에 표결 예정이며, 승인 여부·최종 비율·실행 시점은 확정되지 않았다.
  - 회사 자료는 해당 요건 준수만 확인하며 영업 실적이나 재무 상태의 개선을 입증하지 않고 주가 방향도 보장하지 않는다.
- **상태·판정**: `POSITIVE` — 나스닥의 서면 준수 통지를 발행사 원문으로 확인했다. 상장 유지의 최소호가 위험 완화라는 직접 촉매에 한정해 판정했으며, 향후 가격 유지나 다른 상장 요건의 충족까지 뜻하지 않는다.
- **근거**:
  - [운영 RSS 원문 항목](https://www.stocktitan.net/news/GCL/gcl-global-holdings-ltd-regains-compliance-with-nasdaq-minimum-bid-kduebewlsf0r.html)
  - [GCL 발행사 보도자료 원문 (GlobeNewswire)](https://www.globenewswire.com/news-release/2026/11/24/3409059/0/en/gcl-global-holdings-ltd-regains-compliance-with-nasdaq-minimum-bid-price-requirement.html)
  - [GCL 주주총회 통지·위임장 자료](https://ir.gclglobalholdings.com/static-files/26951763-9a16-4a96-96e0-9b03c766da8f)

### 2026-11-25 — TOL Ridgecrest Estates 판매 개시

- **종목 자격**: Toll Brothers, Inc. (NYSE: TOL). 운영 종목 마스터에서 미국 상장 활성 `COMMON_STOCK`, `isCommonStock=true`와 ETF·워런트·파생·DR·레버리지·인버스 제외 플래그 `false`를 확인했다.
- **촉매**: StockTitan RSS 게시시각은 2026-11-24 12:34 ET (2026-11-25 02:34 KST)다. Toll Brothers 공식 커뮤니티 페이지는 노스캐롤라이나주 Pittsboro의 Ridgecrest Estates가 판매 개시 상태이며 단독주택 27채, 시작 가격 937,995달러라고 안내한다.
- **호재**: 신규 주택 커뮤니티의 판매 개시로 TOL의 판매 가능한 주택 재고와 향후 분양·인도 기회가 추가됐다.
- **리스크**:
  - 회사는 이 RSS/커뮤니티 페이지에서 예약·계약·판매 수량이나 해당 커뮤니티의 예상 매출·이익을 공개하지 않아 실제 기여도는 확인되지 않는다.
  - 27채의 소규모 커뮤니티 한 곳이며 그룹 전체 실적에 미칠 영향은 회사 자료에서 수치화되지 않았다.
  - 게시된 시작 가격은 주택별 사양·옵션·시장 조건에 따라 달라질 수 있으며 가격이 확정된 일괄 매출을 뜻하지 않는다.
- **상태·판정**: `POSITIVE` — 미국 보통주 자격과 회사 공식 판매 페이지의 판매 개시·물량·시작 가격을 확인했다. 신규 판매 가능 inventory 확대라는 범위에 한정한 약한 촉매이며 예약 실적이나 주가 방향을 보장하지 않는다.
- **근거**:
  - [운영 RSS 원문 항목](https://www.stocktitan.net/news/TOL/ridgecrest-estates-by-toll-brothers-now-open-in-pittsboro-north-wqcmxtn8ox85.html)
  - [Toll Brothers 공식 Ridgecrest Estates 판매 페이지](https://www.tollbrothers.com/luxury-homes-for-sale/North-Carolina/Ridgecrest-Estates)
### 2026-11-25 — WD, 530 Fifth Avenue 1억 2,210만 달러 재융자 주선

- **종목 자격**: Walker & Dunlop, Inc. (NYSE: WD). 운영 종목 마스터에서 countryCode=US, market=NYS, instrumentType=COMMON_STOCK, isCommonStock=true와 ETF·워런트·파생·DR·레버리지·인버스 제외 플래그 false를 확인했다.
- **촉매**: RSS 게시시각은 2026-11-24 15:05 ET (2026-11-25 05:05 KST)이며, 회사 공식 발표일은 2026-11-23이다. Walker & Dunlop Capital Markets Institutional Advisory가 Manhattan 530 Fifth Avenue의 58,989제곱피트 소매 콘도에 대한 1억 2,210만 달러 재융자를 Aurora Capital Associates와 AVRS Partners를 위해 독점 자문·주선했다고 밝혔다. 회사 발표 기준 해당 자산은 5개 전국 체인 임차인에게 100% 임대되어 있다.
- **호재**: 회사의 상업용 부동산 자본시장 자문·대출 주선 사업에서 금액이 공개된 재융자 거래 실적이 확인됐다.
- **리스크**:
  - 회사는 이 거래의 주선 수수료, WD에 인식될 매출·이익 또는 전체 실적 기여액을 공개하지 않았다.
  - 1억 2,210만 달러는 부동산 소유주가 받은 변동금리·이자만 납부하는 대출 규모이며 WD의 대출자산이나 매출액으로 볼 수 없다.
  - 단일 부동산 거래이며 향후 거래량·수수료 수익이나 주가 방향을 보장하지 않는다.
- **상태·판정**: POSITIVE — 약한 촉매. 회사 공식 원문에서 거래 주선과 금액을 확인했다. 거래 수수료 및 WD 손익 기여가 미공개이고 단일 건이므로 영향 범위는 제한적으로 판단한다.
- **근거**:
  - [운영 RSS 항목](https://www.stocktitan.net/news/WD/walker-dunlop-arranges-122-million-refinancing-for-530-fifth-avenue-vogmchjjkxht.html)
  - [Walker & Dunlop 공식 발표](https://www.walkerdunlop.com/news/refinancing-530-fifth-avenue-manhattan)

### 2026-11-25 — PYPD, BACFENSSI FDA 승인

- **종목 자격**: PolyPid Ltd. (NASDAQ: PYPD). 운영 종목 마스터에서 countryCode=US, market=NAS, instrumentType=COMMON_STOCK, isCommonStock=true와 ETF·워런트·파생·DR·레버리지·인버스 제외 플래그 false를 확인했다.
- **누가·무엇을·언제**: 미국 FDA가 PolyPid의 D-PLEX₁₀₀ 제품을 BACFENSSI(독시사이클린 하이클레이트)라는 이름으로 승인했다고 FDA가 2026-11-24 ET에 발표했다. RSS 게시시각은 2026-11-24 15:50 ET (2026-11-25 05:50 KST)다. 회사가 앞서 공지한 PDUFA 목표일은 2026-11-28이었으므로 이번 승인은 목표일보다 앞서 확정된 결과다. FDA 발표에는 정확한 승인 시각은 기재되지 않았다.
- **왜·어떻게**: 승인 적응증은 표준 수술 전후 치료에 추가하여, 절개 길이 20cm 초과의 대장·직장 수술을 받는 성인 및 체중 45kg 이상 소아 환자에서 수술부위감염 발생을 줄이는 것이다. 수술 절개를 닫기 전에 복벽 근막과 조직에 1회 직접 적용하는 서방형 페이스트다. FDA가 평가한 다국가 3상 SHIELD II 시험은 798명(BACFENSSI+표준치료 405명, 표준치료 단독 393명)을 등록했다. 수술 후 30일 내 감염·사망·재수술 복합 치료실패는 각각 11% 대 18%였고, SSI 발생은 4% 대 10%였다.
- **호재**: FDA 허가가 공식 확정되어 D-PLEX₁₀₀이 개발 단계에서 미국 허가 제품으로 넘어갔고, 회사와 Azurity의 미국 상용화 준비가 판매 단계로 진행될 수 있게 됐다.
- **영향 발생 시점**: 규제 촉매는 2026-11-24 ET 승인 공표 시점에 발생했다. 실제 판매 개시는 별도 단계이며, 회사의 2026-11-11 공식 안내상 Azurity의 초기 2027년 미국 출시 준비가 진행 중이었다.
- **리스크·한계**:
  - 허가 적응증은 절개 길이 20cm 초과 수술로 제한되며, 20cm 이하 수술에서 효능이 입증되지 않았고 체중 45kg 미만 소아는 허가 대상이 아니다. 따라서 모든 대장·직장 수술 환자에 적용되는 승인으로 확대 해석할 수 없다.
  - FDA는 흔한 이상반응으로 절개부 반응, 시술 통증, 빈혈, 상처 벌어짐을 열거했으며, 독시사이클린 관련 치아 착색·법랑질 발달 영향·가역적 골 성장 정지, C. difficile 감염 위험과 투여 후 40일간 수유 비권고도 밝혔다.
  - PolyPid의 2026-11-11 공시성 실적발표 기준 2026-09-30 현금·현금성자산·단기예금은 1,550만 달러, 3분기 순손실은 580만 달러였고, 분기 종료 후 Azurity로부터 NDA 접수 마일스톤 1,500만 달러를 수령했다. 회사는 당시 운영자금이 2028년까지 이어질 것으로 예상했지만 이는 회사 전망이며 승인 후 출시·매출 실적을 보장하지 않는다.
  - 미국·캐나다 파트너십에는 추가 규제·출시·매출 마일스톤 2억 9,000만 달러 초과분과 매출 연동 로열티가 있으나, 이는 조건부 잠재 수익이다. 승인만으로 해당 금액이 확정 매출이 되지 않으며 FDA 승인에 따른 별도 지급액도 이번 자료에서 확인되지 않았다.
  - 공식 자료에서 제품 가격, 대상 환자 수·시장 규모, 매출 전망은 확인되지 않았다. 허가 결과가 주가 방향을 보장하지 않는다.
- **상태·판정**: POSITIVE — 강한 규제 촉매. FDA 원문에서 승인, 제한 적응증, 임상 규모와 결과를 확인했다. 상용화·수익화는 이후 실행 및 조건부 계약 수익에 달려 있다.
- **근거**:
  - [운영 RSS 항목](https://www.stocktitan.net/news/PYPD/poly-pid-announces-fda-approval-of-bacfenssi-d-plex100-to-reduce-the-lorw7z6sewje.html)
  - [미국 FDA 승인 발표](https://www.fda.gov/drugs/news-events-human-drugs/fda-approves-first-locally-applied-treatment-reduce-surgical-site-infections-after-colorectal)
  - [PolyPid 2026년 3분기 실적·상용화 준비 공지](https://polypid.gcs-web.com/news-releases/news-release-details/polypid-provides-corporate-update-and-reports-third-quarter-2026)

### 2026-11-25 — DELL, FY2027 3분기 실적 및 연간 전망 상향

- **종목 자격**: Dell Technologies, Inc. (NYSE: DELL). 운영 종목 마스터에서 미국 상장 `COMMON_STOCK`, `isCommonStock=true`이며 ETF·워런트·파생·DR·레버리지·인버스 플래그가 모두 `false`임을 확인했다.
- **촉매**: 회사는 2026-11-24 16:05 ET (2026-11-25 06:05 KST)에 FY2027 3분기 결과를 발표했다. 매출은 549억 달러로 전년 대비 103% 증가했고, 희석 EPS는 8.82달러(+287%), 영업현금흐름은 44.59억 달러였다. AI 최적화 서버 매출은 220억 달러(+291%)였고, AI 주문잔고는 1,323억 달러라고 밝혔다.
- **호재**: 분기 매출·EPS·현금흐름과 AI 서버 수요 지표가 크게 증가했고, 회사는 FY2027 매출 전망을 종전 1,920억 달러에서 2,020억 달러로, 희석 EPS 전망을 24.37달러에서 28.24달러로 상향했다.
- **리스크**:
  - AI 서버·인프라 부문 성장에 비해 Client Solutions Group 매출은 3% 증가했고 영업이익은 6% 감소해 사업부별 성과가 균일하지 않다.
  - 주문잔고와 회사 전망은 향후 인도·수익 실현을 보장하지 않으며, 회사도 AI 수요·공급망·경쟁 및 실행 위험을 공시했다.
  - 회사는 추가 250억 달러 자사주 매입 승인을 발표했지만, 이는 향후 실제 매입 시기·가격 또는 주가 수익을 보장하지 않는다.
- **상태·판정**: `POSITIVE` — 회사 공식 실적 발표에서 기록적 분기 지표와 연간 매출·EPS 전망 상향을 확인했다. 전망은 회사의 미래 예상이며 결과가 주가 방향을 보장하지 않는다.
- **근거**:
  - [운영 RSS 항목](https://www.stocktitan.net/news/DELL/dell-technologies-delivers-third-quarter-fiscal-2027-financial-1b9dmbjoh63j.html)
  - [Dell 공식 FY2027 3분기 실적 발표](https://investors.delltechnologies.com/news-events/press-releases/detail/1665/dell-technologies-delivers-third-quarter-fiscal-2027-financial-results)

### 2026-11-25 — WDAY, FY2027 3분기 실적 및 구독 매출 전망 상향

- **종목 자격**: Workday, Inc. (NASDAQ: WDAY). 운영 종목 마스터에서 미국 상장 `COMMON_STOCK`, `isCommonStock=true`이며 ETF·워런트·파생·DR·레버리지·인버스 플래그가 모두 `false`임을 확인했다.
- **촉매**: 회사는 2026-11-24 16:01 ET (2026-11-25 06:01 KST)에 FY2027 3분기 실적을 발표했다. 총매출은 27.05억 달러(+11.2%), 구독매출은 25.32억 달러(+12.8%)였으며, 12개월 구독매출 잔고는 92.16억 달러(+12.3%)였다. 회사는 연간 구독매출 전망을 99.58억 달러(성장률 13%)로, 비GAAP 영업이익률 전망을 31.5%로 제시했다.
- **호재**: 구독매출과 잔고가 두 자릿수 증가했고, 회사가 FY2027 구독매출 및 비GAAP 영업이익률 전망을 제시·상향해 향후 매출 가시성과 수익성 목표가 개선됐다.
- **리스크**:
  - GAAP 희석 EPS는 0.96달러로 전년 0.94달러 대비 소폭 증가에 그쳤고, 분기 실적에는 구조조정 비용 5,100만 달러가 반영됐다.
  - 총 구독매출 잔고 증가율은 6.1%로 12개월 잔고 증가율 12.3%보다 낮으며, 회사의 비GAAP 전망은 주식보상·인수·구조조정 비용 등을 제외한다.
  - 회사 전망과 AI 제품의 고객 채택은 향후 실적을 보장하지 않으며 실제 결과는 경쟁·집행 및 수요에 따라 달라질 수 있다.
- **상태·판정**: `POSITIVE` — 회사 공식 실적 발표에서 구독매출·12개월 잔고 성장과 연간 구독매출·비GAAP 마진 전망 상향을 확인했다. GAAP EPS 증가폭이 작고 조정 지표 의존도가 있어 그 한계를 함께 기록한다.
- **근거**:
  - [운영 RSS 항목](https://www.stocktitan.net/news/WDAY/workday-announces-fiscal-2027-third-quarter-financial-4mz2mnne8pga.html)
  - [Workday 공식 FY2027 3분기 실적 발표](https://investor.workday.com/news-and-events/press-releases/news-details/2026/Workday-Announces-Fiscal-2027-Third-Quarter-Financial-Results/default.aspx)

### 2026-11-25 — HPQ, FY2026 실적 및 분기 배당 인상

- **종목 자격**: HP Inc. (NYSE: HPQ). 운영 종목 마스터에서 미국 상장 `COMMON_STOCK`, `isCommonStock=true`이며 ETF·워런트·파생·DR·레버리지·인버스 플래그가 모두 `false`임을 확인했다.
- **촉매**: HP는 2026-11-24 16:15 ET (2026-11-25 06:15 KST)에 FY2026 연간·4분기 결과를 발표하고 분기 배당을 주당 0.31달러로 인상한다고 공지했다. FY2026 매출은 605억 달러(+9.5%), 비GAAP 희석 EPS는 3.33달러(+6.7%)였다. FY2027 비GAAP 희석 EPS 전망은 3.15~3.45달러, 잉여현금흐름 전망은 29억~31억 달러다.
- **호재**: 회사가 분기 배당을 주당 0.31달러로 인상하고 연간 매출 및 비GAAP EPS 성장도 보고해 주주환원과 연간 성장 근거를 제시했다.
- **리스크**:
  - FY2026 GAAP 희석 EPS는 2.62달러로 전년보다 1.1% 감소했고, 4분기 비GAAP EPS는 10.8% 감소했다.
  - FY2026 실적에는 관세 환급 효과가 포함됐고, 회사는 FY2027 비GAAP 지표 산정에서 주식보상비용 제외 방침을 변경한다고 공지해 조정 지표 비교에 주의가 필요하다.
  - FY2027 비GAAP EPS 전망 범위의 하단은 FY2026 실적보다 낮으며, 메모리·저장장치 비용과 공급 제약, 구조조정 집행 위험을 회사가 열거했다.
- **상태·판정**: `POSITIVE` — 공식 IR 자료에서 배당 인상과 연간 매출·비GAAP EPS 성장을 확인했다. 4분기 EPS 감소와 FY2027 전망 범위를 함께 고려해 배당 인상 및 연간 기준의 제한적 긍정으로 분류하며 주가 방향을 보장하지 않는다.
- **근거**:
  - [운영 RSS 항목](https://www.stocktitan.net/news/HPQ/hp-inc-reports-fiscal-2026-full-year-and-fourth-quarter-results-uf92ayljaqtq.html)
  - [HP 공식 FY2026 연간·4분기 실적 및 배당 공지](https://investor.hp.com/news-events/news/news-details/2026/HP-Inc--Reports-Fiscal-2026-Full-Year-and-Fourth-Quarter-Results-Announces-Dividend-Increase/default.aspx)

### 2026-11-25 — HII, 영국 해군 무인 잠수정 계약 수주

- **종목 자격**: Huntington Ingalls Industries, Inc. (NYSE: HII). 운영 종목 마스터에서 미국 상장 `COMMON_STOCK`, `isCommonStock=true`이며 ETF·워런트·파생·DR·레버리지·인버스 플래그가 모두 `false`임을 확인했다.
- **누가·무엇을·언제**: 영국 국방부는 2026-11-24 발표에서 HII가 국제 경쟁을 거쳐 영국 해군의 REMUS 620 무인 수중정 계약을 수주했다고 밝혔다. RSS 게시시각은 2026-11-24 23:05 UTC (2026-11-25 08:05 KST)다.
- **어디서·어떻게**: 계약은 무인 수중정, 관련 장비 및 지원 서비스를 포함하며 영국 정부가 공개한 총 계약 투자액은 1억 4,200만 파운드다. 기체는 해저 기뢰 탐색·처리를 지원하고 영국 내 지원 서비스 및 일자리를 뒷받침할 예정이다.
- **호재**: HII의 무인 해양 시스템 사업이 영국 해군 고객으로부터 경쟁 입찰 계약을 수주해 REMUS 620 플랫폼의 국제 방산 채택과 계약 수행 기회를 확보했다.
- **리스크**:
  - 1억 4,200만 파운드는 영국 정부가 발표한 계약 총액이며, HII에 귀속되는 인식 매출·이익·현금흐름이나 계약 기간은 공개 자료에서 구분 확인되지 않았다.
  - 장비 공급 및 지원서비스 이행은 향후 일정·성능·원가에 달려 있고, 단일 계약이 HII 전체 실적에 미치는 비중은 공식 자료에서 공개되지 않았다.
  - 영국 정부 발표는 해군 능력·영국 내 일자리 효과를 설명하지만 HII의 주가 방향을 보장하지 않는다.
- **상태·판정**: `POSITIVE` — 영국 정부의 공식 발표가 HII 수주와 계약 범위를 확인한다. 신규 국제 계약 확보라는 직접 사업 촉매로 분류하되, 공시된 총액을 HII 매출로 간주하지 않는다.
- **근거**:
  - [운영 RSS 항목](https://www.stocktitan.net/news/HII/hii-awarded-largest-international-unmanned-systems-contract-in-0m13nn96ub1d.html)
  - [영국 국방부 공식 계약 발표](https://www.gov.uk/government/news/142-million-navy-investment-strengthens-uk-security-and-british-jobs)

## 검토 메모

2026-11-24 최초 RSS 일괄 확인에서는 `METADATA_ONLY` 표시만 보고 원문을 열지 않은 채 적격 호재가 없다고 판단했다. 사용자의 재지시에 따라 개별 기사 링크를 다시 확인하고 발행사 보도자료 및 공식 주주총회 자료를 직접 대조한 결과, GCL 건은 근거가 확인되어 위에 추가했다. 나머지 메타데이터 전용 항목은 이 기록에서 호재로 추정하지 않는다.

형식 샘플과 별도 판정 예시는 [샘플 문서](/manuals/operations/rss-bullish-monitor-sample-2026-11-24.md)를 참고한다.
