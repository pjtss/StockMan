# 배포 전 체크리스트

배포는 아래 순서를 모두 통과한 경우에만 진행한다. 체크리스트는 사람이 읽는 운영 기준이고, 자동 검증은 `npm run deploy:verify`가 담당한다.

전체 기획·개발·테스트·배포·개선 흐름은 [`delivery-lifecycle.md`](/manuals/development/delivery-lifecycle.md)를 기준으로 한다.
운영 지표와 개선 과제 관리는 [`continuous-improvement.md`](/manuals/operations/continuous-improvement.md)를 기준으로 한다.
검토 주기와 성과 판정은 [`improvement-review.md`](/manuals/operations/improvement-review.md)를 기준으로 한다.

## 배포 전

- [ ] 이번 변경 범위와 포함하지 않을 로컬 변경사항을 확인한다.
- [ ] 변경 범위의 보안 영향, 인증·권한 경계, 외부 입력 및 비밀정보 노출 가능성을 검수한다. 해결되지 않은 보안 우려가 있으면 배포를 중단한다.
- [ ] Flyway 파일명이 `V숫자__설명.sql` 형식이고 버전이 중복되지 않는지 확인한다.
- [ ] 운영 환경변수와 비밀값을 로그에 출력하지 않는다.
- [ ] DB 스키마 변경이 있으면 기존 운영 버전과 충돌하지 않는 새 버전을 사용한다.
- [ ] 운영 Flyway 버전보다 낮은 migration에만 있는 필수 테이블/컬럼은 현재 운영 floor 이후의 forward repair migration으로 다시 보장한다. `npm run docs:check`가 운영 floor 기반 컬럼 회귀를 검사한다.
- [ ] 테이블 선행 migration이 운영 이력에서 건너뛰어질 수 있으면, 후속 migration도 relation을 안전하게 보장하는지 `npm run docs:check` 게이트에서 확인한다. intraday turnover 관측은 V171이 V138 누락을 복구한다.
- [ ] 변경 기능에 회귀 테스트가 있는지 확인한다.
- [ ] 미국 일봉 activity 판정 변경 시 최신 1행 요약과 전체 D 원본 이력 조회를 구분하고, 시장 최신일 기준 최근 7일 양수 거래 봉을 검사하는 회귀 테스트를 통과한다.
- [ ] US 활성 종목 노출 범위를 변경하면 공개·사용자 API(일봉·분봉·상세·호가·거래추세 포함), 개발용 직접조회, Discord 직접 조회, 뉴스/공시, 저장된 event 목록·상세·history, 감지 규칙·알림, scanner 응답, 캐시 응답 및 다운로드 산출물을 점검한다. 모든 gzip 형식은 운영 URL에서 직접 다운로드해 해제한 뒤 ticker set을 active universe와 대조한다. 백그라운드 재활성화용 전체 수집 범위와 사용자 노출 범위는 분리한다.
- [ ] 운영 데이터 import 전 `DATABASE_URL`이 운영 DB를 가리키는지 확인한다. 호스트/DB명만 마스킹해 승인된 운영 식별값과 대조하고, `localhost` 또는 개발 DB면 운영 import를 중단한다.
- [ ] 데이터 단독 반영은 운영 branch의 importer와 schema migration으로 사전검증한 뒤 실행한다. 운영 연결에서 대상 relation 존재, 공식 종목 마스터 적격성, eventId·자연키 충돌을 확인하고, import 후 공개 API에서 레코드 수·시장·ticker 범위를 대조한다.
- [ ] 서버 접속·운영 DB 연결이 없으면 migration/import를 완료한 것으로 기록하지 않는다. OCI 배포 workflow의 `Deploy OCI` 결과와 운영 health/Flyway 상태를 확인한다.
- [ ] `stockman.service` activation은 실행 중인 Next.js `after()` 일봉 background 작업을 중단할 수 있다. OCI activation은 timer를 먼저 중지한 뒤 인증된 `GET /api/debug/daily-cache-status?market=KR|US`를 30초 간격, 최대 30분 동안 확인한다. 양 시장의 refresh/worker lock이 모두 해제되어야 앱을 중지·교체하며, 인증·진단 실패 또는 timeout이면 activation을 중단한다. 관련 운영 절차는 [`daily-candle-cache-refresh-diagnosis.md`](/manuals/operations/daily-candle-cache-refresh-diagnosis.md)를 따른다.
- [ ] 번역 quota 예약 SQL은 매개변수 타입을 명시하고 `translation-cache.test.ts`의 예약 성공 회귀 테스트를 통과한다.

