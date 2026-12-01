# 2026-11-22 국내·미국 일봉 캐시 갱신 지연 진단 및 개선

## 진단 범위와 근거

- 확인 대상: `deploy/oci/stockman-cron.timer`, `scripts/oci-cron.sh`, 국내·미국 cron route, 기존 2026-11-11 운영 진단 기록.
- OCI timer는 매시 실행되며 `Persistent=true`다. 국내·미국 cron route는 각각 DB의 enabled/schedule 설정을 검사하고, 설정 시간 밖에는 정상 skip을 기록한다.
- 확인 당시 `scripts/oci-cron.sh`에는 미국 `/api/cron/us-daily-cache` 호출만 있었고 국내 `/api/cron/kr-daily-cache` 호출은 없었다. 따라서 국내 캐시가 OCI cron만으로 갱신될 수 없는 호출 누락이 있었다.
- 미국 일봉 호출은 SEC·RSS 등 여러 장시간 작업 뒤에 있었다. route가 KST schedule window를 엄격히 적용하므로 선행 작업이 오래 걸리면 매시 1회 호출이 실행 창을 벗어나 skip될 수 있었다.
- 2026-11-22 운영 read-only 점검 기록(`DEVELOPMENT_LOG.md`)에서 US 캐시의 최신 거래일은 `20261117`, KR은 `20261118`이었다. US 설정은 enabled, KST 06:00–08:00, 월~토, 1시간 간격이었고 최근 automation 기록 10건은 전부 `SKIPPED/outside_schedule`; 마지막 기록은 2026-11-18 22:10 KST였다. 즉 확인한 US run 기록은 설정 시간대 밖 호출만 포함했고, 지연 기간에 시간창 안 실행이 확인되지 않았다.
- 2026-11-11 운영 진단에는 KR activeDays에서 화요일이 제외된 설정이 기록되어 있다. 이는 화요일 누락을 설명하지만 주중 여러 날 캐시가 밀린 상태 전체를 설명하지는 않는다. 현재 KR 설정/최근 run 상태는 재조회가 필요하다.
- 운영 OCI host journal 및 DB를 이번 코드 점검에서 직접 조회하지 못했으므로 timer/service 자체의 미실행 여부는 미확정이다. stale RUNNING 이력, API timeout, 설정 변경 등은 로그 없이는 원인으로 단정하지 않는다.

## 개선 내용

- 국내와 미국 일봉 endpoint를 OCI cron 초반, health probe 직후로 이동했다.
- 누락된 국내 일봉 endpoint를 추가했다. 두 route의 인증, schedule 및 DB 기반 interval gate는 유지한다.
- `scripts/check-oci-cron.mjs`에 두 호출의 존재와 장시간 `db-retention` 작업 전 실행 순서를 자동 검사하는 조건을 추가했다.

## 재발 감지 및 운영 확인

- `npm run cron:check`에서 국내·미국 endpoint 호출 누락 또는 순서 역전을 감지한다.
- 운영 적용 후 `journalctl -u stockman-cron.service`에서 `[Cron] kr-daily-cache`와 `[Cron] us-daily-cache`의 success/skip/failure, duration을 확인한다. HTTP 성공만으로 실제 갱신을 판정하지 말고 응답의 `skipped` 및 결과 건수를 확인한다. US가 계속 `outside_schedule`이면 systemd 호출 시각과 DB schedule 설정을 함께 대조한다.
- `automation_runs`의 최신 실행과 운영 캐시별 최신 거래일/갱신시각을 함께 확인한다. schedule skip이 반복되면 DB의 해당 모듈 enabled, activeDays, KST 시간창, interval 설정을 확인한다.

## 남은 위험과 후속 작업

- 현재 OCI timer가 매시 실행되므로 설정된 시간창 안에 실제 시작하는 호출이 없으면 여전히 skip될 수 있다. 운영의 실제 국내·미국 schedule을 확인하고 매 거래일 의도에 맞는지 점검해야 한다.
- 전체 유니버스 실행이 1시간을 넘으면 다음 timer invocation이 systemd 서비스 실행 중 합쳐질 수 있다. 운영 journal과 run duration을 확인하고, 정기적인 미완료/실행 누락이 확인될 때 timer 주기나 job 분할을 별도 조정한다.
- 이번 변경은 코드와 자동 검사에 한정되며 commit, push, 운영 배포는 수행하지 않았다. 배포 후 양 시장의 run 결과·최신 거래일·eligible universe coverage를 대조해야 한다.
