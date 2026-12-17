"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import styles from "@/app/price-detection/page.module.css";

type Market = "KR" | "US";
type Exchange = "KOSPI" | "KOSDAQ" | "NAS" | "NYS" | "AMS";
type RuleType = "PRICE_ABOVE" | "PRICE_BELOW" | "CROSS_ABOVE" | "CROSS_BELOW" | "CHANGE_RATE_ABOVE" | "CHANGE_RATE_BELOW";
type Rule = { id: string; market: Market; exchange: Exchange; code: string; name: string; ruleType: RuleType; threshold: number; enabled: boolean; createdAt: string; updatedAt: string };
type Draft = { market: Market; exchange: Exchange; code: string; ruleType: RuleType; threshold: string; enabled: boolean };
type RegistrationResult = { code: string; ok: boolean; error?: string; suggestedExchanges?: Exchange[] };

const ruleLabels: Record<RuleType, string> = {
  PRICE_ABOVE: "가격 이상", PRICE_BELOW: "가격 이하", CROSS_ABOVE: "가격 상향 돌파", CROSS_BELOW: "가격 하향 돌파",
  CHANGE_RATE_ABOVE: "등락률 이상", CHANGE_RATE_BELOW: "등락률 이하",
};
const blankDraft: Draft = { market: "US", exchange: "NAS", code: "", ruleType: "PRICE_ABOVE", threshold: "", enabled: true };
const saveErrors: Record<string, string> = {
  INVALID_ORIGIN: "접속 주소를 확인하고 페이지를 새로고침해 주세요.",
  INVALID_RULE: "종목 코드 또는 기준값을 확인해 주세요.",
  PRICE_RULE_CREATE_FAILED: "종목 저장 서비스에 일시적인 문제가 있습니다. 잠시 후 다시 시도해 주세요.",
  PRICE_RULE_UPDATE_FAILED: "종목 수정 서비스에 일시적인 문제가 있습니다. 잠시 후 다시 시도해 주세요.",
  NOT_FOUND: "이미 삭제된 조건입니다. 목록을 새로고침해 주세요.",
  INSTRUMENT_NOT_ELIGIBLE: "선택한 거래소의 활성 보통주 마스터에서 확인되지 않습니다. 국내는 시가총액 300억 원 초과 종목만 등록할 수 있습니다.",
  DUPLICATE_RULE: "같은 조건이 이미 등록되어 있습니다.",
  RULE_LIMIT_REACHED: "공용 종목 조건은 최대 500개까지 등록할 수 있습니다.",
  RATE_LIMITED: "요청이 제한됐습니다. 잠시 후 다시 시도해 주세요.",
};
const formatTime = (value: string) => new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
function rateLimitMessage(response: Response) {
  const retryAfterSeconds = Number(response.headers.get("retry-after"));
  if (!Number.isFinite(retryAfterSeconds) || retryAfterSeconds <= 0) return saveErrors.RATE_LIMITED;
  const wait = retryAfterSeconds >= 60 ? `약 ${Math.ceil(retryAfterSeconds / 60)}분` : `${retryAfterSeconds}초`;
  return `요청이 제한됐습니다. ${wait} 뒤 다시 시도해 주세요.`;
}