## 자동 게이트

- [ ] `npm run audit:delivery-harness`가 상시 규칙, 문서, 검증 명령, OCI workflow 및 활성화 후 health 검사의 연결을 통과한다. `docs:check`에서 자동 실행된다.
- [ ] 전체 테스트 통과
- [ ] 타입검사 통과
- [ ] 필수 문서 및 Flyway 검사 통과
- [ ] 문서 카탈로그·`public/manuals/` 생성 및 링크·공개 제외 정책 검사 통과; 일반 문서 응답은 200, 정책 제외 문서는 404
- [ ] OCI cron 구조·셸 문법 검사 통과
- [ ] Bearer 인증 파서 이중 이스케이프 정적 감사 통과 (`npm run audit:bearer-auth`)
- [ ] production build 성공
- [ ] standalone 서버 실행 및 `/charts` HTML과 HTML이 참조한 실제 JavaScript 청크 전체 smoke test 성공 (HTTP 200·JavaScript content-type·본문 존재)
- [ ] standalone artifact와 OCI archive의 configured `distDir/server/instrumentation.js`가 포함되어 production lifecycle hook이 보존됨
- [ ] standalone smoke 서버는 `INTRADAY_DETECTION_ENABLED=false`로 실행해 검증 중 KIS/Discord background worker를 시작하지 않음
- [ ] OCI archive 안에 이번 배포 범위의 신규 Flyway migration이 포함됐는지 확인
- [ ] Chrome 데스크톱·모바일에서 `/charts` 핵심 UI가 표시되고 국내↔해외 전환 상호작용, hydration 경고, 브라우저 런타임 예외 검증 통과
- [ ] Next.js HTML은 재검증되고, 이전 릴리스의 해시 정적 청크 호환 보존 경로가 포함되어 있는지 확인

## 배포 후

- [ ] GitHub Actions `Deploy OCI` 성공 확인
- [ ] 운영 health endpoint와 핵심 변경 경로 확인
- [ ] `stockman-rss.timer`가 active이며 `stockman-rss.service` 최근 실행과 `market-rss` 자동화 run이 갱신됐는지 확인
- [ ] 분당 feature scheduler 변경 시 관련 전용 timer가 active이고, systemd journal의 시작 주기·실행시간·safe success/failure metrics가 feature interval 및 timeout 안에 있는지 확인
- [ ] Flyway 적용 버전 확인
- [ ] `/api/health`가 200/status=ok이며 `missingOperationalTables`, `missingOperationalViews`, `missingOperationalColumns`, `operationalColumnShapeIssues`, `operationalPrimaryKeyIssues`, `operationalIndexIssues`가 비어 있는지 확인
- [ ] KIS rate-limit event schema 변경 배포 시 인증된 `/api/admin/kis-rate-limits`가 200/ok로 응답하는지 확인
- [ ] 실패 시 원인·영향·수정·검증 결과를 `docs/ERROR_HANDLING.md`에 기록한다.

## 재발 방지 원칙

검증 실패를 경고로 취급하지 않는다. 특히 마이그레이션 충돌, 테스트 실패, 타입 오류, 빌드 실패, runtime smoke test 실패 중 하나라도 있으면 패키징·업로드·활성화로 진행하지 않는다.
배포 아카이브의 standalone 정적 파일은 설정된 Next distDir(`.next-deploy-verify`) 아래 `static/`과 `server/instrumentation.js` 경로를 포함해야 한다. 패키지 단계에서 이 두 경로를 확인한다.
