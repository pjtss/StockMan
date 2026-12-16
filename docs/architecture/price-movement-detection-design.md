# 국내·미국 가격 조건 탐지 및 Discord 알림 설계안

> 상태: 구현 및 운영 배포 완료·운영 계측 지속 | 담당/갱신일: 2026-12-17 | 설계 버전: 0.7

## 목적과 사용자 결과

누구나 로그인 없이 웹에서 국내·미국 종목별 공용 가격 조건을 추가·조회·수정·삭제할 수 있게 한다. 조건은 PostgreSQL에 전역 목록으로 저장하고 API 조회 시 프로세스 메모리에서 30초 재사용하며 쓰기 직후 같은 인스턴스 캐시를 무효화한다. 목록이 공개되고 모든 방문자가 수정·삭제할 수 있다는 점을 UI에서 고지한다. OCI 1분 cron은 정규장 가격을 조회하고 조건의 충족 전이만 Discord delivery queue에 기록·전송한다.

## 범위

### 포함

- 국내·미국 정규장 시세를 대상으로 가격 수준 및 가격 변화 조건 탐지
- 모든 방문자가 DB에 저장·수정하는 공용 종목별 조건과 프로세스 메모리 재사용
- 조건 충족 이력·중복 방지·Discord 전송 결과 저장
- 무인증 공용 설정 화면/API, 공개 읽기·제한된 쓰기 경계 검토

### 제외

- 주문 자동 실행, 매매 추천·수익 보장
- 비보통주, 비활성·분류 미확인 종목
- 방문자별 소유권·Discord 목적지 설정
- 모든 종목의 틱 단위 실시간 감시. 1차 설계는 주기 실행 REST 스캔이며 주기는 호출량·운영 측정 후 확정한다.

## 현재 상태 및 근거

- `lib/kis-kr-price-detail.ts`는 KIS 국내 현재가 REST 응답을 가격·등락률·거래량으로 파싱한다.
- `lib/kis-us-price-detail.ts`는 KIS 미국 현재가 상세 REST 응답을 파싱하며 10초 메모리/DB 캐시와 stale UI fallback을 제공한다. 신호 스캔은 stale 값을 정상 시세로 취급하면 안 된다.
- `lib/price-detection-scan.ts`는 활성 규칙을 공식 활성 보통주 유니버스와 대조하고, 정규장에 종목당 한 번만 시세를 요청한다. 종목 그룹 동시성은 4로 제한하며 KIS 공용 throttle을 따른다. 미국 신규 감지에는 stale fallback을 허용하지 않는다.
- `app/api/cron/price-detection/route.ts`는 cron 비밀값과 분산 실행 잠금을 확인한다. `stockman-price-detection.timer`가 전용 서비스를 매분 기동하고, 일치 전이는 DB Discord delivery queue에 저장한 뒤 재시도 worker가 보낸다.
- `components/price-detection-workbench.tsx`의 신규 등록 기본값은 미국/NAS다. 다중 종목 입력과 항목별 실패 결과, 등록 응답 유실 뒤 목록 재확인도 제공한다.
- 국내·미국 일봉은 `kr_instrument_universe_candles`, `us_instrument_universe_candles`에 저장되고 탐지기는 캐시를 재사용한다. `docs/architecture/periodic-candle-cache.md` 참조.
- `lib/user-watchlist.ts`와 `/api/watchlist`는 인증 사용자 관심종목 저장소다. 제안 기능의 유니버스 스캔과 별개이며, 개인 관심종목 범위로 한정하지 않는다.
- 현재 checkout은 사용자 로그인·관심종목 기능을 제공하지만 이번 가격 규칙 화면은 사용자 지시에 따라 로그인 없이 공용으로 제공한다. 모든 방문자가 같은 목록을 조회·변경할 수 있으므로 개인별 정보는 규칙 테이블에 저장하지 않는다.
- `feature_module_settings`는 JSON 기능 설정 저장에 사용되고 `automation_notification_deliveries`는 알림 중복 방지 계약으로 이미 존재한다. 이 기능의 종목별 조건 전이 및 재시도에는 별도 상태 계약이 필요하다.
- 기존 공통주 마스터는 국내 시총 300억 원 이하 제외, 양 시장 활성 `COMMON_STOCK` 확인 및 조회 실패 시 fail-closed 규칙을 만족해야 한다.

## 요구사항과 불변식

