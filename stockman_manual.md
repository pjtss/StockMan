# StockMan API Manual

API 검색은 [공식 Gateway](https://stockman.r-e.kr/api/public/api-manual)에서 시작한다.

- 기능 검색은 `GET /api/public/api-manual?q=일봉&limit=10`을 사용한다.
- 전체 계약은 [OpenAPI](https://stockman.r-e.kr/openapi.json)를 기준으로 한다.
- 기능별 문서는 [문서 카탈로그](https://stockman.r-e.kr/api/public/document-catalog)에서 찾는다.
- 전체 수집 시 `nextCursor`를 전달하고 `indexVersion`이 바뀌어 409가 발생하면 처음부터 다시 수집한다.
- 요청 메서드와 접근 분류, 응답 스키마를 확인한다. 일반 스키마는 연결된 상세 문서를 함께 확인한다.