export function PriceDetectionWorkbench() {
  const [rules, setRules] = useState<Rule[]>([]);
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [marketFilter, setMarketFilter] = useState<"ALL" | Market>("ALL");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [suggestions, setSuggestions] = useState<Array<{ code: string; exchange: Exchange }>>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/public/price-detection/rules", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok || !body.ok) throw new Error("목록을 불러오지 못했습니다.");
      const loadedRules = Array.isArray(body.rules) ? body.rules as Rule[] : [];
      setRules(loadedRules);
      return loadedRules;
    } catch (error) { setMessage({ text: error instanceof Error ? error.message : "목록을 불러오지 못했습니다.", error: true }); return null; }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const visibleRules = useMemo(() => rules.filter(rule => marketFilter === "ALL" || rule.market === marketFilter), [rules, marketFilter]);
  const isPercent = draft.ruleType === "CHANGE_RATE_ABOVE" || draft.ruleType === "CHANGE_RATE_BELOW";
  const exchanges: Exchange[] = draft.market === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"];

  function updateDraft<K extends keyof Draft>(key: K, value: Draft[K]) { setDraft(current => ({ ...current, [key]: value })); }
  function startEdit(rule: Rule) {
    setEditingId(rule.id);
    setDraft({ market: rule.market, exchange: rule.exchange, code: rule.code, ruleType: rule.ruleType, threshold: String(rule.threshold), enabled: rule.enabled });
    setMessage(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function resetForm() { setEditingId(null); setDraft(blankDraft); setSuggestions([]); }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const codes = [...new Set(draft.code.trim().toUpperCase().split(/[,\s]+/).filter(Boolean))];
    if (!codes.length || (editingId && codes.length !== 1) || codes.length > 20) {
      setMessage({ text: editingId ? "수정할 종목 코드 한 개를 입력하세요." : "한 번에 1~20개 종목 코드를 입력하세요.", error: true });
      return;
    }
    setSaving(true); setMessage(null); setSuggestions([]);
    const failed: string[] = [];
    const errors: string[] = [];
    let saved = 0;
    try {
      if (!editingId) {
        const response = await fetch("/api/public/price-detection/rules/write", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ items: codes.map(code => ({ ...draft, code, threshold: Number(draft.threshold) })) }),
        });
        const body = await response.json();
        if (!response.ok || !body.ok || !Array.isArray(body.results)) {
          const error = body.error === "RATE_LIMITED" ? rateLimitMessage(response) : saveErrors[body.error] ?? "등록 결과를 확인하지 못했습니다. 목록을 확인한 뒤 다시 시도해 주세요.";
          setMessage({ text: error, error: true });
          return;
        }
        const results = body.results as RegistrationResult[];
        const completeResults = results.length === codes.length && results.every((result, index) =>
          result && result.code === codes[index] && typeof result.ok === "boolean"
            && (result.ok || typeof result.error === "string"),
        );
        if (!completeResults) throw new Error("Incomplete registration results");
        for (const result of results) {
          if (result.ok) saved += 1;
          else {
            failed.push(result.code);
            errors.push(`${result.code}: ${saveErrors[result.error ?? ""] ?? "저장하지 못했습니다."}`);
          }
        }
        setSuggestions(results.flatMap(result => !result.ok && result.suggestedExchanges?.length === 1
          ? [{ code: result.code, exchange: result.suggestedExchanges[0] }] : []));
        if (saved) await load();
        if (failed.length) {
          setDraft(current => ({ ...current, code: failed.join(", ") }));
          setMessage({ text: [saved ? `${saved}개 등록했습니다.` : "", ...errors].filter(Boolean).join(" "), error: true });
        } else {
          resetForm();
          setMessage({ text: "가격 조건을 추가했습니다." });
        }
        return;
      }
      for (const code of codes) {
        try {
          const response = await fetch(editingId ? `/api/public/price-detection/rules/${editingId}` : "/api/public/price-detection/rules/write", {
            method: editingId ? "PATCH" : "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ ...draft, code, threshold: Number(draft.threshold) }),
          });
          const body = await response.json();
          if (!response.ok || !body.ok) {
            failed.push(code);
            errors.push(`${code}: ${saveErrors[body.error] ?? "저장하지 못했습니다. 잠시 후 다시 시도해 주세요."}`);
            if (body.error === "RATE_LIMITED") {
              const remaining = codes.slice(codes.indexOf(code) + 1);
              failed.push(...remaining);
              break;
            }
          } else saved += 1;
        } catch {
          failed.push(code);
          errors.push(`${code}: 응답을 확인하지 못했습니다. 목록을 확인한 뒤 재시도해 주세요.`);
        }
      }
      if (saved) await load();
      if (failed.length) {
        setDraft(current => ({ ...current, code: failed.join(", ") }));
        setMessage({ text: [saved ? `${saved}개 등록했습니다.` : "", ...errors].filter(Boolean).join(" "), error: true });
      } else {
        resetForm();
        setMessage({ text: editingId ? "가격 조건을 수정했습니다." : "가격 조건을 추가했습니다." });
      }
    } catch {
      const refreshedRules = await load();
      if (refreshedRules) {
        const threshold = Number(draft.threshold);
        const confirmedCodes = new Set(refreshedRules
          .filter(rule => codes.includes(rule.code) && rule.market === draft.market && rule.exchange === draft.exchange
            && rule.ruleType === draft.ruleType && rule.threshold === threshold)
          .map(rule => rule.code));
        if (confirmedCodes.size > 0) {
          const remainingCodes = codes.filter(code => !confirmedCodes.has(code));
          if (!remainingCodes.length) {
            resetForm();
            setMessage({ text: "응답은 끊겼지만 요청한 조건을 목록에서 확인했습니다." });
            return;
          }
          setDraft(current => ({ ...current, code: remainingCodes.join(", ") }));
          setMessage({ text: `${confirmedCodes.size}개 조건은 목록에서 확인했습니다. 나머지 ${remainingCodes.length}개 종목의 응답은 확인되지 않아 입력을 유지했습니다.`, error: true });
          return;
        }
      }
      setMessage({ text: "응답을 확인하지 못했습니다. 목록을 새로고침해 저장 여부를 확인한 뒤 다시 시도해 주세요.", error: true });
    }
    finally { setSaving(false); }
  }

  async function remove(rule: Rule) {
    if (!window.confirm(`${rule.name} (${rule.code}) 가격 조건을 삭제할까요?`)) return;
    setMessage(null);
    try {
      const response = await fetch(`/api/public/price-detection/rules/${rule.id}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error === "NOT_FOUND" ? "이미 삭제된 조건입니다." : "삭제하지 못했습니다.");
      setRules(current => current.filter(item => item.id !== rule.id));
      if (editingId === rule.id) resetForm();
      setMessage({ text: "가격 조건을 삭제했습니다." });
    } catch (error) { setMessage({ text: error instanceof Error ? error.message : "삭제하지 못했습니다.", error: true }); }
  }

  async function toggleEnabled(rule: Rule) {
    try {
      const response = await fetch(`/api/public/price-detection/rules/${rule.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...rule, enabled: !rule.enabled }) });
      const body = await response.json();
      if (!response.ok) { setMessage({ text: body.error === "RATE_LIMITED" ? "요청이 잠시 제한됐습니다. 잠시 후 다시 시도해 주세요." : "상태를 변경하지 못했습니다.", error: true }); return; }
      setRules(current => current.map(item => item.id === rule.id ? body.rule : item));
    } catch { setMessage({ text: "상태를 변경하지 못했습니다.", error: true }); }
  }

  function renderRule(rule: Rule) {
    const currency = rule.market === "KR" ? "원" : "USD";
    const percent = rule.ruleType.startsWith("CHANGE_RATE_");
    const threshold = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 4 }).format(rule.threshold);
    return <article className={styles.ruleCard} key={rule.id}>
      <div className={styles.ruleIdentity}><span className={rule.market === "KR" ? styles.krBadge : styles.usBadge}>{rule.market === "KR" ? "국내" : "미국"}</span><div><strong>{rule.name || rule.code}</strong><small>{rule.code} · {rule.exchange}</small></div></div>
      <div className={styles.condition}><span>{ruleLabels[rule.ruleType]}</span><strong>{threshold}{percent ? "%" : ` ${currency}`}</strong></div>
      <div className={styles.ruleMeta}><span>{rule.enabled ? "감지 사용" : "일시 중지"}</span><small>수정 {formatTime(rule.updatedAt)}</small></div>
      <div className={styles.actions}><button type="button" className={styles.secondaryButton} onClick={() => void toggleEnabled(rule)}>{rule.enabled ? "중지" : "사용"}</button><button type="button" className={styles.secondaryButton} onClick={() => startEdit(rule)}>수정</button><button type="button" className={styles.deleteButton} onClick={() => void remove(rule)}>삭제</button></div>
    </article>;
  }

  return <section className={styles.workspace}>
    <form className={styles.formCard} onSubmit={save}>
      <div className={styles.formHeading}><div><span className={styles.eyebrow}>{editingId ? "EDIT RULE" : "NEW RULE"}</span><h2>{editingId ? "가격 조건 수정" : "종목과 가격 조건 추가"}</h2></div>{editingId && <button type="button" className={styles.textButton} onClick={resetForm}>새 조건</button>}</div>
      <p className={styles.publicNotice}>로그인 없이 사용하는 공용 목록입니다. 누구나 조건을 추가·수정·삭제할 수 있습니다.</p>
      <div className={styles.fields}>
        <label>시장<select value={draft.market} onChange={event => { const market = event.target.value as Market; setDraft(current => ({ ...current, market, exchange: market === "KR" ? "KOSPI" : "NAS" })); }}><option value="KR">국내</option><option value="US">미국</option></select></label>
        <label>거래소<select value={draft.exchange} onChange={event => updateDraft("exchange", event.target.value as Exchange)}>{exchanges.map(exchange => <option key={exchange} value={exchange}>{exchange}</option>)}</select></label>
        <label>종목 코드<input value={draft.code} onChange={event => updateDraft("code", event.target.value.toUpperCase())} placeholder={draft.market === "KR" ? "예: 005930, 000660" : "예: AAPL, MSFT"} maxLength={240} required /></label>
        <label>조건<select value={draft.ruleType} onChange={event => updateDraft("ruleType", event.target.value as RuleType)}>{Object.entries(ruleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>기준값<div className={styles.thresholdInput}><input type="number" value={draft.threshold} onChange={event => updateDraft("threshold", event.target.value)} min={isPercent ? "-99.99" : "0.000001"} max={isPercent ? "10000" : "1000000000000"} step="any" required /><span>{isPercent ? "%" : draft.market === "KR" ? "KRW" : "USD"}</span></div></label>
        <label className={styles.enabledField}><input type="checkbox" checked={draft.enabled} onChange={event => updateDraft("enabled", event.target.checked)} /> 감지 사용</label>
      </div>
      <p className={styles.formHint}>새 조건은 쉼표 또는 공백으로 최대 20개 코드를 입력할 수 있습니다. 수정은 한 종목만 가능합니다. 종목은 공식 활성 보통주 마스터에서 확인합니다. 국내 종목은 시가총액 300억 원 초과 기준이 적용됩니다.</p>
      <div className={styles.formFooter}>{message && <p className={message.error ? styles.errorMessage : styles.successMessage} role="status">{message.text}</p>}<button type="submit" disabled={saving}>{saving ? "저장 중…" : editingId ? "변경 저장" : "조건 추가"}</button></div>
      {suggestions.map(({ code, exchange }) => <button key={code} type="button" className={styles.secondaryButton} onClick={() => {
        setDraft(current => ({ ...current, market: "US", exchange }));
        setSuggestions([]);
        setMessage({ text: `${code}의 거래소를 ${exchange}로 선택했습니다. 조건 추가를 눌러 주세요.` });
      }}>{code} · {exchange} 선택</button>)}
    </form>

    <div className={styles.listSection}>
      <div className={styles.listHeading}><div><span className={styles.eyebrow}>SHARED PRICE RULES</span><h2>공용 종목 조건 <span>{rules.length}</span></h2></div><button type="button" className={styles.refreshButton} onClick={() => void load()} disabled={loading}>{loading ? "불러오는 중…" : "새로고침"}</button></div>
      <div className={styles.filters} role="group" aria-label="시장별 필터">{([["ALL", "전체"], ["KR", "국내"], ["US", "미국"]] as const).map(([key, label]) => <button type="button" key={key} className={marketFilter === key ? styles.filterActive : styles.filter} onClick={() => setMarketFilter(key)}>{label}<span>{key === "ALL" ? rules.length : rules.filter(rule => rule.market === key).length}</span></button>)}</div>
      {loading ? <p className={styles.empty}>가격 조건을 불러오고 있습니다.</p> : visibleRules.length ? <div className={styles.ruleList}>{visibleRules.map(renderRule)}</div> : <div className={styles.empty}><strong>{rules.length ? "이 시장에 등록된 조건이 없습니다." : "아직 등록한 가격 조건이 없습니다."}</strong><span>왼쪽에서 종목과 기준 가격 또는 등락률을 설정해 추가하세요.</span></div>}
    </div>
  </section>;
}
