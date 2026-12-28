import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const read = (path) => {
  const absolutePath = join(root, path);
  if (!existsSync(absolutePath)) throw new Error(`required harness file is missing: ${path}`);
  return readFileSync(absolutePath, "utf8");
};

export function auditDeliveryHarness(files) {
  const failures = [];
  const requireText = (file, label, patterns) => {
    const content = files[file];
    if (typeof content !== "string") {
      failures.push(`${file}: missing content for ${label}`);
      return;
    }
    for (const pattern of patterns) {
      if (!pattern.test(content)) failures.push(`${file}: ${label} is not connected (${pattern})`);
    }
  };

  requireText("AGENTS.md", "persistent lifecycle rules", [
    /모든 작업 문서화 및 개선 반영/u,
    /npm run deploy:verify/u,
    /Git `commit` 또는 `push`를 진행하기 전에는 항상 빌드·테스트·실행/u,
    /운영 브랜치 병합 게이트/u,
    /Verify Pull Request \/ verify/u,
    /관리자 enforcement/u,
  ]);
  requireText("docs/development/delivery-lifecycle.md", "lifecycle contract", [
    /작업 유형별 산출물/u,
    /단계별 산출물과 게이트/u,
    /반복 오류 방지/u,
    /운영 확인/u,
  ]);
  requireText("docs/operations/deployment-checklist.md", "deployment gates", [
    /npm run deploy:verify/u,
    /배포 후/u,
    /health/u,
  ]);
  requireText("DEVELOPMENT_LOG.md", "work log contract", [
    /### 목표/u,
    /### 검증/u,
    /### 다음 개선/u,
    /커밋·푸시·배포/u,
  ]);
  requireText("package.json", "npm command wiring", [
    /"test"\s*:\s*"[^"]*scripts\/audit-delivery-harness\.test\.cjs/u,
    /"docs:check"\s*:\s*"[^"]*audit:delivery-harness/u,
    /"deploy:verify"\s*:\s*"node scripts\/verify-deploy\.mjs"/u,
  ]);
  requireText("scripts/verify-deploy.mjs", "deployment verification execution", [
    /await run\(npm, \["test"\]\)/u,
    /npm, \["run", "typecheck"/u,
    /run\(npm, \["run", "build"\]/u,
    /verifyRuntime/u,
  ]);
  requireText(".github/workflows/deploy-oci.yml", "CI deployment gate", [
    /branches:\s*\n\s*- oci/u,
    /npm run deploy:verify/u,
    /stockman-activate/u,
  ]);
  requireText(".github/workflows/verify-pull-request.yml", "pre-merge verification gate", [
    /^name:\s*Verify Pull Request/mu,
    /^\s*pull_request:\s*$/mu,
    /npm run deploy:verify/u,
    /ACCUMULATION_TEST_DATABASE_URL/u,
    /DISCLOSURE_TEST_DATABASE_URL/u,
    /^\s{2}verify:\s*$/mu,
  ]);
  requireText("deploy/oci/stockman-activate", "post-activation health gate", [
    /GET \/api\/health/u,
    /probe_stockman_health/u,
  ]);

  return failures;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) try {
  const files = Object.fromEntries([
    "AGENTS.md",
    "docs/development/delivery-lifecycle.md",
    "docs/operations/deployment-checklist.md",
    "DEVELOPMENT_LOG.md",
    "package.json",
    "scripts/verify-deploy.mjs",
    ".github/workflows/deploy-oci.yml",
    ".github/workflows/verify-pull-request.yml",
    "deploy/oci/stockman-activate",
  ].map((file) => [file, read(file)]));
  const failures = auditDeliveryHarness(files);
  if (failures.length) {
    console.error(`Delivery harness contract failed:\n${failures.map((failure) => `- ${failure}`).join("\n")}`);
    process.exitCode = 1;
  } else {
    console.log("Delivery harness contract passed: persistent rules, lifecycle docs, work log, verification, and OCI CI are connected.");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