| ID | 요구사항 | 근거/출처 | 검증 방법 | 상태 |
|---|---|---|---|---|
| PMD-01 | 가격 설정의 원본은 PostgreSQL이고, 반복 읽기는 프로세스 메모리에서 재사용한다. | 사용자 요청 | 설정 repository 및 cache 테스트 | 구현·운영 배포 완료 |
| PMD-02 | 국내·미국은 시장별 통화·거래소 시간대를 보존하고 공통 결과 구조를 제공한다. | 사용자 요청, 기존 KR/US 경계 | API DTO·시간대 테스트 | 제안 |
| PMD-03 | 공식 마스터의 활성 `COMMON_STOCK`만 처리하며 자격 확인 실패는 fail-closed한다. | AGENTS.md 보통주 원칙 | 비보통주·마스터 장애 테스트 | 필수 불변식 |
| PMD-04 | 국내 대상은 기본 시총 300억 원 초과로 제한한다. | AGENTS.md 국내 시총 하한 | 경계값 테스트 | 필수 불변식 |
| PMD-05 | 시세 관측시각·수집시각·시장·종목명·코드를 결과와 알림에 남긴다. | 공통 데이터 계약 | API·Discord payload 테스트 | 제안 |
| PMD-06 | 한 조건의 한 번의 충족 전이에 대해 Discord 중복 발송을 막고 재시도 상태를 보존한다. | 사용자 요청, 저장소 알림 규칙 | 동시 실행·재시도 테스트 | 상태 트랜잭션·내구성 큐·재시도 구현 |
| PMD-07 | KIS 호출은 공통 throttle을 통과하고 stale fallback을 신규 감지에 쓰지 않는다. | `external-request-boundaries.md`, US 상세시세 정책 | provider 장애·stale fixture 테스트 | 필수 불변식 |
| PMD-08 | 종목·시장 읽기 GET은 무인증 공개한다. 사용자 지시로 가격 규칙 CRUD도 공용 데이터에 한해 예외 공개하고 same-origin·요청량·본문 크기·총량 제한을 둔다. | AGENTS.md 및 사용자 명시 지시 | 좁은 route allowlist와 `npm run audit:api-surface` | CRUD 구현; mutation 공개 예외 감사 통과 |

## 사용자 및 API 계약

공용 목록 GET만 OpenAPI 외부 명세에 포함한다. 가격 규칙 mutation은 기능상 무인증이지만 읽기 중심 외부 명세에서는 제외하고, API route inventory의 제한된 예외로 감사한다.

| 경로 | 접근 | 역할 |
|---|---|---|
| `/api/public/price-detection/rules` GET | 무인증 공개 읽기 | 공용 가격 조건 목록 조회 |
| `/api/public/price-detection/rules/write` POST | 무인증, same-origin + 요청 제한 | 적격 종목 조건 추가 |
| `/api/public/price-detection/rules/{id}` PATCH/DELETE | 무인증, same-origin + 요청 제한 | 공용 목록 조건 수정·삭제 |
| `/api/cron/price-detection` GET/POST | `CRON_SECRET` | 보호된 가격 조건 탐지 실행 |
| `/api/debug/price-detection-status` GET | `CRON_SECRET` | 큐 상태·최근 스캔 요약·전송 오류 분류 확인; payload·ticker·webhook 원문은 반환하지 않음 |
| `/api/cron/price-detection/configure-discord` POST | `CRON_SECRET` | 공식 Discord webhook을 기존 `feature_module_settings`에 저장 |
| `/api/cron/price-detection/configure-discord` GET | `CRON_SECRET` | URL 없이 저장된 공식 webhook 설정 여부 확인 |

조건 DTO: `id`, `market`, `exchange`, `code`, `name`, `ruleType`, `threshold`, `enabled`, `createdAt`, `updatedAt`. `ruleType`은 `PRICE_ABOVE`, `PRICE_BELOW`, `CROSS_ABOVE`, `CROSS_BELOW`, `CHANGE_RATE_ABOVE`, `CHANGE_RATE_BELOW`를 지원한다. 가격 기준값은 국내 KRW·미국 USD이고, 등락률 기준값은 percent다.

탐지 결과 DTO는 최소 `market`, `exchange`, `code`, `name`, `currency`, `observedAt`, `fetchedAt`, `price`, `changeRate`, `ruleId`, `ruleType`, `threshold`, `matchedValue`, `transitionId`, `status`를 포함한다. 각 가격은 KIS가 제공한 통화 단위이며 KRW/USD로 임의 환산하지 않는다. 성공·실패·stale/미확정 시세를 구분한다.

## 데이터 흐름과 책임

