/** Deterministic long-only OHLC fill model for research; it never submits orders. */
export function simulateLongOutcome(rows, signalIndex, config, costs = {}) {
  const entryIndex = signalIndex + 1;
  const entryBar = rows[entryIndex];
  if (!entryBar || !Number.isFinite(entryBar.open) || entryBar.open <= 0) return null;

  const entryPrice = entryBar.open;
  const stopPrice = entryPrice * (1 - config.stop);
  const targetPrice = entryPrice * (1 + config.target);
  const lastIndex = Math.min(rows.length - 1, entryIndex + config.hold - 1);
  const feeBps = Number.isFinite(costs.feeBps) ? costs.feeBps : 20;
  const slippageBps = Number.isFinite(costs.slippageBps) ? costs.slippageBps : 0;

  for (let index = entryIndex; index <= lastIndex; index += 1) {
    const bar = rows[index];
    if (![bar.open, bar.high, bar.low, bar.close].every(Number.isFinite)) return null;

    // Opening gaps through a stop fill at the observed open, not the stale stop price.
    if (index > entryIndex && bar.open <= stopPrice) {
      return finish("STOP_GAP", entryPrice, bar.open, bar.date, feeBps, slippageBps);
    }

    const hitStop = bar.low <= stopPrice;
    const hitTarget = bar.high >= targetPrice;
    // OHLC does not reveal which barrier came first; resolve ambiguity against the position.
    if (hitStop && hitTarget) return finish("STOP", entryPrice, stopPrice, bar.date, feeBps, slippageBps);
    if (hitStop) return finish("STOP", entryPrice, stopPrice, bar.date, feeBps, slippageBps);
    if (hitTarget) return finish("TARGET", entryPrice, targetPrice, bar.date, feeBps, slippageBps);
  }

  const exitBar = rows[lastIndex];
  return finish("TIME_EXIT", entryPrice, exitBar.close, exitBar.date, feeBps, slippageBps);
}

function finish(result, entryPrice, exitPrice, exitDate, feeBps, slippageBps) {
  const grossReturn = exitPrice / entryPrice - 1;
  const costs = (feeBps + slippageBps) / 10000;
  return { result, entryPrice, exitPrice, exitDate, grossReturn, returnPct: grossReturn - costs };
}
