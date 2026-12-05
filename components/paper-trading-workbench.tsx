"use client";

import { useState } from "react";
import { evaluatePaperPosition } from "@/lib/paper-trading-decision";
import styles from "./paper-trading-workbench.module.css";

type Payload = { ok: true; checkedAt: string; instrument: { market: string; code: string; name: string; marketCapKrw: number | null }; timeZone: string; intradayData: { liveObservationCount: number; source: string }; decision: any; orderSubmissionEnabled: false };
const labels: Record<string, string> = { INSUFFICIENT_DATA: "데이터 부족", STALE_DATA: "시세 갱신 필요", NO_TRADE: "관망", WAITING_FOR_CONFIRMATION: "확인 대기", BUY_SETUP: "매수 관찰 조건 충족", SIMULATED_STOP: "모의 손절 조건 도달", SIMULATED_TARGET: "모의 목표가 도달", SIMULATED_HOLD: "모의 보유 구간" };
const money = (value: number | null | undefined, market: string) => value == null || !Number.isFinite(value) ? "—" : new Intl.NumberFormat("ko-KR", { maximumFractionDigits: market === "KR" ? 0 : 2 }).format(value);

export function PaperTradingWorkbench() {
  const [market, setMarket] = useState<"KR" | "US">("KR");
  const [code, setCode] = useState("");
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [entryPrice, setEntryPrice] = useState("");
  const [stopAtr, setStopAtr] = useState("1");
  const [rewardRisk, setRewardRisk] = useState("2");

  async function analyze(event: React.FormEvent) {
    event.preventDefault(); setLoading(true); setError(""); setPayload(null);
    try {
      const response = await fetch(`/api/paper-trading/decision?market=${market}&code=${encodeURIComponent(code.trim().toUpperCase())}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error ?? "판단 데이터를 불러오지 못했습니다.");
      setPayload(result);
      setEntryPrice(result.decision.currentPrice?.price ? String(result.decision.currentPrice.price) : "");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "판단 데이터를 불러오지 못했습니다."); }
    finally { setLoading(false); }
  }

  const decision = payload?.decision;
  const simulated = decision?.currentPrice?.price && decision?.riskPlan ? evaluatePaperPosition({ currentPrice: decision.currentPrice.price, entryPrice: Number(entryPrice), atr14: decision.riskPlan.riskPerShare / decision.riskPlan.stopAtrMultiplier, stopAtrMultiplier: Number(stopAtr), rewardRisk: Number(rewardRisk) }) : null;

  return <main className={styles.main}>
    <section className={styles.hero}><p className={styles.eyebrow}>PAPER RESEARCH · READ ONLY</p><h1>모의 판단실</h1><p>완료 일봉·60분봉과 저장된 시세로 매수 관찰 조건을 점검합니다. 주문은 제출하지 않으며, 수익률이나 승률을 보장하지 않습니다.</p></section>
    <form className={styles.form} onSubmit={analyze}>
      <label>시장<select value={market} onChange={(event) => setMarket(event.target.value as "KR" | "US")}><option value="KR">한국</option><option value="US">미국</option></select></label>
      <label>종목 코드<input value={code} onChange={(event) => setCode(event.target.value)} placeholder={market === "KR" ? "예: 005930" : "예: AAPL"} required /></label>
      <button disabled={loading}>{loading ? "분석 중…" : "판단 분석"}</button>
    </form>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {decision && payload && <>
      <section className={styles.result}>
        <div className={styles.resultHeading}><div><p className={styles.eyebrow}>{payload.instrument.market} · {payload.instrument.code}</p><h2>{payload.instrument.name}</h2></div><strong data-status={decision.status}>{labels[decision.status] ?? decision.status}</strong></div>
        <div className={styles.grid}>
          <article><span>현재 관측가</span><b>{money(decision.currentPrice?.price, market)}</b><small>{decision.currentPrice?.timestampBasis === "REQUEST_RECEIVED" ? "KIS 응답 수신 " : "원천 시각 "}{decision.currentPrice?.sourceAt ? new Date(decision.currentPrice.sourceAt).toLocaleString("ko-KR") : "없음"}<br />{decision.currentPrice?.timestampBasis === "REQUEST_RECEIVED" ? "KIS API는 원천 체결시각을 제공하지 않음" : `저장 갱신 ${decision.currentPrice?.updatedAt ? new Date(decision.currentPrice.updatedAt).toLocaleString("ko-KR") : "없음"}`}</small></article>
          <article><span>당일 누적 거래량 / 대금</span><b>{decision.currentPrice?.volume == null ? "—" : decision.currentPrice.volume.toLocaleString("ko-KR")}</b><small>{money(decision.currentPrice?.cumulativeTradingValue, market)}</small></article>
          <article><span>최근 완료 일봉</span><b>{decision.latestDaily?.date ?? "—"}</b><small>갱신 {decision.latestDaily?.updatedAt ? new Date(decision.latestDaily.updatedAt).toLocaleString("ko-KR") : "없음"}</small></article>
          <article><span>완료 60분봉</span><b>{decision.hourly.candleDate ?? "—"} {decision.hourly.candleTime ?? ""}</b><small>원천 시각 {decision.hourly.sourceAt ? new Date(decision.hourly.sourceAt).toLocaleString("ko-KR") : "없음"}<br />저장 갱신 {decision.hourly.dataUpdatedAt ? new Date(decision.hourly.dataUpdatedAt).toLocaleString("ko-KR") : "없음"}</small></article>
          <article><span>현재 RVOL / 60분 거래량</span><b>{decision.hourly.rvol == null ? "—" : `${decision.hourly.rvol.toFixed(2)}x`}</b><small>{money(decision.hourly.latestVolume, market)} / 10봉 평균 {money(decision.hourly.prior10AverageVolume, market)}</small></article>
        </div>
        <div className={styles.reasons}><h3>판단 근거</h3><p>{decision.reasons.map((reason: string) => reason.replaceAll("_", " ")).join(" · ") || "계산 가능한 근거 없음"}</p><p>일봉 EMA9 {money(decision.dailySignal.indicators.ema9, market)} · EMA20 {money(decision.dailySignal.indicators.ema20, market)} · ATR14 {money(decision.atr14, market)}</p></div>
      </section>
      <section className={styles.simulation}><div><p className={styles.eyebrow}>MANUAL SIMULATION</p><h2>수동 모의 진입 시나리오</h2><p>아래는 사용자가 입력한 가격을 기준으로 브라우저에서만 계산합니다. 저장하거나 주문하지 않습니다.</p></div>
        <div className={styles.inputs}><label>모의 진입가<input type="number" min="0" step="any" value={entryPrice} onChange={(event) => setEntryPrice(event.target.value)} /></label><label>손절 거리 (ATR 배수)<input type="number" min="0.1" step="0.1" value={stopAtr} onChange={(event) => setStopAtr(event.target.value)} /></label><label>목표 손익비<input type="number" min="0.1" step="0.1" value={rewardRisk} onChange={(event) => setRewardRisk(event.target.value)} /></label></div>
        {decision.riskPlan && <div className={styles.levels}><span>현재 기준 ATR 손절 예시 <b>{money(decision.riskPlan.stopPrice, market)}</b></span><span>현재 기준 ATR 목표 예시 <b>{money(decision.riskPlan.targetPrice, market)}</b></span><small>연구 초기값 1 ATR / 2R · 수익성 미검증</small></div>}
        {simulated && <p className={styles.simulated}>현재가 기준: <b>{labels[simulated.status]}</b> · 모의 손절 {money(simulated.stopPrice, market)} · 모의 목표 {money(simulated.targetPrice, market)} · 가격 변화 {(simulated.returnPct * 100).toFixed(2)}%</p>}
      </section>
      <p className={styles.footer}>검사 {new Date(payload.checkedAt).toLocaleString("ko-KR")} · 최근 KIS 분봉 관측 {payload.intradayData.liveObservationCount}개 · 시총 기준: 한국 종목 300억 원 초과 · 조건 충족은 매수 지시가 아닙니다.</p>
    </>}
  </main>;
}
