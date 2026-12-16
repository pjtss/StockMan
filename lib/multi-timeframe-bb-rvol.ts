export type RelativeVolumeCandle = { volume: number };

/** Use the prior twenty volumes without allocating a sliced baseline array. */
export function calculateLatestDailyRvol(rows: readonly RelativeVolumeCandle[]): number {
  if (rows.length < 21) return 0;

  const baselineStart = rows.length - 21;
  const latestIndex = rows.length - 1;
  let baselineVolume = 0;
  for (let index = baselineStart; index < latestIndex; index++) {
    baselineVolume += rows[index].volume;
  }

  const averageVolume = baselineVolume / 20;
  return averageVolume > 0 ? (rows[latestIndex]?.volume ?? 0) / averageVolume : 0;
}
