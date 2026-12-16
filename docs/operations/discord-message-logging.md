# Discord 메시지 발송 로그

## 목적과 범위

Discord webhook으로 나가는 메시지의 내용을 발송 시점 기준으로 기록해 장애 분석에 활용한다. 발송 책임은 [`lib/discord-message.ts`](../../lib/discord-message.ts)의 `sendDiscordMessage`에 모으며, 각 호출자는 기능별 `channel_key`를 지정한다. Discord 공식 [Execute Webhook 명세](https://docs.discord.com/developers/resources/webhook#execute-webhook)에 따라 전송 응답의 생성 메시지 ID도 보관하기 위해 POST에 `wait=true`를 적용한다.

## 데이터 계약

Flyway V209가 `discord_message_logs`를 만든다. 한 행은 한 번의 메시지 요청이며, `payload`는 Discord 요청 JSON, `message_summary`는 제목·사용자명·본문에서 만든 검색용 요약, `status`는 `SENDING`·`SENT`·`FAILED`·`UNCERTAIN` 중 하나다. 응답 HTTP 상태, 성공 응답의 Discord 메시지 ID, 실패 요약과 발송 시각을 함께 기록한다. Discord 응답 본문 전체와 webhook URL은 저장하지 않는다. 네트워크 예외에 URL이 포함될 경우 webhook 경로의 비밀 토큰을 마스킹한다.

메시지를 Discord에 보내기 전에 `SENDING` 행을 생성한다. DB 기록이 실패하면 메시지를 보내지 않는다. 전송 후 결과를 같은 행에 갱신하므로 Discord가 수신했지만 결과 갱신이 실패한 경우에는 `SENDING` 행이 남을 수 있다. 이 상태와 생성 시각, payload를 함께 확인해 결과 불명 사례를 조사한다.

## 보존과 접근

`/api/cron/db-retention`은 기존 OCI 시간별 cron 경로에서 `created_at`이 30일보다 오래된 행을 최대 5,000건씩 삭제하고, 한 번의 실행에서 테이블별 최대 3개 batch를 처리한다. 이후 실행에서 나머지를 처리한다. 디버깅 조회는 운영 DB에서 `created_at`, `channel_key`, `status`, `message_summary`, `payload`, `http_status`, `discord_message_id`, `error_message`를 확인한다. 이 테이블을 공개 API에 노출하지 않는다.

## 자동 검증 및 남은 위험

`npm run deploy:verify`는 공통 발송 모듈 테스트, Flyway 테이블 계약, 30일 retention 정책과 cron 경로를 검사한다. 일반 webhook 알림과 Discord interaction 응답은 공통 발송 모듈을 사용한다. 외부에서 실행되는 로컬 RSS 에이전트는 발송 직전 인증된 API에 payload를 등록하고, 결과를 같은 로그 행에 갱신한다.