```text
공용 UI/API ──입력·마스터 검증──> PostgreSQL price_detection_rules
       │                             │
       └─로컬 캐시 무효화            └─전역 메모리 캐시(30초 TTL)
                                      ↓
OCI 매분 예약 실행 → 적격 보통주 → KIS 현재가 → 가격 판정/전이 저장 → Discord delivery queue/재시도
```

- `price-detection-rules`: `lib/price-detection-rules.ts`가 DB repository·규칙 입력 검증·마스터 자격 조회·전역 30초 read-through cache를 소유한다. 동시 cache miss는 single-flight로 합치고 CRUD 뒤 로컬 generation을 올려 오래된 in-flight 조회가 새 값을 덮지 못하게 한다. 다른 프로세스의 갱신은 TTL 만료 뒤 보인다.
- `price-detection-scan`: DB의 공용 규칙을 불러와 종목별로 그룹화하고 최대 4개 그룹을 동시에 처리한다. 같은 종목의 규칙은 한 번 조회한 시세로 순서대로 판정한다. 공용 KIS 요청 제한을 유지하고 미국 시세의 stale fallback을 허용하지 않는다. 규칙 계산은 네트워크/DB 부수효과 없는 순수 함수로 분리한다.
- OCI의 `stockman-price-detection.timer`가 전용 서비스를 매분 기동한다. RSS 서비스와 독립적으로 실행하며 요청은 190초, 서비스는 210초로 제한한다. 실행 중 타이머가 만료돼도 systemd는 같은 서비스를 중복 기동하지 않는다. [systemd.timer 문서](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)
- `price-detection-state`: `(market, exchange, code, rule_id)` 기준 마지막 match 상태·마지막 전이·재무장 상태를 관리한다. DB unique key와 트랜잭션/분산 잠금으로 중복 cron 방지.
- `price-detection-discord`: 전송 DTO와 webhook 호출을 소유한다. webhook URL은 보호 API를 통해 기존 `feature_module_settings`에 저장하고 응답·로그에 출력하지 않는다. 구성 API는 HTTPS `discord.com`의 표준 webhook 주소만 받아들이며 상태 조회는 설정 여부만 돌려준다.

## 계산·판정 규칙

- 가격 상·하한은 현재 관측가와 설정값을 같은 시장 통화에서 직접 비교한다. `CROSS_ABOVE`는 직전 유효 관측가 `<= threshold`이고 현재가 `> threshold`, `CROSS_BELOW`는 직전가 `>= threshold`이고 현재가 `< threshold`인 상태 전이로 정의한다. 경계 포함 여부는 규칙 버전과 테스트에 고정한다.
- 등락률은 공급자의 현재 세션 기준 등락률을 그대로 쓰고 계산 기준일/현지 세션을 표시한다. 국내·미국 간 장 시간은 KST로 강제 통일하지 않고 거래소 timezone과 현지 거래일을 함께 저장한다.
- 한 번 true가 된 조건은 조건이 false로 재설정된 뒤 다시 충족되거나, 명시된 cooldown 정책이 끝날 때만 재알림 가능하다. 기본 재알림 정책은 미결이며 운영자가 선택한다.
- 시세 조회 실패, 0/음수/누락 가격, 종목 분류 확인 불가, 국내 시총 확인 불가, 관측시각이 freshness 제한보다 오래된 경우 해당 종목을 `UNKNOWN` 처리하고 매칭·알림하지 않는다. 이전 캐시는 화면 표시 전용으로만 허용한다.
- 역분할·배당 등 corporate action 보정 이력을 확인하지 못한 가격 계열을 과거 관측가와 이어 붙여 crossing을 판정하지 않는다. split 또는 긴 stale 구간 발견 시 기준 상태를 재설정하고 사유를 기록한다.
- 설정은 `version`을 가지며 결과/알림은 판정에 사용한 `ruleVersion`을 저장한다. 설정 변경이 과거 전이 이력을 덮어쓰지 않는다.

## 운영·배포

