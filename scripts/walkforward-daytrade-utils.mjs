export function buildWalkForwardRanges(dates) {
  if (!Array.isArray(dates) || dates.length < 40) throw new Error("INSUFFICIENT_MARKET_HISTORY_FOR_TIME_SPLITS");
  if (dates.some((date, index) => typeof date !== "string" || !/^\d{8}$/.test(date) || (index > 0 && date <= dates[index - 1]))) {
    throw new Error("INVALID_OR_UNSORTED_MARKET_DATES");
  }
  const trainEnd = dates[Math.floor(dates.length * 0.6)];
  const validationEnd = dates[Math.floor(dates.length * 0.8)];
  if (!trainEnd || !validationEnd || trainEnd >= validationEnd) throw new Error("INSUFFICIENT_MARKET_HISTORY_FOR_TIME_SPLITS");
  return {
    train: { from: dates[35], to: trainEnd },
    validation: { from: trainEnd, to: validationEnd },
    finalTest: { from: validationEnd, to: null },
    splitDates: { trainFrom: dates[35], trainToExclusive: trainEnd, validationToExclusive: validationEnd, finalTestFromInclusive: validationEnd, finalTestThrough: dates.at(-1) },
  };
}

export function wilsonLowerBound(wins, count, z = 1.96) {
  if (!count) return 0;
  const proportion = wins / count;
  const denominator = 1 + z ** 2 / count;
  const center = proportion + z ** 2 / (2 * count);
  const spread = z * Math.sqrt((proportion * (1 - proportion) + z ** 2 / (4 * count)) / count);
  return (center - spread) / denominator;
}

/** Compare profitable candidates by conservative win-rate evidence, then expectancy. */
export function compareProfitableWinRateCandidates(a, b) {
  const lowerBoundDifference = wilsonLowerBound(b?.wins, b?.signals) - wilsonLowerBound(a?.wins, a?.signals);
  if (lowerBoundDifference !== 0) return lowerBoundDifference;
  const winRateA = a?.signals > 0 ? a.wins / a.signals : 0;
  const winRateB = b?.signals > 0 ? b.wins / b.signals : 0;
  if (winRateA !== winRateB) return winRateB - winRateA;
  if (a?.averageReturn !== b?.averageReturn) return (b?.averageReturn ?? -Infinity) - (a?.averageReturn ?? -Infinity);
  return (b?.signals ?? 0) - (a?.signals ?? 0);
}

export function isWalkForwardPromotable(result, dataFreshness, minimumSignals = 100, minimumWilsonLowerBound = 0.51, stressedCostResult = null) {
  if (!Number.isInteger(minimumSignals) || minimumSignals < 1 || !Number.isFinite(minimumWilsonLowerBound) || minimumWilsonLowerBound < 0 || minimumWilsonLowerBound >= 1) return false;
  const validResult = (candidate) => Number.isInteger(candidate?.signals) && candidate.signals >= 0
    && Number.isInteger(candidate?.wins) && candidate.wins >= 0 && candidate.wins <= candidate.signals
    && Number.isFinite(candidate?.averageReturn);
  return Boolean(validResult(result) && dataFreshness === "CURRENT_ENOUGH_FOR_RESEARCH"
    && result.signals >= minimumSignals && result.averageReturn > 0
    && wilsonLowerBound(result.wins, result.signals) > minimumWilsonLowerBound
    && validResult(stressedCostResult) && stressedCostResult.signals === result.signals
    && stressedCostResult.signals >= minimumSignals
    && stressedCostResult.averageReturn > 0);
}
