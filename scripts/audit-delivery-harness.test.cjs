const assert = require("node:assert/strict");
const { test } = require("node:test");

test("delivery harness accepts connected rules, verification, and deployment workflow", async () => {
  const { auditDeliveryHarness } = await import("./audit-delivery-harness.mjs");
  const files = {
    "AGENTS.md": "모든 작업 문서화 및 개선 반영 npm run deploy:verify Git `commit` 또는 `push`를 진행하기 전에는 항상 빌드·테스트·실행 운영 브랜치 병합 게이트 Verify Pull Request / verify 관리자 enforcement",
    "docs/development/delivery-lifecycle.md": "작업 유형별 산출물 단계별 산출물과 게이트 반복 오류 방지 운영 확인",
    "docs/operations/deployment-checklist.md": "npm run deploy:verify 배포 후 health",
    "DEVELOPMENT_LOG.md": "### 목표 ### 검증 ### 다음 개선 커밋·푸시·배포",
    "package.json": '"test": "vitest run && node --test scripts/export-us-screen-results-query.test.cjs scripts/audit-delivery-harness.test.cjs", "docs:check": "npm run audit:delivery-harness", "deploy:verify": "node scripts/verify-deploy.mjs"',
    "scripts/verify-deploy.mjs": 'await run(npm, ["test"]) await run(npm, ["run", "typecheck"]) run(npm, ["run", "build"]) verifyRuntime',
    ".github/workflows/deploy-oci.yml": "branches:\n      - oci\nnpm run deploy:verify\nstockman-activate",
    ".github/workflows/verify-pull-request.yml": "name: Verify Pull Request\non:\n  pull_request:\njobs:\n  verify:\nrun: npm run deploy:verify ACCUMULATION_TEST_DATABASE_URL DISCLOSURE_TEST_DATABASE_URL",
    "deploy/oci/stockman-activate": "GET /api/health probe_stockman_health",
  };
  assert.deepEqual(auditDeliveryHarness(files), []);
});

test("delivery harness fails when persistent rules or deployment checks are disconnected", async () => {
  const { auditDeliveryHarness } = await import("./audit-delivery-harness.mjs");
  const files = {
    "AGENTS.md": "기본 규칙만 있음",
    "docs/development/delivery-lifecycle.md": "",
    "docs/operations/deployment-checklist.md": "",
    "DEVELOPMENT_LOG.md": "",
    "package.json": "",
    "scripts/verify-deploy.mjs": "",
    ".github/workflows/deploy-oci.yml": "manual only",
    ".github/workflows/verify-pull-request.yml": "name: Verify Pull Request",
    "deploy/oci/stockman-activate": "no health check",
  };
  const failures = auditDeliveryHarness(files);
  assert.ok(failures.some((failure) => failure.includes("AGENTS.md")));
  assert.ok(failures.some((failure) => failure.includes(".github/workflows/deploy-oci.yml")));
  assert.ok(failures.some((failure) => failure.includes(".github/workflows/verify-pull-request.yml")));
  assert.ok(failures.some((failure) => failure.includes("deploy/oci/stockman-activate")));
});