- 트리거는 기존 OCI cron/scheduled function 패턴을 조사 후 재사용한다. 전 종목 전수 REST 폴링의 실제 호출량, KIS 호출 예산, 장별 완료 시간은 운영 측정 전이므로 초 단위 감시를 약속하지 않는다.
- 초기 기능은 정규장 시세 기반으로 제한한다. 프리마켓·애프터마켓·시간외·예상체결을 포함하려면 별도 데이터 정의와 알림 정책을 추가한다.
- 동시 실행은 DB advisory lock 또는 기존 예약 실행 잠금으로 직렬화한다. run 단위에 대상 수, 조회 성공/실패, 미확정, 조건 충족, 중복 억제, Discord 전송 성공/실패, 처리시간을 기록한다.
- 매칭 이벤트를 먼저 durable outbox에 저장한 뒤 전송한다. 전송 성공 receipt를 저장하고 실패는 지수 backoff와 시도 상한을 적용한다. HTTP timeout 이후 수신 여부가 불명확하면 무조건 새 메시지를 발송하지 말고 delivery 상태를 unknown으로 남겨 중복 위험을 관리한다.
- Discord 메시지에는 시장/거래소, 종목명·코드, 조건과 기준값, 실제 가격/등락률, 통화, 현지 관측시각 및 KST, 데이터 갱신시각, 결과 상세 링크를 제공한다. 알림은 관측 사실을 전달하며 매매 권유로 표현하지 않는다.

## 보안·성능·남은 위험

- 가격 규칙은 누구나 수정·삭제할 수 있는 공용 데이터다. API는 same-origin 검증, IP 해시 기반 프로세스 rate limit, 요청 본문 4 KiB 상한, 공식 마스터 검증, 전체 500건 상한을 적용한다. 이 공개 mutation exception은 고정 route 3개로 제한해 API 감사에서 넓어지면 실패하게 한다. Discord webhook과 scan 실행 경로는 응답에 포함하지 않는다.
- 규칙 메모리 캐시는 DB 왕복을 스캔 단위로 한 번 이하로 줄인다. 캐시 미스/TTL 만료 시 DB 조회는 한 번으로 합치며 DB 장애 시 마지막 정상 설정을 쓸지, 스캔을 멈출지는 운영 안전 결정이 필요하다. 권고는 DB 장애 동안 최근 정상 snapshot으로 제한된 시간(예: 5분)만 계속하고 이후 fail-closed하는 방식이다.
- 종목별 조건이 설정된 종목만 현재가를 조회하지만, 설정 종목 수가 늘면 호출량은 커진다. holiday calendar는 적용하지 않았으며 정규장 평일에도 공휴일이면 scan 시도 후 provider 실패가 누적될 수 있다. 설정 수, 완료 지연과 실패율을 계측하고 KIS 제한 및 공식 휴일 자료를 확인해 보강한다.
- Discord webhook은 secret이며 응답 원문에 포함될 수 있는 URL/토큰은 로그·DB 일반 결과에 저장하지 않는다. 한 채널의 rate limit과 Discord 장애가 스캔 전체를 중단시키지 않도록 outbox와 전송 worker를 분리한다.
- 탐지는 분당 cron과 KIS REST 관측값 사이에서 최대 수 분 지연될 수 있다. 장중 조회량, 분할 후 재무장, 전송 exactly-once는 아직 검증되지 않았다. 전송은 외부 시스템 특성상 effectively-once에 가까운 dedupe로 설계하고, 최종 전달 보장은 Discord receipt 근거 범위로 제한한다.

## 결정 기록

| 날짜 | 결정 또는 미결 항목 | 근거 | 영향·후속 확인 |
|---|---|---|---|
| 2026-12-12 | Discord webhook을 CRON_SECRET 보호 구성 API로 기존 DB 기능 설정에 저장한다. | 사용자가 API로 직접 설정을 끝내라고 지시 | 공식 host/path만 허용하고 GET은 설정 여부만 반환하며 webhook 원문을 응답·로그에 남기지 않는다. |
| 2026-12-11 | 가격 조건 원본은 DB, 실행 재사용은 메모리 캐시로 한다. | 사용자 지시 | 인스턴스 간 짧은 TTL version 확인으로 동기화하는 안 제안 |
| 2026-12-11 | 기본 범위는 설정된 전 시장 활성 보통주와 정규장 REST 시세다. OCI cron은 분당 실행하고 종목별 조건이 여러 개여도 시세는 한 번 조회한다. | 프로젝트 기존 유니버스/시세 경계 | 공식 휴장일을 제외하지 않으며 실제 완료시간·호출량 계측 필요 |
| 2026-12-11 | 사용자 요청에 따라 웹 CRUD는 무인증 공용 목록이다. | 사용자 명시 지시 | 모든 변경자가 공유 목록을 바꾸므로 화면에 공개·공유 범위를 고지하고 입력 검증·same-origin·rate limit·총량 제한 적용 |
| 2026-12-12 | 운영 webhook은 `POST /api/cron/price-detection/configure-discord`로 설정한다. | 사용자 지시 | 인증된 설정 호출 후 보호된 GET에서 `configured`만 확인한다. |
| 2026-12-11 | 국내 종목 등록은 공식 활성 보통주와 최신 저장 시총 > 300억 원을 요구한다. | AGENTS.md 보통주/시총 원칙 | 가격 룰 API에서 마스터와 시총 snapshot을 함께 확인하고 불확실하면 fail-closed |
| 2026-12-11 | CRUD·cron 스캐너·Discord 전송 경로를 구현한다. | 현 요청 범위 | V188/V189, `/price-detection`, 공개 CRUD, 보호된 cron, shared delivery queue |
| 2026-12-11 | Discord 전역 목적지는 `PRICE_DETECTION_DISCORD_WEBHOOK_URL`로 구성한다. | 사용자 제공 webhook URL | 목적 URL을 사용자와 확인한 뒤 OCI 운영 설정과 실제 전달을 검증한다. |

