/** Orders an owned, already-filtered candle array chronologically; callers retain stable tie handling through sort fallback. */
export function orderCandlesAscending<T extends { date: string }>(rows: T[]) {
  let ascending = true;
  let descending = true;
  for (let index = 1; index < rows.length; index += 1) {
    const order = rows[index - 1].date.localeCompare(rows[index].date);
    if (order >= 0) ascending = false;
    if (order <= 0) descending = false;
  }
  if (ascending) return rows;
  if (descending) return rows.reverse();
  return rows.sort((left, right) => left.date.localeCompare(right.date));
}
