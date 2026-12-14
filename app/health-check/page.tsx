import { getHealthSnapshot } from "@/lib/health-check";

export const dynamic = "force-dynamic";

function Check({ label, ok }: { label: string; ok: boolean }) {
  return <div className="healthCheck"><span className={ok ? "healthDot healthOk" : "healthDot healthBad"} />{label}<strong>{ok ? "정상" : "확인 필요"}</strong></div>;
}

function metricsText(metrics: Record<string, unknown> | undefined) {
  if (!metrics || Object.keys(metrics).length === 0) return "결과 지표 없음";
  return Object.entries(metrics).map(([key, value]) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const counts = Object.entries(value as Record<string, unknown>).slice(0, 8).map(([code, count]) => `${code}:${String(count)}`).join(",");
      return `${key}=${counts}`;
    }
    return `${key}=${String(value)}`;
  }).join(" · ");
}

type CacheHealth = {
  status?: string;
  stale?: boolean;
  staleReason?: string | null;
  lastSuccessAt?: string | null;
  ageSeconds?: number | null;
};

function cacheStatusText(cache: CacheHealth) {
  if (cache.staleReason === "last_run_failed") return "최근 실행 실패";
  if (cache.staleReason === "never_run") return "실행 이력 없음";
  if (cache.staleReason === "interval_exceeded") return "갱신 지연";
  if (cache.staleReason === "disabled") return "비활성화";
  return cache.status === "SUCCESS" ? "정상" : cache.status || "확인 필요";
}

export default async function HealthCheckPage() {
  const health = await getHealthSnapshot();
  const database = health.database;
  const cacheEntries = Object.entries(health.cacheAutomation) as [string, CacheHealth][];
  return <main className="healthPage">
    <header>
      <p className="healthEyebrow">STOCKMAN OPERATIONS</p>
      <h1>시스템 상태 점검</h1>
      <p>비밀값을 제외한 현재 배포·애플리케이션·데이터베이스 상태입니다.</p>
    </header>
    <section className="healthStatus"><span className={health.status === "ok" ? "healthDot healthOk" : "healthDot healthBad"} />{health.status === "ok" ? "정상 운영 중" : "일부 점검 필요"}<small>{new Date(health.checkedAt).toLocaleString("ko-KR")}</small></section>
    <section className="healthGrid">
      <article>
        <h2>배포 정보</h2>
        <dl><dt>서비스</dt><dd>{health.service.name}</dd><dt>버전</dt><dd>{health.service.version}</dd><dt>커밋</dt><dd>{health.service.commit}</dd><dt>Node.js</dt><dd>{health.service.node}</dd><dt>가동 시간</dt><dd>{health.service.uptimeSeconds.toLocaleString()}초</dd></dl>
      </article>
      <article>
        <h2>데이터베이스</h2>
        <Check label="DB 연결" ok={health.checks.databaseConnection} />
        <Check label="스키마 준비" ok={health.checks.schema} />
        <Check label="Flyway 마이그레이션" ok={health.checks.flyway} />
        <p className="healthMuted">버전: {database.flywayVersion || "없음"}</p>
        <p className="healthMuted">응답: {database.latencyMs}ms</p>
        {(database.missingTables?.length ?? 0) > 0 && <p className="healthMuted">누락 핵심 테이블: {database.missingTables?.join(", ")}</p>}
        {(database.missingOperationalTables?.length ?? 0) > 0 && <p className="healthMuted">누락 운영 테이블: {database.missingOperationalTables?.join(", ")}</p>}
        {(database.missingOperationalViews?.length ?? 0) > 0 && <p className="healthMuted">누락 운영 뷰: {database.missingOperationalViews?.join(", ")}</p>}
        {(database.missingOperationalColumns?.length ?? 0) > 0 && <p className="healthMuted">누락 운영 컬럼: {database.missingOperationalColumns?.join(", ")}</p>}
        {(database.operationalColumnShapeIssues?.length ?? 0) > 0 && <p className="healthMuted">운영 컬럼 정의 불일치: {database.operationalColumnShapeIssues?.join(", ")}</p>}
        {(database.operationalPrimaryKeyIssues?.length ?? 0) > 0 && <p className="healthMuted">운영 기본 키 정의 불일치: {database.operationalPrimaryKeyIssues?.join(", ")}</p>}
        {database.operationalIndexIssues?.some((issue) => issue.endsWith(":table_missing")) && <p className="healthMuted">운영 인덱스 검증 불가: 대상 테이블이 없습니다.</p>}
        {(database.operationalIndexIssues?.length ?? 0) > 0 && <p className="healthMuted">문제 운영 인덱스: {database.operationalIndexIssues?.join(", ")}</p>}
        {(database.retiredTablesPresent?.length ?? 0) > 0 && <p className="healthMuted">정리 대상 구형 테이블: {database.retiredTablesPresent?.join(", ")}</p>}
      </article>
      <article>
        <h2>필수 설정</h2>
        <Check label="필수 환경변수" ok={health.checks.requiredEnv} />
        {health.rssTranslation && <Check label={`RSS 제목 번역 (${health.rssTranslation.provider ?? "provider 미설정"})`} ok={health.rssTranslation.configured} />}
        {health.rssTranslation && !health.rssTranslation.configured && <p className="healthMuted">Azure F0 및 Google 번역 provider 미설정 · RSS 수집은 계속되며 제목은 원문 fallback으로 표시됩니다.</p>}
        {Object.entries(health.environment ?? {}).map(([key, present]) => <div className="healthEnv" key={key}><span>{key}</span><b>{present ? "설정됨" : "미설정"}</b></div>)}
      </article>
    </section>
    <section className="healthGrid">
      <article>
        <h2>자동화 커버리지</h2>
        <p className="healthMuted">OCI cron 등록 {(health.automationCoverage?.observed ?? []).length}/{(health.automationCoverage?.expected ?? []).length}</p>
        {!health.automationHistoryAvailable ? <p className="healthMuted">이력 조회 실패</p> : (health.automationCoverage?.neverRun ?? []).length > 0 ? <p className="healthMuted">실행 이력 없음: {health.automationCoverage.neverRun.join(", ")}</p> : <p className="healthMuted">등록된 모든 자동화에 실행 이력이 있습니다.</p>}
      </article>
      <article>
        <h2>최근 자동화 실행</h2>
        {Object.entries(health.automation ?? {}).length === 0 ? <p className="healthMuted">실행 이력 없음</p> : Object.entries(health.automation ?? {}).map(([key, run]) => <div className="healthEnv" key={key}><span>{key}</span><div><b>{run.status}</b><small className="healthMuted">{metricsText(run.metrics)}</small></div></div>)}
      </article>
    </section>
    <section className="healthGrid">
      <article>
        <h2>캐시 갱신 상태</h2>
        {cacheEntries.length === 0 ? <p className="healthMuted">캐시 자동화 이력 없음</p> : cacheEntries.map(([key, cache]) => <div className="healthEnv" key={key}><span>{key}</span><div><b className={cache.stale ? "healthBadText" : ""}>{cacheStatusText(cache)}</b><small className="healthMuted">마지막 성공: {cache.lastSuccessAt ? new Date(cache.lastSuccessAt).toLocaleString("ko-KR") : "없음"}{cache.ageSeconds == null ? "" : ` · ${cache.ageSeconds}초 경과`}</small></div></div>)}
      </article>
    </section>
  </main>;
}