## 검증과 수용 기준

| 확인 항목 | 방법 | 기대 결과 | 결과/증거 |
|---|---|---|---|
| 저장 설정 재사용 | repository/cache 설계 및 이후 부하 테스트 | 한 scan에서 설정 DB load 1회 이하, 동시 cache miss 단일 flight | 구현 전 |
| 설정 변경 반영 | 관리자 변경 후 단일/다중 프로세스 시나리오 | 로컬 즉시 무효화, 다른 인스턴스 TTL 내 version 반영 | 구현 전 |
| 가격 판정 | 경계값·crossing·누락·stale fixture | 정의된 상태 전이만 감지, 불확실 입력은 알림 억제 | evaluator 및 scanner 테스트를 `npm run deploy:verify`에서 실행 |
| 보통주·시총 자격 | 공식 master 정상/장애 및 KRW 300억 경계 fixture | 보통주만 처리, KR 하한 적용, 판정 불가 시 fail-closed | 구현 전 |
| 알림 중복·재시도 | 동시 cron, Discord 429/5xx/timeout 시뮬레이션 | 같은 전이 중복 억제, 실패 상태와 재시도 추적 | durable queue/retry 구현; 운영 전송 실측은 미확인 |
| 공개 API·문서 | OpenAPI/route inventory 및 `npm run audit:api-surface`, `npm run docs:check` | public GET 무인증, public write는 정확히 허용된 CRUD route만 등록 | `npm run docs:check` 통과 |
| 호출량·지연 | 설정 종목 기준 정규장 운영 scan | KIS rate limit 내 실행, 시장별 완료시간·실패율 측정 | 미실행; 운영 계측 필요 |

## 후속 개선

- [ ] KIS 공식 REST 상세 명세에서 가격 필드의 관측 시각 의미와 허용 호출량을 대조하고, 종목 수별 장중 성공률·완료시간을 운영 계측한다. 현재 공식 카탈로그는 국내/해외 현재가 REST와 별도 WebSocket 실시간 시세를 구분한다.
- [x] 공용 UI/API, 가격 규칙 migration 및 메모리 캐시를 구현하고 공개 API 감사·문서 검증을 통과했다.
- [x] OCI 1분 cron, 가격 상태 migration, 가격 판정과 Discord queue 재시도 연계를 구현했다.
- [x] OCI webhook 설정·migration·health를 운영에서 확인했다. Deploy OCI #2000 적용 SHA `aed4dae8e912bb2199aac1f09ea341ac3540d176`, `/api/health` `ok`, `/price-detection` HTTP 200이다. 공유 운영 조건을 변경하거나 시험 알림을 보내지는 않았다.
- [ ] 운영에서 자연 발생한 가격 전이의 Discord receipt와 scan 지연·KIS 실패율을 확인한다. 실제 설정 종목 조건을 만족하지 않으면 전송 검증은 보류 상태다.

## 참고

- [KIS Developers 공식 API 카탈로그](https://apiportal.koreainvestment.com/apiservice-category): 국내 현재가 REST, 해외 현재가 상세 REST, 종목별 실시간 시세 WebSocket을 별도 항목으로 제공한다. 실제 필드·호출 제한은 종목별 상세 명세를 확인해야 한다.
- 저장소 현행: [`kis-kr-price-detail.ts`](../../lib/kis-kr-price-detail.ts), [`kis-us-price-detail.ts`](../../lib/kis-us-price-detail.ts), [`user-watchlist.ts`](../../lib/user-watchlist.ts), [`periodic-candle-cache.md`](./periodic-candle-cache.md), [`external-request-boundaries.md`](./external-request-boundaries.md), [`database-schema.md`](./database-schema.md).
